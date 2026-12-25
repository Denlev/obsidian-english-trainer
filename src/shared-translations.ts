import { checkTyped, plainTranslation, rowKey, type TypedResult } from "./quiz.ts";
import { normalizeWord } from "./table.ts";
import type { StudyRow, WordEntry } from "./types.ts";

type Translated = Pick<WordEntry, "word" | "translations" | "glossLanguage">;

const languageOf = ({ glossLanguage }: Pick<Translated, "glossLanguage">) => glossLanguage ?? "ru";

/** One spelling for equal translations. German keeps its capitals: "Leben" is life, "leben" is to live. */
function normalize(text: string, language: string): string {
  const same = text.normalize("NFC").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  return language === "de" ? same : same.toLowerCase().replace(/ё/g, "е");
}

/** Finds the English words that share a translation, so an answer that fits what is asked is never a mistake. */
export class SharedTranslations {
  /** Language and translation without its note in brackets → the words that have it. */
  private readonly words = new Map<string, { word: string; full: string }[]>();

  constructor(entries: Iterable<Translated>) {
    for (const entry of entries) {
      for (const { key, full } of this.keys(entry)) {
        const found = this.words.get(key);
        if (found) found.push({ word: entry.word, full });
        else this.words.set(key, [{ word: entry.word, full }]);
      }
    }
  }

  private keys(entry: Translated): { key: string; plain: string; full: string }[] {
    const language = languageOf(entry);
    return entry.translations.filter((text) => text.trim()).map((text) => {
      const plain = normalize(plainTranslation(text), language);
      return { key: `${language}|${plain}`, plain, full: normalize(text, language) };
    });
  }

  /** Other words with a translation of this row, by normalized word. Different notes in brackets mean different translations. */
  of(row: StudyRow): Map<string, string> {
    const own = rowKey(row);
    const shared = new Map<string, string>();
    for (const { key, plain, full } of this.keys(row)) {
      for (const other of this.words.get(key) ?? []) {
        const word = normalizeWord(other.word);
        if (word !== own && !shared.has(word) && (other.full === full || other.full === plain || full === plain)) shared.set(word, other.word);
      }
    }
    return shared;
  }
}

/** The word the learner typed instead of the one asked, if it shares a translation with it. */
export function typedShared(typed: string, shared: Map<string, string>): { word: string; result: TypedResult } | null {
  const answer = typed.trim().replace(/^to\s+(?=\S)/i, "");
  const exact = shared.get(normalizeWord(answer));
  if (exact) return { word: exact, result: "correct" };
  for (const word of shared.values()) {
    const result = checkTyped(answer, word);
    if (result !== "wrong") return { word, result };
  }
  return null;
}
