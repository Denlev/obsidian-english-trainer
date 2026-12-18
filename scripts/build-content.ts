import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { allUnits, type CourseInfo, type CourseUnit } from "../src/course.ts";
import type { GrammarTopic } from "../src/grammar.ts";
import { courseFingerprint, courseOverlayKey, courseOverlayProblem, FREE_COURSE_IDS, type BuiltCourseOverlay, type CourseOverlay } from "../src/i18n/course-overlay.ts";
import { grammarFingerprint, grammarOverlayProblem, type BuiltGrammarOverlay, type GrammarOverlay } from "../src/i18n/grammar-overlay.ts";
import { isGloss, isGlossList, packFingerprint, type WordGlosses, type WordOverlay } from "../src/i18n/word-overlay.ts";
import { LANGUAGES } from "../src/i18n/language.ts";
import { PACKS } from "../src/packs/index.ts";
import type { Pack } from "../src/types.ts";

export function checkOverlay(file: string, pack: Pack, lang: string, onMissingExamples?: (message: string) => void): WordOverlay {
  let value;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("missing");
    throw new Error("cannot read overlay JSON");
  }
  if (value?.pack !== pack.id || value?.lang !== lang) throw new Error("pack/lang fields");
  const { title, description, words } = value;
  if (!isGloss(title) || !isGloss(description)) throw new Error("title/description");
  if (!Array.isArray(words) || words.length !== pack.words.length) {
    throw new Error(`${words?.length} words, expected ${pack.words.length}`);
  }
  const norm = (word: string) => word.trim().toLowerCase();
  const missingExamples: string[] = [];
  const glosses = pack.words.map((word, i): WordGlosses => {
    const entry = words[i];
    if (typeof entry?.word !== "string" || norm(entry.word) !== norm(word.word)) {
      throw new Error(`${word.word}: word #${i} is "${entry?.word}"`);
    }
    const { translations, senses, examples } = entry;
    if (!isGlossList(translations, 1, 4)) throw new Error(`${word.word}: translations`);
    if (!isGlossList(senses, word.senses.length)) throw new Error(`${word.word}: senses ${senses?.length}/${word.senses.length}`);
    if (!isGlossList(examples, 0, word.examples.length)) throw new Error(`${word.word}: examples ${examples?.length}/${word.examples.length}`);
    if (examples.length < word.examples.length) missingExamples.push(`${word.word} (${examples.length}/${word.examples.length})`);
    return [translations, senses, examples];
  });
  if (missingExamples.length) {
    const message = `missing example translations (translated/source): ${missingExamples.join(", ")}`;
    if (!onMissingExamples) throw new Error(message);
    onMissingExamples(message);
  }
  return { lang, fingerprint: packFingerprint(pack, glosses), title, description, words: glosses };
}

export function buildWordContent(packs: Pack[], source: string, output: string, warn = console.warn): void {
  for (const lang of Object.keys(LANGUAGES).filter((lang) => lang !== "ru")) {
    const overlays: Record<string, WordOverlay> = Object.create(null);
    const missing: string[] = [];
    for (const pack of packs) {
      try {
        overlays[pack.id] = checkOverlay(join(source, lang, "packs", `${pack.id}.json`), pack, lang,
          (message) => warn(`${lang}/${pack.id}: ${message}; using English for missing examples`));
      } catch (error) {
        const { message } = error as Error;
        if (message === "missing") missing.push(pack.id);
        else warn(`${lang}/${pack.id}: ${message}; omitted`);
      }
    }
    if (missing.length) warn(`${lang}: missing overlays for ${missing.join(", ")}`);
    const folder = join(output, lang);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "words.json"), JSON.stringify(overlays));
  }
}

export function readGrammarTopics(root: string): GrammarTopic[] {
  const folder = join(root, "data", "grammar");
  const syllabus: GrammarTopic[] = JSON.parse(readFileSync(join(folder, "topics.json"), "utf8"));
  return syllabus.map((topic) => ({
    ...topic,
    ...JSON.parse(readFileSync(join(folder, "topics", `${topic.id}.json`), "utf8")),
  }));
}

