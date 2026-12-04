// Turns data/phrasal/phrasal-N.txt (one phrasal verb per line, fields separated by " | ")
// into dictionary packs data/packs/phrasal-N.json.
//   word | ipa | level | translations (;) | senses "en = ru" (;) | examples "en = ru" (;)
import { readFileSync, writeFileSync } from "node:fs";

const META = {
  "phrasal-1": { title: "Фразовые глаголы 1–50", emoji: "🧩", description: "Самые частые: go on, find out, give up, pick up…", free: true },
  "phrasal-2": { title: "Фразовые глаголы 51–100", emoji: "🧩", description: "Частые в разговоре: put off, turn down, look forward to…", free: false },
  "phrasal-3": { title: "Фразовые глаголы 101–150", emoji: "🧩", description: "Для уверенной речи: come up with, put up with, rule out…", free: false },
};
const LEVELS = new Set(["A1", "A2", "B1", "B2", "C1"]);

const pairs = (field, where) =>
  field.split(/;\s+(?=[A-Z])/).map((p) => {
    const i = p.indexOf(" = ");
    if (i < 0) throw new Error(`${where}: "${p}" has no " = "`);
    return { en: p.slice(0, i).trim(), ru: p.slice(i + 3).trim() };
  });

for (const [id, meta] of Object.entries(META)) {
  const lines = readFileSync(`data/phrasal/${id}.txt`, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  const words = lines.map((line, n) => {
    const f = line.split(" | ");
    const where = `${id}.txt:${n + 2} ${f[0]}`;
    if (f.length !== 6) throw new Error(`${where}: expected 6 fields, got ${f.length}`);
    const [word, ipa, level, tr, senses, examples] = f.map((s) => s.trim());
    if (!LEVELS.has(level)) throw new Error(`${where}: bad level ${level}`);
    return {
      word,
      ipa,
      pos: "verb",
      level,
      translations: tr.split(/;\s*/).map((s) => s.trim()).filter(Boolean),
      senses: pairs(senses, where),
      examples: pairs(examples, where),
    };
  });
  writeFileSync(`data/packs/${id}.json`, JSON.stringify({ id, ...meta, words }, null, 1) + "\n");
  console.log(`${id}: ${words.length} phrasal verbs`);
}
