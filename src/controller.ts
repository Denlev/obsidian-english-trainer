import type { PluginData } from "./data.ts";
import type { StoredCard } from "./srs.ts";
import type { Grade, Level, Pack, StudyRow, WordEntry } from "./types.ts";

export type Page = "home" | "learn" | "study" | "train";

/** What the views need from the plugin. The browser harness implements it in memory. */
export interface Ctx {
  readonly data: PluginData;
  readonly packs: Pack[];
  isUnlocked(pack: Pack): boolean;
  readStudyRows(): Promise<StudyRow[]>;
  /** Words to train: Study Words plus words from the user's own tables sent to training. */
  readTrainRows(): Promise<StudyRow[]>;
  /** Sends a word from the user's own table to training without changing any note. */
  addToTraining(word: string): Promise<void>;
  /** The user's own tables as topics for Learn New Words. */
  readOwnPacks(): Promise<Pack[]>;
  /** Adds a word to the Study Words table. */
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
  speak(text: string): void;
  open(page: Page): void;
  openSettings(): void;
  showUnlock(): void;
  notice(message: string): void;
  /** Saves plugin data without notifying views (for values views record themselves). */
  persist(): void;
  /** Subscribes to data changes; returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
}
