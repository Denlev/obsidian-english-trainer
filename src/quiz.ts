import { normalizeWord } from "./table.ts";
import type { Pos, StudyRow, WordEntry } from "./types.ts";

export type Rng = () => number;

export function shuffle<T>(items: T[], rng: Rng = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е");

export interface Choice {
  options: string[];
  correctIndex: number;
}

/** Rough word stems, so "справляться" and "справиться" count as the same meaning. */
export function stems(text: string): string[] {
  return norm(text)
    .split(/[^a-zа-я0-9-]+/i)
    .filter((w) => w.length >= 4)
    .map((w) => w.slice(0, 5));
}

/**
 * Builds a 4-option question. Distractors come from `preferred` first (same topic and part of speech,
 * so the answer can't be guessed from the form), then from `fallback`. Options never repeat
 * and never coincide with any of the `exclude` texts (other meanings of the same word)
 * or share a word stem with them.
 */
export function buildChoice(
  correct: string,
  preferred: string[],
  fallback: string[],
  exclude: string[] = [],
  count = 4,
  rng: Rng = Math.random,
): Choice {
  const used = new Set([correct, ...exclude].map(norm));
  const taken = new Set([correct, ...exclude].flatMap(stems));
  const picked: string[] = [];
  for (const pool of [shuffle(preferred, rng), shuffle(fallback, rng)]) {
    for (const option of pool) {
      if (picked.length >= count - 1) break;
      const key = norm(option);
      const optionStems = stems(option);
      if (!key || used.has(key) || optionStems.some((st) => taken.has(st))) continue;
      used.add(key);
      optionStems.forEach((st) => taken.add(st));
      picked.push(option);
    }
  }
  const options = shuffle([correct, ...picked], rng);
  return { options, correctIndex: options.indexOf(correct) };
}

/** Text shown for a dictionary word as an answer option. */
export function translationLabel(translations: string[], max = 2): string {
  return translations.slice(0, max).join(", ");
}

/** Distractor pools for a dictionary word: same pack and part of speech first. */
export function entryPools(entry: WordEntry, pack: WordEntry[], others: WordEntry[]): { preferred: string[]; fallback: string[] } {
  const key = normalizeWord(entry.word);
  const samePos = (e: WordEntry, pos?: Pos) => !pos || !e.pos || e.pos === pos;
  const label = (e: WordEntry) => translationLabel(e.translations);
  const notSelf = (e: WordEntry) => normalizeWord(e.word) !== key;
  return {
    preferred: pack.filter((e) => notSelf(e) && samePos(e, entry.pos)).map(label),
    fallback: [...pack.filter(notSelf), ...others.filter(notSelf)].map(label),
  };
}

/** Finds the word (or a form of it: retains, blossomed, summoning) in a sentence. */
export function findWordForm(sentence: string, word: string): { start: number; end: number } | null {
  const w = word.trim();
  if (!w || w.includes(" ")) {
    const i = sentence.toLowerCase().indexOf(w.toLowerCase());
    return w && i >= 0 ? { start: i, end: i + w.length } : null;
  }
  const stem = w.length > 4 && /e$/i.test(w) ? w.slice(0, -1) : w;
  const re = new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[a-z]{0,4}\\b`, "i");
  const m = re.exec(sentence);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

/** Levenshtein distance, used to accept small typos as "almost right". */
export function editDistance(a: string, b: string): number {
  const s = norm(a);
  const t = norm(b);
  const dp = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (s[i - 1] === t[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[t.length];
}

export type TypedResult = "correct" | "typo" | "wrong";

export function checkTyped(input: string, word: string): TypedResult {
  const d = editDistance(input, word);
  if (d === 0) return "correct";
  if (word.length >= 5 && d === 1) return "typo";
  return "wrong";
}

export function rowKey(row: StudyRow): string {
  return normalizeWord(row.word);
}
