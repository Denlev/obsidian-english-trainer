import type { Pos, WordEntry } from "../types.ts";

type Pair = [en: string, ru: string];
type ExamplePair = [en: string, ru: string, sense?: number];

/** Compact constructor for dictionary entries. */
export function w(word: string, ipa: string, pos: Pos, translations: string[], senses: Pair[], examples: ExamplePair[]): WordEntry {
  return {
    word,
    ipa,
    pos,
    translations,
    senses: senses.map(([en, ru]) => ({ en, ru })),
    examples: examples.map(([en, ru, sense]) => ({ en, ru, ...(sense === undefined ? {} : { sense }) })),
  };
}
