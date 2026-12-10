import test from "node:test";
import assert from "node:assert/strict";
import { mergeData } from "../src/data.ts";
import { PACKS } from "../src/packs/index.ts";
import { normalizeWord } from "../src/table.ts";
import { estimateVocab, vocabTestCeiling, sampleVocabQuestions, vocabBands, type VocabAnswer, type VocabBand } from "../src/vocab-test.ts";

const bands = vocabBands(PACKS);

function answersFor(band: VocabBand, ...outcomes: VocabAnswer["outcome"][]): VocabAnswer[] {
  return outcomes.map((outcome) => ({ band, outcome }));
}

test("weights guess-corrected shares by band size and rounds to 50", () => {
  const [first, second] = bands;
  const extra = bands.at(-1)!;
  const result = estimateVocab([first, second, extra], [
    ...answersFor(first, "right", "right", "wrong", "unknown"),
    ...answersFor(second, "wrong", "wrong", "wrong", "wrong"),
    ...answersFor(extra, "right", "wrong", "unknown", "unknown"),
  ]);
  // Shares 5/12 and 1/6 times the real band sizes, rounded to 50.
  assert.equal(result.estimate, Math.round((first.words.length * 5 / 12 + extra.words.length / 6) / 50) * 50);
  assert.ok(Math.abs(result.bands[0].share - 5 / 12) < 1e-10);
  assert.equal(result.bands[1].share, 0);
  assert.ok(Math.abs(result.bands[2].share - 1 / 6) < 1e-10);
  assert.equal(result.unknown, 3);
});

test("all correct reaches the test ceiling (Top 7500 plus «Ещё слова»)", () => {
  const result = estimateVocab(bands, bands.flatMap((band) => answersFor(band, "right", "right", "right", "right")));
  assert.equal(result.estimate, vocabTestCeiling(bands));
  assert.ok(result.estimate > 9000);
  assert.ok(result.bands.every((band) => band.share === 1));
  assert.equal(result.unknown, 0);
});

test("all unknown estimates zero words", () => {
  const result = estimateVocab(bands, bands.flatMap((band) => answersFor(band, "unknown", "unknown", "unknown", "unknown")));
  assert.equal(result.estimate, 0);
  assert.ok(result.bands.every((band) => band.share === 0));
  assert.equal(result.unknown, bands.length * 4);
});

test("samples three distinct words per frequency band with four options each", () => {
  let seed = 42;
  const questions = sampleVocabQuestions(bands, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
  assert.equal(bands.length, 16);
  assert.equal(bands.at(-1)?.label, "Ещё слова");
  assert.equal(questions.length, 48);
  assert.equal(new Set(questions.map(({ entry }) => normalizeWord(entry.word))).size, questions.length);
  for (const band of bands) assert.equal(questions.filter((q) => q.band === band).length, 3, band.label);
  for (const question of questions) assert.equal(new Set(question.options).size, 4, question.entry.word);
});

test("vocabulary history defaults to empty and keeps the last twenty results", () => {
  assert.deepEqual(mergeData({ version: 1 }).vocabTests, []);
  const vocabTests = Array.from({ length: 21 }, (_, i) => ({ at: "2026-12-09T00:00:00.000Z", estimate: i * 50 }));
  assert.deepEqual(mergeData({ vocabTests }).vocabTests, vocabTests.slice(1));
});
