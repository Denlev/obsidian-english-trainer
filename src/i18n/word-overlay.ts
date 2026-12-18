import type { Pack } from "../types.ts";

export type WordGlosses = [translations: string[], senses: string[], examples: string[]];

export interface WordOverlay {
  lang: string;
  fingerprint: string;
  title: string;
  description: string;
  words: WordGlosses[];
}

// Hash the fields the overlay translates, including only each translated example prefix.
export function packFingerprint(pack: Pack, glosses?: readonly WordGlosses[]): string {
  const source = JSON.stringify(pack.words.map(({ word, senses, examples }, i) => {
    const prefix = glosses ? examples.slice(0, glosses[i][2].length) : examples;
    return [word, senses.map(({ en }) => en), prefix.map(({ en }) => en)];
  }));
  return contentFingerprint(source);
}

export function contentFingerprint(source: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) hash = Math.imul(hash ^ source.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function isGloss(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && !/[а-яё]/i.test(value);
}

export function isGlossList(value: unknown, min: number, max = min): value is string[] {
  return Array.isArray(value) && value.length >= min && value.length <= max && value.every(isGloss);
}

export function isWordOverlay(value: unknown, pack: Pack, language: string): value is WordOverlay {
  if (!value || typeof value !== "object") return false;
  const { lang, fingerprint, title, description, words } = value as Partial<WordOverlay>;
  return lang === language && isGloss(title) && isGloss(description)
    && Array.isArray(words) && words.length === pack.words.length
    && words.every((glosses, i) => Array.isArray(glosses) && glosses.length === 3
      && isGlossList(glosses[0], 1, 4)
      && isGlossList(glosses[1], pack.words[i].senses.length)
      && isGlossList(glosses[2], 0, pack.words[i].examples.length))
    && fingerprint === packFingerprint(pack, words);
}
