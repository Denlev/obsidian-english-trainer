import type { Ctx, Page, PageIntent } from "./controller.ts";
import { dayKey, today, type PluginData } from "./data.ts";
import { dueTopics, REVIEW_TOPICS_PER_SESSION, type GrammarTopic } from "./grammar.ts";
import { byLevels, LEVELS } from "./levels.ts";
import { rowKey } from "./quiz.ts";
import { isDue } from "./srs.ts";
import { normalizeWord } from "./table.ts";
import type { Pack, StudyRow } from "./types.ts";

/**
 * "Занятие на сегодня": one button runs the day's plan.
 *   1. Reviews: words and grammar due today, plus new cards up to the daily limit.
 *   2. New words: test words of the chosen dictionary until N unknown ones are found
 *      (known words don't count, so a dictionary that is too easy doesn't waste the step).
 *   3. Grammar (every day or every other day): the next new topic, article and practice.
 */

/** At most this many words are tested per day in step 2, even if few unknown ones turn up. */
export const DAILY_MAX_QUESTIONS = 60;

export interface DailyPlan {
  /** Cards due for review. */
  reviews: number;
  /** New cards from the study list (up to the daily new-card limit). */
  fresh: number;
  /** Grammar topics due (at most the number mixed into one session). */
  grammar: number;
  /** Unknown words to find today, and how many were found. */
  findGoal: number;
  found: number;
  /** Unknown words still to find (0 when the step is done). */
  toFind: number;
  /** Dictionary for the new words, null when everything available is done. */
  pack: Pack | null;
  /** Step 3: the new grammar topic for today, or null when the step is off or not due today. */
  topic: GrammarTopic | null;
  /** Step 3 is part of today's lesson (shown even when done). */
  grammarStep: boolean;
  /** A new grammar topic was practised today. */
  grammarDone: boolean;
  minutes: number;
  reviewDone: boolean;
  wordsDone: boolean;
  /** Nothing left for today. */
  done: boolean;
  /** Something was already done today. */
  started: boolean;
}

/** Words of a dictionary not answered, marked known or already being learned. */
export function remainingWords(pack: Pack, data: PluginData, studyKeys: Set<string>): number {
  const seen = new Set(data.seen[pack.id] ?? []);
  const known = new Set(data.known);
  // The user's own tables: their words are in the notes already; "learning" means joined training.
  const learning = pack.own ? new Set(data.trainOwn) : studyKeys;
  return byLevels(pack.words, data.settings.levels).filter((w) => {
    const k = normalizeWord(w.word);
    return !seen.has(k) && !known.has(k) && !learning.has(k);
  }).length;
}

/** The dictionary the user chose or worked on last, or the first open one with words left. */
export function dailyPack(packs: Pack[], data: PluginData, studyKeys: Set<string>, isUnlocked: (p: Pack) => boolean): Pack | null {
  const usable = (p: Pack | undefined): p is Pack => !!p && isUnlocked(p) && remainingWords(p, data, studyKeys) > 0;
  const last = packs.find((p) => p.id === data.settings.dailyPack);
  if (usable(last)) return last;
  return packs.find(usable) ?? null;
}

/** Grammar topics that can be the next new one: open, not practised yet, of the chosen levels. */
export function newTopics(grammar: GrammarTopic[], data: PluginData, isTopicUnlocked: (t: GrammarTopic) => boolean): GrammarTopic[] {
  const levels = new Set(data.settings.grammarLevels ?? LEVELS);
  return grammar.filter((t) => levels.has(t.level) && isTopicUnlocked(t) && !data.grammar[t.id]?.practicedAt);
}

/** The chosen topic if it is still new, otherwise the next one in order. */
export function dailyTopic(grammar: GrammarTopic[], data: PluginData, isTopicUnlocked: (t: GrammarTopic) => boolean): GrammarTopic | null {
  const list = newTopics(grammar, data, isTopicUnlocked);
  return list.find((t) => t.id === data.settings.dailyTopic) ?? list[0] ?? null;
}

