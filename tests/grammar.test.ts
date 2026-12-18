import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultData, dayKey, mergeData } from "../src/data.ts";
import {
  checkInput,
  checkOrder,
  dueTopics,
  exerciseText,
  gradeFrom,
  interleave,
  isWrongToken,
  orderTokens,
  pickPractice,
  pickReview,
  recordGrammar,
  rememberShown,
  roundRobin,
  topicStatus,
  type Exercise,
  type GrammarTopic,
} from "../src/grammar.ts";
import { Srs } from "../src/srs.ts";

const choice = (i: number): Exercise => ({ type: "choice", q: `She ___ tea ${i}.`, options: ["drink", "drinks", "drinking"], answer: 1, explain: "Третье лицо: -s." });
const input = (i: number): Exercise => ({ type: "input", q: `He ___ fish ${i}.`, hint: "not / like", answers: ["doesn't like", "does not like"], explain: "Отрицание с does.", ru: "Он не любит рыбу." });
const order = (i: number): Exercise => ({ type: "order", words: ["does", "Where", "she", `work${i}`], answer: `Where does she work${i}?`, explain: "Вопрос с does.", ru: "Где она работает?" });
const fix = (i: number): Exercise => ({ type: "fix", q: `He go to school ${i}.`, wrong: "go", correct: `He goes to school ${i}.`, explain: "He → goes.", ru: "Он ходит в школу." });

const TOPIC: GrammarTopic = {
  id: "present-simple",
  title: "Present Simple",
  titleEn: "Present Simple",
  level: "A1",
  category: "tenses",
  summary: "Привычки и факты.",
  sources: [],
  article: "### Когда используем",
  keyPoints: ["a", "b", "c"],
  exercises: [...[0, 1, 2, 3, 4, 5].map(choice), ...[0, 1, 2, 3].map(input), ...[0, 1, 2].map(order), ...[0, 1, 2].map(fix)],
};

test("typed answers: case, apostrophes and final punctuation do not matter", () => {
  assert.ok(checkInput("Doesn’t like", ["doesn't like"]));
  assert.ok(checkInput("  does   not like. ", ["doesn't like", "does not like"]));
  assert.ok(!checkInput("don't like", ["doesn't like"]));
  assert.ok(!checkInput("   ", ["a"]));
});

test("word order: right sentence, any case; shuffled words never start solved", () => {
  const ex = order(0) as Extract<Exercise, { type: "order" }>;
  assert.ok(checkOrder(["where", "does", "she", "work0"], ex.answer));
  assert.ok(!checkOrder(["does", "where", "she", "work0"], ex.answer));
  for (let i = 0; i < 30; i++) assert.ok(!checkOrder(orderTokens(ex), ex.answer));
  // Commas live only in the answer; the words come without them.
  assert.ok(checkOrder(["The", "kettle", "which", "was", "mine", "broke"], "The kettle, which was mine, broke."));
  assert.ok(checkOrder(["It’s", "mine", "isn’t", "it"], "It’s mine, isn’t it?"));
});

test("error correction matches the wrong word with punctuation around it", () => {
  const ex: Extract<Exercise, { type: "fix" }> = { type: "fix", q: "Yesterday I go home.", wrong: "go", correct: "Yesterday I went home.", explain: "x" };
  assert.ok(isWrongToken("go", ex));
  assert.ok(!isWrongToken("home.", ex));
  assert.ok(isWrongToken("home.", { ...ex, wrong: "home" }));
  assert.equal(exerciseText(choice(1)), "She drinks tea 1.");
});

test("practice: 10 exercises, every type, easy types first", () => {
  const picked = pickPractice(TOPIC);
  assert.equal(picked.length, 10);
  assert.equal(new Set(picked).size, 10);
  const types = picked.map((i) => TOPIC.exercises[i].type);
  assert.deepEqual([...new Set(types)], ["choice", "fix", "order", "input"]);
});

test("review: fresh sentences, at most one multiple choice", () => {
  const recent = [0, 1, 2, 6, 7, 10];
  for (let k = 0; k < 20; k++) {
    const picked = pickReview(TOPIC, { recent });
    assert.equal(picked.length, 3);
    assert.ok(picked.every((i) => !recent.includes(i)));
    assert.ok(picked.filter((i) => TOPIC.exercises[i].type === "choice").length <= 1);
  }
  const p = { review: true, recent: [1, 2] };
  rememberShown(p, [2, 5, 9], TOPIC.exercises.length);
  assert.deepEqual(p.recent, [1, 2, 5, 9]);
});

