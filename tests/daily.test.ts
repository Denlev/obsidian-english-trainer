import assert from "node:assert/strict";
import { test } from "node:test";
import { DAILY_QUIZ, dailyPack, dailyPlan } from "../src/daily.ts";
import { dayKey, defaultData } from "../src/data.ts";
import { PACKS } from "../src/packs/index.ts";
import { Srs } from "../src/srs.ts";
import type { StudyRow } from "../src/types.ts";

const row = (word: string): StudyRow => ({ word, translations: ["перевод"], explanation: [], examples: [], n: null });
const open = () => true;

test("daily plan: new user gets new cards up to the limit and words to test", () => {
  const data = defaultData();
  const rows = Array.from({ length: 30 }, (_, i) => row(`word${i}`));
  const plan = dailyPlan({ data, trainRows: rows, studyRows: rows, packs: PACKS, grammar: [], isUnlocked: open });
  assert.equal(plan.reviews, 0);
  assert.equal(plan.fresh, data.settings.dailyNewLimit);
  assert.equal(plan.quiz, DAILY_QUIZ);
  assert.equal(plan.pack?.id, PACKS[0].id);
  assert.equal(plan.done, false);
  assert.equal(plan.started, false);
});

test("daily plan: due reviews are counted and the plan is done when nothing is left", async () => {
  const srs = await Srs.create();
  const data = defaultData();
  const now = new Date("2026-12-04T10:00:00Z");
  const past = new Date(now.getTime() - 30 * 86400000);
  data.cards["alpha"] = { ...srs.review(undefined, "good", past), dueAt: new Date(now.getTime() - 1000).toISOString() };
  data.cards["beta"] = srs.review(undefined, "good", now);
  const rows = [row("alpha"), row("beta")];
  const plan = dailyPlan({ data, trainRows: rows, studyRows: rows, packs: [], grammar: [], isUnlocked: open, now });
  assert.equal(plan.reviews, 1);
  assert.equal(plan.fresh, 0);
  assert.equal(plan.quiz, 0);

  data.days[dayKey(now)] = { reviewed: 5, correct: 5, newWords: 0, added: 0, quizzed: DAILY_QUIZ };
  data.cards["alpha"] = srs.review(data.cards["alpha"], "good", now);
  const after = dailyPlan({ data, trainRows: rows, studyRows: rows, packs: PACKS, grammar: [], isUnlocked: open, now });
  assert.equal(after.done, true);
  assert.equal(after.started, true);
});

test("daily pack: keeps the last used dictionary, skips locked ones", () => {
  const data = defaultData();
  data.settings.dailyPack = PACKS[1].id;
  assert.equal(dailyPack(PACKS, data, new Set(), open)?.id, PACKS[1].id);
  assert.equal(dailyPack(PACKS, data, new Set(), (p) => p.id !== PACKS[1].id)?.id, PACKS[0].id);
});
