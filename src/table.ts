import type { Example, StudyRow, WordEntry } from "./types.ts";

/**
 * The Study Words table has the same columns as the user's own word table:
 * | Слово | Перевод | Объяснение | Пример | # |
 * Multi-line cells use <br>, numbered items look like "1) ...".
 */
export const TABLE_HEADER =
  "| Слово | Перевод | Объяснение | Пример | # |\n| --- | --- | --- | --- | --- |";

const BR = /<br\s*\/?>/gi;
const NUMBERED = /^\s*\d+[).]\s*/;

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

export function parseExamples(cell: string): Example[] {
  const out: Example[] = [];
  for (const raw of lines(cell)) {
    const ru = raw.match(/^\((.*)\)$/s);
    if (ru && out.length > 0 && !out[out.length - 1].ru) {
      out[out.length - 1].ru = ru[1].trim();
    } else {
      out.push({ en: stripMd(raw.replace(NUMBERED, "")), ru: "" });
    }
  }
  return out.filter((e) => e.en.length > 0);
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
      translations: lines(cells[1] ?? "").map((l) => stripMd(l.replace(NUMBERED, ""))).filter(Boolean),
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
