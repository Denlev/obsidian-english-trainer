// Builds courses/phrases/: the free «Фразы на каждый день» course from Tatoeba sentence pairs.
// Sources (CC BY 2.0 FR, https://tatoeba.org; download and unpack them OUTSIDE the repo):
//   https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2
//   https://downloads.tatoeba.org/exports/per_language/rus/rus_sentences.tsv.bz2
//   https://downloads.tatoeba.org/exports/per_language/eng/eng-rus_links.tsv.bz2
// Usage: node scripts/build-phrases.mjs <eng_sentences.tsv> <rus_sentences.tsv> <eng-rus_links.tsv> [--stats]
// The result is deterministic: the same files give the same course. Sentence ids that were looked
// at by hand and rejected live in scripts/phrases-exclude.txt (one English id per line).
// Level of a sentence = its hardest word in data/levels.json (words not listed there → the
// sentence is skipped). Units are grouped by an everyday topic (keywords below).
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { createRequire } from "node:module";
import lemmatizer from "wink-lemmatizer";

const require = createRequire(import.meta.url);
void require;

const [engFile, rusFile, linkFile] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const statsOnly = process.argv.includes("--stats");
if (!engFile || !rusFile || !linkFile) {
  console.error("usage: node scripts/build-phrases.mjs <eng_sentences.tsv> <rus_sentences.tsv> <eng-rus_links.tsv> [--stats]");
  process.exit(2);
}

