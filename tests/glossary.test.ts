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
