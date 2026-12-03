import { levelOf as cefrLevel, LEVELS } from "./levels.ts";
import { wordStatus, type StoredCard } from "./srs.ts";
import { normalizeWord } from "./table.ts";
import type { Level, Pack, StudyRow } from "./types.ts";

/**
 * Vocabulary size estimate.
 * Every word the user was tested on gets a score: 1 = known, 0.5 = still learning, 0 = unknown.
 * For each CEFR level the share of known words is multiplied by the typical number of words
 * at that level; levels without enough answers are extrapolated from their neighbours.
 */

/** Typical number of words a learner adds at each level (cumulative ≈ 750 / 1500 / 2500 / 4000 / 8000). */
export const LEVEL_SIZE: Record<Level, number> = { A1: 750, A2: 750, B1: 1000, B2: 1500, C1: 4000 };

/** Fewer answers than this on a level are not trusted on their own. */
const MIN_SAMPLE = 8;

export interface Sample {
  level: Level;
  score: number;
}

export interface Persona {
  min: number;
  cefr: string;
  who: string;
  can: string;
}

export const PERSONAS: Persona[] = [
  { min: 0, cefr: "A0", who: "новичка", can: "первые слова и фразы" },
  { min: 300, cefr: "A1", who: "туриста", can: "заказать еду, спросить дорогу" },
  { min: 1000, cefr: "A2", who: "путешественника", can: "простые разговоры на бытовые темы" },
  { min: 2000, cefr: "B1", who: "уверенного пользователя", can: "переписка, сериалы с субтитрами" },
  { min: 3500, cefr: "B2", who: "специалиста, работающего на английском", can: "встречи, статьи, фильмы" },
  { min: 6000, cefr: "C1", who: "свободно владеющего языком", can: "книги и фильмы без перевода" },
  { min: 9000, cefr: "C2", who: "образованного носителя", can: "почти любой текст" },
];

export interface Estimate {
  /** Rounded estimate, never presented as an exact count. */
  words: number;
  persona: Persona;
  /** How many answers the estimate is based on. */
  sample: number;
  /** Share of known words per level (null where there were no answers). */
  byLevel: Record<Level, number | null>;
}

export function roundApprox(n: number): number {
  if (n < 100) return Math.round(n / 10) * 10;
  if (n < 1000) return Math.round(n / 50) * 50;
  return Math.round(n / 100) * 100;
}

export function personaFor(words: number): Persona {
  return [...PERSONAS].reverse().find((p) => words >= p.min) ?? PERSONAS[0];
}

export function estimateVocabulary(samples: Sample[]): Estimate {
  const sum: Record<string, number> = {};
  const count: Record<string, number> = {};
  for (const s of samples) {
    sum[s.level] = (sum[s.level] ?? 0) + s.score;
    count[s.level] = (count[s.level] ?? 0) + 1;
  }
  const measured = LEVELS.map((l) => (count[l] ? sum[l] / count[l] : null));
  const trusted = LEVELS.map((l, i) => ((count[l] ?? 0) >= MIN_SAMPLE ? measured[i] : null));

  const ratio = LEVELS.map((_, i) => {
    if (trusted[i] !== null) return trusted[i] as number;
    // A harder level the user knows well implies the easier ones are known too.
    const above = trusted.slice(i + 1).find((r) => r !== null);
    if (above !== undefined && above !== null) return Math.max(above, 0.9);
    // Otherwise fade out from the nearest easier level: each harder step keeps about a third.
    for (let j = i - 1; j >= 0; j--) if (trusted[j] !== null) return (trusted[j] as number) * 0.35 ** (i - j);
    // Few answers anywhere: use the raw share, weighted down.
    return measured[i] !== null ? (measured[i] as number) * 0.5 : 0;
  });

  const raw = LEVELS.reduce((acc, l, i) => acc + ratio[i] * LEVEL_SIZE[l], 0);
  const words = roundApprox(raw);
  return {
    words,
    persona: personaFor(words),
    sample: samples.length,
    byLevel: Object.fromEntries(LEVELS.map((l, i) => [l, measured[i]])) as Record<Level, number | null>,
  };
}

/** Collects answers from Learn New Words, "I know this word" and training progress. */
export function collectSamples(input: {
  packs: Pack[];
  seen: Record<string, string[]>;
  known: string[];
  cards: Record<string, StoredCard>;
  rows: StudyRow[];
}): Sample[] {
  const levelOf = new Map<string, Level>();
  for (const p of input.packs) for (const w of p.words) if (w.level) levelOf.set(normalizeWord(w.word), w.level);

  const score = new Map<string, number>();
  const inStudy = new Set(input.rows.map((r) => normalizeWord(r.word)));
  const seenAll = new Set(Object.values(input.seen).flat());
  // Answered correctly in Learn New Words: seen there and not sent to the study list.
  for (const w of seenAll) if (!inStudy.has(w)) score.set(w, 1);
  // Words in the study tables: learned = known, in progress = half. Without training history
  // a word counts as unknown only if the user got it wrong in a test; words from the user's
  // own tables that were never trained here say nothing either way.
  for (const key of inStudy) {
    const card = input.cards[key];
    if (card && card.reps > 0) {
      const status = wordStatus(card);
      score.set(key, status === "learned" ? 1 : 0.5);
    } else if (seenAll.has(key)) {
      score.set(key, 0);
    }
  }
  for (const w of input.known) score.set(w, 1);

  const out: Sample[] = [];
  for (const [w, s] of score) {
    // Words outside CEFR-J (often rare ones from the user's own tables) count as C1+.
    const level = levelOf.get(w) ?? cefrLevel(w) ?? "C1";
    if (level) out.push({ level, score: s });
  }
  return out;
}
