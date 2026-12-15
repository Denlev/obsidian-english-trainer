// Copies the built plugin into a vault: npm run install-vault -- "/path/to/Vault"
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sharedCoursesAsset } from "./release-assets.ts";

const vault = process.argv[2];
if (!vault) {
  console.error('Usage: npm run install-vault -- "/path/to/Vault"');
  process.exit(1);
}
const root = resolve(vault);
if (!existsSync(join(root, ".obsidian"))) {
  console.error(`Not an Obsidian vault (no .obsidian folder): ${root}`);
  process.exit(1);
}
const { id } = JSON.parse(readFileSync("manifest.json", "utf8"));
const target = join(root, ".obsidian", "plugins", id);
mkdirSync(target, { recursive: true });
for (const file of ["main.js", "manifest.json", "styles.css"]) copyFileSync(file, join(target, file));
cpSync("content", join(target, "content"), { recursive: true });
const { bytes, descriptor } = sharedCoursesAsset();
const shared = join(target, "content", "shared");
mkdirSync(shared, { recursive: true });
writeFileSync(join(shared, `${descriptor.sha256}.json`), bytes);
console.log(`Installed ${id} into ${target}`);
console.log("Enable it in Obsidian: Settings → Community plugins → English Trainer (or reload Obsidian if it was already enabled).");
