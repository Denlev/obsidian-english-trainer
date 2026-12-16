import { boldOpensInWord, GAP, normalizeAnswer, type CourseInfo, type CourseUnit } from "../course.ts";
import { tables } from "./grammar-overlay.ts";
import { contentFingerprint } from "./word-overlay.ts";

export const FREE_COURSE_IDS = ["classics", "phrases", "stories-a1-a2", "voa-news"] as const;

export interface CourseOverlay {
  course: string;
  unit?: string;
  lang: string;
  fields: Record<string, string>;
}

export interface BuiltCourseOverlay extends CourseOverlay {
  fingerprint: string;
}

type CourseSource = CourseInfo | CourseUnit;

const CYRILLIC = /\p{Script=Cyrillic}/u;
const LATIN = /\p{Script=Latin}/u;
const HTML = /<!--|<\?|<![a-z]|<!\[|<\/?[a-z][\w:-]*(?:\s[^>]*|\/)?>/i;
const ACTION = /\b(?:choose|pick|select|find|use|write|type|say|give|answer|match|translate|translation|equivalent|complete|fill)\b/i;
const RUSSIAN_TARGET = /\b(?:(?:in|into|from|to|use|speak)\s+russian|russian\s+(?:translations?|equivalents?|words?|phrases?|sentences?|versions?|meanings?|answers?|text|definitions?))\b/i;
const LEARNER_PROMPT = /^exercises\.\d+\.(?:instruction|text|items\.\d+\.(?:text|prompt))$/;
const RUSSIAN_NAMES = /\b(?:russian|rus[oa]s?|russisch\w*)\b|russe\b/i;
const LANGUAGE_NAMES: Record<string, RegExp> = {
  es: /\b(?:español|castellano)\b/i,
  fr: /\bfrançais\b/i,
  de: /\bdeutsch\w*\b/i,
  pt: /\bportuguês\b/i,
};

export function isBundledCourse(id: string): boolean {
  return FREE_COURSE_IDS.some((course) => course === id);
}

export function needsLearnerLanguage(text: string): boolean {
  return !CYRILLIC.test(text) && RUSSIAN_TARGET.test(text) && ACTION.test(text);
}

export function courseOverlayKey(course: string, unit?: string): string {
  return unit === undefined ? course : course + "/" + unit;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sourceFields(source: CourseSource): Map<string, string> {
  const fields = new Map<string, string>();
  function walk(value: unknown, path: string): void {
    if (typeof value === "string") {
      if (CYRILLIC.test(value) || (LEARNER_PROMPT.test(path) && needsLearnerLanguage(value))) fields.set(path, value);
    } else if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) walk(child, path ? path + "." + key : key);
    }
  }
  walk(source, "");
  return fields;
}

export function courseFingerprint(source: CourseSource): string {
  const fields = [...sourceFields(source)].sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1);
  return contentFingerprint(JSON.stringify(fields));
}

export function applyCourseFields<T extends CourseSource>(source: T, fields: CourseOverlay["fields"]): T {
  function walk(value: unknown, path: string): unknown {
    if (typeof value === "string" && Object.hasOwn(fields, path)) return fields[path];
    if (Array.isArray(value)) return value.map((child, i) => walk(child, path + "." + i));
    if (record(value)) {
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [
        key, walk(child, path ? path + "." + key : key),
      ]));
    }
    return value;
  }
  return walk(source, "") as T;
}

