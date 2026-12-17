import type { MaterialsProgress } from "./course.ts";
import type { GrammarProgress } from "./grammar.ts";
import type { StoredCard } from "./srs.ts";
import { isLanguage, type Language } from "./i18n/language.ts";
import type { Level } from "./types.ts";

export interface Settings {
  language: Language;
  /** Vault path of the word table. It can point to an existing word table. */
  studyFile: string;
  dailyNewLimit: number;
  trainingReminder: boolean;
  autoAdvanceMs: number;
  tts: boolean;
  ttsRate: number;
  /** voiceURI of the chosen system voice; empty: picked automatically. */
  ttsVoice?: string;
  /** The user's own word tables (same format), read together with the word table. */
  tables: string[];
  /** Order of words when testing the user's own tables. */
  ownOrder: "sequential" | "random";
  /** What the Training page trains: words and grammar together, or one of them. */
  trainFocus: TrainFocus;
  /** Word levels shown in Learn New Words. */
  levels: Level[];
  /** Grammar topic levels shown in the grammar list. */
  grammarLevels: Level[];
  /** Dictionary for new words in the daily lesson: the one the user opened last. */
  dailyPack: string | null;
  /** "Подробнее" on Home is open. */
  homeDetails: boolean;
  /** Daily lesson, step 2: test new words until this many unknown ones are found. */
  dailyFind: number;
  /** Daily lesson, step 3: a new grammar topic every day, every other day, or never. */
  dailyGrammar: "daily" | "every2" | "off";
  /** Grammar topic chosen for the next daily lesson (null: the next one in order). */
  dailyTopic: string | null;
}

export interface DayStat {
  reviewed: number;
  correct: number;
  /** Words reviewed for the first time (counts against the daily new-word limit). */
  newWords: number;
  added: number;
  /** Words answered in Learn New Words. */
  quizzed?: number;
  /** Unknown words found in Learn New Words (answered wrong or added for study). */
  found?: number;
  /** Grammar topic practised for the first time this day. */
  grammarNew?: string;
}

export interface PluginData {
  version: 1;
  initialized: boolean;
  settings: Settings;
  /** FSRS state per word (lower-case). */
  cards: Record<string, StoredCard>;
  /** When a word joined study, by row key. */
  added: Record<string, string>;
  /** Local day (YYYY-MM-DD) when the startup reminder was shown. */
  lastTrainingReminder: string | null;
  /** Words already answered in Learn New Words, per pack. */
  seen: Record<string, string[]>;
  /** Words marked "I know this word". */
  known: string[];
  /** Activity per local date (YYYY-MM-DD). */
  days: Record<string, DayStat>;
  /** Words from the user's own tables sent to training (their rows stay in the user's notes). */
  trainOwn: string[];
  /** Known-words count per day (YYYY-MM-DD), for the growth chart. */
  knownHistory: Record<string, number>;
  /** Grammar topics: reading, practice scores and the review schedule. */
  grammar: Record<string, GrammarProgress>;
  /** Extra materials (textbooks): reading and exercise scores; separate from training. */
  materials: MaterialsProgress;
  vocabTests: { at: string; estimate: number }[];
}

export const DEFAULT_STUDY_FILE = "EnglishWords/Таблица слов.md";

export function defaultData(): PluginData {
  return {
    version: 1,
    initialized: false,
    settings: {
      language: "ru",
      studyFile: DEFAULT_STUDY_FILE,
      tables: [],
      ownOrder: "sequential",
      trainFocus: "all",
      dailyNewLimit: 20,
      trainingReminder: true,
      autoAdvanceMs: 900,
      tts: true,
      ttsRate: 0.9,
      levels: ["A1", "A2", "B1", "B2", "C1"],
      grammarLevels: ["A1", "A2", "B1", "B2", "C1"],
      dailyPack: null,
      homeDetails: false,
      dailyFind: 10,
      dailyGrammar: "every2",
      dailyTopic: null,
    },
    cards: {},
    added: {},
    lastTrainingReminder: null,
    seen: {},
    known: [],
    days: {},
    knownHistory: {},
    trainOwn: [],
    grammar: {},
    materials: {},
    vocabTests: [],
  };
}

export type TrainFocus = "all" | "words" | "grammar";

export function isTrainFocus(value: unknown): value is TrainFocus {
  return value === "all" || value === "words" || value === "grammar";
}

export function mergeData(raw: unknown): PluginData {
  const base = defaultData();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<PluginData>;
  return {
    ...base,
    ...r,
    version: 1,
    settings: { ...base.settings, ...r.settings, language: isLanguage(r.settings?.language) ? r.settings.language : base.settings.language, trainFocus: isTrainFocus(r.settings?.trainFocus) ? r.settings.trainFocus : base.settings.trainFocus },
    cards: r.cards ?? {},
    added: r.added ?? {},
    lastTrainingReminder: r.lastTrainingReminder ?? null,
    seen: r.seen ?? {},
    known: r.known ?? [],
    days: r.days ?? {},
    knownHistory: r.knownHistory ?? {},
    trainOwn: r.trainOwn ?? [],
    grammar: r.grammar ?? {},
    materials: r.materials ?? {},
    vocabTests: r.vocabTests?.slice(-20) ?? [],
  };
}

export function dayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function today(data: PluginData, date = new Date()): DayStat {
  const key = dayKey(date);
  return (data.days[key] ??= { reviewed: 0, correct: 0, newWords: 0, added: 0 });
}

function active(stat: DayStat | undefined): boolean {
  return !!stat && stat.reviewed + stat.added > 0;
}

/** Consecutive active days ending today (or yesterday, so the streak is not lost before today's practice). */
export function streak(data: PluginData, now = new Date()): number {
  const d = new Date(now);
  if (!active(data.days[dayKey(d)])) d.setDate(d.getDate() - 1);
  let count = 0;
  while (active(data.days[dayKey(d)])) {
    count++;
    d.setDate(d.getDate() - 1);
  }
  return count;
}

export function lastDays(data: PluginData, n: number, now = new Date()): { key: string; date: Date; stat: DayStat | undefined }[] {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = new Date(now);
    date.setDate(date.getDate() - i);
    const key = dayKey(date);
    out.push({ key, date, stat: data.days[key] });
  }
  return out;
}

export function accuracy(data: PluginData, days: number, now = new Date()): number | null {
  let reviewed = 0;
  let correct = 0;
  for (const { stat } of lastDays(data, days, now)) {
    reviewed += stat?.reviewed ?? 0;
    correct += stat?.correct ?? 0;
  }
  return reviewed ? Math.round((correct / reviewed) * 100) : null;
}
