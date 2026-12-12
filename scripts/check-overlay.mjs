// Checks per-language word overlays: content-src/<lang>/packs/<pack-id>.json against the built-in packs.
// Usage: node --experimental-strip-types scripts/check-overlay.mjs <lang> [pack-id ...]
import { existsSync, readFileSync } from "node:fs";
import { PACKS } from "../src/packs/index.ts";

const [lang, ...only] = process.argv.slice(2);
if (!lang) throw new Error("usage: check-overlay.mjs <lang> [pack-id ...]");
const norm = (s) => s.trim().toLowerCase();
const bad = (s) => typeof s !== "string" || !s.trim() || /[а-яё]/i.test(s);
let errors = 0;
let done = 0;
const err = (m) => { errors++; if (errors <= 40) console.log(m); };
for (const pack of PACKS.filter((p) => !only.length || only.includes(p.id))) {
  const file = new URL(`../content-src/${lang}/packs/${pack.id}.json`, import.meta.url);
  if (!existsSync(file)) { if (only.length) err(`${pack.id}: missing`); continue; }
  const o = JSON.parse(readFileSync(file, "utf8"));
  if (o.pack !== pack.id || o.lang !== lang) err(`${pack.id}: pack/lang fields`);
  if (bad(o.title) || bad(o.description)) err(`${pack.id}: title/description`);
  if (!Array.isArray(o.words) || o.words.length !== pack.words.length) { err(`${pack.id}: ${o.words?.length} words, expected ${pack.words.length}`); continue; }
  pack.words.forEach((w, i) => {
    const t = o.words[i];
    const at = `${pack.id}/${w.word}`;
    if (!t || norm(t.word) !== norm(w.word)) return err(`${at}: word #${i} is "${t?.word}"`);
    if (!Array.isArray(t.translations) || t.translations.length < 1 || t.translations.length > 4 || t.translations.some(bad)) err(`${at}: translations`);
    if (!Array.isArray(t.senses) || t.senses.length !== w.senses.length || t.senses.some(bad)) err(`${at}: senses ${t.senses?.length}/${w.senses.length}`);
    if (!Array.isArray(t.examples) || t.examples.length !== w.examples.length || t.examples.some(bad)) err(`${at}: examples ${t.examples?.length}/${w.examples.length}`);
  });
  done++;
}
console.log(`${lang}: ${done} pack files checked, ${errors} problems`);
process.exit(errors ? 1 : 0);
