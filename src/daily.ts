import { today, type PluginData } from "./data.ts";
import { dueTopics, REVIEW_TOPICS_PER_SESSION, type GrammarTopic } from "./grammar.ts";
import { byLevels } from "./levels.ts";
import { rowKey } from "./quiz.ts";
import { isDue } from "./srs.ts";
import { normalizeWord } from "./table.ts";
import type { Pack, StudyRow } from "./types.ts";

/**
 * "Занятие на сегодня": one button that runs the day's plan — first the reviews (words and
 * grammar due today, plus new cards up to the daily limit), then a few new words from the
 * dictionary the user is working through.
 */

/** New words to test in Learn New Words per daily lesson. */
export const DAILY_QUIZ = 10;

export interface DailyPlan {
  /** Cards due for review. */
  reviews: number;
  /** New cards from the study list (up to the daily new-card limit). */
  fresh: number;
  /** Grammar topics due (at most the number mixed into one session). */
  grammar: number;
  /** New words still to test today. */
  quiz: number;
  /** Dictionary for the new words, null when everything available is done. */
  pack: Pack | null;
  minutes: number;
  /** Nothing left for today. */
  done: boolean;
  /** Something was already done today. */
  started: boolean;
}

/** Words of a dictionary not answered, marked known or already in the study list. */
export function remainingWords(pack: Pack, data: PluginData, studyKeys: Set<string>): number {
  const seen = new Set(data.seen[pack.id] ?? []);
  const known = new Set(data.known);
  return byLevels(pack.words, data.settings.levels).filter((w) => {
    const k = normalizeWord(w.word);
    return !seen.has(k) && !known.has(k) && !studyKeys.has(k);
  }).length;
}

/** The dictionary the user worked on last, or the first open one with words left. */
export function dailyPack(packs: Pack[], data: PluginData, studyKeys: Set<string>, isUnlocked: (p: Pack) => boolean): Pack | null {
  const usable = (p: Pack | undefined): p is Pack => !!p && isUnlocked(p) && remainingWords(p, data, studyKeys) > 0;
  const last = packs.find((p) => p.id === data.settings.dailyPack);
  if (usable(last)) return last;
  return packs.find(usable) ?? null;
}

export function dailyPlan(input: {
  data: PluginData;
  trainRows: StudyRow[];
  studyRows: StudyRow[];
  packs: Pack[];
  grammar: GrammarTopic[];
  isUnlocked: (p: Pack) => boolean;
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
  const quiz = pack ? Math.min(remainingWords(pack, data, studyKeys), Math.max(0, DAILY_QUIZ - (day.quizzed ?? 0))) : 0;
  const minutes = Math.max(1, Math.round((reviews + fresh) * 0.2 + grammar * 1.5 + quiz * 0.15));
  return {
    reviews,
    fresh,
    grammar,
    quiz,
    pack,
    minutes,
    done: reviews + fresh + grammar + quiz === 0,
    started: day.reviewed + (day.quizzed ?? 0) > 0,
  };
}
