// Writes data/levels.json: CEFR level for every word the plugin ships.
// Source: CEFR-J Wordlist Version 1.5, compiled by Yukio Tono, Tokyo University of Foreign Studies
// (via github.com/openlanguageprofiles/olp-en-cefrj; free for research and commercial use with citation).
// CEFR-J covers A1–B2; words it doesn't list are marked C1 (shown as "C1+").
// Usage: node scripts/assign-levels.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { programmingPack } from "../src/packs/programming.ts";
import { topPack } from "../src/packs/top.ts";
import { travelPack } from "../src/packs/travel.ts";

const ORDER = ["A1", "A2", "B1", "B2"];
const cefr = new Map();
const rows = readFileSync("data/source/cefrj-vocabulary-profile-1.5.csv", "utf8").split("\n").slice(1);
for (const row of rows) {
  const [headword, , level] = row.split(",");
  if (!headword || !ORDER.includes(level)) continue;
  for (const variant of headword.split("/")) {
    const w = variant.trim().toLowerCase();
    const prev = cefr.get(w);
    if (!prev || ORDER.indexOf(level) < ORDER.indexOf(prev)) cefr.set(w, level);
  }
}

// Nationalities, languages and holidays are capitalized in English and missing from CEFR-J.
const OVERRIDES = {
  english: "A1", american: "A1", british: "A1", french: "A1", german: "A1", chinese: "A1", japanese: "A1", russian: "A1",
  spanish: "A1", italian: "A1", christmas: "A1", european: "A2", african: "A2", asian: "A2", oh: "A1", zero: "A1",
  fourth: "A1", nineteenth: "A2", twentieth: "A2", eighteenth: "A2", born: "A1", saying: "B1", according: "A2",
};
for (const [w, l] of Object.entries(OVERRIDES)) cefr.set(w, l);

// Every CEFR-J headword gets a level too, so words from the user's own tables have one.
const words = [
  ...cefr.keys(),
  ...readFileSync("data/wordlist-2500.txt", "utf8").split("\n").map((w) => w.trim()).filter(Boolean),
  ...[topPack, programmingPack, travelPack].flatMap((p) => p.words.map((w) => w.word.toLowerCase())),
];

const levels = {};
for (const w of words) {
  // Phrases ("edge case") take the hardest level of their words.
  const parts = w.split(/[\s-]+/);
  const known = parts.map((p) => cefr.get(p));
  levels[w] = cefr.get(w) ?? (known.every(Boolean) ? known.sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a))[0] : "C1");
}
writeFileSync("data/levels.json", JSON.stringify(levels, null, 0).replace(/,"/g, ',\n"') + "\n");

const stats = {};
for (const l of Object.values(levels)) stats[l] = (stats[l] ?? 0) + 1;
console.log(`levels for ${Object.keys(levels).length} words:`, stats);
