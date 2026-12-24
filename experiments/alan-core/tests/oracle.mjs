import console from "node:console";
import {computeVisibility} from "../../../src/visibility.ts";
const parents=[0,0,1,1,0,5,5,6,6,5];
const nodes=parents.map((p,i)=>({id:String(i),parent:p===i?null:String(p)}));
const edges=[[0,5],[2,7],[8,3],[2,5],[6,1],[7,2],[9,4],[4,6],[1,9]]
.map(([a,b],i)=>({id:String(i),a:String(a),b:String(b)}));
const mask=(bits,n)=>new Set(Array.from({length:n},(_,i)=>String(i)).filter(i=>bits>>i&1));
for(let t=0;t<512;t++){
 const c=t%16, h=t<16?0:t*137%1024, f=t<16?0:t*53%512;
 const closed=new Set([0,1,5,6].filter((_,i)=>c>>i&1).map(String));
 const v=computeVisibility({nodes,edges},closed,mask(h,10),mask(f,9));
 const groups=[];
 function add(a,b,d,ids){ groups.push([Math.min(a,b),Math.max(a,b),d,...ids].join(',')); }
 for(const e of edges)if(!v.hiddenEdgeIds.has(e.id))add(e.a,e.b,0,[e.id]);
 for(const e of v.liftedEdges)add(e.a,e.b,1,e.underlyingCanonicalIds);
 console.log(c,h,f,[...v.hiddenIds].reduce((s,i)=>s|1<<i,0),...groups.sort());
}
