import assert from "node:assert/strict";
import { test } from "node:test";
import { DAILY_MAX_QUESTIONS, dailyPack, dailyPlan, nextStep } from "../src/daily.ts";
import { dayKey, defaultData } from "../src/data.ts";
import { GRAMMAR } from "../src/grammar-data.ts";
import { PACKS } from "../src/packs/index.ts";
import { Srs } from "../src/srs.ts";
import type { StudyRow } from "../src/types.ts";

const row = (word: string): StudyRow => ({ word, translations: ["перевод"], explanation: [], examples: [], n: null });
const open = () => true;
const now = new Date("2026-12-04T10:00:00Z");

test("daily plan: new user gets new cards, unknown words to find and a grammar topic", () => {
  const data = defaultData();
  const rows = Array.from({ length: 30 }, (_, i) => row(`word${i}`));
  const plan = dailyPlan({ data, trainRows: rows, studyRows: rows, packs: PACKS, grammar: GRAMMAR, isUnlocked: open, now });
  assert.equal(plan.reviews, 0);
  assert.equal(plan.fresh, data.settings.dailyNewLimit);
  assert.equal(plan.toFind, 10);
  assert.equal(plan.pack?.id, PACKS[0].id);
  assert.equal(plan.topic?.id, GRAMMAR[0].id);
  assert.equal(plan.grammarStep, true);
  assert.equal(plan.done, false);
  assert.deepEqual(nextStep(plan, 1)?.page, "learn");
});

test("step 2 counts unknown words only and stops at the question limit", () => {
  const data = defaultData();
  data.settings.dailyGrammar = "off";
  const key = dayKey(now);
  data.days[key] = { reviewed: 0, correct: 0, newWords: 0, added: 0, quizzed: 30, found: 4 };
  let plan = dailyPlan({ data, trainRows: [], studyRows: [], packs: PACKS, grammar: GRAMMAR, isUnlocked: open, now });
  assert.equal(plan.toFind, 6);
  assert.equal(plan.wordsDone, false);
  data.days[key].found = 10;
  plan = dailyPlan({ data, trainRows: [], studyRows: [], packs: PACKS, grammar: GRAMMAR, isUnlocked: open, now });
  assert.equal(plan.wordsDone, true);
  assert.equal(plan.done, true);
  data.days[key] = { reviewed: 0, correct: 0, newWords: 0, added: 0, quizzed: DAILY_MAX_QUESTIONS, found: 1 };
  plan = dailyPlan({ data, trainRows: [], studyRows: [], packs: PACKS, grammar: GRAMMAR, isUnlocked: open, now });
  assert.equal(plan.wordsDone, true);
});

test("grammar step: every other day, the chosen topic, done after practice", () => {
  const data = defaultData();
  const yesterday = new Date(now.getTime() - 86400000);
  data.days[dayKey(yesterday)] = { reviewed: 5, correct: 5, newWords: 0, added: 0, grammarNew: GRAMMAR[0].id };
  data.grammar[GRAMMAR[0].id] = { review: true, practicedAt: yesterday.toISOString() };
  const input = { data, trainRows: [], studyRows: [], packs: PACKS, grammar: GRAMMAR, isUnlocked: open, now };
  assert.equal(dailyPlan(input).grammarStep, false);
  data.settings.dailyGrammar = "daily";
  data.settings.dailyTopic = GRAMMAR[3].id;
  const plan = dailyPlan(input);
  assert.equal(plan.topic?.id, GRAMMAR[3].id);
  assert.equal(nextStep(plan, 2)?.intent.topic, GRAMMAR[3].id);
  data.days[dayKey(now)] = { reviewed: 0, correct: 0, newWords: 0, added: 0, grammarNew: GRAMMAR[3].id };
  const after = dailyPlan(input);
  assert.equal(after.grammarStep, true);
  assert.equal(after.grammarDone, true);
  assert.equal(after.topic, null);
});

test("daily plan: due reviews are counted", async () => {
  const srs = await Srs.create();
  const data = defaultData();
  const past = new Date(now.getTime() - 30 * 86400000);
  data.cards["alpha"] = { ...srs.review(undefined, "good", past), dueAt: new Date(now.getTime() - 1000).toISOString() };
  data.cards["beta"] = srs.review(undefined, "good", now);
  const rows = [row("alpha"), row("beta")];
  const plan = dailyPlan({ data, trainRows: rows, studyRows: rows, packs: [], grammar: [], isUnlocked: open, now });
  assert.equal(plan.reviews, 1);
  assert.equal(plan.fresh, 0);
  assert.equal(plan.reviewDone, false);
});

test("daily pack: keeps the chosen dictionary, skips locked ones", () => {
  const data = defaultData();
  data.settings.dailyPack = PACKS[1].id;
  assert.equal(dailyPack(PACKS, data, new Set(), open)?.id, PACKS[1].id);
  assert.equal(dailyPack(PACKS, data, new Set(), (p) => p.id !== PACKS[1].id)?.id, PACKS[0].id);
});
