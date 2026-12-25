// Each token denotes a specific full cut, including hidden descendant state.
// Reaching a visually equivalent state by another path is a safe cache miss.
import { nodes, edges, key } from "./view.mjs";
export function journal(capacity) {
  let current = 0,
    serial = 0,
    bytes = 0;
  const records = [],
    pending = [];
  function clear() {
    current = ++serial;
    records.length = 0;
    pending.length = 0;
    bytes = 0;
  }
  function remember(x, d) {
    if (!capacity) return;
    const inverse = {
      nodes: [],
      edges: [],
      drop: [],
      unlink: [],
      size: [nodes.size, edges.size],
    };
    for (const [id] of d.nodes) {
      if (nodes.has(id)) inverse.nodes.push(nodes.get(id));
      else inverse.drop.push(id);
    }
    for (const id of d.drop) inverse.nodes.push(nodes.get(id));
    for (const e of d.edges) {
      const k = key(e);
      if (edges.has(k)) inverse.edges.push(edges.get(k));
      else inverse.unlink.push(e.slice(0, 2));
    }
    for (const pair of d.unlink) inverse.edges.push(edges.get(key(pair)));
    inverse.nodes.sort((a, b) => a[0] - b[0]);
    const forward = {
      nodes: d.nodes,
      edges: d.edges,
      drop: d.drop,
      unlink: d.unlink,
      size: d.size,
    };
    const entry = { from: current, to: ++serial, x, inverse, forward };
    current = entry.to;
    // ASCII JSON size bounds retained logical data, not JS object overhead.
    entry.bytes = JSON.stringify(entry).length;
    bytes += entry.bytes;
    records.push(entry);
    while (records.length > capacity || bytes > 2000000)
      bytes -= records.shift().bytes;
  }
  function lookup(x) {
    const r = records.find(
      (r) => r.x === x && (r.from === current || r.to === current),
    );
    if (!r) return null;
    const before = current;
    current = before === r.from ? r.to : r.from;
    if (pending.at(-1)?.from === current) pending.pop();
    else pending.push({ x, from: before });
    return current === r.from ? r.inverse : r.forward;
  }
  return {
    clear,
    remember,
    lookup,
    pending,
    get bytes() {
      return bytes;
    },
  };
}
