import { I18n, LANGUAGES, isLanguage, russian, type Language } from "./i18n/index.ts";
import type { Example, Sense, StudyRow, WordEntry } from "./types.ts";

/**
 * The word table has the same columns as the user's own word table:
 * | Слово | Перевод | Объяснение | Пример | # |
 * Multi-line cells use <br>, numbered items look like "1) ...".
 */
function headerCells(i18n: I18n): string[] {
  return [i18n.t("word"), i18n.t("translation"), i18n.t("definition"), i18n.t("example"), "#"];
}

export function tableHeader(i18n: I18n): string {
  return `| ${headerCells(i18n).join(" | ")} |\n| --- | --- | --- | --- | --- |`;
}

export const TABLE_HEADER = tableHeader(russian);

const BR = /<br\s*\/?>/gi;

export function normalizeWord(word: string): string {
  return word.replace(/\*\*/g, "").trim().toLowerCase();
}

/** Splits a Markdown table line into cells, honouring escaped pipes (\|). */
export function splitRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return null;
  const cells: string[] = [];
  let cur = "";
  for (let i = 1; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && trimmed[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) cells.push(cur.trim());
  return cells;
}

function isSeparator(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

const HEADERS = (Object.keys(LANGUAGES) as Language[]).map((language) => ({
  language,
  cells: headerCells(new I18n(language)).map((cell) => cell.toLowerCase()),
}));

function headerLanguage(cells: string[]): Language | null {
  if (cells.length < 4) return null;
  const labels = cells.map((cell) => cell.replace(/\*/g, "").trim().normalize("NFC").toLowerCase());
  // Older notes only needed the first column to match one of these two aliases.
  if (labels[0] === HEADERS[0].cells[0] || labels[0] === "word") return "ru";
  return HEADERS.find(({ cells }) => cells.slice(0, 4).every((cell, i) => cell === labels[i]))?.language ?? null;
}

// An invisible Markdown comment keeps the row's language when it differs from the header.
const ROW_LANGUAGE = /<!-- ew-lang:(\w+) -->/;
const EXAMPLE_SENSE = /<!-- ew-sense:(\d+) -->\s*$/;
const GLOSS_LANGUAGE = /^\[(ru|es|fr|de|pt)\]\s+(.+)$/;

export function taggedGloss(text: string, language: StudyRow["glossLanguage"]): string | undefined {
  const match = GLOSS_LANGUAGE.exec(text);
  return match && match[1] === language ? match[2] : undefined;
}

export function lines(cell: string): string[] {
  return cell
    .split(BR)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

export function stripMd(text: string): string {
  return text.replace(/\*\*/g, "").replace(/<[^>]+>/g, "").trim();
}

const CYR = /[а-яё]/i;

/** Splits off top-level "(…)" groups that contain Russian text (nested brackets allowed). */
function splitRussianGroups(text: string): { en: string; ru: string[] } {
  let en = "";
  const ru: string[] = [];
  let depth = 0;
  let group = "";
  for (const ch of text) {
    if (ch === "(") {
      if (depth > 0) group += ch;
      depth++;
    } else if (ch === ")" && depth > 0) {
      depth--;
      if (depth > 0) group += ch;
      else if (CYR.test(group)) ru.push(group.trim());
      else en += `(${group})`;
      if (depth === 0) group = "";
    } else if (depth > 0) group += ch;
    else en += ch;
  }
  if (depth > 0) en += `(${group}`;
  return { en, ru };
}

/** "1) a 2) b" in one line -> ["a", "b"]; a line without numbers stays whole. */
export function splitNumbered(line: string): string[] {
  return line
    .split(/(?:^|\s)\d+\s*\)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Examples in either style:
 *   1) Sentence.<br>(Перевод.)<br>2) Sentence.<br>(Перевод.)
 *   1) Sentence. (Перевод.) 2) Sentence. (Перевод.)
 * Notes that are not English sentences ("change your tune → «поменять мнение»") are skipped.
 */
export function parseExamples(cell: string, language: StudyRow["glossLanguage"] = "ru"): Example[] {
  const out: Example[] = [];
  for (const raw of lines(cell)) {
    const tagged = taggedGloss(stripMd(raw), language);
    if (tagged) {
      const previous = out.at(-1);
      if (previous && !previous.ru) previous.ru = tagged;
      continue;
    }
    const segments = splitNumbered(stripMd(raw));
    const sense = EXAMPLE_SENSE.exec(raw)?.[1];
    for (const [i, seg] of segments.entries()) {
      if (seg.startsWith("(") && CYR.test(seg)) {
        // A translation line for the previous sentence; anything after its ")" is a stray note.
        const ru = seg.match(/^\(([\s\S]*?)\)/)?.[1] ?? seg.slice(1);
        if (out.length > 0 && !out[out.length - 1].ru) out[out.length - 1].ru = ru.trim();
        continue;
      }
      const parts = splitRussianGroups(seg);
      const en = parts.en.replace(/\s+/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();
      if (!en || CYR.test(en)) continue;
      out.push({ en, ru: parts.ru.join(" "), ...(sense !== undefined && i === segments.length - 1 ? { sense: Number(sense) } : {}) });
    }
  }
  return out;
}

/** Translation options; "(разг.) …" or "(UK usually puma)" lines are notes to the previous option. */
export function parseTranslations(cell: string): string[] {
  const out: string[] = [];
  for (const raw of lines(cell)) {
    for (const seg of splitNumbered(stripMd(raw))) {
      const text = seg.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const isNote = /^\([^)]*\)$/.test(text) || /^«[^»]*»$/.test(text);
      if (isNote && out.length > 0) out[out.length - 1] += ` ${text}`;
      else out.push(text);
    }
  }
  return out;
}

