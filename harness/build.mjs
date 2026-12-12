import esbuild from "esbuild";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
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
cpSync(here("../content"), here("./dist/content"), { recursive: true });
// Courses: the sample course from the repo, plus any course folders already put into dist/materials
// by hand (book content is never in git). index.json lists the folders.
const mat = here("./dist/materials");
cpSync(here("./sample-course"), `${mat}/sample`, { recursive: true });
// Free courses from the repo (courses/<id>/).
const free = here("../courses");
if (existsSync(free)) {
  for (const d of readdirSync(free, { withFileTypes: true })) {
    if (d.isDirectory() && existsSync(`${free}/${d.name}/course.json`)) cpSync(`${free}/${d.name}`, `${mat}/${d.name}`, { recursive: true });
  }
}
const ids = readdirSync(mat, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(`${mat}/${d.name}/course.json`)).map((d) => d.name);
writeFileSync(`${mat}/index.json`, JSON.stringify(ids));
console.log("harness built");
