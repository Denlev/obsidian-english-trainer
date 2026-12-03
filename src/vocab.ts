import { levelOf as cefrLevel, LEVELS } from "./levels.ts";
import { wordStatus, type StoredCard } from "./srs.ts";
import { normalizeWord } from "./table.ts";
import type { Level, Pack, StudyRow } from "./types.ts";

/**
 * "Знаю N слов": an exact count, not an estimate.
 * A word is known when the user marked it "Знаю", answered it right in a test,
 * or learned it in training (FSRS expects to remember it for three weeks).
 * Words being trained that are not learned yet are counted separately.
 */

export interface KnownCount {
  known: number;
  learning: number;
  byLevel: Record<Level, number>;
}

/** Round numbers to aim for next. */
export const MILESTONES = [25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 3000, 4000, 5000, 7500, 10000];

export function nextMilestone(n: number): { prev: number; next: number | null } {
  const next = MILESTONES.find((m) => m > n) ?? null;
  const prev = [...MILESTONES].reverse().find((m) => m <= n) ?? 0;
  return { prev, next };
}

export function countKnown(input: {
  packs: Pack[];
  seen: Record<string, string[]>;
  known: string[];
  cards: Record<string, StoredCard>;
  rows: StudyRow[];
}): KnownCount {
  const levelOf = new Map<string, Level>();
  for (const p of input.packs) for (const w of p.words) if (w.level) levelOf.set(normalizeWord(w.word), w.level);
  const inStudy = new Set(input.rows.map((r) => normalizeWord(r.word)));

  const known = new Set<string>(input.known);
  // Answered right in Learn New Words: seen there and not sent to the study list.
  for (const list of Object.values(input.seen)) for (const w of list) if (!inStudy.has(w)) known.add(w);
  const learning = new Set<string>();
  for (const [w, card] of Object.entries(input.cards)) {
    if (!card || card.reps === 0) continue;
    if (wordStatus(card) === "learned") known.add(w);
    else learning.add(w);
  }
  for (const w of known) learning.delete(w);

  const byLevel = Object.fromEntries(LEVELS.map((l) => [l, 0])) as Record<Level, number>;
  for (const w of known) byLevel[levelOf.get(w) ?? cefrLevel(w) ?? "C1"]++;
  return { known: known.size, learning: learning.size, byLevel };
}
