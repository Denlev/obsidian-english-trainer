// Usage: node --experimental-strip-types scripts/check-overlay.mjs <lang> [pack-id ...]
//        node --experimental-strip-types scripts/check-overlay.mjs <lang> grammar [topic-id ...]
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isLanguage } from "../src/i18n/language.ts";
import { PACKS } from "../src/packs/index.ts";
import { checkGrammarOverlay, checkOverlay, readGrammarTopics } from "./build-content.ts";

const [lang, ...only] = process.argv.slice(2);
if (!lang) throw new Error("usage: check-overlay.mjs <lang> [pack-id ...] | <lang> grammar [topic-id ...]");
if (only[0] === "grammar") {
  if (!isLanguage(lang) || lang === "ru") throw new Error("grammar overlay language must be es, fr or de");
  process.exitCode = checkGrammar(only.slice(1));
} else {
  process.exitCode = checkWords(only);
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
