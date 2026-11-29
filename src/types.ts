export type Pos = "noun" | "verb" | "adj" | "adv" | "phrase" | "other";

/** One meaning of a word: English explanation plus its Russian translation. */
export interface Sense {
  en: string;
  ru: string;
}

export interface Example {
  en: string;
  ru: string;
}

/** A word from a topic dictionary (pack). */
export interface WordEntry {
  word: string;
  ipa?: string;
  pos?: Pos;
  translations: string[];
  senses: Sense[];
  examples: Example[];
}

export interface Pack {
  id: string;
  title: string;
  emoji: string;
  description: string;
  /** Free packs are always available; the rest open with the one-time purchase. */
  free: boolean;
  words: WordEntry[];
}

/** A row of the Study Words table, parsed from Markdown. */
export interface StudyRow {
  word: string;
  translations: string[];
  /** Explanation cell split into display lines. */
  explanation: string[];
  examples: Example[];
  n: number | null;
}

export type Grade = "again" | "hard" | "good";
