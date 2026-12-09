// Builds data/wordlist-2500.txt: the 2500 most frequent English lemmas.
// Sources: data/source/top_english_words_{lower_10000,mixed_20000}.txt (Google Books Ngrams via
// github.com/david47k/top-english-wordlists, CC BY 3.0), lemmas by wink-lemmatizer (MIT),
// validity check against WordNet lemmas from wink-lexicon (MIT) plus a closed list of function words.
// Usage: node scripts/build-wordlist.mjs [--report] [--target 5000|7500]
// --target 5000 writes data/wordlist-5000.txt; its first 2500 lines must equal data/wordlist-2500.txt.
// --target 7500 writes data/wordlist-7500.txt; its first 5000 lines must equal data/wordlist-5000.txt.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import lemmatizer from "wink-lemmatizer";

const require = createRequire(import.meta.url);
const wordnet = require("wink-lexicon/src/wn-words.js");

const tIdx = process.argv.indexOf("--target");
const TARGET = tIdx > 0 ? Number(process.argv[tIdx + 1]) : 2500;
const report = process.argv.includes("--report");
const read = (p) => readFileSync(p, "utf8").split("\n").map((w) => w.trim()).filter(Boolean);

const lower10k = read("data/source/top_english_words_lower_10000.txt");
const mixed = read("data/source/top_english_words_mixed_20000.txt");
// Past the 10 000 lower-case forms (about 5150 lemmas), continue with the lower-case words of the
// mixed-case 20 000 list in its order, so a target above 5000 keeps the first 5000 unchanged.
const inLower = new Set(lower10k);
const lower = [...lower10k, ...mixed.filter((w) => w === w.toLowerCase() && !inLower.has(w))];
// Pronouns, determiners, prepositions, conjunctions and other closed-class words WordNet doesn't list.
const FUNCTION = new Set(
  ("of and to in that for as it with on by this he or from at his which but you they their we all can her there if when she would will " +
  "who no its been were what him them some these than into only other my two any your may also such our those should could many most " +
  "about each much over both very me shall might must through before after between under while because where against without whether " +
  "within upon among along around above below since until though although yet either neither nor whom whose whatever whoever whichever " +
  "himself herself itself themselves myself yourself ourselves yourselves everyone everybody someone somebody anyone anybody nobody none " +
  "us her hers ours yours theirs mine one three four five six seven eight nine ten eleven twelve twenty thirty forty fifty hundred thousand million " +
  "billion first second third fourth fifth here then there now how why not so too also than just even ever never always often again already " +
  "every another several few less least more most own same per via towards toward beside besides beyond despite except inside outside throughout " +
  "unless till unto onto off out up down away back yes ok okay hello be am is are was were do does did go goes went have has had get say make " +
  "during something anything everything nothing else oh ought whenever wherever whereas versus goods media").split(" "),
);
const dict = new Set([...(Array.isArray(wordnet) ? wordnet : Object.keys(wordnet)), ...FUNCTION]);

// Proper names: the word appears capitalized in the mixed-case list but never in lower case.
const lowerInMixed = new Set(mixed.filter((w) => w === w.toLowerCase()));
const capitalized = new Set(mixed.filter((w) => w !== w.toLowerCase()).map((w) => w.toLowerCase()));

