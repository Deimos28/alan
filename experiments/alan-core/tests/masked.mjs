// Feed a deterministic multigraph with changing masks to the production oracle.
import { computeVisibility } from "../../../src/visibility.ts";
import console from "node:console";

const nodes = [0,0,1,1,0,5,5,6,6,5].map((p,i) => ({
  id: String(i), parent: p === i ? null : String(p)
}));
const edges = [[0,5],[2,7],[8,3],[2,5],[6,1],[7,2],[9,4],[4,6],[1,9],
  [0,1],[1,0],[0,2],[2,1],[6,9],[9,6],[8,6],[5,7],[3,4]]
  .map(([a,b],i) => ({id:String(i),a:String(a),b:String(b)}));
console.log(edges.map(e => e.a + "," + e.b).join(" "));

for (let seed=1; seed<=24; seed++) {
  const hidden = new Set(nodes.filter((_,i) => ((seed*13+i*11)%23)<4).map(n=>n.id));
  const mask = new Set(edges.filter((_,i) => ((seed*7+i*19)%29)<8).map(e=>e.id));
  for (let k=0; k<16; k++) {
    const bits = k ^ (k>>1);
    const closed = new Set([0,1,5,6].filter((_,i)=>bits>>i&1).map(String));
    const v = computeVisibility({nodes,edges},closed,hidden,mask);
    const groups = [];
    function add(a,b,d,ids) {
      groups.push([Math.min(a,b),Math.max(a,b),d,...ids].join(","));
    }
    for (const e of edges) if (!v.hiddenEdgeIds.has(e.id)) add(e.a,e.b,0,[e.id]);
    for (const e of v.liftedEdges) add(e.a,e.b,1,e.underlyingCanonicalIds);
    const visible = nodes.filter(n=>!v.hiddenIds.has(n.id)).map(n=>n.id);
    console.log(bits, [...hidden].join(",") || "-", [...mask].join(",") || "-", visible.join(",") || "-", ...groups.sort());
  }
}
