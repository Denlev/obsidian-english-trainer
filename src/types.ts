export type Pos = "noun" | "verb" | "adj" | "adv" | "phrase" | "other";

/** CEFR level; C1 means "C1 or above" (CEFR-J lists only A1–B2). */
export type Level = "A1" | "A2" | "B1" | "B2" | "C1";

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
  level?: Level;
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
  /** A word table from the user's own note (always free, words are already in the study list). */
  own?: boolean;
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
