// Lets Node run the app's TypeScript as it is written: imports without a file
// extension ("./d1") resolve to the .ts file or the folder's index.ts, "@/…" (the
// path alias in tsconfig.json) to the repo root, and "next/navigation" to its .js. Loaded with `node --import`.
import { readFileSync, existsSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";

const root = new URL("../", import.meta.url);

const loadPackage = createRequire(import.meta.url);

registerHooks({
  // Node strips types from .ts but needs a JSX transform for server-render tests.
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const ts = loadPackage("typescript");
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      fileName: url,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), root).href;
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      // A package file without an exports map, like "next/navigation": Node's ESM wants its .js.
      if (/^[a-z@][^:]*\/[^.]+$/.test(specifier) && !specifier.startsWith("@/")) return nextResolve(`${specifier}.js`, context);
      if (!(specifier.startsWith(".") || specifier.startsWith("file:")) || /\.[cm]?[jt]s$/.test(specifier)) throw error;
      try {
        return nextResolve(`${specifier}.ts`, context);
      } catch {
        if (existsSync(new URL(`${specifier}.tsx`, context.parentURL))) return nextResolve(`${specifier}.tsx`, context);
        return nextResolve(`${specifier}/index.ts`, context); // a folder: "./providers" is ./providers/index.ts
      }
    }
  },
});
