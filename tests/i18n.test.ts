import assert from "node:assert/strict";
import test from "node:test";
import { dayKey, defaultData, mergeData, today } from "../src/data.ts";
import { I18n, LANGUAGES, loadI18n, type Language } from "../src/i18n/index.ts";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import { de } from "../src/i18n/de.ts";
import { fr } from "../src/i18n/fr.ts";
import { pt } from "../src/i18n/pt.ts";
import { ru } from "../src/i18n/ru.ts";
import { learnerCourse, learnerCourseUnit, learnerGrammar, learnerPacks, learnerRows } from "../src/i18n/content.ts";
import { appendEntry, parseStudyTable, tableHeader, TABLE_HEADER } from "../src/table.ts";
import { rowsToPack } from "../src/own.ts";
import { buildChoice, entryPools } from "../src/quiz.ts";
import { pickPractice, type GrammarTopic } from "../src/grammar.ts";
import { sampleVocabQuestions, vocabBands } from "../src/vocab-test.ts";
import type { Pack, WordEntry } from "../src/types.ts";

const catalogs = { ru, es, fr, de, pt };
const slots = (text: string) => [...new Set(Array.from(text.matchAll(/\{(\w+)\}/g), (match) => match[1]))].sort();

for (const [language, catalog] of Object.entries(catalogs)) {
  test(`${language}: catalog is complete and has matching message parameters`, () => {
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      const base = en[key];
      const localized = catalog[key];
      if (typeof base === "string") {
        assert.equal(typeof localized, "string", key);
        assert.deepEqual(slots(localized as string), slots(base), key);
      } else {
        assert.equal(typeof localized, "object", key);
        assert.ok((localized as { other: string }).other, key);
        for (const [category, variant] of Object.entries(localized)) {
          assert.deepEqual(slots(variant), slots(base.other), `${key}.${category}`);
        }
      }
    }
    if (language !== "ru") assert.doesNotMatch(JSON.stringify(catalog), /\p{Script=Cyrillic}/u);
  });
}

test("Intl plural rules cover Russian endings, French and Brazilian Portuguese zero and English per-key fallback", async () => {
  const ru = new I18n("ru");
  assert.deepEqual([0, 1, 2, 5, 11, 12, 21, 22, 25].map((n) => ru.plural("wordCount", n)), [
    "0 слов", "1 слово", "2 слова", "5 слов", "11 слов", "12 слов", "21 слово", "22 слова", "25 слов",
  ]);
  const es = new I18n("es");
  const fr = new I18n("fr");
  const de = new I18n("de");
  const portuguese = await loadI18n("pt");
  assert.deepEqual([0, 1, 2].map((n) => es.plural("wordCount", n)), ["0 palabras", "1 palabra", "2 palabras"]);
  assert.deepEqual([0, 1, 2].map((n) => fr.plural("wordCount", n)), ["0 mot", "1 mot", "2 mots"]);
  assert.deepEqual([0, 1, 2].map((n) => de.plural("wordCount", n)), ["0 Wörter", "1 Wort", "2 Wörter"]);
  assert.deepEqual([0, 1, 2, 1_000_000].map((n) => portuguese.plural("wordCount", n)), [
    "0 palavra", "1 palavra", "2 palavras", "1.000.000 palavras",
  ]);

  const partial = await loadI18n("fr", async () => ({ home: "Accueil" }));
  assert.equal(partial.t("home"), "Accueil");
  assert.equal(partial.t("stepsCompleted", { done: 1, total: 2 }), "Steps completed: 1 of 2");
  assert.equal(partial.plural("wordCount", 0), "0 words");
  await assert.rejects(loadI18n("fr", () => ({ stepsCompleted: "Étapes : {done}" })), /Invalid message/);
  assert.equal(new I18n("de", { wordCount: { other: "{count} Wörter" } }).plural("wordCount", 1), "1 Wörter");
  assert.equal(de.number(5000), "5.000");
  assert.match(fr.date(new Date(2020, 0, 2), { month: "long" }), /janvier/);
});

test("Brazilian Portuguese formats numbers, dates and lists using pt-BR", () => {
  const portuguese = new I18n("pt");
  const date = new Date(2020, 0, 2);
  assert.equal(LANGUAGES.pt, "Português (Brasil)");
  assert.equal(portuguese.number(1234.5), "1.234,5");
  assert.equal(portuguese.date(date, { dateStyle: "long" }), "2 de janeiro de 2020");
  assert.equal(portuguese.list(["celular", "ônibus", "café da manhã"]), "celular, ônibus e café da manhã");
  assert.equal(portuguese.collator.resolvedOptions().locale, new Intl.Collator("pt-BR").resolvedOptions().locale);
});