// Capitalized in English but worth learning.
const PROPER_OK = new Set(
  "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december english french german american british european chinese russian spanish italian japanese african asian christmas".split(" "),
);
// Not in the 1934 system dictionary but common modern words.
const MODERN = new Set("internet online website email software database computer okay video smartphone app download upload".split(" "));
const TWO_LETTER = new Set("am an as at be by do go he hi if in is it me my no of oh ok on or so to up us we".split(" "));
const SKIP = new Set([
  "the", "a", "an", "i", // articles; the pronoun "I" is trivial
  "ii", "iii", "iv", "vi", "vii", "viii", "ix", "xi", "xii", // roman numerals
  "von", "der", "des", "de", "la", "le", "du", "los", "que", "il", "et", "al", "qui", "nicht", "di", "da", "el", "en", "und", "per", "ibid", "etc", "vs", "cf", "ie", "eg",
  "thou", "thee", "thy", "thine", "hath", "doth", "ye", "shalt", "unto",
  "mr", "mrs", "ms", "dr", "st", "jr", "sr", "co", "inc", "ltd", "op",
  // fragments of abbreviations and foreign phrases ("fig.", "eds.", "en masse", "pas de"), names
  "fig", "non", "eds", "ed", "sub", "sec", "med", "min", "par", "don", "den", "masse", "pas", "mid", "jack", "fort", "doe", "negro", "china",
  "nigger", "faggot", "cunt", "chink", "fuck", "shit", "bitch", "whore", "dick", "cock", "nigga",
]);
// Beyond the first 2500: junk, broken lemmas and narrow scientific terms (see the file header).
for (const w of read("data/source/skip-learner.txt")) if (!w.startsWith("#")) SKIP.add(w);
// Lemmatizer results that would be wrong for a learner.
const KEEP_AS_IS = new Set(
  "according clothes clothing rent would could might should born means data news species series people perhaps however sometimes left ground media politics economics physics mathematics statistics goods clothes thanks united following further rather during morning evening ceiling feeling meaning building painting writing reading meeting training beginning hearing setting saying being thing nothing something anything everything king spring ring string evening across".split(" "),
);
const MAP = new Map(Object.entries({
  centre: "center", theatre: "theater", colour: "color", behaviour: "behavior", programme: "program", labour: "labor",
  favour: "favor", honour: "honor", defence: "defense", analyse: "analyze", organisation: "organization", realise: "realize",
  recognise: "recognize", neighbour: "neighbor", harbour: "harbor", humour: "humor", licence: "license", catalogue: "catalog",
  metre: "meter", fibre: "fiber", grey: "gray", towards: "toward", amongst: "among", whilst: "while", learnt: "learn",
  others: "other", does: "do", lives: "life",
}));

function lemma(word) {
  if (KEEP_AS_IS.has(word)) return word;
  if (MAP.has(word)) return MAP.get(word);
  // "pass", "discuss", "analysis" are already base forms; stripping their "s" gives "pas", "discus".
  if (word !== "is" && /(ss|us|is)$/.test(word)) return word;
  const valid = (w) => w !== word && (dict.has(w) || MODERN.has(w));
  // Verb forms first: "does" is "do", not "doe".
  for (const fn of [lemmatizer.verb, lemmatizer.noun, lemmatizer.adjective]) {
    const l = fn(word);
    if (valid(l)) return MAP.get(l) ?? l;
  }
  return word;
}

// Words of the "Ещё слова" (data/wordlist-more.txt) and topic packs.
const TAUGHT = new Set(read("data/wordlist-more.txt").filter((l) => !l.startsWith("#")).map((l) => l.split("\t")[1]));
for (const f of readdirSync("data/packs").filter((f) => f.startsWith("topic-"))) {
  for (const w of JSON.parse(readFileSync(`data/packs/${f}`, "utf8")).words) TAUGHT.add(w.word.toLowerCase());
}

const out = [];
const used = new Set();
const skipped = [];
const mapped = [];
let line = 0;
for (const word of lower) {
  line++;
  if (out.length >= TARGET) break;
  const why =
    !/^[a-z]+(-[a-z]+)?$/.test(word) ? "chars" :
    SKIP.has(word) ? "skip-list" :
    capitalized.has(word) && !lowerInMixed.has(word) && !PROPER_OK.has(word) ? "proper" : null;
  if (why) {
    skipped.push(`${word}(${why})`);
    continue;
  }
  const l = lemma(word);
  if (SKIP.has(l) || (l.length <= 2 && !TWO_LETTER.has(l)) || (!dict.has(l) && !MODERN.has(l) && !PROPER_OK.has(l))) {
    skipped.push(`${word}(not-a-word)`);
    continue;
  }
  if (l !== word) mapped.push(`${word}→${l}`);
  if (used.has(l)) continue;
  // Past Top 5000: words the "Ещё слова" and topic packs already teach go to no Top pack.
  if (out.length >= 5000 && TAUGHT.has(l)) {
    skipped.push(`${word}(in-pack)`);
    continue;
  }
  used.add(l);
  out.push(l);
}

if (out.length < TARGET) throw new Error(`only ${out.length} lemmas found`);
writeFileSync(`data/wordlist-${TARGET}.txt`, out.join("\n") + "\n");
console.log(`wrote ${out.length} lemmas from the first ${line} source lines; skipped ${skipped.length}, mapped ${mapped.length}`);
if (report) {
  console.log("\nSKIPPED:\n" + skipped.join(" "));
  console.log("\nMAPPED:\n" + mapped.join(" "));
}
