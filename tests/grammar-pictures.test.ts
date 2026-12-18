import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readGrammarTopics } from "../scripts/build-content.ts";
import { exerciseText, pickPractice, pickReview, PRACTICE_SIZE } from "../src/grammar.ts";
import { DRAWINGS, SCENES, TIMELINES } from "../src/grammar-drawings.ts";
import { hasContrast, picturesIn, pictureExercises, withPictureExercises } from "../src/grammar-pictures.ts";
import { learnerGrammar } from "../src/i18n/content.ts";
import { grammarOverlayProblem } from "../src/i18n/grammar-overlay.ts";

const all = readGrammarTopics(join(import.meta.dirname, "..")).filter((t) => t.pictures);
const withForms = all.filter((t) => t.pictures!.some((p) => p.form));
const topics = all.filter((t) => !withForms.includes(t));

test("every picture has a drawing and every question has one right answer", () => {
  assert.equal(topics.length, 2);
  for (const { id, pictures = [] } of topics) {
    for (const p of pictures) assert.ok(DRAWINGS[p.word], `${id}: no drawing for ${p.word}`);
    const byWord = new Map(pictures.map((p) => [p.word, p]));
    const seen = new Set<string>();
    for (let round = 0; round < 50; round++) for (const ex of pictureExercises(pictures)) {
      const answer = ex.options[ex.answer];
      seen.add(`${ex.mode} ${answer}`);
      assert.equal(new Set(ex.options).size, 4, `${id} ${answer}`);
      assert.ok(ex.explain);
      for (const other of ex.options.filter((w) => w !== answer)) {
        const [word, picture] = ex.mode === "word" ? [other, answer] : [answer, other];
        assert.ok(!byWord.get(picture)!.also?.includes(word), `${id}: ${word} also fits ${picture}`);
      }
    }
    for (const p of pictures.filter((p) => p.q)) assert.ok(seen.has(`word ${p.word}`), `${id}: no question for ${p.word}`);
    assert.ok([...seen].some((key) => key.startsWith("image")));
  }
});

test("time lines and scenes: every question has its drawing, its form and different options of one kind", () => {
  const isTimeline = (name: string) => name in TIMELINES;
  assert.equal(withForms.filter((t) => t.pictures!.every((p) => isTimeline(p.draw!))).length, 24);
  assert.equal(withForms.length, 44);
  const used = new Set<string>();
  for (const { id, pictures = [] } of withForms) {
    assert.ok(pictures.length >= 2, id);
    const exercises = pictureExercises(pictures);
    assert.equal(exercises.length, pictures.filter((p) => p.form).length * 2, id);
    for (const p of pictures) assert.ok(SCENES[p.draw!] ?? TIMELINES[p.draw!], `${id}: no drawing ${p.draw}`);
    for (const ex of exercises) {
      const where = `${id}: ${ex.q}`;
      assert.equal(new Set(ex.options).size, 4, where);
      assert.equal(ex.options[ex.answer], ex.mode === "word" ? ex.word : ex.draw, where);
      const names = ex.mode === "image" ? ex.options : [ex.draw];
      for (const name of names) assert.ok(SCENES[name] ?? TIMELINES[name], `${where}: no drawing ${name}`);
      for (const name of names) used.add(name);
      assert.equal(new Set(names.map(isTimeline)).size, 1, `${where}: drawings of different shapes`);
      assert.ok(ex.explain && !exerciseText(ex).includes("___"), where);
    }
  }
  const shown = new Set(withForms.flatMap((t) => t.pictures!.map((p) => p.draw)));
  assert.deepEqual(Object.keys(SCENES).filter((name) => !used.has(name) && !shown.has(name)), []);
});

test("a mistake shows all pictures of a small contrast, and only the words in question in a long list", () => {
  const topic = (id: string) => withForms.find((t) => t.id === id)!;
  const words = (id: string, text: string) => picturesIn(topic(id), text).map((p) => p.word);
  assert.ok(hasContrast(topic("demonstratives")) && !hasContrast(topic("phrasal-particles")));
  assert.deepEqual(words("demonstratives", "anything"), ["this", "that", "these", "those"]);
  assert.deepEqual(words("phrasal-particles", "Turn the radio on. | off | up"), ["up", "off", "on"]);
  assert.deepEqual(words("prepositions-time", "We met on Monday. | in"), ["on Friday", "in May", "in the morning"]);
});

test("practice mixes pictures with writing, reviews ask at most one", () => {
  const plain = topics[0];
  const topic = withPictureExercises(plain);
  assert.deepEqual(topic.exercises.slice(0, plain.exercises.length), plain.exercises);
  const types = pickPractice(topic).map((i) => topic.exercises[i].type);
  assert.equal(types.length, PRACTICE_SIZE);
  assert.equal(types.filter((t) => t === "picture").length, 3);
  for (const type of ["choice", "fix", "order", "input"]) assert.ok(types.includes(type as never));
  for (let i = 0; i < 30; i++) assert.ok(pickReview(topic).filter((n) => ["choice", "picture"].includes(topic.exercises[n].type)).length <= 1);
});

test("translations must cover every picture, English fallback keeps the questions", () => {
  const { id, pictures = [] } = topics[0];
  const problem = (value: unknown) => grammarOverlayProblem({
    topic: id, lang: "es", title: "T", summary: "S", article: topics[0].article.replace(/\p{Script=Cyrillic}+/gu, "x"),
    keyPoints: topics[0].keyPoints.map(() => "k"), pictures: value,
    exercises: topics[0].exercises.map((e) => ({ explain: "e", ...(e.ru ? { translation: "t" } : {}) })),
  }, topics[0], "es");
  const full = Object.fromEntries(pictures.map((p) => [p.word, { text: "t", explain: "e" }]));
  assert.equal(problem(full), undefined);
  assert.match(problem(undefined) ?? "", /pictures must be an object/);
  assert.match(problem({ ...full, on: undefined }) ?? "", /missing on/);
  assert.match(problem({ ...full, on: { text: "на", explain: "e" } }) ?? "", /on: text contains Cyrillic/);
  const [fallback] = learnerGrammar([topics[0]], "es");
  assert.ok(fallback.exercises.some((e) => e.type === "picture"));
  assert.ok(fallback.pictures!.every((p) => p.text === "" && !p.explain));
});

test("after a mistake only the pictures of the words in question are shown", () => {
  const words = (text: string) => picturesIn(topics[0], text).map((p) => p.word);
  assert.deepEqual(words("The bank is next to the school. | in front of | under"), ["under", "next to", "in front of"]);
  assert.deepEqual(words("Nothing inside"), []);
});
