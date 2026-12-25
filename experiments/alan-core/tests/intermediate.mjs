import console from "node:console";
import {computeVisibility} from "../../../src/visibility.ts";
const nodes=[0,0,1,1,0,5,5,6,6,5].map((p,i)=>({id:String(i),parent:p===i?null:String(p)}));
const edges=[[0,5],[2,7],[8,3],[2,5],[6,1],[7,2],[9,4],[4,6],[1,9],
 [0,1],[1,0],[0,2],[2,1],[6,9],[9,6],[8,6],[5,7],[3,4]]
.map(([a,b],i)=>({id:String(i),a:String(a),b:String(b)}));
for(let t=0;t<16;t++){
 const closed=new Set([0,1,5,6].filter((_,i)=>t>>i&1).map(String));
 const v=computeVisibility({nodes,edges},closed);
 const groups=[];
 function add(a,b,d,ids){ groups.push([Math.min(a,b),Math.max(a,b),d,...ids].join(',')); }
 for(const e of edges)if(!v.hiddenEdgeIds.has(e.id))add(e.a,e.b,0,[e.id]);
 for(const e of v.liftedEdges)add(e.a,e.b,1,e.underlyingCanonicalIds);
 console.log(t,...groups.sort());
}
