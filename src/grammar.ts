import type { GrammarPicture } from "./grammar-pictures.ts";
import type { LabelKey } from "./i18n/index.ts";
import { today, type PluginData } from "./data.ts";
import { shuffle } from "./quiz.ts";
import type { Srs, StoredCard } from "./srs.ts";
import type { Grade, Level } from "./types.ts";

/**
 * Grammar topics: a short article, then practice. Topics the user practised come back in
 * training on an FSRS schedule (spaced retrieval practice), mixed in between word cards
 * (interleaving). Review items lean on production (typing, word order, error correction),
 * which is harder than picking an option and is remembered better.
 */

export type GrammarCategory =
  | "tenses"
  | "verbs"
  | "modals"
  | "conditionals"
  | "passive"
  | "reported"
  | "questions"
  | "nouns"
  | "pronouns"
  | "adjectives"
  | "prepositions"
  | "clauses"
  | "other";

export const CATEGORY_LABEL: Record<GrammarCategory, LabelKey> = {
  tenses: "categoryTenses",
  verbs: "categoryVerbs",
  modals: "categoryModals",
  conditionals: "categoryConditionals",
  passive: "categoryPassive",
  reported: "categoryReported",
  questions: "categoryQuestions",
  nouns: "categoryNouns",
  pronouns: "categoryPronouns",
  adjectives: "categoryAdjectives",
  prepositions: "categoryPrepositions",
  clauses: "categoryClauses",
  other: "categoryOther",
};

export const CATEGORIES = Object.keys(CATEGORY_LABEL) as GrammarCategory[];

/** Gap fill with options. `q` has one "___". */
export interface ChoiceEx {
  type: "choice";
  q: string;
  options: string[];
  answer: number;
  explain: string;
  ru?: string;
}

/** Gap fill typed by the user. `q` has one "___"; `hint` is shown next to the gap, e.g. "not / like". */
export interface InputEx {
  type: "input";
  q: string;
  hint?: string;
  answers: string[];
  explain: string;
  ru?: string;
}

/** Put the words in order. `answer` is the sentence; `words` are its words without punctuation (commas are shown in the answer). */
export interface OrderEx {
  type: "order";
  words: string[];
  answer: string;
  explain: string;
  ru?: string;
}

/** Find the mistake: `wrong` is the one wrong word of `q`, `correct` the fixed sentence. */
export interface FixEx {
  type: "fix";
  q: string;
  wrong: string;
  correct: string;
  explain: string;
  ru?: string;
}

/** A question about a drawing: choose the word for the picture ("word"), or the picture for the sentence ("image", options are drawings). */
export interface PictureEx {
  type: "picture";
  mode: "word" | "image";
  q: string;
  /** The right word for the gap and the drawing of it. */
  word: string;
  draw: string;
  options: string[];
  answer: number;
  explain: string;
  ru?: string;
}

export type Exercise = (ChoiceEx | InputEx | OrderEx | FixEx | PictureEx) & { unavailable?: boolean };

export interface GrammarTopic {
  id: string;
  title: string;
  titleEn: string;
  level: Level;
  category: GrammarCategory;
  summary: string;
  /** CEFR-J Grammar Profile item IDs the topic covers. */
  sources: string[];
  /** Markdown, Russian with English examples. */
  article: string;
  keyPoints: string[];
  /** Drawings shown above the article and used in picture questions. */
  pictures?: GrammarPicture[];
  exercises: Exercise[];
}

/** What the plugin remembers about a topic. */
export interface GrammarProgress {
  readAt?: string;
  practicedAt?: string;
  /** Last and best practice score, percent. */
  last?: number;
  best?: number;
  /** Bring the topic back in training. */
  review: boolean;
  card?: StoredCard;
  /** Exercises shown recently (indexes), so reviews use fresh sentences. */
  recent?: number[];
  /** Exercises answered wrong the last time they were shown (indexes): they come back first. */
  missed?: number[];
}

export interface GrammarResult {
  correct: number;
  total: number;
  shown: number[];
  /** Shown exercises whose first answer was wrong. */
  missed?: number[];
  practice: boolean;
}

export const GAP = "___";
export const PRACTICE_SIZE = 10;
export const REVIEW_SIZE = 3;
/** Topics mixed into one training session at most. */
export const REVIEW_TOPICS_PER_SESSION = 3;

export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?,;:]+$/, "")
    .trim();
}

export function checkInput(typed: string, answers: string[]): boolean {
  const t = normalizeAnswer(typed);
  return t !== "" && answers.some((a) => normalizeAnswer(a) === t);
}

