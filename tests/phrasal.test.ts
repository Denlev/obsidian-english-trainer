import assert from "node:assert/strict";
import { test } from "node:test";
import { levelOf } from "../src/levels.ts";
import { PACKS, PHRASAL_PACKS } from "../src/packs/index.ts";
import { buildChoice, findWordParts, stems } from "../src/quiz.ts";
import { verbForms } from "../src/verbs.ts";

const CYR = /[а-яё]/i;
const parts = (s: string, w: string) => findWordParts(s, w)?.map((p) => s.slice(p.start, p.end)) ?? null;

test("phrasal verbs are found in any form, also split by an object", () => {
  assert.deepEqual(parts("She gave up smoking.", "give up"), ["gave up"]);
  assert.deepEqual(parts("Please turn the TV off.", "turn off"), ["turn", "off"]);
  assert.deepEqual(parts("She is setting up a shop.", "set up"), ["setting up"]);
  assert.deepEqual(parts("We ran out of milk.", "run out of"), ["ran out of"]);
  assert.deepEqual(parts("She caught up with us.", "catch up with"), ["caught up with"]);
  assert.deepEqual(parts("We went to the shop.", "go"), ["went"]);
  assert.equal(parts("We stayed at home.", "give up"), null);
  assert.ok(verbForms("stop").includes("stopped") && verbForms("make").includes("making") && verbForms("carry").includes("carried"));
});

test("give up and give in can be options of one question", () => {
  assert.notDeepEqual(stems("give up"), stems("give in"));
  const c = buildChoice("give up", ["give in", "give back", "take up"], [], [], 4, () => 0.5);
  assert.equal(c.options.length, 4);
});

test("every phrasal verb entry is complete and its examples can be used as gap-fills", () => {
  const seen = new Set<string>();
  for (const pack of PHRASAL_PACKS) {
    assert.equal(pack.words.length, 50, pack.id);
    for (const w of pack.words) {
      const at = `${pack.id}/${w.word}`;
      assert.ok(!seen.has(w.word), `${at}: duplicate`);
      seen.add(w.word);
      assert.ok(w.word.includes(" "), `${at}: not a phrasal verb`);
      assert.ok(w.ipa && !/[/[\]]/.test(w.ipa), `${at}: ipa`);
      assert.ok(w.translations.length >= 1 && w.translations.length <= 3 && w.translations.every((t) => CYR.test(t)), `${at}: translations`);
      assert.ok(w.senses.length >= 1 && w.senses.length <= 3, `${at}: senses`);
      for (const s of w.senses) assert.ok(s.en && !CYR.test(s.en) && CYR.test(s.ru), `${at}: sense ${s.en}`);
      assert.ok(w.examples.length >= 2, `${at}: examples`);
      for (const [i, e] of w.examples.entries()) {
        if (i >= 2 || e.sense !== undefined) {
          assert.ok(e.sense !== undefined && Number.isInteger(e.sense) && e.sense >= 0 && e.sense < w.senses.length, `${at}: example ${i + 1} sense index`);
        }
        assert.ok(CYR.test(e.ru) && !CYR.test(e.en), `${at}: example ${e.en}`);
        assert.ok(findWordParts(e.en, w.word), `${at}: "${e.en}" does not contain the phrasal verb`);
      }
      assert.equal(levelOf(w.word) ?? w.level, PACKS.flatMap((p) => p.words).find((x) => x.word === w.word)?.level, `${at}: level`);
    }
  }
  assert.equal(seen.size, 150);
});
