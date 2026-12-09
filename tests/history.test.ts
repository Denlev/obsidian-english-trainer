import assert from "node:assert/strict";
import { test } from "node:test";
import { recordExercise, type CourseInfo, type CourseUnit } from "../src/course.ts";
import { defaultData, mergeData } from "../src/data.ts";
import type { GrammarTopic } from "../src/grammar.ts";
import { buildHistory, nextTraining, trainingDueCounts } from "../src/history.ts";
import type { StoredCard } from "../src/srs.ts";
import type { StudyRow } from "../src/types.ts";

const date = (day: number, hour = 9) => new Date(2026, 11, day, hour);
const iso = (day: number, hour?: number) => date(day, hour).toISOString();
const now = date(9, 12);

function row(word: string): StudyRow {
  return { word, translations: ["перевод"], explanation: [], examples: [], n: null };
}

function topic(id: string): GrammarTopic {
  return { id, title: id, titleEn: id, level: "A1", category: "tenses", article: "", summary: "", sources: [], keyPoints: [], exercises: [] };
}

function card(due: string, lastReviewAt: string | null = null, reps = 1): StoredCard {
  return { stability: 1, difficulty: 5, state: 2, reps, lapses: 0, dueAt: due, lastReviewAt };
}

test("history: merges day groups across categories and uses only a known first review for legacy words", () => {
  const data = defaultData();
  const topics = [topic("practised"), topic("unopened")];
  data.grammar.practised = { review: true, readAt: iso(6), practicedAt: iso(8), card: card(iso(9), iso(9, 11)) };
  data.grammar.unopened = { review: true };
  data.added.alpha = iso(9, 8);
  data.added.beta = iso(9, 10);
  data.added.removed = iso(8);
  data.cards.alpha = card(iso(9), iso(5));
  data.cards.legacy = { ...card(iso(10), iso(5)), stability: 30 };
  data.cards.multiple = card(iso(11), iso(8), 2);
  const rows = [row("Alpha"), row("beta"), row("ALPHA"), row("legacy"), row("multiple"), row("undated")];
  const groups = buildHistory(data, rows, topics, [], now);

  assert.deepEqual(groups.map(({ label, entries }) => [label, entries.map(({ kind }) => kind)]), [
    ["Сегодня", ["grammar", "words"]], ["5 декабря", ["words"]], ["Раньше", ["words"]],
  ]);
  const wordGroups = groups.flatMap(({ entries }) => entries.filter((entry) => entry.kind === "words"));
  assert.deepEqual(wordGroups.map(({ words }) => words.map(({ key }) => key)), [["alpha", "beta"], ["legacy"], ["multiple", "undated"]]);
  assert.deepEqual(wordGroups[0].words.map(({ status, nextReview }) => [status, nextReview]), [["learning", "повторить сейчас"], ["new", null]]);
  assert.equal(wordGroups[1].words[0].status, "learned");
  assert.equal(wordGroups[1].words[0].nextReview, "через 21 ч");
});

test("history: grammar exposes status, scores, and local review dates for active schedules", () => {
  const data = defaultData();
  const topics = ["due", "tomorrow", "soon", "later", "off", "read"].map(topic);
  for (const [i, at] of [iso(8), iso(10), iso(12), iso(18), iso(8)].entries()) {
    data.grammar[topics[i].id] = { practicedAt: iso(8), last: 0, best: 80, review: i !== 4, card: card(at) };
  }
  data.grammar.read = { readAt: iso(8), review: true };
  const [group] = buildHistory(data, [], topics, [], now);
  assert.equal(group.label, "Вчера");
  assert.deepEqual(group.entries.map((entry) => entry.kind === "grammar" && [entry.topic.id, entry.status, entry.last, entry.best, entry.nextReview]), [
    ["due", "due", 0, 80, "сегодня"],
    ["tomorrow", "practiced", 0, 80, "завтра"],
    ["soon", "practiced", 0, 80, "через 3 дня"],
    ["later", "practiced", 0, 80, "18 декабря"],
    ["off", "practiced", 0, 80, null],
    ["read", "read", undefined, undefined, null],
  ]);
});

test("history: materials show the best score and the latest activity, including a worse attempt", () => {
  const data = defaultData();
  const course: CourseInfo = { id: "course", title: "Course", sections: [] };
  const unit: CourseUnit = {
    id: "unit", number: "1", title: "Unit", rules: [],
    exercises: [{ id: "one", instruction: "Fill the gap", items: [{ type: "gap", text: "___", answers: [["one"]] }] }],
  };
  const units = [{ course, unit }, { course, unit: { ...unit, id: "unopened" } }];
  data.materials.course = { unit: { readAt: iso(6) }, unopened: { exCount: 1 } };
  recordExercise(data.materials, course.id, unit.id, "one", 1, 1, date(7));
  recordExercise(data.materials, course.id, unit.id, "one", 0, 1, date(8));

  const [group, extra] = buildHistory(data, [], [], units, now);
  assert.equal(extra, undefined);
  assert.equal(group.label, "Вчера");
  assert.deepEqual(group.entries, [{ kind: "materials", at: date(8), activityDate: "8 декабря", course, unit, score: { done: 1, total: 1, correct: 1, asked: 1 } }]);
});

test("next training: uses the badge counts and ignores fresh words, removed rows, and disabled topics", () => {
  const data = defaultData();
  const rows = [row("Word"), row("new")];
  const topics = [topic("on"), topic("off")];
  data.cards.word = card(iso(9, 12));
  data.cards.new = card(iso(8), null, 0);
  data.cards.removed = card(iso(8));
  data.grammar.on = { review: true, card: card(iso(9)) };
  data.grammar.off = { review: false, card: card(iso(8)) };
  data.grammar.removed = { review: true, card: card(iso(8)) };

  const counts = trainingDueCounts(data, rows, topics, now);
  assert.deepEqual(counts, { words: 1, grammar: 1 });
  assert.deepEqual(nextTraining(data, rows, topics, now), { kind: "due", counts });
  data.cards.word.dueAt = iso(12);
  data.grammar.on.card!.dueAt = iso(10);
  assert.deepEqual(nextTraining(data, rows, topics, now), { kind: "scheduled", at: date(10), label: "завтра в 9:00" });
  data.cards.word.dueAt = iso(11);
  data.grammar.on.review = false;
  assert.deepEqual(nextTraining(data, rows, topics, now), { kind: "scheduled", at: date(11), label: "через 2 дня" });
  data.cards.word.dueAt = iso(9, 15);
  assert.deepEqual(nextTraining(data, rows, topics, now), { kind: "scheduled", at: date(9, 15), label: "сегодня в 15:00" });
  delete data.cards.word;
  assert.deepEqual(nextTraining(data, rows, topics, now), { kind: "none" });
});

test("history: old data gets empty history fields and reminders default on", () => {
  const data = mergeData({ cards: { legacy: card(iso(11)) } });
  assert.deepEqual(data.added, {});
  assert.equal(data.cards.legacy.dueAt, iso(11));
  assert.equal(data.lastTrainingReminder, null);
  assert.equal(data.settings.trainingReminder, true);
  assert.deepEqual(buildHistory(data, [], [], [], now), []);
  const reloaded = mergeData({ added: { word: iso(8) }, lastTrainingReminder: "2026-12-09", settings: { trainingReminder: false } });
  assert.deepEqual(reloaded.added, { word: iso(8) });
  assert.equal(reloaded.lastTrainingReminder, "2026-12-09");
  assert.equal(reloaded.settings.trainingReminder, false);
});
