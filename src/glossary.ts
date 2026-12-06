/**
 * Parts-of-speech hints for grammar texts: finds the Russian names of parts of speech
 * (in any case and number) in a string. No DOM here; src/ui/hints.ts turns matches into
 * tap-hints.
 */

export interface GlossaryTerm {
  id: string;
  /** Dictionary form shown as the hint title. */
  name: string;
  /** Short plain explanation with English examples. */
  hint: string;
  /** Stem + endings; matched as a whole word, case-insensitive. */
  pattern: string;
}

// Endings of the Russian words below in all cases, singular and plural.
const ADJ = "(?:ое|ого|ому|ым|ом|ые|ых|ыми|ая|ой|ую)"; // существительное, прилагательное, числительное
const IE = "(?:е|я|ю|ем|и|й|ям|ями|ях)"; // наречие, местоимение
const HARD = "(?:|а|у|ом|е|и|ы|ов|ам|ами|ах)"; // предлог, глагол
const SOFT = "(?:ь|я|ю|ем|е|и|ей|ям|ями|ях)"; // артикль

export const GLOSSARY: GlossaryTerm[] = [
  { id: "noun", name: "существительное", hint: "Слово-предмет: кто? что? — book, friend, water", pattern: `существительн${ADJ}` },
  { id: "adjective", name: "прилагательное", hint: "Слово-признак: какой? — big, happy, red", pattern: `прилагательн${ADJ}` },
  { id: "adverb", name: "наречие", hint: "Как? когда? где? — quickly, often, here", pattern: `наречи${IE}` },
  { id: "pronoun", name: "местоимение", hint: "Слово вместо имени: I, you, he, it, them", pattern: `местоимени${IE}` },
  { id: "preposition", name: "предлог", hint: "Короткое слово перед предметом: in, on, at, to", pattern: `предлог${HARD}` },
  { id: "article", name: "артикль", hint: "a, an или the перед существительным", pattern: `артикл${SOFT}` },
  { id: "verb", name: "глагол", hint: "Слово-действие: что делать? — go, read, be", pattern: `глагол${HARD}` },
  { id: "numeral", name: "числительное", hint: "Число: one, two, first", pattern: `числительн${ADJ}` },
];

export interface GlossaryMatch {
  term: GlossaryTerm;
  start: number;
  end: number;
}

const LETTER = "А-Яа-яЁё";
const RE = new RegExp(`(?<![${LETTER}])(?:${GLOSSARY.map((t) => `(${t.pattern})`).join("|")})(?![${LETTER}-])`, "giu");

/**
 * Parts-of-speech names in `text`, in order. A word glued to a hyphen ("глагол-помощник")
 * is a different notion, so it is left alone.
 */
export function findTerms(text: string): GlossaryMatch[] {
  const out: GlossaryMatch[] = [];
  for (const m of text.matchAll(RE)) {
    const i = m.slice(1).findIndex((g) => g !== undefined);
    out.push({ term: GLOSSARY[i], start: m.index, end: m.index + m[0].length });
  }
  return out;
}
