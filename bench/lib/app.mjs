// Load the app's own TypeScript modules in Node, unchanged, so fixtures are
// built with exactly the code the browser runs (projection, stable keys).
// Node 22.18+ strips types natively; ts-resolve.mjs adds the missing ".ts".
import { register } from "node:module";
import { URL } from "node:url";

register("./ts-resolve.mjs", import.meta.url);

const src = (f) => import(new URL(`../../src/${f}`, import.meta.url).href);

export const { buildGraphFromProjection, buildStableNodeKeyMap, withRowIds } = await src("projection.ts");
export const { computeVisibility } = await src("visibility.ts");
