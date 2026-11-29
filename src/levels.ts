import type { Level, WordEntry } from "./types.ts";

export const LEVELS: Level[] = ["A1", "A2", "B1", "B2", "C1"];

export const LEVEL_INFO: Record<Level, { label: string; name: string }> = {
  A1: { label: "A1", name: "Начальный" },
  A2: { label: "A2", name: "Элементарный" },
  B1: { label: "B1", name: "Средний" },
  B2: { label: "B2", name: "Выше среднего" },
  C1: { label: "C1+", name: "Продвинутый" },
};

export function isLevel(value: unknown): value is Level {
  return typeof value === "string" && (LEVELS as string[]).includes(value);
}

/** Words of the chosen levels; words without a level count as C1+. */
export function byLevels(words: WordEntry[], levels: Level[]): WordEntry[] {
  const set = new Set(levels);
  return words.filter((w) => set.has(w.level ?? "C1"));
}

/** "A1–B1", "A2, B2", "все уровни" — a short label for the current choice. */
export function levelsLabel(levels: Level[]): string {
  const chosen = LEVELS.filter((l) => levels.includes(l));
  if (chosen.length === LEVELS.length) return "все уровни";
  const idx = chosen.map((l) => LEVELS.indexOf(l));
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  const label = (l: Level) => LEVEL_INFO[l].label;
  if (contiguous && chosen.length > 2) return `${label(chosen[0])}–${label(chosen[chosen.length - 1])}`;
  return chosen.map(label).join(", ");
}
