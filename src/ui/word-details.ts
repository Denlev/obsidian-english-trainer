import { parseSenseLines } from "../own.ts";
import { taggedGloss } from "../table.ts";
import type { Example, StudyRow, WordEntry } from "../types.ts";
import { groupExamples } from "../word-examples.ts";
import { h, inline } from "./dom.ts";

function exampleBlock(example: Example, language: string, english: HTMLElement, cls = "ew-example") {
  english.lang = "en";
  return h("div", { cls }, [
    english,
    example.ru ? h("div", { cls: "ew-muted", text: example.ru, attr: { lang: language } }) : null,
  ]);
}

export function entryDetails(entry: WordEntry, definitionClass: string): HTMLElement[] {
  const language = entry.glossLanguage ?? "ru";
  const { bySense, unlinked } = groupExamples(entry.senses.length, entry.examples);
  const renderExample = (example: Example) => exampleBlock(example, language, h("div", { text: example.en }));
  return [
    ...entry.senses.map(({ en, ru }, i) => {
      const meaning = ru || en;
      const number = entry.senses.length > 1 ? `${i + 1}) ` : "";
      return h("div", { cls: "ew-word-sense" }, [
        meaning ? h("div", { cls: definitionClass, text: number + meaning, attr: { lang: ru ? language : "en" } }) : null,
        ...bySense[i].map(renderExample),
      ]);
    }),
    ...unlinked.map(renderExample),
  ];
}

export function rowDetails(row: StudyRow, definitionClass: string, tag: "div" | "p", exampleClass = "ew-example"): HTMLElement[] {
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
      return [definition, ...(sense !== undefined && sense !== byLine[i + 1] ? bySense[sense].map(renderExample) : [])];
    }),
    ...unlinked.map(renderExample),
  ];
}
