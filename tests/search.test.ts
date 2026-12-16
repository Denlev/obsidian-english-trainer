import assert from "node:assert/strict";
import { test } from "node:test";
import { searchWords } from "../src/search.ts";
import type { Pack, WordEntry } from "../src/types.ts";

const w = (word: string, ...translations: string[]): WordEntry => ({ word, translations, senses: [], examples: [] });
const pack = (id: string, words: WordEntry[]): Pack => ({ id, title: id, emoji: "", description: "", words });

const a = pack("a", [w("run", "бежать", "управлять"), w("runner", "бегун"), w("brunch", "поздний завтрак"), w("hedgehog", "ёж")]);
const b = pack("b", [w("run", "пробег"), w("rerun", "повтор")]);

test("English query: exact word first, then prefixes; each word once, from the first dictionary", () => {
  const found = searchWords([a, b], "run");
  assert.deepEqual(found.map((f) => f.entry.word), ["run", "runner", "rerun", "brunch"]);
  assert.equal(found[0].pack.id, "a");
});

test("Russian query matches translations, ё and е are the same", () => {
  assert.deepEqual(searchWords([a, b], "бег").map((f) => f.entry.word), ["runner", "run"]);
  assert.deepEqual(searchWords([a, b], "завтрак").map((f) => f.entry.word), ["brunch"]);
  assert.deepEqual(searchWords([a, b], "еж").map((f) => f.entry.word), ["hedgehog"]);
  assert.deepEqual(searchWords([a, b], "  ").length, 0);
});

test("Russian query: a word whose main translation matches comes first", () => {
  const p = pack("p", [w("place", "место", "дом"), w("house", "дом", "здание")]);
  assert.deepEqual(searchWords([p], "дом").map((f) => f.entry.word), ["house", "place"]);
});

test("Brazilian Portuguese search folds accents and ranks exact spellings first", () => {
  const sample = pack("pt", [
    w("heart", "coração"), w("breakfast", "café da manhã"), w("bus", "ônibus"),
    w("you", "você"), w("buttons", "botões"), w("water", "água"),
    w("grandfather", "avô"), w("grandmother", "avó"),
  ]);
  const find = (query: string) => searchWords([sample], query, 30, "pt").map(({ entry }) => entry.word);
  assert.deepEqual(find("coracao"), ["heart"]);
  assert.deepEqual(find("cafe da manha"), ["breakfast"]);
  assert.deepEqual(find("onibus"), ["bus"]);
  assert.deepEqual(find("voce"), ["you"]);
  assert.deepEqual(find("botoes"), ["buttons"]);
  assert.deepEqual(find("agua"), ["water"]);
  assert.deepEqual(find("avo\u0301"), ["grandmother", "grandfather"]);
});
