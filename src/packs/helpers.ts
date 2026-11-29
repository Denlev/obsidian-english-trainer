import type { Pos, WordEntry } from "../types.ts";

type Pair = [en: string, ru: string];

/** Compact constructor for dictionary entries. */
export function w(word: string, ipa: string, pos: Pos, translations: string[], senses: Pair[], examples: Pair[]): WordEntry {
  return {
    word,
    ipa,
    pos,
    translations,
    senses: senses.map(([en, ru]) => ({ en, ru })),
    examples: examples.map(([en, ru]) => ({ en, ru })),
  };
}
