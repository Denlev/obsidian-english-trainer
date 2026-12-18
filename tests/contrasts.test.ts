import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readGrammarTopics } from "../scripts/build-content.ts";
import { CONTRASTS, contrastsOf, contrastTopic, pickContrasts, studiedContrasts } from "../src/contrasts.ts";

const topics = new Set(readGrammarTopics(join(import.meta.dirname, "..")).map(({ id }) => id));
const languages = ["ru", "es", "fr", "de", "pt"] as const;

test("every contrast has real topics, notes in five languages and questions for each side", () => {
  assert.equal(new Set(CONTRASTS.map(({ id }) => id)).size, CONTRASTS.length);
  for (const { id, sides, questions } of CONTRASTS) {
    assert.ok(sides.length === 2 || sides.length === 3, id);
    for (const { topic, label, example, when } of sides) {
      assert.ok(topics.has(topic), `${id}: ${topic}`);
      assert.match(example, /\*\*.+\*\*/, `${id}: ${label}`);
      for (const language of languages) {
        assert.ok(when[language]?.length > 5 && when[language].length <= 90, `${id} ${label} ${language}`);
        assert.equal(/[а-яё]/i.test(when[language]), language === "ru", `${id} ${label} ${language}`);
      }
    }
    assert.equal(new Set(questions.map(({ q }) => q)).size, questions.length, id);
    for (const { q, options, side } of questions) {
      assert.equal(q.split("___").length, 2, q);
      assert.equal(options.length, sides.length, q);
      assert.ok(options[side], q);
      const shown = options.filter(Boolean);
      assert.ok(shown.length >= 2 && new Set(shown).size === shown.length, q);
    }
    sides.forEach((_, i) => assert.ok(questions.filter(({ side }) => side === i).length >= 2, `${id}: side ${i}`));
  }
});

test("a contrast becomes a topic whose answer and explanation belong to the right rule", () => {
  for (const contrast of CONTRASTS) for (const language of languages) {
    const topic = contrastTopic(contrast, language, "Similar");
    assert.ok(topic.exercises.every(({ explain }) => !explain.includes("**")));
    topic.exercises.forEach((ex, i) => {
      assert.ok(ex.type === "choice");
      const { options, side } = contrast.questions[i];
      assert.equal(ex.options[ex.answer], options[side]);
      assert.ok(ex.explain.includes(contrast.sides[side].label) && ex.explain.includes(contrast.sides[side].when[language]));
    });
    assert.ok(!contrast.sides.some(({ label }) => topic.title.includes(label)), "the title gives no hint");
  }
});

test("only studied contrasts are offered; a session mixes up to three", () => {
  assert.deepEqual(studiedContrasts({}), []);
  assert.deepEqual(studiedContrasts({ "present-simple": { review: true, readAt: "x" } }), []);
  const progress = { "present-simple": { review: true, readAt: "x" }, "present-continuous": { review: true, practicedAt: "x" } };
  assert.deepEqual(studiedContrasts(progress).map(({ id }) => id), ["simple-continuous"]);
  assert.ok(contrastsOf("past-simple").length >= 2);
  const mixed = pickContrasts(CONTRASTS);
  assert.deepEqual(mixed.map(({ indexes }) => new Set(indexes).size), [4, 4, 4]);
  assert.deepEqual(pickContrasts(CONTRASTS.slice(0, 1)).map(({ indexes }) => indexes.length), [8]);
});
