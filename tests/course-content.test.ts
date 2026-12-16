import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildCourseContent, readCourseSources } from "../scripts/build-content.ts";
import type { CourseInfo, CourseUnit } from "../src/course.ts";
import { learnerCourse, learnerCourseUnit, readCourseOverlays } from "../src/i18n/content.ts";
import { courseFingerprint, courseOverlayProblem, type CourseOverlay } from "../src/i18n/course-overlay.ts";
import { I18n } from "../src/i18n/index.ts";

const course: CourseInfo = {
  id: "phrases", title: "Слова", subtitle: "Everyday words",
  sections: [{ title: "Things", units: [{ id: "u1", title: "Boxes", number: "1", ru: "Коробки", ready: true }] }],
};
const credit = "[Title](https://example.test/book), Author, CC BY 4.0.*";
const md = "### Notes\n- **A box.** — Коробка\n\n| English | Русский |\n| --- | --- |\n| A bag | Сумка |\n\n*Источник: " + credit;
const localMd = "### Notes\n- **A box.** — Une boîte\n\n| English | Français |\n| --- | --- |\n| A bag | Un sac |\n\n*Source: " + credit;
const unit: CourseUnit = {
  id: "u1", title: "Boxes", number: "1", ru: "Коробки",
  rules: [{ parts: [{ md }, { img: "img/box.svg", alt: "Коробка" }, { md: "She chose to write in Russian." }] }],
  exercises: [
    { id: "1", instruction: "Choose the Russian translation.", items: [
      { type: "choice", text: "Box", options: ["Коробка", "Bag"], answer: 0 },
      { type: "match", left: ["Box", "Bag"], right: ["Коробка", "Сумка"], answer: [0, 1] },
    ] },
    { id: "2", instruction: "Fill in the gaps.", box: ["Коробка"], items: [
      { type: "gap", text: "Ответ: ___", answers: [["Коробка"]] },
    ] },
    { id: "3", instruction: "Write the answer.", text: "Коробка (Box)", items: [
      { type: "write", prompt: "Write the English word.", answers: ["Box"] },
    ] },
  ],
};
const overlay: CourseOverlay = {
  course: course.id, unit: unit.id, lang: "fr",
  fields: {
    ru: "Boîtes",
    "rules.0.parts.0.md": localMd,
    "rules.0.parts.1.alt": "Boîte",
    "exercises.0.instruction": "Choisissez la traduction en français.",
    "exercises.0.items.0.options.0": "Boîte",
    "exercises.0.items.1.right.0": "Boîte",
    "exercises.0.items.1.right.1": "Sac",
    "exercises.1.box.0": "Boîte",
    "exercises.1.items.0.text": "Réponse: ___",
    "exercises.1.items.0.answers.0.0": "Boîte",
    "exercises.2.text": "Boîte (Box)",
  },
};
const check = (input: CourseOverlay, warn?: (message: string) => void) =>
  courseOverlayProblem(input, unit, course.id, "fr", warn);

