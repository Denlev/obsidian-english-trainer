import { russian, type I18n, type LabelKey } from "./i18n/index.ts";
import levels from "../data/levels.json" with { type: "json" };
import phrasal1 from "../data/packs/phrasal-1.json" with { type: "json" };
import phrasal2 from "../data/packs/phrasal-2.json" with { type: "json" };
import phrasal3 from "../data/packs/phrasal-3.json" with { type: "json" };
import type { Level, WordEntry } from "./types.ts";

export const LEVELS: Level[] = ["A1", "A2", "B1", "B2", "C1"];

export const LEVEL_INFO: Record<Level, { label: string; name: LabelKey }> = {
  A1: { label: "A1", name: "levelBeginner" },
  A2: { label: "A2", name: "levelElementary" },
  B1: { label: "B1", name: "levelIntermediate" },
  B2: { label: "B2", name: "levelUpperIntermediate" },
  C1: { label: "C1+", name: "levelAdvanced" },
};

export function isLevel(value: unknown): value is Level {
  return typeof value === "string" && (LEVELS as string[]).includes(value);
}

/** CEFR-J levels plus the levels given to phrasal verbs (CEFR-J has almost none). */
const LEVEL_OF: Record<string, string> = {
  ...Object.fromEntries([phrasal1, phrasal2, phrasal3].flatMap((p) => p.words.map((w) => [w.word, w.level]))),
  ...(levels as Record<string, string>),
};

/** CEFR level of a word (CEFR-J list plus the plugin's dictionaries), if known. */
export function levelOf(word: string): Level | undefined {
  const level = LEVEL_OF[word.replace(/\*\*/g, "").trim().toLowerCase()];
  return isLevel(level) ? level : undefined;
}

/** Words of the chosen levels; words without a level count as C1+. */
export function byLevels(words: WordEntry[], levels: Level[]): WordEntry[] {
  const set = new Set(levels);
  return words.filter((w) => set.has(w.level ?? "C1"));
}

/** "A1–B1", "A2, B2", "все уровни" — a short label for the current choice. */
export function levelsLabel(levels: Level[], i18n: I18n = russian): string {
  const chosen = LEVELS.filter((l) => levels.includes(l));
  if (chosen.length === LEVELS.length) return i18n.t("allLevels");
  const idx = chosen.map((l) => LEVELS.indexOf(l));
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  const label = (l: Level) => LEVEL_INFO[l].label;
  if (contiguous && chosen.length > 2) return `${label(chosen[0])}–${label(chosen[chosen.length - 1])}`;
  return chosen.map(label).join(", ");
}
