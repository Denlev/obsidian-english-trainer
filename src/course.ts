/**
 * Extra materials: textbooks turned into courses (units with rules and exercises).
 * A course is a folder of JSON files and pictures inside the plugin folder, not part of the
 * plugin build: materials/<course>/course.json, units/<unit>.json, img/*.
 * Progress lives in data.materials and never goes into training or the daily lesson.
 */

export interface CourseInfo {
  id: string;
  title: string;
  subtitle?: string;
  /** A line in Russian about what the course is. */
  description?: string;
  /** Picture for the course card, relative to the course folder. */
  cover?: string;
  /** CEFR level the book is for: "B1" or a range "B1–B2". Shown on the cover. */
  level?: string;
  sections: CourseSection[];
}

export interface CourseSection {
  title: string;
  ru?: string;
  units: CourseUnitRef[];
}

export interface CourseUnitRef {
  id: string;
  /** Number as printed in the book, e.g. "1" or "App. 2". */
  number: string;
  title: string;
  ru?: string;
  /** "ready" units have a file in units/; the rest are listed but not converted yet. */
  ready?: boolean;
}

export function allUnits(course: CourseInfo): CourseUnitRef[] {
  return course.sections.flatMap((section) => section.units);
}

export interface CourseUnit {
  id: string;
  number: string;
  title: string;
  kind?: "story";
  /** What the unit is about, in Russian, 1–2 sentences. */
  ru?: string;
  rules: RuleBlock[];
  glossary?: CourseGlossaryEntry[];
  exercises: CourseExercise[];
}

export interface CourseGlossaryEntry {
  word: string;
  en: string;
  ru?: string;
}

/** A rules section (A, B, C… in the book) or part of a story. */
export interface RuleBlock {
  label?: string;
  title?: string;
  /** 1–2 sentences in Russian: what this part says. */
  ru?: string;
  /** Text and pictures in book order. Markdown without images. */
  parts: RulePart[];
}

export type RulePart = { md: string } | { img: string; alt?: string; width?: number };

export interface CourseExercise {
  id: string;
  /** The book's instruction, in English. */
  instruction: string;
  /** The instruction in Russian. */
  ru?: string;
  /** Words to choose from, a picture or a text shared by all items. */
  box?: string[];
  image?: string;
  text?: string;
  items: CourseItem[];
  /** Original exercise is retained for score history when its English fallback cannot be graded. */
  unavailable?: boolean;
}

/**
 * Exercise items. `example: true` is the book's worked example: shown filled in, not asked.
 * Typed answers are checked against the key; when they differ, the key is shown and the user
 * can still count their own answer as right (keys don't list every correct variant).
 */
export type CourseItem =
  /** `text` has one "___" per gap; answers[i] are the accepted variants for gap i. */
  | { type: "gap"; text: string; answers: string[][]; hint?: string; image?: string; example?: boolean }
  | { type: "choice"; text: string; options: string[]; answer: number; image?: string; example?: boolean }
  /**
   * A free sentence: `prompt` is what to write about, answers are the key's variants.
   * With `listen` (the English text) the voice reads it and the learner types what they hear: a
   * speaker button (normal and slow) is shown with `prompt` as the instruction, and the text is not.
   */
  | { type: "write"; prompt: string; answers: string[]; listen?: string; image?: string; example?: boolean }
  /** A discussion or project prompt with an optional sample answer. */
  | { type: "open"; prompt: string; sample?: string; image?: string }
  /** Match left to right: answer[i] is the index in `right` for left[i]. */
  | { type: "match"; left: string[]; right: string[]; answer: number[]; example?: number[] };

export interface ExerciseResult {
  correct: number;
  total: number;
  /** Date of the latest attempt, even if an earlier score was better. */
  at: string;
}

export interface UnitProgress {
  readAt?: string;
  /** Number of scored exercises, saved when the unit is opened. */
  exCount?: number;
  /** Best result per exercise id. */
  ex?: Record<string, ExerciseResult>;
}

/** Progress per course, per unit. */
export type MaterialsProgress = Record<string, Record<string, UnitProgress>>;

export const GAP = "___";

