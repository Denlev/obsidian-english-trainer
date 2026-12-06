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
  assert.deepEqual(validateUnit(read("units/u1.json"), has), []);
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
  assert.deepEqual(unitScore(u, p.sample.u1), { done: 2, total: 4, correct: 5, asked: 6 });
});

test("course: bold check flags only a pair that opens inside a word", () => {
  assert.ok(boldOpensInWord("She**’s driving**"));
  assert.ok(boldOpensInWord("**I** know. I**’m** sure."));
  assert.ok(!boldOpensInWord("We say ‘I’d better **do**’ (not to do)."));
  assert.ok(!boldOpensInWord("**She’s driving**"));
  assert.ok(!boldOpensInWord("a **friend**’s\n\nShe said **yes**’"));
});
