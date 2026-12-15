import type { Language } from "./i18n/language.ts";
import { normalizeWord } from "./table.ts";
import type { Pack, WordEntry } from "./types.ts";

/** A dictionary word found by search, with the dictionary it comes from. */
export interface Found {
  entry: WordEntry;
  pack: Pack;
}

const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
const canonical = (s: string) => fold(s.normalize("NFC"));
export const withoutAccents = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");

/** How well `text` matches `q`: 0 exact, 1 starts with, 2 a word in it starts with, 3 contains; null — no match. */
function score(t: string, q: string): number | null {
  if (t === q) return 0;
  if (t.startsWith(q)) return 1;
  if (t.split(/[\s,;()/-]+/).some((w) => w.startsWith(q))) return 2;
  if (q.length >= 3 && t.includes(q)) return 3;
  return null;
}

/** Exact spelling outranks accent-tolerant matches. Within a grade, the headword and earlier equivalents win. */
export function wordMatcher(query: string): (entry: Pick<WordEntry, "word" | "translations">) => number {
  const q = canonical(query);
  const relaxedQuery = withoutAccents(q);
  return ({ word, translations }) => {
    if (!q) return 0;
    let best = Infinity;
    [word, ...translations].forEach((text, i) => {
      const value = canonical(text);
      const exact = score(value, q);
      const relaxed = exact === null ? score(withoutAccents(value), relaxedQuery) : null;
      const grade = exact ?? (relaxed === null ? Infinity : 4 + relaxed);
      best = Math.min(best, grade + i / (i + 1));
    });
    return best;
  };
}

/**
 * Finds words by headword or translation. Pass the user's dictionaries first to break ties.
 */
export function searchWords(packs: Pack[], query: string, limit = 30, language: Language = "ru"): Found[] {
  const q = fold(query);
  if (!q) return [];
  const russian = language === "ru" && /[а-я]/.test(q);
  const hits: (Found & { score: number; order: number })[] = [];
  const seen = new Set<string>();
  const match = wordMatcher(query);
  let order = 0;
  for (const pack of packs) {
    for (const entry of pack.words) {
      const key = normalizeWord(entry.word);
      if (seen.has(key)) continue;
      // Russian: the main (first) translation matching counts more than a later one.
      const best = language !== "ru" ? match(entry) : russian
        ? Math.min(...entry.translations.map((text, i) => (score(fold(text), q) ?? Infinity) * 10 + i))
        : (score(fold(entry.word), q) ?? Infinity) * 100;
      if (!Number.isFinite(best)) continue;
      if (language === "ru") seen.add(key);
      hits.push({ entry, pack, score: best, order: order++ });
    }
  }
  hits.sort((a, b) => a.score - b.score || (russian ? 0 : a.entry.word.length - b.entry.word.length) || a.order - b.order);
  if (language === "ru") return hits.slice(0, limit).map(({ entry, pack }) => ({ entry, pack }));
  return hits.filter(({ entry }) => {
    const key = normalizeWord(entry.word);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, limit).map(({ entry, pack }) => ({ entry, pack }));
}
