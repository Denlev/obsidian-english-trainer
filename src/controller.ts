import type { CourseInfo, CourseUnit } from "./course.ts";
import type { I18n, Language } from "./i18n/index.ts";
import type { LanguageProgressCallback, LanguageResult } from "./i18n/release-content.ts";
import type { PluginData, TrainFocus } from "./data.ts";
import type { GrammarProgress, GrammarResult, GrammarTopic } from "./grammar.ts";
import type { StoredCard } from "./srs.ts";
import type { Grade, Level, Pack, StudyRow, WordEntry } from "./types.ts";

/** "words" is the word table inside the plugin; "study" opens its note. */
export type Page = "home" | "learn" | "grammar" | "words" | "study" | "train" | "history" | "materials";

/** What to open within a page. */
export interface PageIntent {
  /** Opened as a step of "Занятие на сегодня". */
  daily?: boolean;
  /** Grammar: open this topic. */
  topic?: string;
  /** Grammar: keep the training session available when opening a topic from feedback. */
  fromTraining?: boolean;
  /** Grammar: start the topic's practice immediately. */
  practice?: boolean;
  /** Training: questions about rules that are easy to mix up; an id, or "all" for the studied ones. */
  contrast?: string;
  /** Learn New Words (daily lesson): start with this dictionary. */
  pack?: string;
  /** Training: train just these words (keys from rowKey), e.g. a filter of the word table. */
  words?: string[];
  /** Materials: open this course (and unit). */
  course?: string;
  unit?: string;
  /** Materials: show the unit's exercises. */
  exercises?: boolean;
}

/** What the views need from the plugin. The browser harness implements it in memory. */
export interface Ctx {
  readonly data: PluginData;
  readonly i18n: I18n;
  readonly commandsNeedReload: boolean;
  readonly languageContentMissing: boolean;
  setLanguage(language: Language, cancel: AbortSignal, progress: LanguageProgressCallback): Promise<LanguageResult>;
  readonly packs: Pack[];
  /** Grammar topics, easy to hard. */
  readonly grammar: GrammarTopic[];
  /** Renders Markdown (a grammar article) into el; returns a cleanup function. */
  renderMarkdown(markdown: string, el: HTMLElement): Promise<() => void>;
  markGrammarRead(id: string): void;
  /** Records a practice (after the article) or a review in training; schedules the next review. */
  recordGrammar(id: string, result: GrammarResult): GrammarProgress;
  /** Turns reviews of a topic in training on or off. */
  setGrammarReview(id: string, on: boolean): void;
  readonly freeCoursesAvailable: boolean;
  downloadFreeCourses(cancel: AbortSignal, progress: LanguageProgressCallback): Promise<LanguageResult>;
  /** Extra materials: courses from the shared cache and the plugin's materials folder. */
  listCourses(): Promise<CourseInfo[]>;
  readCourseUnit(courseId: string, unitId: string): Promise<CourseUnit | null>;
  /** A URL for a picture of a course (path relative to the course folder). */
  courseFileUrl(courseId: string, path: string): string;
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
  /** What the Training page trains. */
  setTrainFocus(focus: TrainFocus): void;
  /** Pronounces English text; slow for dictation replays. */
  speak(text: string, slow?: boolean): void;
  open(page: Page, intent?: PageIntent): void;
  openSettings(): void;
  notice(message: string): void;
  /** Saves plugin data without notifying views (for values views record themselves). */
  persist(): void;
  /** Subscribes to data changes; returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
}
