/**
 * Parts-of-speech names and their inflections in grammar texts.
 * src/ui/hints.ts turns matches into tap-hints.
 */
import type { Language } from "./i18n/language.ts";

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

const TERMS: Record<Language, GlossaryTerm[]> = {
  ru: GLOSSARY,
  es: [
    { id: "noun", name: "sustantivo", hint: "Nombra personas, cosas o ideas. Ejemplos: book, friend, water.", pattern: "sustantivos?" },
    { id: "adjective", name: "adjetivo", hint: "Describe cómo es alguien o algo. Ejemplos: big, happy, red.", pattern: "adjetiv[oa]s?" },
    { id: "adverb", name: "adverbio", hint: "Indica cómo, cuándo o dónde. Ejemplos: quickly, often, here.", pattern: "adverbios?" },
    { id: "pronoun", name: "pronombre", hint: "Sustituye a un sustantivo. Ejemplos: I, you, he, it, them.", pattern: "pronombres?" },
    { id: "preposition", name: "preposición", hint: "Relaciona palabras e indica, por ejemplo, lugar o tiempo. Ejemplos: in, on, at, to.", pattern: "preposici(?:ón|ones)" },
    { id: "article", name: "artículo", hint: "Acompaña a un sustantivo. En inglés: a, an, the.", pattern: "artículos?" },
    { id: "verb", name: "verbo", hint: "Expresa una acción o un estado. Ejemplos: go, read, be.", pattern: "verbos?" },
    { id: "numeral", name: "numeral", hint: "Indica cantidad u orden. Ejemplos: one, two, first.", pattern: "numeral(?:es)?" },
  ],
  fr: [
    { id: "noun", name: "nom", hint: "Désigne une personne, une chose ou une idée. Exemples : book, friend, water.", pattern: "noms?" },
    { id: "adjective", name: "adjectif", hint: "Décrit une personne ou une chose. Exemples : big, happy, red.", pattern: "adjecti(?:f|ve)s?" },
    { id: "adverb", name: "adverbe", hint: "Indique comment, quand ou où. Exemples : quickly, often, here.", pattern: "adverbes?" },
    { id: "pronoun", name: "pronom", hint: "Peut remplacer un nom. Exemples : I, you, he, it, them.", pattern: "pronoms?" },
    { id: "preposition", name: "préposition", hint: "Relie des mots et peut indiquer le lieu ou le moment. Exemples : in, on, at, to.", pattern: "prépositions?" },
    { id: "article", name: "article", hint: "Accompagne un nom. En anglais : a, an, the.", pattern: "articles?" },
    { id: "verb", name: "verbe", hint: "Exprime une action ou un état. Exemples : go, read, be.", pattern: "verbes?" },
    { id: "numeral", name: "numéral", hint: "Indique une quantité ou un rang. Exemples : one, two, first.", pattern: "numéra(?:l|ux|le|les)" },
  ],
  de: [
    { id: "noun", name: "Substantiv", hint: "Bezeichnet Menschen, Dinge oder Ideen. Beispiele: book, friend, water.", pattern: "(?:Substantiv(?:s|es|e|en)?|Nom(?:en|ens|ina))" },
    { id: "adjective", name: "Adjektiv", hint: "Beschreibt, wie jemand oder etwas ist. Beispiele: big, happy, red.", pattern: "Adjektiv(?:s|es|e|en)?" },
    { id: "adverb", name: "Adverb", hint: "Sagt, wie, wann oder wo etwas geschieht. Beispiele: quickly, often, here.", pattern: "Adverb(?:s|es|ien)?" },
    { id: "pronoun", name: "Pronomen", hint: "Kann ein Substantiv ersetzen. Beispiele: I, you, he, it, them.", pattern: "Pronom(?:en|ens|ina)" },
    { id: "preposition", name: "Präposition", hint: "Verbindet Wörter und kann Ort oder Zeit angeben. Beispiele: in, on, at, to.", pattern: "Präposition(?:en)?" },
    { id: "article", name: "Artikel", hint: "Begleitet ein Substantiv. Im Englischen: a, an, the.", pattern: "Artikel[ns]?" },
    { id: "verb", name: "Verb", hint: "Drückt eine Handlung oder einen Zustand aus. Beispiele: go, read, be.", pattern: "Verb(?:s|es|en)?" },
    { id: "numeral", name: "Zahlwort", hint: "Gibt eine Anzahl oder Reihenfolge an. Beispiele: one, two, first.", pattern: "(?:Zahlwort(?:s|es|e|en)?|Zahlwörter[n]?|Numerale(?:s)?|Numeral(?:ien|ia))" },
  ],
  pt: [
    { id: "noun", name: "substantivo", hint: "Dá nome a pessoas, coisas ou ideias. Ex.: book, friend, water.", pattern: "substantivos?" },
    { id: "adjective", name: "adjetivo", hint: "Descreve como alguém ou algo é. Ex.: big, happy, red.", pattern: "adjetiv[oa]s?" },
    { id: "adverb", name: "advérbio", hint: "Indica como, quando ou onde. Ex.: quickly, often, here.", pattern: "advérbios?" },
    { id: "pronoun", name: "pronome", hint: "Pode substituir um substantivo. Ex.: I, you, he, it, them.", pattern: "pronomes?" },
    { id: "preposition", name: "preposição", hint: "Liga palavras e pode indicar lugar ou tempo. Ex.: in, on, at, to.", pattern: "preposiç(?:ão|ões)" },
    { id: "article", name: "artigo", hint: "Acompanha um substantivo. Em inglês: a, an, the.", pattern: "artigos?" },
    { id: "verb", name: "verbo", hint: "Indica uma ação ou um estado. Ex.: go, read, be.", pattern: "verbos?" },
    { id: "numeral", name: "numeral", hint: "Indica quantidade ou ordem. Ex.: one, two, first.", pattern: "numera(?:l|is)" },
  ],
};

export interface GlossaryMatch {
  term: GlossaryTerm;
  start: number;
  end: number;
}

function termPattern(language: Language): RegExp {
  const letter = language === "ru" ? "А-Яа-яЁё" : "\\p{L}\\p{M}";
  const terms = TERMS[language].map((term) => `(${term.pattern})`).join("|");
  return new RegExp(`(?<![${letter}])(?:${terms})(?![${letter}-])`, "giu");
}

const PATTERNS = { ru: termPattern("ru"), es: termPattern("es"), fr: termPattern("fr"), de: termPattern("de"), pt: termPattern("pt") };

/** Parts-of-speech names in text order, excluding terms followed by a hyphenated suffix. */
export function findTerms(text: string, language: Language = "ru"): GlossaryMatch[] {
  const out: GlossaryMatch[] = [];
  for (const m of text.matchAll(PATTERNS[language])) {
    const i = m.slice(1).findIndex((g) => g !== undefined);
    out.push({ term: TERMS[language][i], start: m.index, end: m.index + m[0].length });
  }
  return out;
}