const OUT = "courses/phrases";
const LEVELS = JSON.parse(readFileSync("data/levels.json", "utf8"));
const ORDER = ["A1", "A2", "B1", "B2", "C1"];
const EXCLUDE = new Set(
  existsSync("scripts/phrases-exclude.txt")
    ? readFileSync("scripts/phrases-exclude.txt", "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean)
    : [],
);

// ---- topics: unit title (English, Russian) and keyword lemmas ---------------------------------
const TOPICS = [
  { id: "food", title: "Food and drink", ru: "Еда и напитки", words: "eat drink food breakfast lunch dinner supper meal coffee tea milk water juice bread butter cheese egg meat fish chicken rice soup salad sandwich apple banana orange fruit vegetable potato tomato sugar salt cake chocolate cook kitchen restaurant menu hungry thirsty delicious taste bottle glass cup plate fork knife pizza ice cream candy cookie".split(" ") },
  { id: "family", title: "Family and friends", ru: "Семья и друзья", words: "family mother father mom dad mum parent brother sister son daughter child children baby wife husband grandmother grandfather uncle aunt cousin friend neighbor neighbour boy girl man woman people married wedding birthday kid boyfriend girlfriend".split(" ") },
  { id: "home", title: "Home and daily life", ru: "Дом и каждый день", words: "home house room door window kitchen bedroom bathroom bed sleep wake morning evening night sleep clean wash key garden table chair floor wall roof apartment live street shower bath towel lamp light television tv radio phone telephone".split(" ") },
  { id: "weather", title: "Weather and seasons", ru: "Погода и времена года", words: "weather rain rainy snow snowy sun sunny wind windy cloud cloudy cold hot warm cool hot summer winter spring autumn season storm fog degree temperature umbrella ice dry wet".split(" ") },
  { id: "travel", title: "Travel and transport", ru: "Поездки и транспорт", words: "travel trip train bus car taxi plane airport station ticket road street bridge ship boat bike bicycle drive ride walk fly flight hotel passport luggage suitcase map tourist journey abroad country city town village airport".split(" ") },
  { id: "shopping", title: "Shopping and money", ru: "Покупки и деньги", words: "buy sell shop store market money price pay cost cheap expensive dollar euro bank card cash wallet sale customer clothes dress shirt shoe coat hat jacket pants jeans size wear".split(" ") },
  { id: "work", title: "Work and school", ru: "Работа и школа", words: "work job office boss company business meeting school student teacher class lesson homework exam test study learn read write book pen pencil paper computer email university college library language English question answer".split(" ") },
  { id: "health", title: "Health and body", ru: "Здоровье и тело", words: "health doctor hospital medicine sick ill pain ache headache tooth teeth head hand arm leg foot eye ear nose mouth face hair body heart tired healthy cough cold fever rest nurse".split(" ") },
  { id: "free", title: "Hobbies and free time", ru: "Хобби и свободное время", words: "play game music song sing dance movie film cinema theatre theater sport football soccer tennis swim swimming paint picture photo camera guitar piano hobby holiday vacation party fun weekend".split(" ") },
  { id: "feelings", title: "Feelings and opinions", ru: "Чувства и мнения", words: "happy sad angry afraid scared worried nervous glad sorry proud lonely bored excited surprised feel love enjoy hope wish agree opinion afraid lonely tired excited".split(" ") },
  { id: "time", title: "Time and plans", ru: "Время и планы", words: "time day week month year today tomorrow yesterday tonight morning afternoon evening hour minute second clock late early soon always never often sometimes usually plan appointment appointment schedule birthday ready".split(" ") },
  { id: "nature", title: "Places and nature", ru: "Места и природа", words: "tree flower garden river lake sea beach mountain forest park field grass animal dog cat bird horse cow fish sky star moon sun world island farm countryside city town".split(" ") },
];

// ---- filters ----------------------------------------------------------------------------------
// Rude, violent, sexual, political or religious words: whole sentence is dropped.
const BLOCK = new Set(
  ("sex sexy fuck fucking shit damn hell kill killer murder die dead death dying suicide rape drug drunk gay lesbian stupid idiot fool crazy mad fat ugly naked nude bitch ass bastard gun weapon bomb war soldier army terror terrorist cancer jew nazi hitler god jesus church religion muslim islam christian allah pray sin devil satan divorce steal thief prison jail police blood hurt " +
    "president government minister tax election vote politics politician communist communism capitalist poor rich whore slut sexual kiss breast pregnant abortion alcohol beer wine vodka cigarette smoke cry funeral grave cemetery bury corpse victim accident crash fire burn jealous lie liar cheat cheating enemy fight attack angry hate hated shoot shot bullet knife suffer pain scream wound disease virus").split(" "),
);
const NAMES_EN = new Set("tom mary john bob bill mark jack rose grace anna alice ann sue sam jim joe mike ken tony dan dave david ben fred george harry kate kim lisa liz lucy max nick pat paul peter steve tim al amy eve ed emma emily leo lily nancy sally sara sarah james jane jenny jessica julia laura linda maria megan mia nina oliver olivia rick rob robert sophie susan tina vicky victor will wendy yumi boston london paris america american english british french german japan japanese russia russian china chinese canada australia".split(" "));
// "English" is a plain word here, but «English» sentences are about language classes and fine; the rest are names.
NAMES_EN.delete("english");
const NAMES_RU = /^(Том|Тома|Тому|Мэри|Мария|Джон|Боб|Билл|Марк|Джек|Анна|Алиса|Алекс|Иван|Саша|Ник|Лиза|Сью|Кен|Дэн|Майк|Сэм|Эмили|Лейла|Тони|Бет|Джим|Дэвид|Пётр|Маша|Лена|Оля|Эми|Ева|Эмма|Лили|Нэнси|Салли|Сара|Тина|Виктор|Джейн|Джуди|Кейт|Ким|Лиза|Лиз|Люси|Макс|Мэг|Нина|Пол|Питер|Стив|Тим|Фред|Джордж|Гарри|Джессика|Юми)(?![а-яё])/;

const EN_OK = /^[A-Z][A-Za-z' ,-]*[.?!]$/;
const RU_OK = /^[А-ЯЁ][а-яё' ,-]*[а-яё]?[.?!]$/i;

const lcache = new Map();
function levelOf(raw) {
  // The best level among the word and its lemmas (the file lists lemmas only).
  const w = raw.toLowerCase();
  if (lcache.has(w)) return lcache.get(w);
  const forms = new Set([w, lemmatizer.verb(w), lemmatizer.noun(w), lemmatizer.adjective(w)]);
  if (w.endsWith("ing") && w.length > 4) {
    forms.add(w.slice(0, -3));
    forms.add(w.slice(0, -3) + "e");
    if (/(.)\1$/.test(w.slice(0, -3))) forms.add(w.slice(0, -4));
  }
  let best = null;
  for (const f of forms) {
    const l = LEVELS[f];
    if (l && (best === null || ORDER.indexOf(l) < ORDER.indexOf(best))) best = l;
  }
  lcache.set(w, best);
  return best;
}

const CONTRACTION = [
  [/^(i|you|he|she|it|we|they|that|there|here|what|who|where|how|when)'(s|m|re|ve|ll|d)$/, (m) => m[1]],
  [/^let's$/, () => "let"],
  [/^can't$/, () => "can"],
  [/^won't$/, () => "will"],
  [/^(\w+)n't$/, (m) => m[1]],
  [/^(\w+)'s$/, (m) => m[1]],
];

/** Level of one English token, or null when unknown. Contractions are judged by their stem. */
function tokenLevel(tok) {
  const w = tok.toLowerCase();
  if (w === "i") return "A1";
  for (const [re, stem] of CONTRACTION) {
    const m = w.match(re);
    if (m) {
      const s = stem(m);
      // do/does/did/is/are… are A1 by themselves; could/would/should/must follow the file.
      return s === "do" || s === "does" || s === "did" || s === "ai" ? "A1" : levelOf(s);
    }
  }
  if (w.includes("-")) return maxLevel(w.split("-").map(levelOf));
  return levelOf(w);
}

function maxLevel(levels) {
  if (levels.some((l) => l === null)) return null;
  return levels.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a), "A1");
}

function words(en) {
  return en.replace(/[.?!,]/g, "").split(/\s+/).filter(Boolean);
}

/** Sentence info for a valid English sentence, or null. */
function analyse(id, text) {
  const en = text.replace(/[’‘]/g, "'").trim();
  if (!EN_OK.test(en) || EXCLUDE.has(id)) return null;
  const toks = words(en);
  if (toks.length < 3 || toks.length > 10) return null;
  const levels = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (i > 0 && /^[A-Z]/.test(t) && !/^I(?:'|$)/.test(t)) return null; // a name or a place
    if (NAMES_EN.has(t.toLowerCase())) return null;
    if (/'.*'/.test(t) || /^'|'$/.test(t)) return null;
    const lv = tokenLevel(t);
    if (lv === null) return null;
    for (const f of [t.toLowerCase(), lemmatizer.verb(t.toLowerCase()), lemmatizer.noun(t.toLowerCase())]) if (BLOCK.has(f)) return null;
    levels.push(lv);
  }
  return { id, en, toks, level: maxLevel(levels), levels };
}

function validRussian(ru) {
  const s = ru.trim();
  if (!RU_OK.test(s)) return false;
  const toks = s.replace(/[.?!,]/g, "").split(/\s+/).filter(Boolean);
  if (toks.length < 2 || toks.length > 14) return false;
  if (NAMES_RU.test(s)) return false;
  return toks.every((t, i) => i === 0 || t === "Я" || !/^[А-ЯЁ]/.test(t));
}

// ---- reading the files ------------------------------------------------------------------------
async function lines(file, onLine) {
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) onLine(line);
}

const sentences = new Map(); // eng id → analysis
await lines(engFile, (line) => {
  const [id, lang, text] = line.split("\t");
  if (lang !== "eng" || !text) return;
  const a = analyse(id, text);
  if (a) sentences.set(id, a);
});

const links = new Map(); // eng id → [rus ids]
await lines(linkFile, (line) => {
  const [a, b] = line.split("\t");
  if (sentences.has(a)) (links.get(a) ?? links.set(a, []).get(a)).push(b);
});
const wanted = new Set([...links.values()].flat());
const russian = new Map();
await lines(rusFile, (line) => {
  const [id, lang, text] = line.split("\t");
  if (lang === "rus" && wanted.has(id) && validRussian(text)) russian.set(id, text.trim().replace(/ - /g, " — "));
});

// ---- one pair per English sentence, no duplicates --------------------------------------------
const key = (s) => s.toLowerCase().replace(/[^a-z' ]/g, "").replace(/\s+/g, " ").trim();
const pool = [];
const seen = new Set();
for (const [id, a] of [...sentences].sort((x, y) => Number(x[0]) - Number(y[0]))) {
  const ruIds = (links.get(id) ?? []).filter((r) => russian.has(r));
  if (!ruIds.length) continue;
  const k = key(a.en);
  if (seen.has(k)) continue;
  seen.add(k);
  // The translation whose length is closest to the English one (a natural, not a wordy, version).
  const n = a.toks.length;
  ruIds.sort((p, q) => Math.abs(russian.get(p).split(/\s+/).length - n * 0.9) - Math.abs(russian.get(q).split(/\s+/).length - n * 0.9) || Number(p) - Number(q));
  pool.push({ ...a, ruId: ruIds[0], ru: russian.get(ruIds[0]), translations: ruIds.length });
}

const hash = (s) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
};

// topic hits per sentence
const topicOf = (a) => {
  const lemmas = new Set(a.toks.flatMap((t) => [t.toLowerCase(), lemmatizer.verb(t.toLowerCase()), lemmatizer.noun(t.toLowerCase())]));
  return TOPICS.map((t) => [...new Set(t.words.filter((w) => lemmas.has(w)))]);
};
for (const a of pool) {
  a.matched = topicOf(a);
  a.hits = a.matched.map((m) => m.length);
}

const byLevel = Object.fromEntries(["A1", "A2", "B1", "B2"].map((l) => [l, pool.filter((a) => a.level === l)]));
console.error(`pairs: ${pool.length}; ` + Object.entries(byLevel).map(([l, v]) => `${l} ${v.length}`).join(", "));

// How many sentences each topic could fill per level (best topic of a sentence, 1+ hits).
const best = (a) => {
  const m = Math.max(...a.hits);
  return m > 0 ? a.hits.indexOf(m) : -1;
};
for (const l of Object.keys(byLevel)) console.error(l, TOPICS.map((t, i) => `${t.id}:${byLevel[l].filter((a) => best(a) === i).length}`).join(" "));
if (statsOnly) process.exit(0);

// ---- choosing the units -----------------------------------------------------------------------
const PER_UNIT = 18;
const UNITS_PER_LEVEL = { A1: 4, A2: 4, B1: 4, B2: 3 };
// Topics for each level, in the order of the units; chosen by hand from the stats above.
const PLAN = {
  A1: ["food", "family", "home", "time"],
  A2: ["travel", "shopping", "weather", "feelings"],
  B1: ["work", "health", "free", "nature"],
  B2: ["feelings", "work", "health"],
};

// A unit should read like short phrases: aim at a length that grows with the level.
const TARGET_WORDS = { A1: 5, A2: 6, B1: 7, B2: 8 };
const wordSet = (a) => new Set(a.toks.map((t) => t.toLowerCase()));
const similar = (x, y) => {
  const a = wordSet(x);
  const b = wordSet(y);
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / (a.size + b.size - common) >= 0.5;
};

function pick(level, topicIdx, used) {
  const target = TARGET_WORDS[level];
  const cands = byLevel[level]
    .filter((a) => !used.has(a.id) && best(a) === topicIdx && !a.toks.some((t) => /^(and|but|because|although|though|whatever|whoever|unless|while)$/i.test(t) && a.toks.length > 8))
    .sort(
      (x, y) =>
        Math.abs(x.toks.length - target) - Math.abs(y.toks.length - target) ||
        y.hits[topicIdx] - x.hits[topicIdx] ||
        y.translations - x.translations ||
        hash(x.id) - hash(y.id),
    );
  const out = [];
  const starts = new Map();
  const hard = new Map();
  const keywords = new Map();
  for (const a of cands) {
    if (out.length >= PER_UNIT) break;
    const start = a.toks.slice(0, 2).join(" ").toLowerCase();
    const hardest = a.toks.find((t, i) => a.levels[i] === a.level)?.toLowerCase();
    if ((starts.get(start) ?? 0) >= 2 || (hard.get(hardest) ?? 0) >= 2) continue;
    if (a.matched[topicIdx].some((k) => (keywords.get(k) ?? 0) >= 2)) continue;
    if (out.some((b) => similar(a, b))) continue;
    starts.set(start, (starts.get(start) ?? 0) + 1);
    hard.set(hardest, (hard.get(hardest) ?? 0) + 1);
    for (const k of a.matched[topicIdx]) keywords.set(k, (keywords.get(k) ?? 0) + 1);
    out.push(a);
  }
  return out;
}

const used = new Set();
const units = [];
let number = 0;
for (const level of Object.keys(PLAN)) {
  for (const topicId of PLAN[level].slice(0, UNITS_PER_LEVEL[level])) {
    const ti = TOPICS.findIndex((t) => t.id === topicId);
    const chosen = pick(level, ti, used);
    if (chosen.length < 12) {
      console.error(`skip ${level}/${topicId}: only ${chosen.length} sentences`);
      continue;
    }
    chosen.forEach((a) => used.add(a.id));
    // Within a unit the shorter, simpler sentences come first.
    chosen.sort((x, y) => x.toks.length - y.toks.length || hash(x.id) - hash(y.id));
    units.push({ level, topic: TOPICS[ti], sentences: chosen, number: String(++number) });
  }
}

// ---- writing the course -----------------------------------------------------------------------
const ATTRIBUTION = "*Фразы: [Tatoeba](https://tatoeba.org), CC BY 2.0 FR.*";
const esc = (s) => s.replace(/\|/g, "\\|");

/** Words of the sentence in a fixed pseudo-random order, lower case except «I», no final punctuation. */
function shuffled(a) {
  const ws = a.toks.map((t, i) => (i === 0 && !/^I(?:'|$)/.test(t) ? t.toLowerCase() : t));
  const order = ws.map((w, i) => ({ w, k: hash(a.id + ":" + i) })).sort((x, y) => x.k - y.k).map((x) => x.w);
  // Never show the words already in the right order.
  return order.join(" ") === ws.join(" ") ? [...order.slice(1), order[0]] : order;
}

function gapItem(a) {
  // The hardest word of the sentence; on a tie the longest one.
  let idx = -1;
  a.toks.forEach((t, i) => {
    if (a.levels[i] !== a.level || t.includes("'")) return;
    if (idx < 0 || t.length > a.toks[idx].length) idx = i;
  });
  if (idx < 0) idx = a.toks.findIndex((t) => !t.includes("'") && t.length > 2);
  const word = a.toks[idx];
  // Replace that token (with its punctuation kept) in the original text.
  const re = new RegExp(`(^|[ ,])${word.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}(?=[ ,.?!]|$)`);
  return { type: "gap", text: a.en.replace(re, `$1___`), answers: [[word]], hint: a.ru };
}

function choiceItems(list, all, dir, seedKey) {
  // dir "en-ru": show English, options in Russian; "ru-en": the other way round.
  return list.map((a) => {
    const others = all.filter((b) => b.id !== a.id).sort((x, y) => hash(seedKey + a.id + x.id) - hash(seedKey + a.id + y.id)).slice(0, 2);
    const opts = [a, ...others].sort((x, y) => hash(seedKey + "o" + a.id + x.id) - hash(seedKey + "o" + a.id + y.id));
    return dir === "en-ru"
      ? { type: "choice", text: a.en, options: opts.map((o) => o.ru), answer: opts.indexOf(a) }
      : { type: "choice", text: a.ru, options: opts.map((o) => o.en), answer: opts.indexOf(a) };
  });
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/units`, { recursive: true });

const sections = [];
const sources = [];
for (const u of units) {
  const id = `${u.level.toLowerCase()}-${u.topic.id}`;
  const s = u.sentences;
  // Split the sentences between the exercises so that each one is met several times.
  const n = s.length;
  const take = (from, count) => Array.from({ length: count }, (_, i) => s[(from + i) % n]);
  const orderSet = take(0, 5);
  const gapSet = take(5, 5);
  const enRu = take(10, 5);
  const ruEn = take(2, 4);
  const dictSet = take(Math.max(0, n - 5), 5);
  const tableRows = s.map((a) => `| *${esc(a.en)}* | ${esc(a.ru)} |`).join("\n");
  const unit = {
    id,
    number: u.number,
    title: u.topic.title,
    ru: `${u.level}: ${s.length} коротких фраз по теме «${u.topic.ru.toLowerCase()}» с переводом, затем задания и диктант.`,
    rules: [
      {
        title: "Phrases",
        ru: "Прочитайте фразы вслух и закройте перевод: сможете сказать по-английски?",
        parts: [{ md: `| English | Русский |\n|---|---|\n${tableRows}\n\n${ATTRIBUTION}` }],
      },
    ],
    exercises: [
      {
        id: `${u.number}.1`,
        instruction: "Choose the Russian translation.",
        ru: "Выберите перевод на русский.",
        items: choiceItems(enRu, s, "en-ru", id + "1"),
      },
      {
        id: `${u.number}.2`,
        instruction: "Choose the English translation.",
        ru: "Выберите перевод на английский.",
        items: choiceItems(ruEn, s, "ru-en", id + "2"),
      },
      {
        id: `${u.number}.3`,
        instruction: "Put the words in order to make the sentence.",
        ru: "Составьте предложение из слов в рамке и напишите его.",
        items: orderSet.map((a) => ({ type: "write", prompt: `**${shuffled(a).join(" / ")}** — ${a.ru}`, answers: [a.en] })),
      },
      {
        id: `${u.number}.4`,
        instruction: "Write the missing word. The translation is in brackets.",
        ru: "Впишите пропущенное слово. В скобках — перевод всего предложения.",
        items: gapSet.map(gapItem),
      },
      {
        id: `${u.number}.5`,
        instruction: "Dictation: listen and write the sentence you hear.",
        ru: "Диктант: послушайте и запишите предложение. Заглавные буквы и точка в конце не важны.",
        items: dictSet.map((a) => ({ type: "write", prompt: "Listen and write.", listen: a.en, answers: [a.en] })),
      },
    ],
  };
  writeFileSync(`${OUT}/units/${id}.json`, JSON.stringify(unit, null, 2) + "\n");
  let sec = sections.find((x) => x.title === u.level);
  if (!sec) sections.push((sec = { title: u.level, ru: { A1: "Совсем просто", A2: "Простые фразы", B1: "Средний уровень", B2: "Выше среднего" }[u.level], units: [] }));
  sec.units.push({ id, number: u.number, title: u.topic.title, ru: u.topic.ru, ready: true });
  sources.push({ id, unit });
  sources[sources.length - 1].sentences = s;
  sources[sources.length - 1].level = u.level;
  sources[sources.length - 1].topic = u.topic;
}

writeFileSync(
  `${OUT}/course.json`,
  JSON.stringify(
    {
      id: "phrases",
      title: "Фразы на каждый день",
      subtitle: "Phrases for every day",
      description: "Короткие живые фразы с переводом по темам: читайте, составляйте предложения, вставляйте слова и пишите под диктовку. Уровни A1–B2.",
      level: "A1–B2",
      sections,
    },
    null,
    2,
  ) + "\n",
);

const total = sources.reduce((n, s) => n + s.sentences.length, 0);
let md = `# Фразы на каждый день — sources

All sentences are from [Tatoeba](https://tatoeba.org) (English sentences and their Russian translations), licence CC BY 2.0 FR
(https://creativecommons.org/licenses/by/2.0/fr/). The authors are the Tatoeba contributors; each sentence has its own page:
\`https://tatoeba.org/en/sentences/show/<id>\`.

Taken from the weekly exports eng_sentences, rus_sentences and eng-rus_links (downloaded ${new Date().toISOString().slice(0, 10)}).
Selection by \`scripts/build-phrases.mjs\`: English sentences of 3–10 words that have a Russian translation, with no names, digits,
quotes or rude words; the level of a sentence is its hardest word in data/levels.json; units are grouped by topic. Nothing
was changed in the sentences except a curly apostrophe replaced by a straight one. Exercises are made from the same sentences.

Total: ${total} sentence pairs in ${sources.length} units.

`;
for (const s of sources) {
  md += `## ${s.unit.number}. ${s.topic.title} (${s.level}) — ${s.unit.id}\n\n| English id | Russian id | English |\n|---|---|---|\n`;
  md += s.sentences.map((a) => `| ${a.id} | ${a.ruId} | ${a.en.replace(/\|/g, "\\|")} |`).join("\n") + "\n\n";
}
writeFileSync(`${OUT}/SOURCES.md`, md);
console.error(`wrote ${sources.length} units, ${total} sentences to ${OUT}`);
