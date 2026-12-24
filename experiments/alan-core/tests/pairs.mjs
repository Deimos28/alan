import console from "node:console";
import {computeVisibility} from "../../../src/visibility.ts";

const nodes = [0,0,1,1,0,5,5,6,6,5].map((p,i) =>
  ({id:String(i),parent:p===i?null:String(p)}));
const edges = [[2,7],[8,3],[7,2],[4,9],[3,2],[2,8],[9,2]]
  .map(([a,b],i)=>({id:String(i),a:String(a),b:String(b)}));
const collapsed = new Set(["0","1","5","6"]);
for (const x of [0,1,5,6,0,5,0,5,1,6,5,0,5,6,0,1]) {
  if (!collapsed.delete(String(x))) collapsed.add(String(x));
  const result = computeVisibility({nodes,edges},collapsed);
  const rows = [];
  function add(a,b,d,id) {
    rows.push([Math.min(a,b), Math.max(a,b), d, id].join(","));
  }
  for(const e of edges) if(!result.hiddenEdgeIds.has(e.id)) add(e.a,e.b,0,e.id);
  for(const e of result.liftedEdges) {
    for(const id of e.underlyingCanonicalIds) add(e.a,e.b,1,id);
  }
  console.log(x, ...rows.sort());
}