test("language migration keeps shared progress and accepts only learner languages", () => {
  const current = defaultData();
  current.initialized = true;
  current.known = ["box"];
  current.seen.core = ["box", "book"];
  current.trainOwn = ["box"];
  current.grammar.present = { review: true, recent: [1, 4] };
  current.materials.sample = { first: { readAt: "2026-01-01" } };
  current.vocabTests.push({ at: "2026-01-01", estimate: 1000 });
  today(current).reviewed = 2;
  const { language, ...oldSettings } = current.settings;
  assert.equal(language, "ru");
  for (const preference of [undefined, null, "en", "constructor", ...Object.keys(LANGUAGES)]) {
    const restored = mergeData({ ...current, settings: { ...oldSettings, language: preference } });
    assert.equal(restored.settings.language, preference && Object.hasOwn(LANGUAGES, preference) ? preference : "ru");
    assert.deepEqual({ ...restored, settings: current.settings }, current);
    assert.equal(restored.days[dayKey()].reviewed, 2);
  }
});

const entry: WordEntry = {
  word: "box",
  translations: ["коробка"],
  senses: [{ en: "A container with flat sides", ru: "Ёмкость с плоскими стенками" }],
  examples: [{ en: "I opened the box.", ru: "Я открыл коробку." }],
};

test("localized headers and tagged rows round trip without rewriting legacy notes", () => {
  const headers = {
    ru: "| Слово | Перевод | Объяснение | Пример | # |",
    es: "| Palabra | Traducción | Definición | Ejemplo | # |",
    fr: "| Mot | Traduction | Définition | Exemple | # |",
    de: "| Wort | Übersetzung | Erklärung | Beispiel | # |",
    pt: "| Palavra | Tradução | Definição | Exemplo | # |",
  };
  for (const language of Object.keys(LANGUAGES) as Language[]) {
    const i18n = new I18n(language);
    const example = language === "ru" ? entry : {
      ...entry,
      glossLanguage: language,
      translations: ["✓ | 1"],
      senses: [{ en: "A container (usually rigid)", ru: "✓ | 2" }],
      examples: [{ en: "I opened the box (carefully).", ru: "✓ | 3" }],
    };
    assert.equal(tableHeader(i18n).split("\n")[0], headers[language]);
    const note = appendEntry("", example, i18n)!;
    const [row] = parseStudyTable(note);
    assert.equal(row.n, 1);
    assert.equal(row.word, entry.word);
    assert.deepEqual(row.translations, example.translations);
    assert.deepEqual(row.examples, example.examples);
    assert.deepEqual(rowsToPack("test.md", [row], i18n).words[0].senses, example.senses);
    assert.equal(appendEntry(note, example, i18n), null);
  }
  const legacy = appendEntry(`${TABLE_HEADER}\n`, entry)!;
  const fallback = { ...entry, word: "crate", translations: ["A rigid container"], glossLanguage: "en" as const };
  const merged = appendEntry(legacy, fallback, new I18n("es"))!;
  assert.ok(merged.startsWith(legacy));
  assert.deepEqual(parseStudyTable(merged)[0], parseStudyTable(legacy)[0]);
  assert.equal(parseStudyTable(merged)[1].glossLanguage, "en");
  const portugueseEntry = { ...entry, word: "phone", glossLanguage: "pt" as const,
    translations: ["celular"], senses: [{ en: "A device for calls", ru: "Aparelho para fazer ligações" }],
    examples: [{ en: "I picked up my phone.", ru: "Peguei meu celular." }] };
  const [portugueseRow] = parseStudyTable(appendEntry(`${TABLE_HEADER}\n`, portugueseEntry)!);
  assert.equal(portugueseRow.glossLanguage, "pt");
  assert.deepEqual(portugueseRow.examples, portugueseEntry.examples);
  assert.deepEqual(rowsToPack("test.md", [portugueseRow], new I18n("pt")).words[0].senses, portugueseEntry.senses);
  assert.equal(parseStudyTable(legacy.replace("Слово", "Word")).length, 1);
});

