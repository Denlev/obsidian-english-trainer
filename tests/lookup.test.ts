import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupWord } from "../src/lookup.ts";
import type { Pack } from "../src/types.ts";

function pack(id: string, words: string[], own = false): Pack {
  return {
    id, own, title: id, emoji: "", description: "",
    words: words.map((word) => ({ word, translations: [id], senses: [], examples: [] })),
  };
}

test("lookup: exact words are normalized and the first pack wins", () => {
  const own = pack("own", ["**Walk**"], true);
  const builtIn = pack("built-in", ["walk", "walking"]);
  assert.deepEqual(lookupWord("  WALK  ", [own, builtIn]), { kind: "dictionary", entry: own.words[0], pack: own });
  assert.deepEqual(lookupWord("walking", [own, builtIn]), { kind: "dictionary", entry: builtIn.words[1], pack: builtIn });
  assert.deepEqual(lookupWord("unwalkable", [own, builtIn]), { kind: "missing" });
});

test("lookup: verbs, nouns and adjectives fall back to their lemmas", () => {
  const words = pack("built-in", ["walk", "story", "good"]);
  for (const [i, form] of ["walked", "stories", "better"].entries()) {
    assert.deepEqual(lookupWord(form, [words]), { kind: "dictionary", entry: words.words[i], pack: words });
  }
});

test("lookup: phrases match exactly or by the first verb's lemma", () => {
  const words = pack("phrases", ["give up", "give", "don't worry"]);
  for (const text of ["give up", "Gave\nup."]) {
    assert.deepEqual(lookupWord(text, [words]), { kind: "dictionary", entry: words.words[0], pack: words });
  }
  assert.deepEqual(lookupWord("don’t worry", [words]), { kind: "dictionary", entry: words.words[2], pack: words });
  assert.deepEqual(lookupWord("gave the book", [words]), { kind: "missing" });
});

test("lookup: the glossary is used only after the dictionaries", () => {
  const words = pack("built-in", ["walk"]);
  const glossary = [{ word: "walked", en: "Moved on foot." }, { word: "foghorn", en: "A warning in fog.", ru: "туманный гудок" }];
  assert.deepEqual(lookupWord("walked", [words], glossary), { kind: "dictionary", entry: words.words[0], pack: words });
  assert.deepEqual(lookupWord("Foghorn", [words], glossary), { kind: "glossary", entry: glossary[1] });
  assert.deepEqual(lookupWord("flindle", [words], glossary), { kind: "missing" });
});