export function checkGrammarOverlay(file: string, topic: GrammarTopic, lang: string, warn = console.warn): BuiltGrammarOverlay {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("missing");
    throw new Error("cannot read overlay JSON");
  }
  const problem = grammarOverlayProblem(value, topic, lang, warn);
  if (problem) throw new Error(problem);
  return { ...value as GrammarOverlay, fingerprint: grammarFingerprint(topic.exercises) };
}

export function buildGrammarContent(topics: GrammarTopic[], source: string, output: string, warn = console.warn): void {
  for (const lang of Object.keys(LANGUAGES).filter((lang) => lang !== "ru")) {
    const overlays: Record<string, BuiltGrammarOverlay> = Object.create(null);
    const missing: string[] = [];
    for (const topic of topics) {
      const where = `${lang}/grammar/${topic.id}`;
      try {
        overlays[topic.id] = checkGrammarOverlay(join(source, lang, "grammar", `${topic.id}.json`), topic, lang,
          (message) => warn(`${where}: warning: ${message}`));
      } catch (error) {
        const { message } = error as Error;
        if (message === "missing") missing.push(topic.id);
        else warn(`${where}: ${message}; omitted`);
      }
    }
    if (missing.length) warn(`${lang}: missing grammar overlays for ${missing.length}/${topics.length} topics`);
    const folder = join(output, lang);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "grammar.json"), JSON.stringify(overlays));
  }
}

interface CourseSource {
  course: string;
  unit?: string;
  source: CourseInfo | CourseUnit;
}

export function readCourseSources(root: string): CourseSource[] {
  return FREE_COURSE_IDS.flatMap((course): CourseSource[] => {
    const folder = join(root, "courses", course);
    const source: CourseInfo = JSON.parse(readFileSync(join(folder, "course.json"), "utf8"));
    if (source.id !== course) throw new Error(`${course}: wrong course ID in source`);
    return [{ course, source }, ...allUnits(source).filter((ref) => ref.ready).map(({ id: unit }) => {
      if (!/^[a-z0-9-]+$/.test(unit)) throw new Error(`${course}: invalid unit ID ${unit}`);
      const source: CourseUnit = JSON.parse(readFileSync(join(folder, "units", `${unit}.json`), "utf8"));
      if (source.id !== unit) throw new Error(`${course}/${unit}: wrong unit ID in source`);
      return { course, unit, source };
    })];
  });
}

export function checkCourseOverlay(file: string, entry: CourseSource, lang: string, warn = console.warn): BuiltCourseOverlay {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("missing");
    throw new Error("cannot read overlay JSON");
  }
  const problem = courseOverlayProblem(value, entry.source, entry.course, lang, warn);
  if (problem) throw new Error(problem);
  return { ...value as CourseOverlay, fingerprint: courseFingerprint(entry.source) };
}

export function buildCourseContent(entries: CourseSource[], source: string, output: string, warn = console.warn): void {
  for (const lang of Object.keys(LANGUAGES).filter((lang) => lang !== "ru")) {
    const overlays: Record<string, BuiltCourseOverlay> = Object.create(null);
    let missing = 0;
    for (const entry of entries) {
      const { course, unit } = entry;
      const key = courseOverlayKey(course, unit);
      const where = `${lang}/courses/${key}`;
      try {
        overlays[key] = checkCourseOverlay(join(source, lang, "courses", course, `${unit ?? "course"}.json`), entry, lang,
          (message) => warn(`${where}: warning: ${message}`));
      } catch (error) {
        const { message } = error as Error;
        if (message === "missing") missing++;
        else warn(`${where}: ${message}; omitted`);
      }
    }
    if (missing) warn(`${lang}: missing course overlays for ${missing}/${entries.length} files`);
    const folder = join(output, lang);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "courses.json"), JSON.stringify(overlays));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  buildWordContent(PACKS, join(root, "content-src"), join(root, "content"));
  buildGrammarContent(readGrammarTopics(root), join(root, "content-src"), join(root, "content"));
  buildCourseContent(readCourseSources(root), join(root, "content-src"), join(root, "content"));
}