test("course overlay checks exact paths, identity and target language", () => {
  assert.equal(check(overlay), undefined);
  const { ru, ...incomplete } = overlay.fields;
  assert.ok(ru);
  assert.match(check({ ...overlay, fields: incomplete })!, /missing field path ru/);
  for (const path of ["title", "exercises.0.items.0.answer", "rules.0.parts.1.img", "rules.0.parts.2.md", "__proto__.ru"]) {
    assert.match(check({ ...overlay, fields: { ...overlay.fields, [path]: "Extra" } })!, /unexpected field path/);
  }
  assert.match(check({ ...overlay, unit: "u2" })!, /expected course phrases and unit u1/);
  assert.match(check({ ...overlay, fields: { ...overlay.fields, ru: "Ruс" } })!, /contains Cyrillic/);
  assert.match(check({ ...overlay, fields: { ...overlay.fields, "exercises.0.instruction": "Choisissez en russe." } })!, /learner's language/);
});

test("Portuguese course overlays must name português in translation instructions", () => {
  const source: CourseUnit = {
    id: "u2", title: "Boxes", number: "2", rules: [],
    exercises: [{ id: "1", instruction: "Choose the Russian translation.", items: [] }],
  };
  const checkLanguage = (instruction: string) => courseOverlayProblem({
    course: course.id, unit: source.id, lang: "pt", fields: { "exercises.0.instruction": instruction },
  }, source, course.id, "pt");
  assert.equal(checkLanguage("Escolha a tradução em português."), undefined);
  assert.match(checkLanguage("Escolha a tradução em inglês.")!, /learner's language/);
});

test("course overlay checks structure and credits, and warns on changed English", () => {
  const withMd = (text: string) => ({ ...overlay, fields: { ...overlay.fields, "rules.0.parts.0.md": text } });
  const warnings: string[] = [];
  assert.equal(check(overlay, (warning) => warnings.push(warning)), undefined);
  assert.equal(warnings.length, 0);
  assert.equal(check(withMd(localMd.replace("A bag", "A purse")), (warning) => warnings.push(warning)), undefined);
  assert.match(warnings[0], /English segment changed.*A bag/);
  assert.match(check(withMd(localMd.replace("###", "##")))!, /headings/);
  assert.match(check(withMd(localMd.replace("- **", "**")))!, /list items/);
  assert.match(check(withMd(localMd.replace("| A bag | Un sac |\n", "")))!, /table rows and columns/);
  assert.match(check(withMd(localMd.replace("A box.**", "A box.")))!, /bold/);
  assert.match(check(withMd(localMd.replace("/book", "/other")))!, /same URLs/);
  assert.match(check(withMd(localMd.replace("Author", "Another name")))!, /attribution/);
  assert.match(check(withMd(localMd + "\n\n![Added](img/extra.svg)"))!, /links and images/);
});

test("course overlay preserves gap counts, answer references and distinct options", () => {
  const change = (path: string, text: string) => ({ ...overlay, fields: { ...overlay.fields, [path]: text } });
  assert.match(check(change("exercises.0.items.0.options.0", "bag!"))!, /options must stay distinct/);
  assert.match(check(change("exercises.0.items.1.right.0", "Sac"))!, /options must stay distinct/);
  assert.match(check(change("exercises.0.items.1.right.1", "Boi\u0302te"))!, /options must stay distinct/);
  assert.match(check(change("exercises.1.items.0.text", "Réponse"))!, /one ___ per answer group/);
  assert.match(check(change("exercises.1.items.0.answers.0.0", "Sac"))!, /word box/);
  assert.match(check(change("exercises.2.text", "Boîte (Bag)"))!, /answer must stay consistent/);
});

test("built course overlays load per locale and fall back independently per file", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "course-overlays-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const source = join(temp, "src");
  const output = join(temp, "out");
  const sibling = { ...unit, id: "u2" };
  const write = (lang: string, name: string, value: unknown) => {
    const file = join(source, lang, "courses", course.id, name + ".json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  write("fr", "course", {
    course: course.id, lang: "fr", fields: { title: "Mots", "sections.0.units.0.ru": "Boîtes" },
  });
  write("fr", "u1", overlay);
  write("fr", "u2", { ...overlay, unit: "u2", fields: {} });
  write("de", "u1", {
    ...overlay, lang: "de",
    fields: { ...overlay.fields, ru: "Kisten", "exercises.0.instruction": "Wähle die deutsche Übersetzung." },
  });
  const warnings: string[] = [];
  buildCourseContent([
    { course: course.id, source: course },
    { course: course.id, unit: unit.id, source: unit },
    { course: course.id, unit: sibling.id, source: sibling },
  ], source, output, (warning) => warnings.push(warning));
  assert.ok(warnings.some((warning) => warning.includes("fr/courses/phrases/u2") && warning.includes("omitted")));
  const read = async (path: string) => readFileSync(join(output, path.replace(/^content\//, "")), "utf8");
  const french = new I18n("fr");
  const fr = await readCourseOverlays("fr", read);
  const localized = learnerCourseUnit(course.id, unit, french, fr);
  assert.equal(localized.ru, "Boîtes");
  assert.equal(localized.exercises[0].items[0].type === "choice" && localized.exercises[0].items[0].answer, 0);
  assert.equal(learnerCourse(course, french, fr).subtitle, course.subtitle);
  assert.equal(learnerCourse(course, french, fr).title, "Mots");
  assert.equal(learnerCourseUnit(course.id, sibling, french, fr).ru, undefined);
  const stale = { ...unit, ru: "Другое" };
  assert.notEqual(courseFingerprint(stale), courseFingerprint(unit));
  assert.equal(learnerCourseUnit(course.id, stale, french, fr).ru, undefined);
  assert.equal(learnerCourseUnit(course.id, unit, french, { ...fr, "phrases/u1": { ...overlay, fields: {} } }).ru, undefined);
  const corrupt = await readCourseOverlays("fr", async () => "{?");
  assert.deepEqual(learnerCourseUnit(course.id, unit, french, corrupt), learnerCourseUnit(course.id, unit, french));
  assert.deepEqual(await readCourseOverlays("es", read), {});
  assert.deepEqual(await readCourseOverlays("pt", read), {});
  const de = await readCourseOverlays("de", read);
  assert.equal(learnerCourseUnit(course.id, unit, new I18n("de"), de).ru, "Kisten");
  let russianReads = 0;
  const ru = await readCourseOverlays("ru", async () => { russianReads++; return ""; });
  assert.equal(russianReads, 0);
  assert.equal(learnerCourseUnit(course.id, unit, new I18n("ru"), ru), unit);
  assert.equal(learnerCourse(course, new I18n("ru"), fr), course);
  const custom = { ...course, id: "custom" };
  assert.equal(learnerCourse(custom, french, { custom: fr.phrases }), custom);
  assert.equal(learnerCourse(course, french, fr, "custom"), course);
  assert.equal(learnerCourseUnit("custom", unit, french, { "custom/u1": fr["phrases/u1"] }), unit);
});

test("the build reads the four tracked course manifests and their 54 units", () => {
  const entries = readCourseSources(fileURLToPath(new URL("..", import.meta.url)));
  assert.deepEqual(entries.filter((entry) => !entry.unit).map((entry) => entry.course), ["classics", "phrases", "stories-a1-a2", "voa-news"]);
  assert.equal(entries.filter((entry) => entry.unit).length, 54);
});
