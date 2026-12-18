// Checks grammar content and merges it into data/grammar.json for the plugin.
//
//   node scripts/validate-grammar.mjs                 all topics of data/grammar/topics.json must have content
//   node scripts/validate-grammar.mjs --partial       only topics that already have a file
//   node scripts/validate-grammar.mjs --topic <id>    one topic
//   node scripts/validate-grammar.mjs --write         also write data/grammar.json (valid topics only)
//   node scripts/validate-grammar.mjs --syllabus      only the topic list
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const partial = flag("--partial");
const write = flag("--write");
const quiet = flag("--quiet");
const onlyTopic = opt("--topic");

const LEVELS = ["A1", "A2", "B1", "B2", "C1"];
const CATEGORIES = ["tenses", "verbs", "modals", "conditionals", "passive", "reported", "questions", "nouns", "pronouns", "adjectives", "prepositions", "clauses", "other"];
const GAP = "___";
const CYR = /[А-Яа-яЁё]/;
const LATIN_WORD = /[A-Za-z]{3,}/;
const PLACEHOLDER = /\b(TODO|TBD|lorem|placeholder|example sentence|sentence \d+)\b|пример предложения|объяснение правила|\.\.\.\s*$/i;

const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

const sourceIds = new Set(
  readFileSync(join(root, "data/source/cefrj-grammar-profile-20180315.csv"), "utf8")
    .split("\n")
    .slice(1)
    .map((l) => l.split(",")[0].trim())
    .filter(Boolean),
);

const syllabusPath = join(root, "data/grammar/topics.json");
if (!existsSync(syllabusPath)) {
  console.error("data/grammar/topics.json not found");
  process.exit(1);
}
const syllabus = JSON.parse(readFileSync(syllabusPath, "utf8"));
if (!Array.isArray(syllabus)) err("topics.json", "must be an array");

const ids = new Set();
const titles = new Set();
for (const [i, t] of syllabus.entries()) {
  const w = `topics.json[${i}] ${t?.id ?? ""}`;
  if (!t || typeof t !== "object") {
    err(w, "not an object");
    continue;
  }
  if (typeof t.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t.id)) err(w, "id must be kebab-case");
  if (ids.has(t.id)) err(w, "duplicate id");
  ids.add(t.id);
  for (const k of ["title", "titleEn", "summary"]) if (typeof t[k] !== "string" || !t[k].trim()) err(w, `${k} is empty`);
  if (typeof t.title === "string" && !CYR.test(t.title) && !LATIN_WORD.test(t.title)) err(w, "title looks empty");
  if (typeof t.summary === "string" && !CYR.test(t.summary)) err(w, "summary must be in Russian");
  if (typeof t.summary === "string" && t.summary.length > 140) warn(w, "summary longer than 140 characters");
  if (titles.has(t.title)) err(w, "duplicate title");
  titles.add(t.title);
  if (!LEVELS.includes(t.level)) err(w, `level must be one of ${LEVELS.join(", ")}`);
  if (!CATEGORIES.includes(t.category)) err(w, `category must be one of ${CATEGORIES.join(", ")}`);
  if (!Array.isArray(t.sources)) err(w, "sources must be an array of CEFR-J item IDs");
  else for (const s of t.sources) if (!sourceIds.has(String(s))) err(w, `unknown CEFR-J item ID ${s}`);
  const extra = Object.keys(t).filter((k) => !["id", "title", "titleEn", "level", "category", "summary", "sources"].includes(k));
  if (extra.length) err(w, `unexpected fields ${extra.join(", ")}`);
}
// Topics go from easy to hard: levels must not decrease along the list.
for (let i = 1; i < syllabus.length; i++) {
  if (LEVELS.indexOf(syllabus[i].level) < LEVELS.indexOf(syllabus[i - 1].level)) {
    err(`topics.json[${i}] ${syllabus[i].id}`, "topics must be sorted by level (A1 first)");
    break;
  }
}

function checkText(w, value, name, { ru = false, en = false, max = 400 } = {}) {
  if (typeof value !== "string" || !value.trim()) return err(w, `${name} is empty`);
  if (value.length > max) err(w, `${name} longer than ${max} characters`);
  if (ru && !CYR.test(value)) err(w, `${name} must be in Russian`);
  if (en && CYR.test(value)) err(w, `${name} must be English only`);
  if (PLACEHOLDER.test(value)) err(w, `${name} looks like a placeholder`);
  if (/[<>|]/.test(value) && name !== "article") err(w, `${name} contains < > or |`);
}