/** Sentence of an order exercise without commas and dashes: the words are given without them. */
function orderKey(s: string): string {
  return normalizeAnswer(s.replace(/[,;—–]/g, " "));
}

/** Word order is right when the words read the same (case and punctuation aside). */
export function checkOrder(picked: string[], answer: string): boolean {
  return orderKey(picked.join(" ")) === orderKey(answer);
}

/** Shuffled words for an order exercise, never already in the right order. */
export function orderTokens(ex: OrderEx): string[] {
  if (ex.words.length < 2) return [...ex.words];
  for (let i = 0; i < 10; i++) {
    const s = shuffle(ex.words);
    if (!checkOrder(s, ex.answer)) return s;
  }
  return [...ex.words].reverse();
}

/** Final punctuation of the answer, shown after the built sentence. */
export function finalPunct(answer: string): string {
  return /[.!?]+$/.exec(answer.trim())?.[0] ?? "";
}

export function bareToken(token: string): string {
  return normalizeAnswer(token.replace(/^[("'«]+|[)"'».,!?;:]+$/g, ""));
}

export function fixTokens(q: string): string[] {
  return q.split(/\s+/).filter(Boolean);
}

export function isWrongToken(token: string, ex: FixEx): boolean {
  return bareToken(token) === bareToken(ex.wrong);
}

const PRACTICE_MIX: [Exercise["type"], number][] = [
  ["choice", 4],
  ["fix", 2],
  ["order", 2],
  ["input", 2],
];

/** Topics with drawings: the pictures take the place of some easier questions. */
const PICTURE_MIX: [Exercise["type"], number][] = [
  ["picture", 3],
  ["choice", 2],
  ["fix", 1],
  ["order", 2],
  ["input", 2],
];

const missedFirst = (indexes: number[], missed: number[]): number[] =>
  [...indexes.filter((i) => missed.includes(i)), ...indexes.filter((i) => !missed.includes(i))];

/** Indexes of exercises for the practice after the article: easy types first, then production. */
export function pickPractice(topic: GrammarTopic, missed: number[] = [], n = PRACTICE_SIZE): number[] {
  const byType = (type: Exercise["type"]) => missedFirst(shuffle(topic.exercises.map((e, i) => [e, i] as const).filter(([e]) => e.type === type && !e.unavailable).map(([, i]) => i)), missed);
  const mix = topic.exercises.some((e) => e.type === "picture") ? PICTURE_MIX : PRACTICE_MIX;
  const picked: number[] = [];
  for (const [type, count] of mix) picked.push(...byType(type).slice(0, count));
  const rest = missedFirst(shuffle(topic.exercises.map((_, i) => i).filter((i) => !topic.exercises[i].unavailable && !picked.includes(i))), missed);
  while (picked.length < n && rest.length) picked.push(rest.shift()!);
  const rank = (i: number) => mix.findIndex(([t]) => t === topic.exercises[i].type);
  return picked.slice(0, n).sort((a, b) => rank(a) - rank(b));
}

/**
 * Indexes for a review in training: past mistakes first (the latest ones, with one place left for a
 * new sentence), then fresh sentences, mostly production types.
 */
export function pickReview(topic: GrammarTopic, { recent = [], missed = [] }: Pick<GrammarProgress, "recent" | "missed"> = {}, n = REVIEW_SIZE): number[] {
  const all = topic.exercises.map((_, i) => i).filter((i) => !topic.exercises[i].unavailable);
  const recognition = (i: number) => topic.exercises[i].type === "choice" || topic.exercises[i].type === "picture";
  const again: number[] = [];
  for (const i of [...missed].reverse()) {
    if (again.length < n - 1 && all.includes(i) && !(recognition(i) && again.some(recognition))) again.push(i);
  }
  return [...again, ...pickFresh(all.filter((i) => !again.includes(i)), recent, recognition, n - again.length, again.some(recognition))];
}

function pickFresh(all: number[], recent: number[], recognition: (i: number) => boolean, n: number, writtenOnly: boolean): number[] {
  const fresh = all.filter((i) => !recent.includes(i));
  const pool = fresh.length >= n ? fresh : all;
  const productive = shuffle(pool.filter((i) => !recognition(i)));
  const choice = shuffle(pool.filter(recognition));
  const choices = writtenOnly ? 0 : 1;
  const picked = [...productive.slice(0, n - choices), ...choice.slice(0, choices)];
  for (const i of [...productive.slice(n - choices), ...choice.slice(choices)]) if (picked.length < n) picked.push(i);
  return shuffle(picked.slice(0, n));
}

/** Remembers shown exercises; keeps the last two thirds of the topic so reviews rotate. */
export function rememberShown(progress: GrammarProgress, shown: number[], total: number): void {
  const keep = Math.max(REVIEW_SIZE, Math.floor((total * 2) / 3));
  progress.recent = [...(progress.recent ?? []).filter((i) => !shown.includes(i)), ...shown].slice(-keep);
}

/** A right answer clears an old mistake; a wrong one adds it. */
export function rememberMissed(progress: GrammarProgress, shown: number[], missed: number[] = []): void {
  const left = [...(progress.missed ?? []).filter((i) => !shown.includes(i)), ...missed];
  if (left.length) progress.missed = left;
  else delete progress.missed;
}

export function gradeFrom(correct: number, total: number): Grade {
  if (total === 0) return "good";
  const r = correct / total;
  return r >= 0.9 ? "good" : r >= 0.6 ? "hard" : "again";
}

export type TopicStatus = "new" | "read" | "practiced" | "due";

export function topicStatus(p: GrammarProgress | undefined, now = new Date()): TopicStatus {
  if (!p) return "new";
  if (p.review && p.card && new Date(p.card.dueAt).getTime() <= now.getTime()) return "due";
  if (p.practicedAt) return "practiced";
  return p.readAt ? "read" : "new";
}

/** Topics to bring back in training today, most overdue first. */
export function dueTopics(topics: GrammarTopic[], progress: Record<string, GrammarProgress>, now = new Date()): GrammarTopic[] {
  return topics
    .filter((t) => topicStatus(progress[t.id], now) === "due")
    .sort((a, b) => new Date(progress[a.id].card!.dueAt).getTime() - new Date(progress[b.id].card!.dueAt).getTime());
}

/** Sentence of an exercise as plain text (for lists and the error-correction answer). */
export function exerciseText(ex: Exercise): string {
  if (ex.type === "choice") return ex.q.replace(GAP, ex.options[ex.answer]);
  if (ex.type === "picture") return ex.q.replace(GAP, ex.word);
  if (ex.type === "input") return ex.q.replace(GAP, ex.answers[0]);
  if (ex.type === "order") return ex.answer;
  return ex.correct;
}

/**
 * Saves a practice or review of a topic: one FSRS review graded by the share of right answers,
 * the shown exercises and, for practice, the score. Answers count in the day's activity.
 */
export function recordGrammar(
  data: PluginData,
  srs: Srs,
  topic: GrammarTopic,
  result: GrammarResult,
  now = new Date(),
): GrammarProgress {
  const p = (data.grammar[topic.id] ??= { review: true });
  const previous = p.card;
  const card = srs.review(previous, gradeFrom(result.correct, result.total), now);
  const reps = previous?.reps ?? 0;
  const earlyInterval = [1, 3, 7][reps];
  if (earlyInterval !== undefined) {
    // Bring a new rule back tomorrow, then keep early reviews close while FSRS can
    // still bring weaker rules back sooner. Only update the date on a new answer.
    const reviewedAt = new Date(card.lastReviewAt ?? now);
    const due = new Date(reviewedAt);
    due.setDate(due.getDate() + earlyInterval);
    if (reps === 0 || due.getTime() < Date.parse(card.dueAt)) {
      card.dueAt = due.toISOString();
      card.scheduledDays = (due.getTime() - reviewedAt.getTime()) / 86_400_000;
    }
  }
  p.card = card;
  rememberShown(p, result.shown, topic.exercises.length);
  rememberMissed(p, result.shown, result.missed);
  if (result.practice) {
    if (!p.practicedAt) today(data, now).grammarNew = topic.id;
    const score = result.total ? Math.round((result.correct / result.total) * 100) : 0;
    p.last = score;
    p.best = Math.max(p.best ?? 0, score);
    p.practicedAt = now.toISOString();
    p.readAt ??= now.toISOString();
  }
  const day = today(data, now);
  day.reviewed += result.total;
  day.correct += result.correct;
  return p;
}

/** Takes one exercise from each topic in turn, so the same rule is not asked twice in a row. */
export function roundRobin<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/** Spreads extra items evenly between the main ones (grammar between word cards). */
export function interleave<T>(main: T[], extra: T[]): T[] {
  if (!extra.length) return [...main];
  if (!main.length) return [...extra];
  const out: T[] = [];
  const step = (main.length + 1) / (extra.length + 1);
  let e = 0;
  for (let i = 0; i < main.length; i++) {
    while (e < extra.length && Math.round(step * (e + 1)) <= i) out.push(extra[e++]);
    out.push(main[i]);
  }
  while (e < extra.length) out.push(extra[e++]);
  return out;
}
