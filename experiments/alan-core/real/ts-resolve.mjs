// Let Node load the app's TypeScript sources unchanged: relative imports
// without an extension resolve to the .ts file next to the importer.
import { existsSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
export async function resolve(specifier, context, next) {
  if (specifier.startsWith(".") && !/\.[a-z]+$/.test(specifier) && context.parentURL) {
    const url = new URL(specifier + ".ts", context.parentURL);
    if (existsSync(fileURLToPath(url))) return next(url.href, context);
  }
  return next(specifier, context);
}