interface TableLocation {
  /** Index of the last line that belongs to the table, or -1 if there is no table. */
  lastLine: number;
  language: Language;
}

function scanTable(
  all: string[],
  visit: (cells: string[], word: string, n: number | null, language: Language) => void,
): TableLocation {
  let language: Language | null = null;
  let lastLine = -1;
  for (let i = 0; i < all.length; i++) {
    const cells = splitRow(all[i]);
    if (!language) {
      const header = cells ? headerLanguage(cells) : null;
      if (header) {
        const sep = splitRow(all[i + 1] ?? "");
        if (sep && isSeparator(sep)) {
          language = header;
          lastLine = i + 1;
          i++;
        }
      }
      continue;
    }
    if (!cells) break;
    lastLine = i;
    const word = stripMd(cells[0] ?? "");
    if (!word) continue;
    const n = parseInt((cells[4] ?? "").replace(/\D/g, ""), 10);
    visit(cells, word, Number.isFinite(n) ? n : null, language);
  }
  return { lastLine, language: language ?? "ru" };
}

export function parseStudyTable(md: string): StudyRow[] {
  const rows: StudyRow[] = [];
  scanTable(md.split("\n"), (cells, word, n, language) => {
    const marker = ROW_LANGUAGE.exec(cells[1] ?? "")?.[1];
    const glossLanguage = marker === "en" || isLanguage(marker) ? marker : language;
    rows.push({
      word,
      translations: parseTranslations(cells[1] ?? ""),
      explanation: lines(cells[2] ?? ""),
      examples: parseExamples(cells[3] ?? "", glossLanguage),
      ...(glossLanguage === "ru" ? {} : { glossLanguage }),
      n,
    });
  });
  return rows;
}

function esc(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function glossPair(en: string, gloss: string, language: NonNullable<WordEntry["glossLanguage"]>): string {
  if (language === "ru") return `${en}<br>(${gloss})`;
  return gloss && language !== "en" ? `${en}<br>[${language}] ${gloss}` : en;
}

export function formatSenses(senses: Sense[], language: NonNullable<WordEntry["glossLanguage"]>): string {
  if (senses.length === 1) return glossPair(senses[0].en, senses[0].ru, language);
  return senses.map(({ en, ru }, i) => `${i + 1}) ${glossPair(en, ru, language)}`).join("<br>");
}

/** Formats a dictionary entry as a table row in the user's format. */
export function formatRow(entry: WordEntry, n: number, tableLanguage: Language = "ru"): string {
  const language = entry.glossLanguage ?? "ru";
  const marker = language === tableLanguage ? "" : ` <!-- ew-lang:${language} -->`;
  const translations = entry.translations.map((t, i) => `${i + 1}) ${t}`).join("<br>");
  const explanation = formatSenses(entry.senses, language);
  const examples = entry.examples.map((e, i) => {
    const marker = e.sense === undefined ? "" : ` <!-- ew-sense:${e.sense} -->`;
    return `${i + 1}) ${glossPair(e.en + marker, e.ru, language)}`;
  }).join("<br>");
  return `| ${esc(`**${entry.word}**`)} | ${esc(translations)}${marker} | ${esc(explanation)} | ${esc(examples)} | ${n} |`;
}

/** Appends a word to the table (creating the table if needed). Returns null if the word is already there. */
export function appendEntry(md: string, entry: WordEntry, i18n = russian): string | null {
  const all = md.split("\n");
  const key = normalizeWord(entry.word);
  let duplicate = false;
  let max = 0;
  const { lastLine, language } = scanTable(all, (_cells, word, n) => {
    if (normalizeWord(word) === key) duplicate = true;
    max = Math.max(max, n ?? 0);
  });
  if (duplicate) return null;
  const row = formatRow(entry, max + 1, lastLine < 0 ? i18n.language : language);
  if (lastLine < 0) {
    const base = md.replace(/\s*$/, "");
    return `${base}${base ? "\n\n" : ""}${tableHeader(i18n)}\n${row}\n`;
  }
  all.splice(lastLine + 1, 0, row);
  return all.join("\n");
}