// Compare the destinations, including images, reference links and URLs in plain text.
function links(text: string): string[] {
  const link = /(!?)\[[^\]\n]*\]\(\s*(<[^>\n]+>|(?:\\.|[^()\s\\]|\([^()\n]*\))+)(?:\s+["'][^\n]*?["'])?\s*\)|(!?)\[[^\]\n]*\]\[([^\]\n]*)\]|^[ \t]*\[([^\]\n]+)\]:[ \t]*(<[^>\n]+>|\S+)|https?:\/\/[^\s<>\]]+/gm;
  return [...text.matchAll(link)].map((match) => {
    if (match[2]) return (match[1] ? "image " : "link ") + match[2].replace(/^<|>$/g, "");
    if (match[4] !== undefined) return (match[3] ? "image reference " : "link reference ") + match[4];
    if (match[5]) return "reference " + match[5] + " " + match[6];
    return match[0].replace(/[).,;!?]+$/, "");
  });
}

function markdownBlocks(lines: string[]): string[] {
  return lines.flatMap((line, i) => {
    const match = /^([ \t]*)(>+[ \t]*)?((?:[-+*]|\d+[.)])[ \t]+)?(#{1,6}(?=\s|$))?/.exec(line)!;
    const [, indent, quote, list, heading] = match;
    if (quote || list || heading) {
      return [JSON.stringify([list ? indent.replaceAll("\t", "    ").length : 0, quote?.trim(),
        list && (/^\d/.test(list) ? "ordered" : "bullet"), heading])];
    }
    if (i && lines[i - 1].trim() && /^[ \t]*(=+|-+)[ \t]*$/.test(line)) return [line.trim()[0]];
    return [];
  });
}

function credit(line: string): string | undefined {
  // The free course sources use an italic credit with a localized label before the link.
  return /^\s*\*(?:Источник|Фразы):\s*(\[[^\n]+)$/.exec(line)?.[1];
}

function linkLabels(text: string): string {
  return text.replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1");
}

function englishParts(text: string): string[] {
  return text.split(/\r?\n/).flatMap((line) => {
    if (!CYRILLIC.test(line)) return LATIN.test(line) ? [line.trim()] : [];
    // Keep English phrases in mixed lines, including table cells, emphasis and quotes.
    const segments = line.split(/\p{Script=Cyrillic}+/u);
    return segments.flatMap((part) => {
      const english = part.replace(/^[\s|*—–:;,]+|[\s|*—–:;,]+$/g, "");
      return LATIN.test(english) ? [english] : [];
    });
  });
}

function markdownProblem(source: string, local: string, warn?: (message: string) => void): string | undefined {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!same(links(source), links(local))) return "keep the original links and images with the same URLs";
  if (local.split(/\n\s*\n/).some((part) => (part.match(/(?<!\\)\*\*/g)?.length ?? 0) % 2 !== 0
    || (part.match(/(?<![\\_])__(?!_)/g)?.length ?? 0) % 2 !== 0)
    || boldOpensInWord(local)) return "unbalanced or misplaced bold markers";
  const original = source.split(/\r?\n/);
  const translated = local.split(/\r?\n/);
  if (!same(markdownBlocks(original), markdownBlocks(translated))) return "keep the original Markdown headings, list items and quotes";
  const originalTables = tables(original);
  const localTables = tables(translated);
  const shape = (list: string[][][]) => list.map((table) => table.map((row) => row.length));
  if (!same(shape(originalTables), shape(localTables))) return "keep the original Markdown table rows and columns";
  for (const line of original) {
    const attribution = credit(line);
    if (attribution && !translated.some((candidate) => candidate.trimEnd().endsWith(attribution))) {
      return "keep the original source attribution, author and licence";
    }
  }
  if (warn) {
    const translatedLabels = linkLabels(local);
    for (const part of englishParts(linkLabels(source))) {
      if (!translatedLabels.includes(part)) warn("English segment changed: " + JSON.stringify(part));
    }
  }
}

function hasAnswer(text: string, answer: string): boolean {
  const escaped = normalizeAnswer(answer).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !!escaped && new RegExp("(?<![\\p{L}\\p{M}\\p{N}])" + escaped + "(?![\\p{L}\\p{M}\\p{N}])", "u").test(normalizeAnswer(text));
}

function referenceChanged(before: string | undefined, after: string | undefined, key: string, translatedKey: string): boolean {
  return !!before && !!after && hasAnswer(before, key) && !hasAnswer(after, translatedKey);
}

function exerciseProblem(source: CourseUnit, local: CourseUnit): string | undefined {
  for (const [i, exercise] of source.exercises.entries()) {
    const translated = local.exercises[i];
    for (const [j, item] of exercise.items.entries()) {
      const target = translated.items[j];
      const path = "exercises." + i + ".items." + j;
      const options = target.type === "choice" ? [target.options] : target.type === "match" ? [target.left, target.right] : [];
      for (const list of options) {
        const keys = list.map((option) => normalizeAnswer(option).normalize("NFC"));
        if (keys.some((key) => !key) || new Set(keys).size !== keys.length) return path + ": options must stay distinct";
      }
      if (item.type === "choice" && target.type === "choice") {
        const key = item.options[item.answer];
        const translatedKey = target.options[target.answer];
        if (referenceChanged(item.text, target.text, key, translatedKey)
          || referenceChanged(exercise.text, translated.text, key, translatedKey)) {
          return path + ": the correct option must stay consistent with the question text";
        }
      }
      if (item.type === "gap" && target.type === "gap" && target.text.split(GAP).length !== item.answers.length + 1) {
        return path + ": keep one " + GAP + " per answer group";
      }
      if ((item.type !== "gap" || target.type !== "gap") && (item.type !== "write" || target.type !== "write")) continue;
      if (item.type === "write" && target.type === "write") {
        const words = /^\*\*([^*]+ \/ [^*]+)\*\*/.exec(item.prompt)?.[0];
        if (words && !CYRILLIC.test(words) && !target.prompt.includes(words)) return path + ": keep the English words to reorder";
      }
      const references = [
        [exercise.text, translated.text],
        ...(exercise.box ?? []).map((word, k) => [word, translated.box?.[k]]),
        item.type === "gap" && target.type === "gap" ? [item.text, target.text] : [],
        item.type === "write" && target.type === "write" ? [item.prompt, target.prompt] : [],
      ];
      const answers = item.answers.flat();
      const translatedAnswers = target.answers.flat();
      for (const [k, answer] of answers.entries()) {
        if (CYRILLIC.test(answer) && englishParts(answer).some((part) => !translatedAnswers[k].includes(part))) {
          return path + ": keep the English text in the answer key";
        }
        for (const [before, after] of references) {
          if (referenceChanged(before, after, answer, translatedAnswers[k])) {
            return path + ": answer must stay consistent with the prompt or word box (" + JSON.stringify(answer) + ")";
          }
        }
      }
    }
  }
}

export function courseOverlayProblem(
  value: unknown, source: CourseSource, course: string, lang: string, warn?: (message: string) => void,
): string | undefined {
  if (!record(value)) return "overlay must be an object";
  const unit = "exercises" in source ? source.id : undefined;
  if (value.course !== course || (unit === undefined ? Object.hasOwn(value, "unit") : value.unit !== unit) || value.lang !== lang) {
    return "expected course " + course + (unit === undefined ? " without a unit field" : " and unit " + unit) + " for " + lang;
  }
  const extra = Object.keys(value).find((key) => !["course", "unit", "lang", "fields"].includes(key));
  if (extra) return "unexpected overlay property " + extra;
  const fields = value.fields;
  if (!record(fields)) return "fields must be an object";
  const expected = sourceFields(source);
  for (const path of Object.keys(fields)) {
    if (!expected.has(path)) return "unexpected field path " + path;
  }
  for (const [path, original] of expected) {
    if (!Object.hasOwn(fields, path)) return "missing field path " + path;
    const local = fields[path];
    if (typeof local !== "string" || !local.trim()) return path + ": must be non-empty text";
    if (CYRILLIC.test(local)) return path + ": contains Cyrillic";
    if (HTML.test(local)) return path + ": contains HTML";
    if (needsLearnerLanguage(original) && (RUSSIAN_NAMES.test(local) || !LANGUAGE_NAMES[lang]?.test(local))) {
      return path + ": the instruction must name the learner's language (" + lang + ")";
    }
    const problem = markdownProblem(original, local,
      path.endsWith(".md") && warn ? (message) => warn(path + ": " + message) : undefined);
    if (problem) return path + ": " + problem;
  }
  if ("exercises" in source) return exerciseProblem(source, applyCourseFields(source, fields as CourseOverlay["fields"]));
}

export function isCourseOverlay(value: unknown, source: CourseSource, course: string, lang: string): value is BuiltCourseOverlay {
  if (!record(value)) return false;
  const { fingerprint, ...overlay } = value;
  return fingerprint === courseFingerprint(source) && !courseOverlayProblem(overlay, source, course, lang);
}
