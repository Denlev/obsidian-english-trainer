import { parseSenseLines } from "../own.ts";
import { taggedGloss } from "../table.ts";
import type { Example, StudyRow, WordEntry } from "../types.ts";
import type { I18n } from "../i18n/index.ts";
import { synonymsOf } from "../synonyms.ts";
import { groupExamples } from "../word-examples.ts";
import { h, inline } from "./dom.ts";

function exampleBlock(example: Example, language: string, english: HTMLElement, cls = "ew-example") {
  english.lang = "en";
  return h("div", { cls }, [
    english,
    example.ru ? h("div", { cls: "ew-muted", text: example.ru, attr: { lang: language } }) : null,
  ]);
}

/** "≈ delay, postpone (more formal)" under a sense of a phrasal verb. */
function synonymLine(i18n: I18n, word: string, definition: string): HTMLElement | null {
  const synonyms = synonymsOf(word, definition);
  if (!synonyms.length) return null;
  return h("div", { cls: "ew-synonyms" }, ["≈ ", ...synonyms.flatMap(({ text, formal }, i) => [
    i ? ", " : null,
    h("strong", { text, attr: { lang: "en" } }),
    formal ? h("span", { cls: "ew-muted ew-small", text: ` ${i18n.t("moreFormal")}` }) : null,
  ])]);
}

export function entryDetails(i18n: I18n, entry: WordEntry, definitionClass: string): HTMLElement[] {
  const language = entry.glossLanguage ?? "ru";
  const { bySense, unlinked } = groupExamples(entry.senses.length, entry.examples);
  const renderExample = (example: Example) => exampleBlock(example, language, h("div", { text: example.en }));
  return [
    ...entry.senses.map(({ en, ru }, i) => {
      const meaning = ru || en;
      const number = entry.senses.length > 1 ? `${i + 1}) ` : "";
      return h("div", { cls: "ew-word-sense" }, [
        meaning ? h("div", { cls: definitionClass, text: number + meaning, attr: { lang: ru ? language : "en" } }) : null,
        synonymLine(i18n, entry.word, en),
        ...bySense[i].map(renderExample),
      ]);
    }),
    ...unlinked.map(renderExample),
  ];
}

export function rowDetails(i18n: I18n, row: StudyRow, definitionClass: string, tag: "div" | "p", exampleClass = "ew-example"): HTMLElement[] {
  const language = row.glossLanguage ?? "ru";
  const { senses, byLine } = parseSenseLines(row.explanation, language);
  const { bySense, unlinked } = groupExamples(senses.length, row.examples);
  const renderExample = (example: Example) => exampleBlock(example, language, inline(example.en, "", "div"), exampleClass);
  return [
    ...row.explanation.flatMap((line, i) => {
      const sense = byLine[i];
      const gloss = taggedGloss(line, language);
      const russianGloss = language === "ru" && /^\s*\(.*[а-яё]/i.test(line);
      const translated = !!gloss || russianGloss;
      const definition = inline(gloss ?? line, translated ? `${definitionClass} ew-muted`.trim() : definitionClass, tag);
      definition.lang = translated || (sense !== undefined && !senses[sense].en) ? language : "en";
      if (sense === undefined || sense === byLine[i + 1]) return [definition];
      const synonyms = synonymLine(i18n, row.word, senses[sense].en);
      return [definition, ...(synonyms ? [synonyms] : []), ...bySense[sense].map(renderExample)];
    }),
    ...unlinked.map(renderExample),
  ];
}
