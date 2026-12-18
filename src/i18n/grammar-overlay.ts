import type { Exercise, GrammarTopic } from "../grammar.ts";
import { splitRow } from "../table.ts";
import { contentFingerprint } from "./word-overlay.ts";

export interface ExerciseOverlay {
  explain: string;
  translation?: string;
  hint?: string;
}

export interface GrammarOverlay {
  topic: string;
  lang: string;
  title: string;
  summary: string;
  article: string;
  keyPoints: string[];
  /** Captions and explanations by picture word; required when the topic has pictures. */
  pictures?: Record<string, { text: string; explain?: string }>;
  exercises: ExerciseOverlay[];
}

export interface BuiltGrammarOverlay extends GrammarOverlay {
  fingerprint: string;
}

const CYRILLIC = /\p{Script=Cyrillic}/u;
const HTML = /<!--|<\?|<![a-z]|<!\[|<\/?[a-z][\w:-]*(?:\s[^>]*|\/)?>/i;
const WORD_START = /^[\p{L}\p{M}\p{N}]/u;
const WORD_END = /[\p{L}\p{M}\p{N}]$/u;
const HEADING = /^\s*(#{1,6})(?=\s|$)/;
const SEPARATOR = /^:?-+:?$/;
const TABLE_END = /^(?:\s*$| {4}|\t|\s*(?:>|(?:[-+*]|\d+[.)])\s|[`~]{3,}|[-*_]{3,}\s*$))/;
const LATIN = String.raw`\p{Script=Latin}[\p{Script=Latin}\p{M}]*`;
const HINT_WORD = `-?${LATIN}(?:['’-]${LATIN})*`;
const HINT_PART = new RegExp(`${HINT_WORD}(?:(?:[ \t]*/[ \t]*|[ \t]+)${HINT_WORD})*`, "gu");

export function grammarFingerprint(exercises: Exercise[]): string {
  const fields = ["type", "q", "options", "answer", "answers", "words", "wrong", "correct", "hint", "explain", "ru", "unavailable"];
  return contentFingerprint(JSON.stringify(exercises, fields));
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function textProblem(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return "must be non-empty text";
  if (CYRILLIC.test(value)) return "contains Cyrillic";
  if (HTML.test(value)) return "contains HTML";
}

function missingHintPart(source: string, translated: string): string | undefined {
  // Keep each English word or slash-separated prompt, even if its position in the hint changes.
  const parts = source.match(HINT_PART) ?? [];
  let remaining = translated;
  for (const part of parts.sort((a, b) => b.length - a.length)) {
    const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp("(?<![\\p{L}\\p{M}])" + escaped + "(?![\\p{L}\\p{M}])", "u");
    if (!match.test(remaining)) return part;
    remaining = remaining.replace(match, "\uFFFC");
  }
}

function exerciseProblem(value: unknown, source: Exercise): string | undefined {
  if (!record(value)) return "must be an object";
  const sourceHint = source.type === "input" && source.hint && CYRILLIC.test(source.hint) ? source.hint : undefined;
  const required = ["explain"];
  if (Object.hasOwn(source, "ru")) required.push("translation");
  if (sourceHint) required.push("hint");
  for (const field of required) {
    const problem = textProblem(value[field]);
    if (problem) return field + " " + problem;
  }
  const extra = Object.keys(value).find((field) => !required.includes(field));
  if (extra) return "unexpected field " + extra;
  if (sourceHint && typeof value.hint === "string") {
    const part = missingHintPart(sourceHint, value.hint);
    if (part) return "hint must keep the English text " + JSON.stringify(part);
  }
}

function picturesProblem(value: unknown, topic: GrammarTopic): string | undefined {
  const pictures = topic.pictures ?? [];
  if (!pictures.length) return value === undefined ? undefined : "unexpected field pictures";
  if (!record(value)) return "pictures must be an object";
  const extra = Object.keys(value).find((word) => !pictures.some((p) => p.word === word));
  if (extra) return "pictures: unexpected word " + extra;
  for (const { word, explain } of pictures) {
    const entry = value[word];
    if (!record(entry)) return `pictures: missing ${word}`;
    const fields = explain ? ["text", "explain"] : ["text"];
    for (const field of fields) {
      const problem = textProblem(entry[field]);
      if (problem) return `pictures, ${word}: ${field} ${problem}`;
    }
    const other = Object.keys(entry).find((field) => !fields.includes(field));
    if (other) return `pictures, ${word}: unexpected field ${other}`;
  }
}

function headingText(line: string): string {
  return line.replace(/^\s*(?:(?:>\s*|(?:[-+*]|\d+[.)])\s+))+/, "");
}

function sections(article: string): string[][] {
  const result: string[][] = [[]];
  for (const line of article.split(/\r?\n/)) {
    if (HEADING.test(headingText(line))) result.push([]);
    result[result.length - 1].push(line);
  }
  return result;
}

function tableRows(line: string): string[] | null {
  return line.includes("|") ? splitRow(line.trimStart().startsWith("|") ? line : "|" + line) : null;
}

export function tables(lines: string[]): string[][][] {
  const rows = lines.map(tableRows);
  const result: string[][][] = [];
  for (let i = 1; i < rows.length; i++) {
    const header = rows[i - 1];
    const separator = rows[i];
    if (!header || !separator?.length || !separator.every((cell) => SEPARATOR.test(cell))) continue;
    const table = [header, separator];
    // A new separator belongs to the preceding header, even without an intervening blank line.
    while (i + 1 < lines.length && !TABLE_END.test(lines[i + 1]) && !rows[i + 2]?.every((cell) => SEPARATOR.test(cell))) {
      i++;
      table.push(rows[i] ?? [lines[i].trim()]);
    }
    result.push(table);
  }
  return result;
}

function markers(lines: string[]): string[] {
  return lines.flatMap((line) => {
    const marks = line.match(/[✅❌]/gu);
    return marks ? [marks.join("")] : [];
  });
}

function englishExamples(lines: string[]): string[] {
  return lines.flatMap((line) => {
    if (line.includes("❌")) return [];
    const example = /^\s*-\s+(.*?)\s+—\s+/.exec(line)?.[1];
    return example && !CYRILLIC.test(example) ? [example.replaceAll("**", "")] : [];
  });
}

function articleProblem(article: string, source: string, warn?: (message: string) => void): string | undefined {
  const lines = article.split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    const where = `article line ${i + 1}`;
    const content = headingText(line);
    const heading = HEADING.exec(content);
    const previous = i ? headingText(lines[i - 1]) : "";
    const setext = /^\s*(?:=+|-+)\s*$/.test(content) && previous.trim() && !HEADING.test(previous);
    if ((heading && (heading[1] !== "###" || !content.slice(heading[0].length).trim())) || setext) {
      return `${where}: use ### headings only`;
    }
    const bold = line.split("**");
    if (bold.length % 2 === 0) return `${where}: unbalanced **`;
    for (let j = 1; j < bold.length; j++) {
      if (WORD_END.test(bold[j - 1]) && WORD_START.test(bold[j])) {
        return `${where}: bold must start and end at word boundaries`;
      }
    }
  }

  const expected = sections(source);
  const actual = sections(article);
  if (actual.length !== expected.length) {
    return `article: expected ${expected.length - 1} sections, got ${actual.length - 1}`;
  }
  for (const [i, original] of expected.entries()) {
    const translated = actual[i];
    const where = i ? `article section ${i}` : "article before the first heading";
    if (JSON.stringify(markers(original)) !== JSON.stringify(markers(translated))) {
      return `${where}: keep the ✅/❌ lines in order`;
    }
    const sourceTables = tables(original);
    const localTables = tables(translated);
    if (sourceTables.length !== localTables.length) {
      return `${where}: table count is ${localTables.length}, expected ${sourceTables.length}`;
    }
    for (const [j, rows] of sourceTables.entries()) {
      const local = localTables[j];
      const table = `${where}, table ${j + 1}`;
      if (rows.length !== local.length) return `${table}: expected ${rows.length} rows, got ${local.length}`;
      for (const [k, cells] of rows.entries()) {
        if (cells.length !== local[k].length) {
          return `${table}, row ${k + 1}: expected ${cells.length} columns, got ${local[k].length}`;
        }
        if (!warn || k === 1 || cells.some((cell) => cell.includes("❌"))) continue;
        for (const [l, cell] of cells.entries()) {
          if (!CYRILLIC.test(cell) && /[a-z]/i.test(cell)
              && cell.replaceAll("**", "") !== local[k][l].replaceAll("**", "")) {
            warn(`${table}, row ${k + 1}, column ${l + 1}: English cell changed: ${cell}`);
          }
        }
      }
    }
    if (warn && JSON.stringify(englishExamples(original)) !== JSON.stringify(englishExamples(translated))) {
      warn(`${where}: English example lines differ from the source`);
    }
  }
}

export function grammarOverlayProblem(
  value: unknown, topic: GrammarTopic, lang: string, warn?: (message: string) => void,
): string | undefined {
  if (!record(value)) return "overlay must be an object";
  if (value.topic !== topic.id || value.lang !== lang) return "expected topic " + topic.id + " and lang " + lang;
  const extra = Object.keys(value).find((field) => !["topic", "lang", "title", "summary", "article", "keyPoints", "pictures", "exercises"].includes(field));
  if (extra) return "unexpected field " + extra;
  for (const field of ["title", "summary", "article"]) {
    const problem = textProblem(value[field]);
    if (problem) return field + " " + problem;
  }
  for (const field of ["keyPoints", "exercises"] as const) {
    const entries = value[field];
    if (!Array.isArray(entries)) return field + " must be an array";
    if (entries.length !== topic[field].length) return field + ": expected " + topic[field].length + " items, got " + entries.length;
    for (const [i, entry] of entries.entries()) {
      const problem = field === "keyPoints" ? textProblem(entry) : exerciseProblem(entry, topic.exercises[i]);
      if (problem) return field + "[" + i + "]: " + problem;
    }
  }
  const picture = picturesProblem(value.pictures, topic);
  if (picture) return picture;
  return articleProblem(value.article as string, topic.article, warn);
}

export function isGrammarOverlay(value: unknown, topic: GrammarTopic, lang: string): value is BuiltGrammarOverlay {
  if (!record(value)) return false;
  const { fingerprint, ...overlay } = value;
  return fingerprint === grammarFingerprint(topic.exercises) && !grammarOverlayProblem(overlay, topic, lang);
}
