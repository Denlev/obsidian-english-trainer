import type { Language } from "./i18n/language.ts";
import { normalizeWord } from "./table.ts";
import type { Pack, WordEntry } from "./types.ts";

/** A dictionary word found by search, with the dictionary it comes from. */
export interface Found {
  entry: WordEntry;
  pack: Pack;
}

const fold = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();

/** How well `text` matches `q`: 0 exact, 1 starts with, 2 a word in it starts with, 3 contains; null — no match. */
function score(text: string, q: string): number | null {
  const t = fold(text);
  if (t === q) return 0;
  if (t.startsWith(q)) return 1;
  if (t.split(/[\s,;()/-]+/).some((w) => w.startsWith(q))) return 2;
  if (q.length >= 3 && t.includes(q)) return 3;
  return null;
}

/**
 * Finds words in the dictionaries: an English query matches the word, a Russian one its translations.
 * Each word is listed once, from the first dictionary that has it (pass the user's and open ones first).
 */
export function searchWords(packs: Pack[], query: string, limit = 30, language: Language = "ru"): Found[] {
  const q = fold(query);
  if (!q) return [];
  const russian = language === "ru" && /[а-я]/.test(q);
  const hits: (Found & { score: number; order: number })[] = [];
  const seen = new Set<string>();
  let order = 0;
  for (const pack of packs) {
    for (const entry of pack.words) {
      const key = normalizeWord(entry.word);
      if (seen.has(key)) continue;
      // Russian: the main (first) translation matching counts more than a later one.
      const wordMatch = score(entry.word, q);
      const meaningMatches = russian || language !== "ru" ? entry.translations.map((text, i) => {
        const match = score(text, q);
        return match === null ? null : match * (russian ? 10 : 100) + (russian ? 0 : 1) + i;
      }) : [];
      const scores = russian ? meaningMatches : [wordMatch === null ? null : wordMatch * 100, ...meaningMatches];
      const best = Math.min(...scores.filter((s): s is number => s !== null));
      if (!Number.isFinite(best)) continue;
      seen.add(key);
      hits.push({ entry, pack, score: best, order: order++ });
    }
  }
  hits.sort((a, b) => a.score - b.score || (russian ? 0 : a.entry.word.length - b.entry.word.length) || a.order - b.order);
  return hits.slice(0, limit).map(({ entry, pack }) => ({ entry, pack }));
}
