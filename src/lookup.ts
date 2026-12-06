import adjectiveExceptions from "wink-lexicon/src/wn-adjective-exceptions.js";
import nounExceptions from "wink-lexicon/src/wn-noun-exceptions.js";
import verbExceptions from "wink-lexicon/src/wn-verb-exceptions.js";
import type { CourseGlossaryEntry } from "./course.ts";
import type { Found } from "./search.ts";
import { normalizeWord } from "./table.ts";
import type { Pack } from "./types.ts";

/*!
 * Irregular forms (went → go, better → good, children → child) come from wink-lexicon
 * (MIT License, Copyright (c) 2017-23 GRAYPE Systems Private Limited), whose data is derived
 * from WordNet 3.0 (Copyright 2006 by Princeton University. All rights reserved. WordNet is
 * provided "as is"; Princeton University makes no representations or warranties, express or implied).
 */

/**
 * WordNet's Morphy endings for verbs, nouns and adjectives: [ending, replacement].
 * Only the exception tables are bundled, not WordNet's word list (that alone adds ~1.7 MB to
 * main.js): a candidate counts only if the plugin's dictionaries have it, which is all we need.
 */
const ENDINGS: [string, string][] = [
  ["s", ""], ["ies", "y"], ["es", "e"], ["es", ""], ["ed", "e"], ["ed", ""], ["ing", "e"], ["ing", ""],
  ["ses", "s"], ["xes", "x"], ["zes", "z"], ["ches", "ch"], ["shes", "sh"], ["men", "man"],
  ["er", ""], ["est", ""], ["er", "e"], ["est", "e"],
];

/** The word itself and its possible dictionary forms: walked → walk, stories → story, better → good. */
export function baseForms(word: string): string[] {
  const out = [word];
  for (const table of [verbExceptions, nounExceptions, adjectiveExceptions]) {
    const base = table[word];
    if (base) out.push(base);
  }
  for (const [ending, repl] of ENDINGS) if (word.length > ending.length + 1 && word.endsWith(ending)) out.push(word.slice(0, -ending.length) + repl);
  // stopped → stop, running → run, bigger → big: a doubled last consonant before the ending.
  const doubled = /^(.+?)([b-df-hj-np-tv-z])\2(?:ed|ing|er|est)$/.exec(word);
  if (doubled) out.push(doubled[1] + doubled[2]);
  return [...new Set(out)];
}

export type LookupResult =
  | ({ kind: "dictionary" } & Found)
  | { kind: "glossary"; entry: CourseGlossaryEntry }
  | { kind: "missing" };

const lookupKey = (text: string) => normalizeWord(text).replace(/[’‘]/g, "'").replace(/\s+/g, " ");

/** Looks up the written form first, then lemmas. Pass the user's own packs first. */
export function lookupWord(text: string, packs: readonly Pack[], glossary: readonly CourseGlossaryEntry[] = []): LookupResult {
  const key = lookupKey(text);
  const plain = key.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  if (!key) return { kind: "missing" };

  const forms = new Set([key]);
  if (plain) forms.add(plain);
  const phrase = /^([a-z]+)( .+)$/.exec(plain);
  if (phrase) {
    // A phrasal verb inflects at the start. Keep its particles as selected.
    for (const base of baseForms(phrase[1])) forms.add(base + phrase[2]);
  } else if (/^[a-z]+$/.test(plain)) {
    for (const base of baseForms(plain)) forms.add(base);
  }

  for (const form of forms) {
    for (const pack of packs) {
      const entry = pack.words.find((word) => lookupKey(word.word) === form);
      if (entry) return { kind: "dictionary", entry, pack };
    }
  }
  for (const form of forms) {
    const entry = glossary.find((word) => lookupKey(word.word) === form);
    if (entry) return { kind: "glossary", entry };
  }
  return { kind: "missing" };
}