/** Lower case, one kind of apostrophe and dash, single spaces, no final punctuation. */
export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[\s"“”.!?,;:]+$/g, "")
    .replace(/^[\s"“”]+/g, "")
    .trim();
}

export function answerMatches(typed: string, variants: string[]): boolean {
  const t = normalizeAnswer(typed);
  return t.length > 0 && variants.some((v) => normalizeAnswer(v) === t);
}

/** Counts checked answers. A match counts each pair. */
export function askedCount(ex: CourseExercise): number {
  let n = 0;
  for (const it of ex.items) {
    if (it.type === "open") continue;
    if (it.type === "match") n += it.left.length - (it.example?.length ?? 0);
    else if (!it.example) n += it.type === "gap" ? it.answers.length : 1;
  }
  return n;
}

export function unitScore(unit: CourseUnit, p: UnitProgress | undefined): { done: number; total: number; correct: number; asked: number } {
  let correct = 0;
  let asked = 0;
  let done = 0;
  let total = 0;
  for (const ex of unit.exercises) {
    if (askedCount(ex) === 0) continue;
    total++;
    const r = p?.ex?.[ex.id];
    if (!r) continue;
    done++;
    correct += r.correct;
    asked += r.total;
  }
  return { done, total, correct, asked };
}

export function recordExercise(progress: MaterialsProgress, courseId: string, unitId: string, exId: string, correct: number, total: number, now = new Date()): ExerciseResult {
  const unit = ((progress[courseId] ??= {})[unitId] ??= {});
  const ex = (unit.ex ??= {});
  const prev = ex[exId];
  const next = { correct, total, at: now.toISOString() };
  // Keep the best score and the latest attempt date.
  const best = !prev || correct / Math.max(1, total) >= prev.correct / Math.max(1, prev.total) ? next : prev;
  ex[exId] = { ...best, at: prev && prev.at > next.at ? prev.at : next.at };
  return ex[exId];
}

/**
 * Checks a unit file. `hasFile` tells whether a path relative to the course folder exists.
 * Returns readable problems; an empty list means the unit is fine.
 */
export function validateUnit(u: unknown, hasFile: (path: string) => boolean): string[] {
  const errs: string[] = [];
  const err = (where: string, msg: string) => errs.push(`${where}: ${msg}`);
  const str = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  const img = (where: string, path: unknown) => {
    if (!str(path)) return err(where, "image path must be a string");
    if (/^[/\\]|\.\.|^[a-z]+:/i.test(path as string)) return err(where, `image path must be relative to the course folder: ${path}`);
    if (!hasFile(path as string)) err(where, `missing image file ${path}`);
  };
  if (!u || typeof u !== "object") return ["unit: not an object"];
  const unit = u as CourseUnit;
  if (!str(unit.id)) err("unit", "id is required");
  if (!str(unit.number)) err("unit", "number must be a non-empty string");
  if (!str(unit.title)) err("unit", "title is required");
  if (unit.kind !== undefined && unit.kind !== "story") err("unit", 'kind must be "story" when present');
  if (unit.glossary !== undefined) {
    if (!Array.isArray(unit.glossary)) err("unit", "glossary must be a list");
    else unit.glossary.forEach((entry, i) => {
      const w = `glossary[${i}]`;
      if (!entry || typeof entry !== "object") return err(w, "entry must be an object");
      if (!str(entry.word)) err(w, "word is required");
      if (!str(entry.en)) err(w, "en is required");
      if (entry.ru !== undefined && !str(entry.ru)) err(w, "ru must be a non-empty string");
    });
  }
  if (!Array.isArray(unit.rules) || unit.rules.length === 0) err("unit", "rules: at least one block");
  else
    unit.rules.forEach((b, i) => {
      const w = `rules[${i}]`;
      if (!Array.isArray(b.parts) || b.parts.length === 0) return err(w, "parts: at least one");
      b.parts.forEach((p, j) => {
        if ("md" in p) {
          if (!str(p.md)) err(`${w}.parts[${j}]`, "md is empty");
          if (/!\[[^\]]*\]\(|<img/i.test(p.md)) err(`${w}.parts[${j}]`, "put pictures in {img} parts, not in Markdown");
          if (boldOpensInWord(p.md)) err(`${w}.parts[${j}]`, "bold must not start inside a word (She**’s x** shows raw asterisks): bold the whole form");
        } else if ("img" in p) img(`${w}.parts[${j}]`, p.img);
        else err(`${w}.parts[${j}]`, "a part is {md} or {img}");
      });
    });
  // Reference units (the book's appendices) have rules only: exercises may be empty.
  if (!Array.isArray(unit.exercises)) err("unit", "exercises must be a list (empty for a reference unit)");
  else {
    const ids = new Set<string>();
    unit.exercises.forEach((ex, i) => {
      const w = `exercises[${i}] ${ex?.id ?? ""}`.trim();
      if (!str(ex.id)) err(w, "id is required");
      else if (ids.has(ex.id)) err(w, "duplicate id");
      else ids.add(ex.id);
      if (!str(ex.instruction)) err(w, "instruction is required");
      if (ex.image !== undefined) img(w, ex.image);
      if (ex.box !== undefined && (!Array.isArray(ex.box) || !ex.box.every(str))) err(w, "box must be a list of strings");
      if (!Array.isArray(ex.items) || ex.items.length === 0) return err(w, "items: at least one");
      const errorsBeforeItems = errs.length;
      ex.items.forEach((it, j) => {
        const iw = `${w} items[${j}]`;
        if (!it || typeof it !== "object") return err(iw, "item must be an object");
        if ("image" in it && it.image !== undefined) img(iw, it.image);
        switch (it.type) {
          case "gap": {
            const gaps = (it.text ?? "").split(GAP).length - 1;
            if (gaps < 1) err(iw, `text needs at least one ${GAP}`);
            if (!Array.isArray(it.answers) || it.answers.length !== gaps) err(iw, `answers must have one list per gap (${gaps})`);
            else it.answers.forEach((a, k) => (!Array.isArray(a) || a.length === 0 || !a.every(str)) && err(iw, `answers[${k}] must be a non-empty list of strings`));
            break;
          }
          case "choice":
            if (!str(it.text)) err(iw, "text is required");
            if (!Array.isArray(it.options) || it.options.length < 2 || !it.options.every(str)) err(iw, "options: 2 or more strings");
            else if (!Number.isInteger(it.answer) || it.answer < 0 || it.answer >= it.options.length) err(iw, "answer must be an option index");
            break;
          case "write":
            if (!str(it.prompt)) err(iw, "prompt is required");
            if (!Array.isArray(it.answers) || it.answers.length === 0 || !it.answers.every(str)) err(iw, "answers: at least one string from the key");
            if (it.listen !== undefined && !str(it.listen)) err(iw, "listen must be a non-empty string");
            break;
          case "open":
            if (!str(it.prompt)) err(iw, "prompt is required");
            if (it.sample !== undefined && !str(it.sample)) err(iw, "sample must be a non-empty string");
            break;
          case "match": {
            const okList = (l: unknown) => Array.isArray(l) && l.length > 0 && l.every(str);
            if (!okList(it.left) || !okList(it.right)) err(iw, "left and right: non-empty lists of strings");
            else if (!Array.isArray(it.answer) || it.answer.length !== it.left.length || !it.answer.every((a) => Number.isInteger(a) && a >= 0 && a < it.right.length))
              err(iw, "answer: one right index per left item");
            if (it.example !== undefined && (!Array.isArray(it.example) || !it.example.every((k) => Number.isInteger(k) && k >= 0 && k < (it.left?.length ?? 0))))
              err(iw, "example: indexes of left items shown as solved");
            break;
          }
          default:
            err(iw, `unknown type ${(it as { type?: string }).type}`);
        }
      });
      if (errs.length === errorsBeforeItems && !ex.items.some((it) => it.type === "open") && askedCount(ex) === 0)
        err(w, "nothing to answer: every item is an example");
    });
  }
  return errs;
}

/** Checks course.json: sections list units with unique ids; ready units need a file. */
const COURSE_LEVEL = /^(?:A1|A2|B1|B2|C1|C2)(?:[–-](?:A1|A2|B1|B2|C1|C2))?$/;

export function validateCourse(c: unknown, hasUnit: (id: string) => boolean, hasFile: (path: string) => boolean): string[] {
  const errs: string[] = [];
  if (!c || typeof c !== "object") return ["course: not an object"];
  const course = c as CourseInfo;
  if (!course.id || !course.title) errs.push("course: id and title are required");
  if (course.cover && !hasFile(course.cover)) errs.push(`course: missing cover ${course.cover}`);
  if (course.level !== undefined && !COURSE_LEVEL.test(course.level)) errs.push(`course: level must be a CEFR level like "B1" or "B1–B2", got ${JSON.stringify(course.level)}`);
  if (!Array.isArray(course.sections) || course.sections.length === 0) return [...errs, "course: sections are required"];
  const seen = new Set<string>();
  for (const s of course.sections) {
    if (!s.title || !Array.isArray(s.units)) {
      errs.push("section: title and units are required");
      continue;
    }
    for (const u of s.units) {
      if (!u.id || !u.number || !u.title) errs.push(`section ${s.title}: unit needs id, number and title`);
      if (seen.has(u.id)) errs.push(`unit ${u.id}: listed twice`);
      seen.add(u.id);
      if (u.ready && !hasUnit(u.id)) errs.push(`unit ${u.id}: marked ready but units/${u.id}.json is missing`);
      if (!u.ready && hasUnit(u.id)) errs.push(`unit ${u.id}: has a file but is not marked ready`);
    }
  }
  return errs;
}

/**
 * True when a bold pair opens right after a letter and before an apostrophe ("She**’s x**"),
 * which Markdown shows as raw asterisks. A pair that closes there ("**do**’") is fine, so
 * only opening markers (the 1st, 3rd, … "**" of a paragraph) count.
 */
export function boldOpensInWord(md: string): boolean {
  return md.split(/\n\s*\n/).some((line) => {
    let n = 0;
    for (const m of line.matchAll(/\*\*/g)) {
      if (n++ % 2 === 0 && /[\w)]$/.test(line.slice(0, m.index)) && /^['’]/.test(line.slice(m.index + 2))) return true;
    }
    return false;
  });
}
