import type { PluginData } from "./data.ts";
import type { GrammarProgress, GrammarTopic } from "./grammar.ts";
import type { StoredCard } from "./srs.ts";
import type { Grade, Level, Pack, StudyRow, WordEntry } from "./types.ts";

/** "words" is the word table inside the plugin; "study" opens its note. */
export type Page = "home" | "learn" | "grammar" | "words" | "study" | "train";

/** How a page opens: as a step of the daily lesson. */
export interface PageIntent {
  /** Opened as a step of "Занятие на сегодня". */
  daily?: boolean;
  /** Grammar: open this topic. */
  topic?: string;
  /** Learn New Words (daily lesson): start with this dictionary. */
  pack?: string;
  /** Training: train just these words (keys from rowKey), e.g. a filter of the word table. */
  words?: string[];
}

/** What the views need from the plugin. The browser harness implements it in memory. */
export interface Ctx {
  readonly data: PluginData;
  readonly packs: Pack[];
  isUnlocked(pack: Pack): boolean;
  /** Grammar topics, easy to hard. */
  readonly grammar: GrammarTopic[];
  /** A1 topics are free; the rest open with the one-time purchase. */
  isTopicUnlocked(topic: GrammarTopic): boolean;
  /** Renders Markdown (a grammar article) into el; returns a cleanup function. */
  renderMarkdown(markdown: string, el: HTMLElement): Promise<() => void>;
  markGrammarRead(id: string): void;
  /** Records a practice (after the article) or a review in training; schedules the next review. */
  recordGrammar(id: string, result: { correct: number; total: number; shown: number[]; practice: boolean }): GrammarProgress;
  /** Turns reviews of a topic in training on or off. */
  setGrammarReview(id: string, on: boolean): void;
  readStudyRows(): Promise<StudyRow[]>;
  /** Words to train: the word table plus words from the user's own tables sent to training. */
  readTrainRows(): Promise<StudyRow[]>;
  /** Sends a word from the user's own table to training without changing any note. */
  addToTraining(word: string): Promise<void>;
  /** The user's own tables as topics for Learn New Words. */
  readOwnPacks(): Promise<Pack[]>;
  /** Adds a word to the word table. */
  addToStudy(entry: WordEntry): Promise<"added" | "exists">;
  /** Records a training answer; returns the new schedule. */
  review(word: string, grade: Grade): Promise<StoredCard>;
  markSeen(packId: string, word: string): Promise<void>;
  markKnown(word: string): Promise<void>;
  resetPack(packId: string): Promise<void>;
  /** Chooses which word levels Learn New Words shows. */
  setLevels(levels: Level[]): void;
  /** Word order for the user's own tables in Learn New Words. */
  setOwnOrder(order: "sequential" | "random"): void;
  /** Pronounces English text; slow for dictation replays. */
  speak(text: string, slow?: boolean): void;
  open(page: Page, intent?: PageIntent): void;
  openSettings(): void;
  showUnlock(): void;
  notice(message: string): void;
  /** Saves plugin data without notifying views (for values views record themselves). */
  persist(): void;
  /** Subscribes to data changes; returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
}