const words = (s) => s.replace(/[.!?]+$/, "").trim().split(/\s+/);
const bare = (t) =>
  t
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/^[("'«]+|[)"'».,!?;:]+$/g, "");

function checkExercise(w, ex, seen) {
  if (!ex || typeof ex !== "object") return err(w, "not an object");
  checkText(w, ex.explain, "explain", { ru: true, max: 300 });
  if (ex.ru !== undefined) checkText(w, ex.ru, "ru", { ru: true, max: 200 });
  const key = JSON.stringify([ex.type, ex.q ?? ex.answer]).toLowerCase();
  if (seen.has(key)) err(w, "duplicate exercise");
  seen.add(key);
  switch (ex.type) {
    case "choice": {
      checkText(w, ex.q, "q", { en: true, max: 200 });
      if (typeof ex.q === "string" && ex.q.split(GAP).length !== 2) err(w, `q must contain exactly one ${GAP}`);
      if (!Array.isArray(ex.options) || ex.options.length < 3 || ex.options.length > 4) err(w, "options: 3 or 4 items");
      else {
        if (new Set(ex.options.map((o) => o.trim().toLowerCase())).size !== ex.options.length) err(w, "options repeat");
        for (const o of ex.options) if (typeof o !== "string" || !o.trim() || CYR.test(o)) err(w, `bad option "${o}"`);
        if (!Number.isInteger(ex.answer) || ex.answer < 0 || ex.answer >= ex.options.length) err(w, "answer must be an option index");
      }
      break;
    }
    case "input": {
      checkText(w, ex.q, "q", { en: true, max: 200 });
      if (typeof ex.q === "string" && ex.q.split(GAP).length !== 2) err(w, `q must contain exactly one ${GAP}`);
      if (typeof ex.q === "string" && /\(.*\)/.test(ex.q)) err(w, "put the hint into the hint field, not in brackets in q");
      if (ex.hint !== undefined) checkText(w, ex.hint, "hint", { max: 60 });
      if (!Array.isArray(ex.answers) || ex.answers.length < 1 || ex.answers.length > 6) err(w, "answers: 1–6 items");
      else for (const a of ex.answers) if (typeof a !== "string" || !a.trim() || CYR.test(a) || a.includes(GAP)) err(w, `bad answer "${a}"`);
      if (!ex.ru) err(w, "input needs ru (translation of the whole sentence)");
      break;
    }
    case "order": {
      checkText(w, ex.answer, "answer", { en: true, max: 160 });
      if (!Array.isArray(ex.words) || ex.words.length < 3 || ex.words.length > 10) err(w, "words: 3–10 items");
      else if (typeof ex.answer === "string") {
        if (ex.words.some((t) => typeof t !== "string" || /\s/.test(t.trim()) || !t.trim())) err(w, "each item of words must be one word");
        if (/[()\[\]—–;:"]/.test(ex.answer)) err(w, "order answers: no brackets, dashes, colons or quotes (commas are fine)");
        if (ex.words.some((t) => /[,()—–;:"]/.test(t))) err(w, "order words must not carry punctuation (commas live only in answer)");
        const a = words(ex.answer.replace(/,/g, " ")).map((t) => t.toLowerCase()).sort().join(" ");
        const b = ex.words.map((t) => t.replace(/[.!?]+$/, "").toLowerCase()).sort().join(" ");
        if (a !== b) err(w, `words do not match answer ("${ex.words.join(" ")}" vs "${ex.answer}")`);
      }
      if (!ex.ru) err(w, "order needs ru (translation of the sentence)");
      break;
    }
    case "fix": {
      checkText(w, ex.q, "q", { en: true, max: 200 });
      checkText(w, ex.correct, "correct", { en: true, max: 200 });
      if (typeof ex.wrong !== "string" || !ex.wrong.trim() || /\s/.test(ex.wrong.trim())) err(w, "wrong must be one word of q");
      else if (typeof ex.q === "string") {
        const n = ex.q.split(/\s+/).filter((t) => bare(t) === bare(ex.wrong)).length;
        if (n !== 1) err(w, `wrong "${ex.wrong}" must occur exactly once in q (found ${n})`);
      }
      if (typeof ex.q === "string" && typeof ex.correct === "string" && ex.q.trim().toLowerCase() === ex.correct.trim().toLowerCase()) err(w, "correct equals q");
      break;
    }
    default:
      err(w, `unknown type ${ex.type}`);
  }
}

const MIN = { choice: 6, input: 4, order: 3, fix: 3 };
const merged = [];
const explainCount = new Map();

for (const meta of syllabus) {
  if (onlyTopic && meta.id !== onlyTopic) continue;
  const path = join(root, "data/grammar/topics", `${meta.id}.json`);
  if (!existsSync(path)) {
    if (!partial && !flag("--syllabus") && !onlyTopic) err(meta.id, "content file missing");
    if (onlyTopic) err(meta.id, "content file missing");
    continue;
  }
  if (flag("--syllabus")) continue;
  const before = errors.length;
  let t;
  try {
    t = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    err(meta.id, `invalid JSON: ${e.message}`);
    continue;
  }
  const w = meta.id;
  if (t.id !== meta.id) err(w, "id differs from file name");
  const extra = Object.keys(t).filter((k) => !["id", "article", "keyPoints", "pictures", "exercises"].includes(k));
  if (extra.length) err(w, `unexpected fields ${extra.join(", ")}`);

  // Article
  checkText(w, t.article, "article", { ru: true, max: 9000 });
  if (typeof t.article === "string") {
    if (t.article.length < 1200) err(w, `article too short (${t.article.length} characters, need 1200+)`);
    if (/^#{1,2}\s/m.test(t.article)) err(w, "article: use ### headings only (no # or ##)");
    const heads = t.article.match(/^###\s.+$/gm) ?? [];
    if (heads.length < 3) err(w, "article needs at least 3 ### sections");
    if (!/^###\s+Частые ошибки/m.test(t.article)) err(w, 'article needs a "### Частые ошибки" section');
    if (!/\*\*[^*]+\*\*/.test(t.article)) warn(w, "article has no bold text");
    if ((t.article.match(/^\s*[-*]\s+.*[A-Za-z]{3,}.*[—–-].*[А-Яа-яЁё]/gm) ?? []).length < 3 && !/^\|/m.test(t.article))
      warn(w, "article: few English examples with translations");
    if (/<(script|iframe|img|style)/i.test(t.article)) err(w, "article must not contain HTML");
  }
  if (!Array.isArray(t.keyPoints) || t.keyPoints.length < 3 || t.keyPoints.length > 5) err(w, "keyPoints: 3–5 items");
  else for (const [i, k] of t.keyPoints.entries()) checkText(`${w} keyPoints[${i}]`, k, "keyPoint", { ru: true, max: 160 });

  // Pictures
  if (t.pictures !== undefined) {
    const known = new Set(Array.isArray(t.pictures) ? t.pictures.map((p) => p?.word) : []);
    if (!known.size || known.size !== t.pictures.length) err(w, "pictures: a list with one entry per word");
    else for (const p of t.pictures) {
      const at = `${w} pictures "${p.word}"`;
      checkText(at, p.word, "word", { en: true, max: 30 });
      checkText(at, p.text, "text", { ru: true, max: 60 });
      if (p.q !== undefined) {
        checkText(at, p.q, "q", { en: true, max: 80 });
        if (typeof p.q === "string" && p.q.split(GAP).length !== 2) err(at, `q must contain exactly one ${GAP}`);
        checkText(at, p.explain, "explain", { ru: true, max: 200 });
      }
      if (p.form !== undefined) {
        for (const k of ["form", "draw"]) checkText(at, p[k], k, { en: true, max: 40 });
        for (const [k, right] of [["wrong", p.form], ["vs", p.draw]]) {
          const list = Array.isArray(p[k]) ? p[k] : [];
          if (list.length !== 3 || new Set([right, ...list]).size !== 4) err(at, `${k}: 3 items that differ from each other and from "${right}"`);
        }
      }
      for (const other of p.also ?? []) if (!known.has(other) || other === p.word) err(at, `also: unknown word "${other}"`);
    }
  }

  // Exercises
  if (!Array.isArray(t.exercises)) err(w, "exercises must be an array");
  else {
    if (t.exercises.length < 16 || t.exercises.length > 26) err(w, `exercises: 16–26 items (has ${t.exercises.length})`);
    const count = {};
    const seen = new Set();
    for (const [i, ex] of t.exercises.entries()) {
      count[ex?.type] = (count[ex?.type] ?? 0) + 1;
      checkExercise(`${w} exercises[${i}] ${ex?.type ?? ""}`, ex, seen);
      if (typeof ex?.explain === "string") explainCount.set(ex.explain, (explainCount.get(ex.explain) ?? 0) + 1);
    }
    for (const [type, min] of Object.entries(MIN)) if ((count[type] ?? 0) < min) err(w, `needs at least ${min} ${type} exercises (has ${count[type] ?? 0})`);
  }
  if (errors.length === before) merged.push({ ...meta, article: t.article, keyPoints: t.keyPoints, ...(t.pictures ? { pictures: t.pictures } : {}), exercises: t.exercises });
}

for (const [text, n] of explainCount) if (n > 2) err("explain", `the same explanation is used ${n} times: "${text.slice(0, 60)}"`);

if (write) {
  writeFileSync(join(root, "data/grammar.json"), JSON.stringify(merged));
  if (!quiet) console.log(`wrote data/grammar.json: ${merged.length} topics`);
}

const done = syllabus.filter((t) => existsSync(join(root, "data/grammar/topics", `${t.id}.json`))).length;
if (!quiet || errors.length) {
  for (const m of warnings) console.log(`warning ${m}`);
  for (const m of errors) console.log(`ERROR ${m}`);
  const byLevel = Object.fromEntries(LEVELS.map((l) => [l, syllabus.filter((t) => t.level === l).length]));
  console.log(`topics: ${syllabus.length} (${LEVELS.map((l) => `${l} ${byLevel[l]}`).join(", ")}), with content: ${done}`);
  console.log(errors.length ? `${errors.length} errors` : "OK");
}
process.exit(errors.length && !(write && quiet) ? 1 : 0);
