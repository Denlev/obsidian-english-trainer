import assert from "node:assert/strict";
import { test } from "node:test";
import { findTerms, GLOSSARY } from "../src/glossary.ts";

const ids = (s: string) => findTerms(s).map((m) => m.term.id);
const words = (s: string) => findTerms(s).map((m) => s.slice(m.start, m.end));

test("finds every part of speech in its dictionary form", () => {
  for (const t of GLOSSARY) assert.deepEqual(ids(`Это ${t.name}.`), [t.id], t.name);
});

test("finds other cases and numbers, any letter case", () => {
  assert.deepEqual(words("Перед существительным, после глаголов и с предлогом"), ["существительным", "глаголов", "предлогом"]);
  assert.deepEqual(words("Наречия и местоимений, без артикля, с прилагательными"), ["Наречия", "местоимений", "артикля", "прилагательными"]);
  assert.deepEqual(ids("Числительные"), ["numeral"]);
});

test("leaves other words alone", () => {
  assert.deepEqual(ids("глагол-помощник, глагольный, предлогах-то, приглагольный"), []);
  assert.deepEqual(ids("He reads a book every day."), []);
});

test("positions point at the word", () => {
  const s = "После предлога — форма на -ing.";
  const [m] = findTerms(s);
  assert.equal(s.slice(m.start, m.end), "предлога");
});

test("finds all eight parts of speech in the downloaded learner languages with inflections", () => {
  const examples = {
    es: "Sustantivos, adjetivas, adverbios, pronombres, preposiciones, los artículos, verbos y numerales.",
    fr: "Noms, adjectives, l’adverbe, pronoms, prépositions, l'article, verbes et numéraux.",
    de: "Nomina, Adjektiven, Adverbien, Pronomens, Präpositionen, Artikeln, Verben und Zahlwörtern.",
    pt: "Substantivos, adjetivas, advérbios, pronomes, preposições, artigos, verbos e numerais.",
  };
  for (const language of ["es", "fr", "de", "pt"] as const) {
    const matches = findTerms(examples[language], language);
    assert.deepEqual(matches.map(({ term }) => term.id), GLOSSARY.map(({ id }) => id));
    for (const { term } of matches) {
      assert.equal(findTerms(term.name, language)[0]?.term, term);
      assert.ok(term.hint.length > term.name.length);
    }
    assert.deepEqual(findTerms("существительное и предлог", language), []);
  }
});

test("localized terms respect Unicode letter and combining-mark boundaries", () => {
  assert.deepEqual(findTerms("éverbo verbografía superartículo verbo\u0301 artículo", "es").map(({ term }) => term.id), ["article"]);
  assert.deepEqual(findTerms("pronominal phénoms nomade nom", "fr").map(({ term }) => term.id), ["noun"]);
  assert.deepEqual(findTerms("Modalverb Artikelwort Adverb-genitiv («Pronomen»)", "de").map(({ term }) => term.id), ["pronoun"]);
  assert.deepEqual(findTerms("préverbo superadjetivo verbo\u0301 artigo-definido «PREPOSIÇÕES»", "pt").map(({ term }) => term.id), ["preposition"]);
  assert.deepEqual(findTerms("предлогов, существительными", "ru"), findTerms("предлогов, существительными"));
});
