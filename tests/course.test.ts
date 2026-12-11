import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { answerMatches, askedCount, boldOpensInWord, normalizeAnswer, recordExercise, unitScore, validateCourse, validateUnit, type CourseUnit, type MaterialsProgress } from "../src/course.ts";

const dir = new URL("../harness/sample-course/", import.meta.url);
const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, dir), "utf8"));
const has = (p: string) => fs.existsSync(new URL(p, dir));

test("course: answers match with any apostrophe, case and final dot", () => {
  assert.equal(normalizeAnswer("  She’s  taking. "), "she's taking");
  assert.ok(answerMatches("it's RAINING", ["It’s raining"]));
  assert.ok(answerMatches("“What's happening?”", ["What's happening?"]));
  assert.ok(!answerMatches("", ["a"]));
  assert.ok(!answerMatches("is rain", ["is raining"]));
});

test("course: the sample course and unit pass the validator", () => {
  const units = fs.readdirSync(new URL("units/", dir)).map((f) => f.replace(/\.json$/, ""));
  assert.deepEqual(validateCourse(read("course.json"), (id) => units.includes(id), has), []);
  for (const id of units) assert.deepEqual(validateUnit(read(`units/${id}.json`), has), []);
});

test("course: validates story kinds, glossary entries and open items", () => {
  const unit = read("units/lost-key.json");
  unit.kind = "reader";
  unit.glossary = [null, { word: "", en: 12, ru: false }];
  unit.exercises[0].items[0] = { type: "open", prompt: " ", sample: [], image: "img/missing.png" };
  const errors = validateUnit(unit, has).join("\n");
  assert.match(errors, /kind must be "story"/);
  assert.match(errors, /glossary\[0\]: entry must be an object/);
  for (const field of ["word", "en", "ru"]) assert.ok(errors.includes(`glossary[1]: ${field}`));
  for (const message of ["prompt is required", "sample must be a non-empty string", "missing image file"]) assert.ok(errors.includes(message));
  unit.glossary = {};
  assert.ok(validateUnit(unit, has).includes("unit: glossary must be a list"));
});

test("course: a dictation item keeps the «write» check and needs a non-empty listen text", () => {
  const unit = read("units/u1.json");
  const dictation = unit.exercises.find((ex: { id: string }) => ex.id === "1.5");
  assert.deepEqual(validateUnit(unit, has), []);
  const item = dictation.items[1];
  assert.equal(item.type, "write");
  // Case, final punctuation and the apostrophe style do not matter when checking what was heard.
  assert.ok(answerMatches("they’re building a new bridge", item.answers));
  assert.ok(!answerMatches("they are building a bridge", item.answers));
  item.listen = "  ";
  assert.match(validateUnit(unit, has).join("\n"), /listen must be a non-empty string/);
  delete item.listen;
  assert.deepEqual(validateUnit(unit, has), []);
});

test("course: open items and open-only exercises stay out of the score", () => {
  const unit = read("units/lost-key.json") as CourseUnit;
  const [discussion, practice] = unit.exercises;
  practice.items.push({ type: "open", prompt: "What happens next?", image: "img/now.svg" });
  assert.deepEqual(validateUnit(unit, has), []);
  assert.equal(askedCount(discussion), 0);
  assert.equal(askedCount(practice), 1);
  const p: MaterialsProgress = {};
  recordExercise(p, "sample", unit.id, discussion.id, 1, 1);
  assert.deepEqual(unitScore(unit, p.sample[unit.id]), { done: 0, total: 1, correct: 0, asked: 0 });
  recordExercise(p, "sample", unit.id, practice.id, 1, 1);
  assert.deepEqual(unitScore(unit, p.sample[unit.id]), { done: 1, total: 1, correct: 1, asked: 1 });
});

test("course: the validator catches broken units", () => {
  const u = read("units/u1.json") as CourseUnit;
  u.exercises[0].items[1] = { type: "gap", text: "no gap here", answers: [["x"]] };
  u.exercises[1].items[0] = { type: "choice", text: "a", options: ["x", "y"], answer: 5 };
  (u.rules[0].parts[0] as { md: string }).md = "She**’s driving**";
  u.rules[0].parts[1] = { img: "img/missing.png" };
  const errs = validateUnit(u, has).join("\n");
  for (const bit of ["needs at least one ___", "option index", "bold must not start inside a word", "missing image file"]) assert.match(errs, new RegExp(bit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("course: progress keeps the best result and counts asked items", () => {
  const u = read("units/u1.json") as CourseUnit;
  assert.equal(askedCount(u.exercises[0]), 4); // 3 items after the example, the last with two gaps
  assert.equal(askedCount(u.exercises[3]), 2); // a match of 3 with one shown solved
  const p: MaterialsProgress = {};
  recordExercise(p, "sample", "u1", "1.1", 3, 4);
  recordExercise(p, "sample", "u1", "1.1", 1, 4);
  assert.equal(p.sample.u1.ex?.["1.1"].correct, 3);
  recordExercise(p, "sample", "u1", "1.2", 2, 2);
  assert.deepEqual(unitScore(u, p.sample.u1), { done: 2, total: 5, correct: 5, asked: 6 });
});

test("course: bold check flags only a pair that opens inside a word", () => {
  assert.ok(boldOpensInWord("She**’s driving**"));
  assert.ok(boldOpensInWord("**I** know. I**’m** sure."));
  assert.ok(!boldOpensInWord("We say ‘I’d better **do**’ (not to do)."));
  assert.ok(!boldOpensInWord("**She’s driving**"));
  assert.ok(!boldOpensInWord("a **friend**’s\n\nShe said **yes**’"));
});

test("course: level must be a CEFR level or a range", () => {
  const course = { ...read("course.json") };
  const units = fs.readdirSync(new URL("units/", dir)).map((f) => f.replace(/\.json$/, ""));
  const check = (level: string) => validateCourse({ ...course, level }, (id) => units.includes(id), has);
  assert.deepEqual(check("B1"), []);
  assert.deepEqual(check("B1–B2"), []);
  assert.match(check("Level 4").join("\n"), /level must be a CEFR level/);
});
