// Usage: node --experimental-strip-types scripts/check-overlay.mjs <lang> [pack-id ...]
//        node --experimental-strip-types scripts/check-overlay.mjs <lang> grammar [topic-id ...]
//        node --experimental-strip-types scripts/check-overlay.mjs <lang> courses [course-id[/unit-id] ...]
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isLanguage, LANGUAGES } from "../src/i18n/language.ts";
import { courseOverlayKey, FREE_COURSE_IDS } from "../src/i18n/course-overlay.ts";
import { PACKS } from "../src/packs/index.ts";
import { checkCourseOverlay, checkGrammarOverlay, checkOverlay, readCourseSources, readGrammarTopics } from "./build-content.ts";

const [lang, ...only] = process.argv.slice(2);
if (!lang) throw new Error("usage: check-overlay.mjs <lang> [pack-id ...] | <lang> grammar [topic-id ...] | <lang> courses [course-id[/unit-id] ...]");
const mode = only[0];
if (mode === "grammar" || mode === "courses") {
  if (!isLanguage(lang) || lang === "ru") {
    const supported = Object.keys(LANGUAGES).filter((language) => language !== "ru");
    throw new Error(`${mode} overlay language must be one of: ${supported.join(", ")}`);
  }
  const check = mode === "grammar" ? checkGrammar : checkCourses;
  process.exitCode = check(only.slice(1));
} else {
  process.exitCode = checkWords(only);
}

function checkCourses(ids) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const entries = new Map(readCourseSources(root).map((entry) => [courseOverlayKey(entry.course, entry.unit), entry]));
  const folder = join(root, "content-src", lang, "courses");
  if (!ids.length) {
    ids = FREE_COURSE_IDS.flatMap((course) => {
      const dir = join(folder, course);
      return existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".json")).map((file) =>
        courseOverlayKey(course, file === "course.json" ? undefined : basename(file, ".json"))) : [];
    });
  }
  let errors = 0;
  let warnings = 0;
  let done = 0;
  for (const id of new Set(ids)) {
    const entry = entries.get(id);
    if (!entry) {
      console.error(`${id}: unknown free course or unit`);
      errors++;
      continue;
    }
    try {
      checkCourseOverlay(join(folder, entry.course, `${entry.unit ?? "course"}.json`), entry, lang, (message) => {
        console.warn(`${id}: warning: ${message}`);
        warnings++;
      });
      done++;
    } catch (error) {
      console.error(`${id}: ${error.message}`);
      errors++;
    }
  }
  console.log(`${lang}: ${done} course files checked, ${errors} problems, ${warnings} warnings`);
  return errors ? 1 : 0;
}

function checkWords(only) {
  let errors = 0;
  let done = 0;
  for (const pack of PACKS.filter((p) => !only.length || only.includes(p.id))) {
    const file = fileURLToPath(new URL(`../content-src/${lang}/packs/${pack.id}.json`, import.meta.url));
    try {
      checkOverlay(file, pack, lang);
      done++;
    } catch (error) {
      if (error.message === "missing" && !only.length) continue;
      console.log(`${pack.id}: ${error.message}`);
      errors++;
    }
  }
  console.log(`${lang}: ${done} pack files checked, ${errors} problems`);
  return errors ? 1 : 0;
}

function checkGrammar(ids) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const topics = new Map(readGrammarTopics(root).map((topic) => [topic.id, topic]));
  const folder = join(root, "content-src", lang, "grammar");
  const files = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith(".json")) : [];
  let errors = 0;
  let warnings = 0;
  let done = 0;
  for (const id of new Set(ids.length ? ids : files.map((file) => basename(file, ".json")))) {
    const topic = topics.get(id);
    if (!topic) {
      console.error(`${id}: unknown grammar topic`);
      errors++;
      continue;
    }
    try {
      checkGrammarOverlay(join(folder, `${id}.json`), topic, lang, (message) => {
        console.warn(`${id}: warning: ${message}`);
        warnings++;
      });
      done++;
    } catch (error) {
      console.error(`${id}: ${error.message}`);
      errors++;
    }
  }
  console.log(`${lang}: ${done} grammar files checked, ${errors} problems, ${warnings} warnings`);
  return errors ? 1 : 0;
}