test("mistakes come back first and leave after a right answer", async () => {
  const srs = await Srs.create();
  const data = defaultData();
  const at = new Date("2026-12-01T10:00:00");
  const shown = [0, 1, 6, 10, 11];
  const p = recordGrammar(data, srs, TOPIC, { correct: 2, total: 5, shown, missed: [0, 6, 10], practice: true }, at);
  assert.deepEqual(p.missed, [0, 6, 10]);
  for (let k = 0; k < 20; k++) {
    const picked = pickReview(TOPIC, p);
    assert.deepEqual(picked.slice(0, 2), [10, 6]);
    assert.equal(new Set(picked).size, 3);
    assert.ok(!shown.includes(picked[2]), "one sentence is new");
    for (const i of p.missed!) assert.ok(pickPractice(TOPIC, p.missed).includes(i));
  }
  recordGrammar(data, srs, TOPIC, { correct: 2, total: 3, shown: [10, 6, 15], missed: [6], practice: false }, at);
  assert.deepEqual(p.missed, [0, 6]);
  recordGrammar(data, srs, TOPIC, { correct: 2, total: 2, shown: [0, 6], missed: [], practice: false }, at);
  assert.equal(p.missed, undefined);
  // Two missed questions with options: only one of them at a time.
  for (let k = 0; k < 20; k++) assert.equal(pickReview(TOPIC, { missed: [0, 1] }).filter((i) => TOPIC.exercises[i].type === "choice").length, 1);
});

test("grades and the review schedule", () => {
  assert.equal(gradeFrom(3, 3), "good");
  assert.equal(gradeFrom(2, 3), "hard");
  assert.equal(gradeFrom(1, 3), "again");
  assert.equal(gradeFrom(9, 10), "good");
});

test("practice schedules a review; due topics come back", async () => {
  const srs = await Srs.create();
  const data = defaultData();
  const start = new Date("2026-12-01T10:00:00");
  assert.equal(topicStatus(data.grammar[TOPIC.id]), "new");
  const p = recordGrammar(data, srs, TOPIC, { correct: 9, total: 10, shown: [0, 1, 2], practice: true }, start);
  assert.equal(p.best, 90);
  assert.equal(p.review, true);
  assert.ok(new Date(p.card!.dueAt) > start);
  assert.equal(data.days[dayKey(start)].reviewed, 10);
  assert.equal(topicStatus(p, start), "practiced");
  const later = new Date(new Date(p.card!.dueAt).getTime() + 1000);
  assert.equal(topicStatus(p, later), "due");
  assert.deepEqual(dueTopics([TOPIC], data.grammar, later).map((t) => t.id), [TOPIC.id]);
  p.review = false;
  assert.deepEqual(dueTopics([TOPIC], data.grammar, later), []);
});

test("the first grammar review is tomorrow at every practice score", async () => {
  const srs = await Srs.create();
  const start = new Date("2026-12-01T10:00:00Z");
  for (const correct of [3, 7, 10]) {
    const p = recordGrammar(defaultData(), srs, TOPIC, { correct, total: 10, shown: [], practice: true }, start);
    const rated = srs.review(undefined, gradeFrom(correct, 10), start);
    assert.deepEqual(p.card, { ...rated, cardId: p.card!.cardId, dueAt: "2026-12-02T10:00:00.000Z", scheduledDays: 1 });
  }
});

test("successful early reviews come after 3 and 7 days; FSRS can schedule weak reviews sooner", async () => {
  const srs = await Srs.create();
  const data = defaultData();
  const start = new Date("2026-12-01T10:00:00Z");
  const p = recordGrammar(data, srs, TOPIC, { correct: 10, total: 10, shown: [], practice: true }, start);
  const review = { correct: 3, total: 3, shown: [], practice: false };
  const weak = structuredClone(data);
  const firstDue = new Date(p.card!.dueAt);
  const retry = recordGrammar(weak, srs, TOPIC, { ...review, correct: 0 }, firstDue);
  assert.ok(Date.parse(retry.card!.dueAt) < Date.parse("2026-12-05T10:00:00Z"));
  for (const due of ["2026-12-05T10:00:00.000Z", "2026-12-12T10:00:00.000Z"]) {
    recordGrammar(data, srs, TOPIC, review, new Date(p.card!.dueAt));
    assert.equal(p.card!.dueAt, due);
  }
  const at = new Date(p.card!.dueAt);
  const next = srs.review(p.card, "good", at);
  assert.deepEqual(recordGrammar(data, srs, TOPIC, review, at).card, next);
});

test("loading existing grammar progress preserves cards and their scheduled dates", async () => {
  const srs = await Srs.create();
  const start = new Date("2026-12-01T10:00:00Z");
  const card = srs.review(undefined, "good", start);
  const raw = { grammar: { [TOPIC.id]: { review: true, card, practicedAt: start.toISOString(), recent: [1, 2], last: 100 } } };
  const saved = JSON.stringify(raw);
  const data = mergeData(JSON.parse(saved));
  assert.equal(topicStatus(data.grammar[TOPIC.id], new Date(Date.parse(card.dueAt) - 1)), "practiced");
  assert.deepEqual(dueTopics([TOPIC], data.grammar, new Date(card.dueAt)), [TOPIC]);
  assert.deepEqual(data.grammar, JSON.parse(saved).grammar);
});

test("grammar exercises are spread between word cards, topics alternate", () => {
  assert.deepEqual(roundRobin([["a1", "a2"], ["b1", "b2"], ["c1"]]), ["a1", "b1", "c1", "a2", "b2"]);
  const out = interleave(["w1", "w2", "w3", "w4", "w5", "w6"], ["g1", "g2"]);
  assert.equal(out.length, 8);
  assert.notEqual(out[0], "g1");
  assert.ok(out.indexOf("g2") - out.indexOf("g1") >= 2);
  assert.deepEqual(interleave([], ["g1"]), ["g1"]);
});