export function dailyPlan(input: {
  data: PluginData;
  trainRows: StudyRow[];
  studyRows: StudyRow[];
  packs: Pack[];
  grammar: GrammarTopic[];
  isUnlocked: (p: Pack) => boolean;
  isTopicUnlocked?: (t: GrammarTopic) => boolean;
  now?: Date;
}): DailyPlan {
  const { data, trainRows } = input;
  const now = input.now ?? new Date();
  const day = today(data, now);
  let reviews = 0;
  let fresh = 0;
  for (const r of trainRows) {
    if (r.translations.length === 0) continue;
    const card = data.cards[rowKey(r)];
    if ((card?.reps ?? 0) === 0) fresh++;
    else if (isDue(card, now)) reviews++;
  }
  fresh = Math.min(fresh, Math.max(0, data.settings.dailyNewLimit - day.newWords));
  const grammar = Math.min(REVIEW_TOPICS_PER_SESSION, dueTopics(input.grammar, data.grammar, now).length);

  const studyKeys = new Set(input.studyRows.map((r) => normalizeWord(r.word)));
  const pack = dailyPack(input.packs, data, studyKeys, input.isUnlocked);
  const findGoal = data.settings.dailyFind ?? 10;
  const found = day.found ?? 0;
  const wordsDone = !pack || found >= findGoal || (day.quizzed ?? 0) >= DAILY_MAX_QUESTIONS;
  const toFind = wordsDone ? 0 : findGoal - found;

  // Step 3: a new topic every day or every other day (not if one was started yesterday).
  const mode = data.settings.dailyGrammar ?? "every2";
  const grammarDone = !!day.grammarNew;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const dueToday = mode === "daily" || (mode === "every2" && !data.days[dayKey(yesterday)]?.grammarNew);
  const topic = mode !== "off" && !grammarDone && dueToday ? dailyTopic(input.grammar, data, input.isTopicUnlocked ?? (() => true)) : null;
  const grammarStep = mode !== "off" && (grammarDone || !!topic);

  const reviewDone = reviews + fresh + grammar === 0;
  const minutes = Math.max(1, Math.round((reviews + fresh) * 0.2 + grammar * 1.5 + toFind * 0.4 + (topic ? 8 : 0)));
  return {
    reviews,
    fresh,
    grammar,
    findGoal,
    found,
    toFind,
    pack,
    topic,
    grammarStep,
    grammarDone,
    minutes,
    reviewDone,
    wordsDone,
    done: reviewDone && wordsDone && !topic,
    started: day.reviewed + (day.quizzed ?? 0) > 0,
  };
}

/** The plan for now, read through the plugin. */
export async function loadDailyPlan(ctx: Ctx): Promise<DailyPlan> {
  const [trainRows, studyRows, own] = await Promise.all([ctx.readTrainRows(), ctx.readStudyRows(), ctx.readOwnPacks()]);
  return dailyPlan({
    data: ctx.data,
    trainRows,
    studyRows,
    // Built-in dictionaries first, then the user's own tables.
    packs: [...ctx.packs, ...own],
    grammar: ctx.grammar,
    isUnlocked: (p) => ctx.isUnlocked(p),
    isTopicUnlocked: (t) => ctx.isTopicUnlocked(t),
  });
}

/** Steps of today's lesson (2 or 3). */
export function stepCount(plan: DailyPlan): number {
  return plan.grammarStep ? 3 : 2;
}

/** Where the lesson goes after `afterStep` (1 = reviews, 2 = new words); null when all is done. */
export function nextStep(plan: DailyPlan, afterStep: number): { page: Page; intent: PageIntent; label: string; step: number } | null {
  if (afterStep < 2 && !plan.wordsDone) return { page: "learn", intent: { daily: true }, label: "новые слова", step: 2 };
  if (afterStep < 3 && plan.topic) return { page: "grammar", intent: { daily: true }, label: "грамматика", step: 3 };
  return null;
}
