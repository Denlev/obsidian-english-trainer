import type { Example, StudyRow, WordEntry } from "./types.ts";

/**
 * The Study Words table has the same columns as the user's own word table:
 * | Слово | Перевод | Объяснение | Пример | # |
 * Multi-line cells use <br>, numbered items look like "1) ...".
 */
export const TABLE_HEADER =
  "| Слово | Перевод | Объяснение | Пример | # |\n| --- | --- | --- | --- | --- |";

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

function isHeader(cells: string[]): boolean {
  const first = cells[0]?.replace(/\*/g, "").trim().toLowerCase();
  return cells.length >= 4 && (first === "слово" || first === "word");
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
export function parseExamples(cell: string): Example[] {
  const out: Example[] = [];
  for (const raw of lines(cell)) {
    for (const seg of splitNumbered(stripMd(raw))) {
      if (seg.startsWith("(") && CYR.test(seg)) {
        // A translation line for the previous sentence; anything after its ")" is a stray note.
        const ru = seg.match(/^\(([\s\S]*?)\)/)?.[1] ?? seg.slice(1);
        if (out.length > 0 && !out[out.length - 1].ru) out[out.length - 1].ru = ru.trim();
        continue;
      }
      const parts = splitRussianGroups(seg);
      const en = parts.en.replace(/\s+/g, " ").replace(/\s+([.,!?;:])/g, "$1").trim();
      if (!en || CYR.test(en)) continue;
      out.push({ en, ru: parts.ru.join(" ") });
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
  rows: StudyRow[];
  /** Index of the last line that belongs to the table, or -1 if there is no table. */
  lastLine: number;
}

function locate(md: string): TableLocation {
  const all = md.split("\n");
  const rows: StudyRow[] = [];
  let inTable = false;
  let lastLine = -1;
  for (let i = 0; i < all.length; i++) {
    const cells = splitRow(all[i]);
    if (!inTable) {
      if (cells && isHeader(cells)) {
        const sep = splitRow(all[i + 1] ?? "");
        if (sep && isSeparator(sep)) {
          inTable = true;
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
    rows.push({
      word,
      translations: parseTranslations(cells[1] ?? ""),
      explanation: lines(cells[2] ?? ""),
      examples: parseExamples(cells[3] ?? ""),
      n: Number.isFinite(n) ? n : null,
    });
  }
  return { rows, lastLine };
}

export function parseStudyTable(md: string): StudyRow[] {
  return locate(md).rows;
}

function esc(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

/** Formats a dictionary entry as a table row in the user's format. */
export function formatRow(entry: WordEntry, n: number): string {
  const translations = entry.translations.map((t, i) => `${i + 1}) ${t}`).join("<br>");
  const explanation =
    entry.senses.length === 1
      ? `${entry.senses[0].en}<br>(${entry.senses[0].ru})`
      : entry.senses.map((s, i) => `${i + 1}) ${s.en}<br>(${s.ru})`).join("<br>");
  const examples = entry.examples.map((e, i) => `${i + 1}) ${e.en}<br>(${e.ru})`).join("<br>");
  return `| ${esc(`**${entry.word}**`)} | ${esc(translations)} | ${esc(explanation)} | ${esc(examples)} | ${n} |`;
}

/** Appends a word to the table (creating the table if needed). Returns null if the word is already there. */
export function appendEntry(md: string, entry: WordEntry): string | null {
  const { rows, lastLine } = locate(md);
  const key = normalizeWord(entry.word);
  if (rows.some((r) => normalizeWord(r.word) === key)) return null;
  const n = rows.reduce((max, r) => Math.max(max, r.n ?? 0), 0) + 1;
  const row = formatRow(entry, n);
  if (lastLine < 0) {
    const base = md.replace(/\s*$/, "");
    return `${base}${base ? "\n\n" : ""}${TABLE_HEADER}\n${row}\n`;
  }
  const all = md.split("\n");
  all.splice(lastLine + 1, 0, row);
  return all.join("\n");
}
