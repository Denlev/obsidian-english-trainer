import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../data/phrasal/synonyms.json" with { type: "json" };
import { parseSenseLines } from "../src/own.ts";
import { PHRASAL_PACKS } from "../src/packs/index.ts";
import { isSynonym, synonymsOf } from "../src/synonyms.ts";
import { letterHint } from "../src/quiz.ts";
import { appendEntry, parseStudyTable, TABLE_HEADER } from "../src/table.ts";

const synonyms = data as Record<string, string[]>;
const entries = PHRASAL_PACKS.flatMap(({ words }) => words);

test("synonyms follow the senses of real phrasal verbs and are not phrasal verbs themselves", () => {
  const verbs = new Map(entries.map((entry) => [entry.word, entry]));
  for (const [word, bySense] of Object.entries(synonyms)) {
    assert.equal(verbs.get(word)?.senses.length, bySense.length, word);
    assert.ok(bySense.some(Boolean), word);
    for (const text of bySense) {
      assert.match(text, /^$|^[a-z ]+\*?(, [a-z ]+\*?)?$/, word);
      for (const synonym of text.replaceAll("*", "").split(", ")) assert.ok(!verbs.has(synonym), `${word}: ${synonym}`);
    }
  }
});

test("a word-table row finds the synonym of each sense", () => {
  for (const entry of entries) {
    const [row] = parseStudyTable(appendEntry(`${TABLE_HEADER}\n`, entry)!);
    const { senses } = parseSenseLines(row.explanation);
    assert.deepEqual(
      senses.map(({ en }) => synonymsOf(row.word, en).map(({ text, formal }) => text + (formal ? "*" : "")).join(", ")),
      synonyms[entry.word] ?? entry.senses.map(() => ""),
      entry.word,
    );
  }
});

test("a typed synonym is recognised, other words are not", () => {
  assert.ok(isSynonym("continue", "carry on"));
  assert.ok(isSynonym(" To Postpone ", "put off"));
  assert.ok(isSynonym("summarize", "sum up"));
  assert.ok(!isSynonym("arrive", "carry on"));
  assert.ok(!isSynonym("", "carry on"));
  assert.ok(!isSynonym("continue", "house"));
  assert.equal(letterHint("carry on"), "c____ o_");
  assert.equal(letterHint("café"), "c___");
});
