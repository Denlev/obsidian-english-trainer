// Checks the frequency packs (core-N, 500 words in the order of the word list) and the topic packs
// (topic-X, 100 words) in data/packs against the format the plugin needs.
// Usage: node scripts/validate-packs.mjs [--pack core-3] [--partial]
//   --pack     check one pack only
//   --partial  allow a pack that is not finished yet
import { existsSync, readFileSync, readdirSync } from "node:fs";

const PACK_SIZE = 500;
const TOPIC_SIZE = 100;
const POS = new Set(["noun", "verb", "adj", "adv", "phrase", "other"]);
const CYR = /[а-яё]/i;
const LAT = /[a-z]/i;
const NUMBERED = /^\s*\d+[).]/;

const args = process.argv.slice(2);
const only = args.includes("--pack") ? args[args.indexOf("--pack") + 1] : null;
const partial = args.includes("--partial");

// The longest word list; each starts with the words of the shorter ones (7500 ⊃ 5000 ⊃ 2500).
const LIST = ["data/wordlist-7500.txt", "data/wordlist-5000.txt", "data/wordlist-2500.txt"].find((p) => existsSync(p));
const LIST_SIZE = LIST ? Number(LIST.match(/(\d+)\.txt$/)[1]) : 0;
const wordlist = LIST ? readFileSync(LIST, "utf8").split("\n").map((w) => w.trim()).filter(Boolean) : null;

const errors = [];
const warnings = [];
const seen = new Map();

