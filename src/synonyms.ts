import data from "../data/phrasal/synonyms.json" with { type: "json" };
import { PHRASAL_PACKS } from "./packs/index.ts";
import { checkTyped } from "./quiz.ts";
import { normalizeWord } from "./table.ts";

export interface Synonym {
  text: string;
  /** Noticeably more formal than the phrasal verb. */
  formal: boolean;
}

/**
 * Simple English equivalents of phrasal verbs: one string per sense, in the order of the pack's senses.
 * "delay, postpone*" is two synonyms, the second more formal; "" means there is no simple one.
 */
const SYNONYMS = data as Record<string, string[]>;

const parse = (text: string): Synonym[] => text.split(", ").filter(Boolean).map((s) => ({ text: s.replace("*", ""), formal: s.endsWith("*") }));

const plain = (definition: string) => definition.replaceAll("**", "").trim();

/** Synonyms by word and English definition, so a table row finds them by its own text whatever its order. */
const BY_DEFINITION = new Map(PHRASAL_PACKS.flatMap(({ words }) => words.flatMap(({ word, senses }) =>
  senses.map(({ en }, i) => [`${normalizeWord(word)}|${plain(en)}`, parse(SYNONYMS[word]?.[i] ?? "")] as const))));

export function synonymsOf(word: string, definition: string): Synonym[] {
  return BY_DEFINITION.get(`${normalizeWord(word)}|${plain(definition)}`) ?? [];
}

/** The learner typed a one-word equivalent ("continue") where the phrasal verb ("carry on") was asked. */
export function isSynonym(typed: string, word: string): boolean {
  const answer = typed.trim().replace(/^to\s+/i, "");
  return (SYNONYMS[normalizeWord(word)] ?? []).flatMap(parse).some(({ text }) => checkTyped(answer, text) !== "wrong");
}

/** "carry on" → "c____ o_". */
export const letterHint = (word: string): string => word.replace(/[a-z]+/gi, (part) => part[0] + "_".repeat(part.length - 1));
