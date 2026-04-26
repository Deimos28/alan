// @vitest-environment jsdom

import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import RuleTracePanel from "./RuleTracePanel";
import type { ViewRuleSets, StyleRule } from "./styling";
import { emptyViewRuleSets } from "./styling";
import type { RuleEvalResult } from "./ruleEval";

afterEach(() => { cleanup(); });

function ruleSetsWith(nodeColour: StyleRule[] = []): ViewRuleSets {
  return { ...emptyViewRuleSets(), nodeColour };
}

describe("RuleTracePanel", () => {
  it("does NOT render anything when the active view has no rules", () => {
    const { container } = render(
      <RuleTracePanel
        traceByProperty={{}}
        ruleSets={emptyViewRuleSets()}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders a collapsed 'Rule Trace' header by default", () => {
    const rules: StyleRule[] = [
      { id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" },
    ];
    const trace: RuleEvalResult = {
      value: "red",
      overrideApplied: false,
      warnings: [],
      trace: [{ ruleId: "r1", predicateResult: true, fired: true, value: "red" }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    const toggle = screen.getByRole("button", { name: "Toggle rule trace" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    // Collapsed: predicate text should not be visible yet.
    expect(screen.queryByText(/TRUE/)).toBeNull();
  });

  it("clicking the header reveals the trace rows", () => {
    const rules: StyleRule[] = [
      { id: "r1", predicate: "@is_leaf", property: "nodeColour", value: "red" },
    ];
    const trace: RuleEvalResult = {
      value: "red",
      overrideApplied: false,
      warnings: [],
      trace: [{ ruleId: "r1", predicateResult: true, fired: true, value: "red" }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    expect(screen.getByText("@is_leaf")).toBeTruthy();
  });

  it("shows ✓ for the winning fired rule and · for one that didn't fire", () => {
    const rules: StyleRule[] = [
      { id: "r1", predicate: "A", property: "nodeColour", value: "red"  },
      { id: "r2", predicate: "B", property: "nodeColour", value: "blue" },
    ];
    const trace: RuleEvalResult = {
      value: "red",
      overrideApplied: false,
      warnings: [],
      trace: [
        { ruleId: "r1", predicateResult: true,  fired: true,  value: "red"  },
        { ruleId: "r2", predicateResult: false, fired: false, value: null   },
      ],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    // The single fired rule is also the winner, so its title is "Applied".
    expect(screen.getByTitle("Applied (winning rule)")).toBeTruthy();
    expect(screen.getByTitle("Did not fire")).toBeTruthy();
  });

  it("distinguishes ✓ applied from ◆ overridden when two rules fire in the same property cascade", () => {
    // Both rules fire — last-match-wins, so r1 fired but is overridden by r2.
    const rules: StyleRule[] = [
      { id: "r1", predicate: "A", property: "nodeColour", value: "red"  },
      { id: "r2", predicate: "B", property: "nodeColour", value: "blue" },
    ];
    const trace: RuleEvalResult = {
      value: "blue",
      overrideApplied: false,
      warnings: [],
      trace: [
        { ruleId: "r1", predicateResult: true, fired: true, value: "red"  },
        { ruleId: "r2", predicateResult: true, fired: true, value: "blue" },
      ],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    // r2 (last firing) is "Applied"; r1 (earlier firing) is "Overridden".
    expect(screen.getByTitle("Applied (winning rule)")).toBeTruthy();
    expect(screen.getByTitle("Fired but overridden by a later rule")).toBeTruthy();
  });

  it("shows ⚠ for a rule whose predicate errored", () => {
    const rules: StyleRule[] = [
      { id: "r1", predicate: "BAD(", property: "nodeColour", value: "red" },
    ];
    const trace: RuleEvalResult = {
      value: null,
      overrideApplied: false,
      warnings: [{ ruleId: "r1", property: "nodeColour", type: "PredicateError", errorMessage: "parse error" }],
      trace: [{ ruleId: "r1", predicateResult: "error", fired: false, value: null, errorMessage: "parse error" }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    expect(screen.getByTitle("Predicate error")).toBeTruthy();
    // Error message is rendered.
    expect(screen.getByText("parse error")).toBeTruthy();
  });

  it("shows '◆ override' in the summary when a manual override won", () => {
    const rules: StyleRule[] = [
      { id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" },
    ];
    const trace: RuleEvalResult = {
      value: "blue", // override says blue, rule said red
      overrideApplied: true,
      warnings: [],
      trace: [{ ruleId: "r1", predicateResult: true, fired: true, value: "red" }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    expect(screen.getByText(/◆ override/)).toBeTruthy();
  });

  it("shows '(default)' in the summary when no rule fired and no override", () => {
    const rules: StyleRule[] = [
      { id: "r1", predicate: "FALSE", property: "nodeColour", value: "red" },
    ];
    const trace: RuleEvalResult = {
      value: null,
      overrideApplied: false,
      warnings: [],
      trace: [{ ruleId: "r1", predicateResult: false, fired: false, value: null }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    expect(screen.getByText(/\(default\)/)).toBeTruthy();
  });

  it("truncates a long predicate to a head…tail snippet", () => {
    // 40 chars — well over the 28-char threshold in truncatePredicate.
    const longPred = "owner = 'platform' AND calls > 1000";
    const rules: StyleRule[] = [
      { id: "r1", predicate: longPred, property: "nodeColour", value: "red" },
    ];
    const trace: RuleEvalResult = {
      value: "red",
      overrideApplied: false,
      warnings: [],
      trace: [{ ruleId: "r1", predicateResult: true, fired: true, value: "red" }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    // The rendered text contains an ellipsis and never the full predicate.
    expect(screen.queryByText(longPred)).toBeNull();
    expect(screen.getByText(/…/)).toBeTruthy();
  });

  it("ValueChip renders the token text for a non-colour property", () => {
    // nodeSize → ValueChip falls into the text branch (italics, grey).
    const rules: StyleRule[] = [
      { id: "r1", predicate: "TRUE", property: "nodeSize", value: "l" },
    ];
    const trace: RuleEvalResult = {
      value: "l",
      overrideApplied: false,
      warnings: [],
      trace: [{ ruleId: "r1", predicateResult: true, fired: true, value: "l" }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeSize: trace }}
        ruleSets={{ ...emptyViewRuleSets(), nodeSize: rules }}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    // The size token "l" appears in the row AND in the summary line.
    const matches = screen.getAllByText("l");
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  it("only renders properties that have rules (others omitted)", () => {
    const rules: StyleRule[] = [
      { id: "r1", predicate: "TRUE", property: "nodeColour", value: "red" },
    ];
    const trace: RuleEvalResult = {
      value: "red",
      overrideApplied: false,
      warnings: [],
      trace: [{ ruleId: "r1", predicateResult: true, fired: true, value: "red" }],
    };
    render(
      <RuleTracePanel
        traceByProperty={{ nodeColour: trace }}
        ruleSets={ruleSetsWith(rules)}
        propertyOrder={["nodeColour", "nodeSize", "nodeVisibility"]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle rule trace" }));
    expect(screen.getByText("Colour")).toBeTruthy();
    // "Size" / "Visibility" headers would have shown up had we rendered
    // their sub-sections — they're absent because those rule sets are empty.
    expect(screen.queryByText("Size")).toBeNull();
    expect(screen.queryByText("Visibility")).toBeNull();
  });
});