function formRegex(word) {
  const stem = word.length > 4 && /e$/.test(word) ? word.slice(0, -1) : word;
  return new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[a-z']{0,5}\\b`, "i");
}

const files = readdirSync("data/packs").filter((f) => /^(core-\d+|more-\d+|topic-[a-z]+)\.json$/.test(f)).sort();
// "Ещё слова" packs: Oxford 3000/5000 words missing from the Top, listed in data/wordlist-more.txt.
const moreList = new Map();
if (existsSync("data/wordlist-more.txt")) {
  for (const line of readFileSync("data/wordlist-more.txt", "utf8").split("\n")) {
    const [pid, w] = line.split("\t");
    if (!pid || pid.startsWith("#") || !w) continue;
    moreList.set(pid, [...(moreList.get(pid) ?? []), w.trim()]);
  }
}
// Words of the topic packs, to keep them unique across topics (a topic word may also be in a Top pack).
const topicSeen = new Map();
for (const f of ["src/packs/travel.ts", "src/packs/programming.ts", "src/packs/top.ts"]) {
  for (const m of readFileSync(f, "utf8").matchAll(/\bw\("([^"]+)"/g)) topicSeen.set(m[1].toLowerCase(), f.replace(/.*\/|\.ts$/g, ""));
}
for (const file of files) {
  const id = file.replace(/\.json$/, "");
  let pack;
  try {
    pack = JSON.parse(readFileSync(`data/packs/${file}`, "utf8"));
  } catch (e) {
    errors.push(`${file}: invalid JSON (${e.message})`);
    continue;
  }
  const words = Array.isArray(pack.words) ? pack.words : [];
  const topic = id.startsWith("topic-");
  const pool = topic ? topicSeen : seen;
  for (const w of words) {
    const k = String(w.word ?? "").toLowerCase();
    if (pool.has(k)) errors.push(`${id}/${k}: duplicate (also in ${pool.get(k)})`);
    pool.set(k, id);
  }
  if (only && id !== only) continue;

  if (pack.id !== id) errors.push(`${file}: id must be "${id}"`);
  for (const f of ["title", "emoji", "description"]) if (typeof pack[f] !== "string" || !pack[f]) errors.push(`${id}: missing ${f}`);
  if (!Array.isArray(pack.words)) errors.push(`${id}: words must be an array`);

  const n = Number(id.split("-")[1]);
  const more = id.startsWith("more-");
  const expected = more ? (moreList.get(id) ?? []) : wordlist && !topic ? wordlist.slice((n - 1) * PACK_SIZE, n * PACK_SIZE) : null;
  const size = topic ? TOPIC_SIZE : more ? expected.length : PACK_SIZE;
  if (!partial && words.length !== size) errors.push(`${id}: has ${words.length} words, expected ${size}`);

  words.forEach((w, i) => {
    const at = `${id}[${i}] ${w.word ?? "?"}`;
    const err = (m) => errors.push(`${at}: ${m}`);
    const allowed = new Set(["word", "ipa", "pos", "translations", "senses", "examples"]);
    for (const k of Object.keys(w)) if (!allowed.has(k)) err(`unknown field "${k}"`);
    if (typeof w.word !== "string" || !/^[a-z][a-z' -]*$/.test(w.word)) err("word must be lower-case English");
    if (expected && expected[i] !== undefined && w.word !== expected[i]) err(`order: expected "${expected[i]}" (${more ? "data/wordlist-more.txt" : `line ${(n - 1) * PACK_SIZE + i + 1} of wordlist`})`);
    if (typeof w.ipa !== "string" || !w.ipa || /[/\[\]]/.test(w.ipa)) err("ipa must be IPA without slashes or brackets");
    if (!POS.has(w.pos)) err(`pos must be one of ${[...POS].join(", ")}`);

    if (!Array.isArray(w.translations) || w.translations.length < 1 || w.translations.length > 4) err("translations: 1–4 items");
    for (const t of w.translations ?? []) {
      if (typeof t !== "string" || !CYR.test(t) || NUMBERED.test(t) || t.includes("|") || t.length > 40) err(`bad translation "${t}"`);
    }
    if (new Set((w.translations ?? []).map((t) => String(t).toLowerCase())).size !== (w.translations ?? []).length) err("duplicate translations");

    if (!Array.isArray(w.senses) || w.senses.length < 1 || w.senses.length > 3) err("senses: 1–3 items");
    for (const s of w.senses ?? []) {
      if (typeof s?.en !== "string" || !LAT.test(s.en) || CYR.test(s.en) || s.en.length > 160) err(`bad sense.en "${s?.en}"`);
      if (typeof s?.ru !== "string" || !CYR.test(s.ru) || s.ru.length > 200) err(`bad sense.ru "${s?.ru}"`);
      if (/[|]/.test(`${s?.en}${s?.ru}`)) err("sense contains |");
    }

    if (!Array.isArray(w.examples) || w.examples.length < 2) err("examples: at least 2");
    for (const [j, e] of (w.examples ?? []).entries()) {
      if ((j >= 2 || e?.sense !== undefined) && (!Number.isInteger(e?.sense) || e.sense < 0 || e.sense >= (w.senses?.length ?? 0))) {
        err(`example ${j + 1}: expected a zero-based sense index`);
      }
      if (typeof e?.en !== "string" || !LAT.test(e.en) || CYR.test(e.en) || e.en.length > 140) err(`bad example.en "${e?.en}"`);
      if (typeof e?.ru !== "string" || !CYR.test(e.ru) || e.ru.length > 180) err(`bad example.ru "${e?.ru}"`);
      if (/[|*<>]/.test(`${e?.en}${e?.ru}`)) err("example contains | * < or >");
      if (typeof e?.en === "string" && typeof w.word === "string" && !formRegex(w.word).test(e.en)) {
        warnings.push(`${at}: example does not contain the word: "${e.en}"`);
      }
    }
  });
  // Anti-filler checks: generated templates repeat the same text with only the word swapped.
  const norm = (text, word) => String(text ?? "").toLowerCase().split(String(word ?? "").toLowerCase()).join("X").replace(/[^a-zа-яё x]/gi, "").trim();
  const counts = new Map();
  const bump = (key, at) => counts.set(key, [...(counts.get(key) ?? []), at]);
  let missingForm = 0;
  words.forEach((w, i) => {
    const at = `${id}[${i}] ${w.word}`;
    const bare = String(w.ipa ?? "").replace(/[ˈˌ.]/g, "");
    // Letters that British IPA writes differently (c, o, y, double vowels...) mean the spelling was copied.
    if (bare === w.word && /[acjoqwxyu]|e$|ee|oo|ea|ou/.test(w.word)) errors.push(`${at}: ipa "${w.ipa}" is not a real transcription`);
    for (const s of w.senses ?? []) {
      bump(`sense.en:${norm(s?.en, w.word)}`, at);
      bump(`sense.ru:${norm(s?.ru, w.word)}`, at);
    }
    for (const e of w.examples ?? []) {
      bump(`example.en:${norm(e?.en, w.word)}`, at);
      bump(`example.ru:${norm(e?.ru, w.word)}`, at);
      if (/[a-z]{3,}/i.test(String(e?.ru ?? ""))) errors.push(`${at}: Latin text in Russian example "${e?.ru}"`);
      if (typeof e?.en === "string" && !formRegex(w.word).test(e.en)) missingForm++;
    }
    for (const t of w.translations ?? []) bump(`translation:${String(t).toLowerCase()}`, at);
    if (/значение слова|particular meaning|о слове/i.test(JSON.stringify(w))) errors.push(`${at}: placeholder text`);
  });
  for (const [key, list] of counts) {
    const limit = key.startsWith("translation:") ? 4 : 2;
    if (list.length > limit) errors.push(`${id}: the same ${key.split(":")[0]} is used ${list.length} times (${list.slice(0, 3).join(", ")}…) — write each entry individually`);
  }
  if (words.length >= 20 && missingForm > words.length * 0.15) errors.push(`${id}: ${missingForm} examples don't contain the word — examples must use the word`);
  console.log(`${id}: ${words.length} words`);
}

if (wordlist) {
  const uniq = new Set(wordlist);
  if (wordlist.length !== LIST_SIZE) errors.push(`${LIST}: ${wordlist.length} lines, expected ${LIST_SIZE}`);
  if (uniq.size !== wordlist.length) errors.push(`${LIST}: duplicate lines`);
}

if (warnings.length) {
  console.log(`\n${warnings.length} warning(s) (irregular forms are fine, otherwise fix):`);
  warnings.slice(0, 30).forEach((w) => console.log("  " + w));
}
if (errors.length) {
  console.log(`\n${errors.length} error(s):`);
  errors.slice(0, 60).forEach((e) => console.log("  " + e));
  process.exit(1);
}
console.log("\nOK");
