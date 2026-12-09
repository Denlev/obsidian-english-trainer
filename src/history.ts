import { unitScore, type CourseInfo, type CourseUnit } from "./course.ts";
import { dayKey, type PluginData } from "./data.ts";
import { dueTopics, topicStatus, type GrammarTopic, type TopicStatus } from "./grammar.ts";
import { rowKey } from "./quiz.ts";
import { dueLabel, isDue, wordStatus, type WordStatus } from "./srs.ts";
import type { StudyRow } from "./types.ts";

export interface TrainingDueCounts {
  words: number;
  grammar: number;
}

export function trainingDueCounts(data: PluginData, rows: StudyRow[], topics: GrammarTopic[], now = new Date()): TrainingDueCounts {
  return {
    words: rows.filter((row) => {
      const card = data.cards[rowKey(row)];
      return isDue(card, now) && (card?.reps ?? 0) > 0;
    }).length,
    grammar: dueTopics(topics, data.grammar, now).length,
  };
}

export type NextTraining =
  | { kind: "due"; counts: TrainingDueCounts }
  | { kind: "scheduled"; at: Date; label: string }
  | { kind: "none" };

export function nextTraining(data: PluginData, rows: StudyRow[], topics: GrammarTopic[], now = new Date()): NextTraining {
  const counts = trainingDueCounts(data, rows, topics, now);
  if (counts.words + counts.grammar > 0) return { kind: "due", counts };

  let earliest = Infinity;
  for (const row of rows) {
    const card = data.cards[rowKey(row)];
    const at = timestamp(card?.dueAt);
    if (card && card.reps > 0 && at && at > now) earliest = Math.min(earliest, at.getTime());
  }
  for (const topic of topics) {
    const progress = data.grammar[topic.id];
    const at = progress?.review ? timestamp(progress.card?.dueAt) : null;
    if (at && at > now) earliest = Math.min(earliest, at.getTime());
  }
  if (earliest === Infinity) return { kind: "none" };
  const at = new Date(earliest);
  const label = scheduleLabel(at, now);
  return { kind: "scheduled", at, label: calendarDays(at, now) <= 1 ? `${label} в ${clock.format(at)}` : label };
}

interface HistoryWord {
  key: string;
  row: StudyRow;
  status: WordStatus;
  nextReview: string | null;
}

export type HistoryEntry =
  | { kind: "words"; at: Date | null; words: HistoryWord[] }
  | { kind: "grammar"; at: Date; topic: GrammarTopic; status: TopicStatus; last?: number; best?: number; nextReview: string | null }
  | { kind: "materials"; at: Date; activityDate: string; course: CourseInfo; unit: CourseUnit; score: ReturnType<typeof unitScore> };

export interface HistoryDay {
  day: string | null;
  label: string;
  entries: HistoryEntry[];
}

export interface HistoryUnit {
  course: CourseInfo;
  unit: CourseUnit;
}

export function buildHistory(
  data: PluginData,
  rows: StudyRow[],
  topics: GrammarTopic[],
  units: HistoryUnit[],
  now = new Date(),
): HistoryDay[] {
  const entries: HistoryEntry[] = [];
  for (const topic of topics) {
    const p = data.grammar[topic.id];
    if (!p?.readAt && !p?.practicedAt) continue;
    const at = latestDate([p.readAt, p.practicedAt, p.card?.lastReviewAt]);
    if (!at) continue;
    const due = p.review ? timestamp(p.card?.dueAt) : null;
    entries.push({ kind: "grammar", at, topic, status: topicStatus(p, now), last: p.last, best: p.best, nextReview: due ? scheduleLabel(due, now) : null });
  }

  const wordGroups = new Map<string | null, Extract<HistoryEntry, { kind: "words" }>>();
  const seenWords = new Set<string>();
  for (const row of rows) {
    const key = rowKey(row);
    if (seenWords.has(key)) continue;
    seenWords.add(key);
    const card = data.cards[key];
    // A legacy card stores only the most recent review, which is the first if it has one review.
    const at = timestamp(data.added[key]) ?? (card?.reps === 1 ? timestamp(card.lastReviewAt) : null);
    const day = at ? dayKey(at) : null;
    let group = wordGroups.get(day);
    if (!group) {
      group = { kind: "words", at, words: [] };
      wordGroups.set(day, group);
    } else if (at && group.at && at > group.at) group.at = at;
    group.words.push({
      key,
      row,
      status: wordStatus(card),
      nextReview: card && card.reps > 0 && timestamp(card.dueAt) ? (isDue(card, now) ? "повторить сейчас" : dueLabel(card, now)) : null,
    });
  }
  entries.push(...wordGroups.values());

  for (const { course, unit } of units) {
    const p = data.materials[course.id]?.[unit.id];
    const at = latestDate([p?.readAt, ...Object.values(p?.ex ?? {}).map((result) => result.at)]);
    if (at) entries.push({ kind: "materials", at, activityDate: formatDate(at, now), course, unit, score: unitScore(unit, p) });
  }

  entries.sort((a, b) => (b.at?.getTime() ?? -Infinity) - (a.at?.getTime() ?? -Infinity));
  const days: HistoryDay[] = [];
  for (const entry of entries) {
    const day = entry.at ? dayKey(entry.at) : null;
    const group = days[days.length - 1];
    if (group?.day === day) group.entries.push(entry);
    else days.push({ day, label: entry.at ? historyDayLabel(entry.at, now) : "Раньше", entries: [entry] });
  }
  return days;
}

const dateWithoutYear = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long" });
const dateWithYear = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", year: "numeric" });
const clock = new Intl.DateTimeFormat("ru", { hour: "numeric", minute: "2-digit" });

function timestamp(value: string | null | undefined): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function latestDate(values: (string | null | undefined)[]): Date | null {
  let latest: Date | null = null;
  for (const value of values) {
    const at = timestamp(value);
    if (at && (!latest || at > latest)) latest = at;
  }
  return latest;
}

function calendarDays(at: Date, now: Date): number {
  const localMidnightAsUtc = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return (localMidnightAsUtc(at) - localMidnightAsUtc(now)) / 86_400_000;
}

function formatDate(at: Date, now: Date): string {
  return (at.getFullYear() === now.getFullYear() ? dateWithoutYear : dateWithYear).format(at);
}

function historyDayLabel(at: Date, now: Date): string {
  const days = calendarDays(at, now);
  if (days === 0) return "Сегодня";
  if (days === -1) return "Вчера";
  return formatDate(at, now);
}

function scheduleLabel(at: Date, now: Date): string {
  const days = calendarDays(at, now);
  if (days <= 0) return "сегодня";
  if (days === 1) return "завтра";
  if (days < 7) return `через ${days} ${days < 5 ? "дня" : "дней"}`;
  return formatDate(at, now);
}
