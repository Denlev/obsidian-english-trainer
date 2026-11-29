import esbuild from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
mkdirSync(here("./dist"), { recursive: true });
await esbuild.build({
  entryPoints: [here("./main.ts")],
  bundle: true,
  format: "esm",
  target: "es2021",
  outfile: here("./dist/app.js"),
  alias: { obsidian: here("./obsidian-stub.ts") },
  define: { __DEV__: "true" },
  logLevel: "warning",
});
copyFileSync(here("../styles.css"), here("./dist/styles.css"));
copyFileSync(here("./index.html"), here("./dist/index.html"));
console.log("harness built");
