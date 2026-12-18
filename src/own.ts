import { russian, type I18n } from "./i18n/index.ts";
import { levelOf } from "./levels.ts";
import { taggedGloss } from "./table.ts";
import type { Pack, Sense, StudyRow, WordEntry } from "./types.ts";

const CYR = /[а-яё]/i;

/** Explanation lines "English.<br>(Русский.)" -> senses; a lone line becomes a sense on its own. */
export function sensesFrom(lines: string[], language: StudyRow["glossLanguage"] = "ru"): Sense[] {
  return parseSenseLines(lines, language).senses;
}

export function parseSenseLines(lines: string[], language: StudyRow["glossLanguage"] = "ru") {
  const senses: Sense[] = [];
  const byLine = lines.map((raw) => {
    const line = raw.replace(/\*\*/g, "").replace(/<[^>]+>/g, "").replace(/^\s*\d+[).]\s*/, "").trim();
    if (!line) return undefined;
    const last = senses.at(-1);
    const tagged = taggedGloss(line, language);
    if (tagged) {
      if (last && !last.ru) last.ru = tagged;
      return last ? senses.length - 1 : undefined;
    }
    const ru = line.match(/^\(([\s\S]*)\)$/);
    if (ru && CYR.test(line) && last && !last.ru) last.ru = ru[1].trim();
    else if (CYR.test(line) && !/[a-z]{3,}/i.test(line)) senses.push({ en: "", ru: line });
    else senses.push({ en: line, ru: "" });
    return senses.length - 1;
  });
  return { senses, byLine };
}

export function tableTitle(path: string): string {
  return path.split("/").pop()?.replace(/\.md$/, "") ?? path;
}

/** Turns one of the user's tables into a topic for Learn New Words. */
export function rowsToPack(path: string, rows: StudyRow[], i18n: I18n = russian): Pack {
  const words: WordEntry[] = rows
    .filter((r) => r.translations.length > 0)
    .map((r) => ({
      word: r.word,
      level: levelOf(r.word) ?? "C1",
      translations: r.translations,
      senses: sensesFrom(r.explanation, r.glossLanguage),
      ...(r.glossLanguage ? { glossLanguage: r.glossLanguage } : {}),
      examples: r.examples,
    }));
  return {
    id: `table:${path}`,
    title: tableTitle(path),
    emoji: "📒",
    description: i18n.t("wordsFromNote"),
    own: true,
    words,
  };
}
