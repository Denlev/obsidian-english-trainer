import data from "../data/grammar/dialogues.json" with { type: "json" };
import type { Language } from "./i18n/language.ts";

/** One line of a mini dialogue: English with the rule in **bold**, and its translations. Two people take turns. */
export type DialogueLine = Record<Language | "en", string>;

/** Mini dialogues by grammar topic id. */
export const DIALOGUES = data as Record<string, DialogueLine[]>;

export const plainEnglish = (text: string): string => text.replaceAll("**", "");

/**
 * The English sentence to read aloud from one list item of a grammar article, or null when the item is not an example.
 * Examples look like "English. — translation"; in "❌ wrong → ✅ right" only the right sentence is read.
 */
export function exampleSpeech(item: string): string | null {
  const text = item.trim();
  const right = text.lastIndexOf("✅");
  const parts = (right < 0 ? text : text.slice(right + 1)).split(" — ");
  if (right < 0 && (parts.length < 2 || text.includes("❌"))) return null;
  const english = (right < 0 && parts.length % 2 === 0 ? parts.slice(0, parts.length / 2).join(" — ") : parts[0]).trim();
  if (/[а-яё:]/i.test(english) || !/^["“‘'(]?[A-Z].*[.!?…]["”’)]*$/.test(english)) return null;
  return english;
}
