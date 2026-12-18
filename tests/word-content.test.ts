import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildWordContent, checkOverlay } from "../scripts/build-content.ts";
import { learnerPacks, learnerRows, readLearnerPacks } from "../src/i18n/content.ts";
import { I18n, russian } from "../src/i18n/index.ts";
import { lookupWord } from "../src/lookup.ts";
import { parseSenseLines, rowsToPack } from "../src/own.ts";
import { PACKS } from "../src/packs/index.ts";
import { buildChoice, entryExclude, entryLabel, entryPools, plainTranslation } from "../src/quiz.ts";
import { searchWords } from "../src/search.ts";
import { appendEntry, formatRow, parseStudyTable, TABLE_HEADER } from "../src/table.ts";
import { sampleVocabQuestions, vocabBands } from "../src/vocab-test.ts";
import { groupExamples } from "../src/word-examples.ts";

const source = fileURLToPath(new URL("../content-src/", import.meta.url));
const spanishSource = join(source, "es", "packs");
const spanish = new I18n("es");
const food = PACKS.find((pack) => pack.id === "topic-food")!;
const foodFile = join(spanishSource, "topic-food.json");
const foodOverlay = checkOverlay(foodFile, food, "es");

test("card groups keep positional examples, explicit links and unmatched examples in order", () => {
  const entry = PACKS.find(({ id }) => id === "core-8")!.words.find(({ word }) => word === "discretion")!;
  const [first, second] = entry.examples;
  const appended = { ...food.words[0].examples[0], sense: 0 };
  const invalid = { ...appended, sense: 2 };
  assert.deepEqual(groupExamples(2, [first, second, appended]), { bySense: [[first, appended], [second]], unlinked: [] });
  assert.deepEqual(groupExamples(2, [first, appended, invalid]), { bySense: [[appended], []], unlinked: [first, invalid] });
  assert.deepEqual(groupExamples(1, [first, second]), { bySense: [[first, second]], unlinked: [] });

  const tagged = { ...second, sense: 1 };
  const note = appendEntry("", { ...entry, examples: [first, tagged] })!;
  const [row] = parseStudyTable(note);
  assert.deepEqual(row.examples, [first, tagged]);
  assert.deepEqual(parseSenseLines(row.explanation), { senses: entry.senses, byLine: [0, 0, 1, 1] });
  const [own] = rowsToPack("Words.md", [row]).words;
  assert.deepEqual(groupExamples(own.senses.length, own.examples), { bySense: [[], [tagged]], unlinked: [first] });
});

test("appended examples keep the pack overlay and fall back to English at untranslated indexes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "english-trainer-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, "es", "packs");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "topic-food.json");
  writeFileSync(file, readFileSync(foodFile));
  const [first, second, third] = food.words;
  const appended = { ...third.examples[0], sense: 0 };
  const pack = { ...food, words: food.words.map((word, i) => i < 2 ? { ...word, examples: [...word.examples, appended] } : word) };
  const message = `missing example translations (translated/source): ${first.word} (2/3), ${second.word} (2/3)`;
  assert.throws(() => checkOverlay(file, pack, "es"), { message });

  const warnings: string[] = [];
  const output = join(root, "content");
  buildWordContent([pack], root, output, (warning) => warnings.push(warning));
  assert.ok(warnings.includes(`es/${pack.id}: ${message}; using English for missing examples`));
  const overlays = JSON.parse(readFileSync(join(output, "es", "words.json"), "utf8"));
  assert.deepEqual(overlays, { [pack.id]: foodOverlay });
  const [localized] = learnerPacks([pack], spanish, overlays);
  const [original] = learnerPacks([food], spanish, overlays);
  assert.equal(localized.title, original.title);
  assert.deepEqual(localized.words[0], { ...original.words[0], examples: [...original.words[0].examples, { ...appended, ru: "" }] });
  assert.deepEqual(localized.words[2], original.words[2]);
  assert.deepEqual(learnerPacks([pack], russian, overlays), [pack]);

  const moved = { ...pack, words: [{ ...first, examples: [appended, ...first.examples] }, ...pack.words.slice(1)] };
  assert.equal(learnerPacks([moved], spanish, overlays)[0].words[0].glossLanguage, "en");
});

