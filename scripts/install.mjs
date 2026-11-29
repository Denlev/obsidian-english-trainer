// Copies the built plugin into a vault: npm run install-vault -- "/path/to/Vault"
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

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
console.log(`Installed ${id} into ${target}`);
console.log("Enable it in Obsidian: Settings → Community plugins → English Words Trainer (or reload Obsidian if it was already enabled).");
