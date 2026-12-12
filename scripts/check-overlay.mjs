// Usage: node --experimental-strip-types scripts/check-overlay.mjs <lang> [pack-id ...]
import { fileURLToPath } from "node:url";
import { PACKS } from "../src/packs/index.ts";
import { checkOverlay } from "./build-content.ts";

const [lang, ...only] = process.argv.slice(2);
if (!lang) throw new Error("usage: check-overlay.mjs <lang> [pack-id ...]");
let errors = 0;
let done = 0;
for (const pack of PACKS.filter((p) => !only.length || only.includes(p.id))) {
  const file = fileURLToPath(new URL(`../content-src/${lang}/packs/${pack.id}.json`, import.meta.url));
  try {
    checkOverlay(file, pack, lang);
    done++;
  } catch (error) {
    if (error.message === "missing" && !only.length) continue;
    console.log(`${pack.id}: ${error.message}`);
    errors++;
  }
}
console.log(`${lang}: ${done} pack files checked, ${errors} problems`);
process.exitCode = errors ? 1 : 0;