test("missing word translations use English definitions and give a four-option quiz", () => {
  const pack: Pack = { id: "core-1", title: "Топ", description: "Описание", emoji: "📘", words: [
    entry,
    ...["book", "pen", "paper"].map((word, i) => ({
      ...entry, word, senses: [{ en: ["A set of pages", "A tool for writing", "A thin sheet"][i], ru: "Описание" }],
    })),
  ] };
  const i18n = new I18n("es");
  assert.equal(learnerPacks([pack], new I18n("ru"))[0], pack);
  const packs = learnerPacks([pack], i18n);
  assert.equal(packs[0].words[0].translations[0], entry.senses[0].en);
  const questions = sampleVocabQuestions(vocabBands(packs, i18n), () => 0.5);
  assert.ok(questions.length);
  for (const question of questions) {
    assert.equal(new Set(question.options).size, 4);
    assert.equal(question.options[question.correctIndex], question.entry.senses[0].en);
    assert.doesNotMatch(question.options.join(" "), /\p{Script=Cyrillic}/u);
  }
  const note = appendEntry("", entry)!;
  assert.equal(learnerRows(parseStudyTable(note), packs, "es")[0].translations[0], entry.senses[0].en);
  const [row] = parseStudyTable(note);
  row.explanation = [];
  const ambiguousPack = { ...pack, words: [{ ...entry, senses: [{ en: "To fight with gloves", ru: "Боксировать" }] }] };
  assert.deepEqual(learnerRows([row], learnerPacks([pack, ambiguousPack], i18n), "es")[0].translations, []);
});

test("fallback skips exercises that require Russian and retains original progress IDs", () => {
  const topic: GrammarTopic = {
    id: "grammar", title: "Статья", titleEn: "Articles", level: "A1", category: "nouns", summary: "Кратко",
    sources: [], article: "Статья", keyPoints: [],
    exercises: [
      { type: "input", q: "It is ___ box", answers: ["a"], hint: "неопределённый артикль", explain: "Правило" },
      { type: "choice", q: "It is ___ box", options: ["a", "an"], answer: 0, explain: "Правило" },
    ],
  };
  const [fallback] = learnerGrammar([topic], "de");
  assert.equal(fallback.title, topic.titleEn);
  assert.deepEqual(pickPractice(fallback), [1]);
  assert.equal(fallback.exercises[1].explain, "");
  const unit = learnerCourseUnit("phrases", {
    id: "first", title: "Food and drink", number: "1", rules: [],
    exercises: [
      { id: "1.1", instruction: "Choose the Russian translation.", items: [{ type: "choice", text: "Box", options: ["Коробка", "Сумка"], answer: 0 }] },
      { id: "1.2", instruction: "Choose an article.", items: [{ type: "choice", text: "___ book", options: ["a", "an"], answer: 0 }] },
    ],
  }, new I18n("fr"));
  assert.deepEqual(unit.exercises.map((ex) => ex.id), ["1.1", "1.2"]);
  assert.deepEqual(unit.exercises.filter((ex) => !ex.unavailable).map((ex) => ex.id), ["1.2"]);
  const course = { id: "phrases", title: "Фразы", subtitle: "Phrases for every day", cover: "img/cover.svg", sections: [] };
  assert.equal(learnerCourse(course, new I18n("ru")).cover, course.cover);
  const french = learnerCourse(course, new I18n("fr"));
  assert.deepEqual([french.title, french.subtitle, french.cover], ["Phrases for every day", undefined, course.cover]);
});

test("the user's own table keeps its text and gives a quiz in any interface language", () => {
  const note = `${TABLE_HEADER}\n| **cat** | 1) кот | A pet<br>(Питомец) |  | 1 |\n| **dog** | 1) пёс | A pet<br>(Питомец) |  | 2 |\n`;
  const rows = parseStudyTable(note);
  const pack = rowsToPack("Words.md", rows, new I18n("es"));
  assert.deepEqual(pack.words.map((word) => word.translations), [["кот"], ["пёс"]]);
  const english = learnerPacks([{ id: "core-1", title: "Top", description: "", emoji: "📘", words: [entry] }], new I18n("es"))[0].words;
  const { preferred, fallback } = entryPools(pack.words[0], pack.words, english);
  const choice = buildChoice("кот", preferred, fallback);
  assert.deepEqual([...choice.options].sort(), ["кот", "пёс"]);
});
