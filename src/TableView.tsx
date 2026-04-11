import type { Graph, BudaNode } from "./graph";
import "./TableView.css";

interface Props {
  graph: Graph;
}

function buildPathMap(nodes: BudaNode[]): Map<string, string[]> {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const cache = new Map<string, string[]>();
  function getPath(id: string): string[] {
    if (cache.has(id)) return cache.get(id)!;
    const node = nodeMap.get(id)!;
    const path = node.parent ? [...getPath(node.parent), node.label] : [node.label];
    cache.set(id, path);
    return path;
  }
  for (const node of nodes) getPath(node.id);
  return cache;
}

export default function TableView({ graph }: Props) {
  if (graph.nodes.length === 0) {
    return (
      <div className="table-view table-view--empty">
        No nodes yet. Switch to graph view to add some.
      </div>
    );
  }

  const pathMap = buildPathMap(graph.nodes);
  const parentIds = new Set(graph.nodes.map((n) => n.parent).filter(Boolean) as string[]);
  const leafNodes = graph.nodes.filter((n) => !parentIds.has(n.id));

  const maxDepth = Math.max(...graph.nodes.map((n) => pathMap.get(n.id)!.length));
  const levelCols = Array.from({ length: maxDepth }, (_, i) => `Level ${i + 1}`);

  // Build label map for edge target display
  const idToLabel = new Map(graph.nodes.map((n) => [n.id, n.label]));

  // source node id → list of target labels
  const srcToTargets = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = srcToTargets.get(edge.source) ?? [];
    list.push(idToLabel.get(edge.target) ?? edge.target);
    srcToTargets.set(edge.source, list);
  }

  const rows = leafNodes.map((node) => {
    const path = pathMap.get(node.id)!;
    return {
      levels: Array.from({ length: maxDepth }, (_, i) => path[i] ?? ""),
      connected: srcToTargets.get(node.id) ?? [],
    };
  });

  return (
    <div className="table-view">
      <table className="table-view__table">
        <thead>
          <tr>
            {levelCols.map((col) => (
              <th key={col}>{col}</th>
            ))}
            <th>Connected</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.levels.map((val, j) => (
                <td key={j} className={val ? "" : "table-view__cell--empty"}>
                  {val || "—"}
                </td>
              ))}
              <td className={row.connected.length === 0 ? "table-view__cell--empty" : ""}>
                {row.connected.length > 0 ? row.connected.join(", ") : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
