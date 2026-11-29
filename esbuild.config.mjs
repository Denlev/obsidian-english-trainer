import esbuild from "esbuild";
import { builtinModules } from "node:module";

const mode = process.argv[2] ?? "watch"; // production | development | watch
const prod = mode === "production";

const ctx = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtinModules],
  format: "cjs",
  target: "es2021",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  minify: prod,
  charset: "utf8",
  treeShaking: true,
  define: { __DEV__: prod ? "false" : "true" },
  outfile: "main.js",
});

if (mode !== "watch") {
  await ctx.rebuild();
  await ctx.dispose();
} else {
  await ctx.watch();
}
