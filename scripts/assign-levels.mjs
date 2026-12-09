// Writes data/levels.json: CEFR level for every word the plugin ships.
// Source: CEFR-J Wordlist Version 1.5, compiled by Yukio Tono, Tokyo University of Foreign Studies
// (via github.com/openlanguageprofiles/olp-en-cefrj; free for research and commercial use with citation).
// CEFR-J covers A1–B2; words it doesn't list are marked C1 (shown as "C1+").
// Usage: node scripts/assign-levels.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { programmingPack } from "../src/packs/programming.ts";
import { topPack } from "../src/packs/top.ts";
import { travelPack } from "../src/packs/travel.ts";

const ORDER = ["A1", "A2", "B1", "B2", "C1"];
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
// Oxford 3000/5000 levels win over CEFR-J where both list a word.
for (const line of readFileSync("data/source/oxford-3000-5000.txt", "utf8").split("\n")) {
  const [w, l] = line.split("\t");
  if (w && !w.startsWith("#") && ["A1", "A2", "B1", "B2", "C1"].includes(l?.trim())) cefr.set(w.trim(), l.trim());
}
// Topic-pack words missing from both lists, levelled by hand.
for (const line of readFileSync("data/source/levels-topics.txt", "utf8").split("\n")) {
  const m = /^(A1|A2|B1|B2):\s*(.+)$/.exec(line.trim());
  if (m) for (const w of m[2].split(",")) if (!cefr.has(w.trim())) cefr.set(w.trim(), m[1]);
}

// Every CEFR-J headword gets a level too, so words from the user's own tables have one.
const words = [
  ...cefr.keys(),
  ...readFileSync(existsSync("data/wordlist-7500.txt") ? "data/wordlist-7500.txt" : "data/wordlist-5000.txt", "utf8").split("\n").map((w) => w.trim()).filter(Boolean),
  ...[topPack, programmingPack, travelPack].flatMap((p) => p.words.map((w) => w.word.toLowerCase())),
  // Frequent-word and topic packs (phrasal verbs carry their own levels).
  ...readdirSync("data/packs")
    .filter((f) => /^(core|more|topic)-.*\.json$/.test(f))
    .flatMap((f) => JSON.parse(readFileSync(`data/packs/${f}`, "utf8")).words.map((w) => w.word.toLowerCase())),
];

// Words that don't make a phrase harder ("do the dishes" is as easy as "do" and "dish").
const SMALL = new Set(["a", "an", "the", "to", "of", "in", "on", "at", "by", "for", "with", "up", "down", "out", "off", "over", "one's", "someone", "something"]);
/** CEFR-J level of a word or of its singular / base form (dishes → dish, chores → chore). */
function lookup(w) {
  if (cefr.has(w)) return cefr.get(w);
  const bases = [w.replace(/ies$/, "y"), w.replace(/es$/, ""), w.replace(/s$/, "")];
  return bases.map((b) => b !== w && cefr.get(b)).find(Boolean);
}

const levels = {};
for (const w of words) {
  // Phrases ("edge case") take the hardest level of their words.
  const parts = w.split(/[\s-]+/).filter((p) => p && !SMALL.has(p));
  const known = parts.map(lookup);
  levels[w] = lookup(w) ?? (parts.length && known.every(Boolean) ? known.sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a))[0] : "C1");
}
writeFileSync("data/levels.json", JSON.stringify(levels, null, 0).replace(/,"/g, ',\n"') + "\n");

const stats = {};
for (const l of Object.values(levels)) stats[l] = (stats[l] ?? 0) + 1;
console.log(`levels for ${Object.keys(levels).length} words:`, stats);