test("the asset build strips English fields and omits stale, invalid and missing source packs", (t) => {
  const root = mkdtempSync(join(tmpdir(), "english-trainer-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = join(root, "source");
  const output = join(root, "content");
  const folder = join(input, "es", "packs");
  mkdirSync(folder, { recursive: true });
  const original = readFileSync(foodFile, "utf8");
  writeFileSync(join(folder, "topic-food.json"), original);
  const stale = { ...food, id: "stale" };
  const bad = { ...food, id: "invalid" };
  const missing = { ...food, id: "missing" };
  const reordered = JSON.parse(original);
  reordered.pack = stale.id;
  [reordered.words[0], reordered.words[1]] = [reordered.words[1], reordered.words[0]];
  writeFileSync(join(folder, "stale.json"), JSON.stringify(reordered));
  writeFileSync(join(folder, "invalid.json"), "{");

  const warnings: string[] = [];
  buildWordContent([food, stale, bad, missing], input, output, (message) => warnings.push(message));
  const raw = readFileSync(join(output, "es", "words.json"), "utf8");
  assert.equal(raw, JSON.stringify({ [food.id]: foodOverlay }));
  assert.ok(!raw.includes(JSON.stringify(food.words[0].senses[0].en)));
  assert.ok(warnings.some((warning) => warning.includes("es/stale") && warning.includes("word #0")));
  assert.ok(warnings.some((warning) => warning.includes("es/invalid") && warning.includes("JSON")));
  assert.ok(warnings.some((warning) => warning.includes("es: missing overlays for missing")));
  for (const lang of ["fr", "de", "pt"]) assert.equal(readFileSync(join(output, lang, "words.json"), "utf8"), "{}");
});

test("a bad pack falls back independently and the bundled Russian path never reads an asset", async () => {
  const packs = ["valid", "stale", "damaged", "wrong-lang", food.id].map((id) => ({ ...food, id }));
  const [valid, ...fallbacks] = await readLearnerPacks(packs, spanish, async (path) => {
    assert.equal(path, "content/es/words.json");
    return JSON.stringify({
      valid: foodOverlay,
      stale: { ...foodOverlay, fingerprint: "ffffffff" },
      damaged: { ...foodOverlay, words: [["bad data"], ...foodOverlay.words.slice(1)] },
      "wrong-lang": { ...foodOverlay, lang: "fr" },
    });
  });
  const [english] = learnerPacks([food], spanish);
  assert.equal(valid.title, foodOverlay.title);
  assert.equal(valid.description, foodOverlay.description);
  assert.equal(valid.words[0].glossLanguage, "es");
  assert.deepEqual(valid.words[0].translations, foodOverlay.words[0][0]);
  assert.equal(valid.words[0].senses[0].ru, foodOverlay.words[0][1][0]);
  assert.equal(valid.words[0].examples[0].ru, foodOverlay.words[0][2][0]);
  for (const pack of fallbacks) assert.deepEqual(pack.words, english.words);
  assert.deepEqual((await readLearnerPacks([food], spanish, async () => "{"))[0], english);
  assert.deepEqual((await readLearnerPacks([food], spanish, async () => { throw new Error("missing"); }))[0], english);
  assert.equal(await readLearnerPacks(packs, russian, async () => assert.fail("Russian must not read content")), packs);
  const hit = lookupWord(valid.words[0].word, [valid]);
  assert.equal(hit.kind, "dictionary");
  if (hit.kind === "dictionary") assert.equal(hit.entry, valid.words[0]);
});

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

test("samples from every available Spanish pack have four distinct Spanish choices", () => {
  const files = readdirSync(spanishSource).filter((file) => file.endsWith(".json"));
  const overlays = Object.fromEntries(files.map((file) => {
    const pack = PACKS.find(({ id }) => `${id}.json` === file);
    assert.ok(pack, file);
    return [pack.id, checkOverlay(join(spanishSource, file), pack, "es")];
  }));
  assert.ok(files.length > 0);
  const packs = learnerPacks(PACKS, spanish, overlays);
  for (const pack of packs.filter(({ id }) => Object.hasOwn(overlays, id))) {
    assert.ok(pack.words.every((entry) => entry.glossLanguage === "es"), pack.id);
    const others = packs.filter((p) => p !== pack).flatMap((p) => p.words);
    const labels = new Set([...pack.words, ...others].filter((entry) => entry.glossLanguage === "es").map(entryLabel));
    const beginnerLabels = new Set([...pack.words, ...others].filter((entry) => entry.glossLanguage === "es")
      .map((entry) => plainTranslation(entry.translations[0])));
    const beginner = pack.words.find((entry) => entry.level === "A1" || entry.level === "A2");
    const sample = Array.from({ length: 6 }, (_, i) => pack.words[Math.floor((pack.words.length - 1) * i / 5)]);
    if (beginner) sample.push(beginner);
    for (const [i, entry] of sample.entries()) {
      const { preferred, fallback } = entryPools(entry, pack.words, others);
      const label = entryLabel(entry);
      const choice = buildChoice(label, preferred, fallback, entryExclude(entry), 4, seeded(1234 + i), entry.glossLanguage);
      assert.equal(new Set(choice.options).size, 4, `${pack.id}/${entry.word}`);
      assert.equal(choice.options[choice.correctIndex], label);
      const expected = entry.level === "A1" || entry.level === "A2" ? beginnerLabels : labels;
      assert.ok(choice.options.every((option) => expected.has(option)));
    }
  }
  const questions = sampleVocabQuestions(vocabBands(packs, spanish), seeded(17));
  assert.ok(questions.length >= 40);
  for (const question of questions) {
    assert.equal(question.entry.glossLanguage, "es");
    assert.equal(new Set(question.options).size, 4);
  }
});

test("Latin-language distractors compare all equivalents, including those hidden from the label", () => {
  const actual = food.words[0];
  const entry = { ...actual, glossLanguage: "es" as const, level: "A1" as const, translations: ["one", "shared sense"] };
  const candidate = (word: string, ...translations: string[]) => ({ ...entry, word, translations });
  const words = [
    entry,
    candidate("a", "excluded", " SHARED   SENSE "),
    candidate("b", "accept", "alternative"),
    candidate("c", "accepted", "ALTERNATIVE"),
    candidate("d", "test"),
    candidate("e", "probe"),
  ];
  const { preferred, fallback } = entryPools(entry, words, []);
  const { options } = buildChoice(entryLabel(entry), preferred, fallback, entryExclude(entry), 4, seeded(23), "es");
  assert.ok(!options.includes("excluded"));
  assert.ok(options.includes("accept") !== options.includes("accepted"));
  assert.equal(new Set(options).size, 4);
  assert.equal(new Set(buildChoice("accept", ["accepted", "test", "probe"], [], [], 4, seeded(23), "es").options).size, 4);
});

test("Spanish search finds unaccented forms and ranks exact spelling before relaxed spelling", () => {
  const core = PACKS.find(({ id }) => id === "core-4")!;
  const overlay = checkOverlay(join(spanishSource, "core-4.json"), core, "es");
  const [pack] = learnerPacks([core], spanish, { [core.id]: overlay });
  assert.ok(searchWords([pack], "cafe", undefined, "es").some(({ entry }) => entry.translations.includes("café")));
  const make = (word: string, translation: string) => ({ ...pack.words[0], word, translations: [translation] });
  const sample = { ...pack, words: [
    make("coffee", "café"), make("diner", "cafe"), make("grey hair", "cana"), make("reed", "caña"),
  ] };
  assert.deepEqual(searchWords([sample], "cafe", 2, "es").map(({ entry }) => entry.word), ["diner", "coffee"]);
  assert.deepEqual(searchWords([sample], "cafe\u0301", 2, "es").map(({ entry }) => entry.word), ["coffee", "diner"]);
  assert.deepEqual(searchWords([sample], "caña", 2, "es").map(({ entry }) => entry.word), ["reed", "grey hair"]);
  assert.deepEqual(searchWords([sample], "cana", 2, "es").map(({ entry }) => entry.word), ["grey hair", "reed"]);
});

test("Spanish rows round trip and only the plugin table is localized", () => {
  const packs = learnerPacks([food], spanish, { [food.id]: foodOverlay });
  const note = TABLE_HEADER + "\n" + packs[0].words.map((entry, i) => formatRow(entry, i + 1)).join("\n");
  assert.match(note, /<!-- ew-lang:es -->/);
  const rows = parseStudyTable(note);
  const stored = rowsToPack("Words.md", rows, spanish);
  assert.deepEqual(stored.words.map(({ translations, senses, examples, glossLanguage }) => ({ translations, senses, examples, glossLanguage })),
    packs[0].words.map(({ translations, senses, examples, glossLanguage }) => ({ translations, senses, examples, glossLanguage })));

  const legacy = appendEntry("", food.words[0])!;
  const legacyRows = parseStudyTable(legacy);
  assert.deepEqual(learnerRows(legacyRows, packs, "es")[0], rows[0]);
  assert.deepEqual(learnerRows(rows.slice(0, 1), [food], "ru")[0], { ...legacyRows[0], glossLanguage: undefined });
  for (const language of ["ru", "es", "fr", "de", "pt"] as const) {
    const own = rowsToPack("My words.md", legacyRows, new I18n(language));
    assert.deepEqual(own.words[0].translations, food.words[0].translations);
    assert.deepEqual(own.words[0].senses, food.words[0].senses);
    assert.deepEqual(own.words[0].examples, food.words[0].examples);
  }
});

test("Saved dictionary rows gain the missing example per sense, edited rows stay as stored", () => {
  const core = PACKS.find(({ id }) => id === "core-1")!;
  const entry = core.words.find(({ senses, examples }) => senses.length === 3 && examples.some(({ sense }) => sense === 2))!;
  const saved = { ...entry, examples: entry.examples.slice(0, 2).map(({ en, ru }) => ({ en, ru })) };
  const [row] = parseStudyTable(appendEntry("", saved)!);
  const [completed] = learnerRows([row], [core], "ru");
  assert.deepEqual(completed, { ...row, examples: entry.examples });
  assert.ok(groupExamples(entry.senses.length, completed.examples).bySense.every((examples) => examples.length === 1));

  const ownExample = { ...row, examples: [{ en: "My own sentence.", ru: "" }, row.examples[1]] };
  const ownSense = { ...row, explanation: ["1) My own meaning.", "2) Another one."] };
  assert.equal(learnerRows([ownExample], [core], "ru")[0], ownExample);
  assert.equal(learnerRows([ownSense], [core], "ru")[0], ownSense);
});
