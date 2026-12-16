import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildGrammarContent, checkGrammarOverlay } from "../scripts/build-content.ts";
import { pickPractice, type GrammarTopic } from "../src/grammar.ts";
import { learnerGrammar, readLearnerGrammar } from "../src/i18n/content.ts";
import { grammarFingerprint, grammarOverlayProblem, type GrammarOverlay } from "../src/i18n/grammar-overlay.ts";
import { loadI18n, type Language } from "../src/i18n/index.ts";

const topic: GrammarTopic = {
  id: "fixture",
  title: "Тема",
  titleEn: "English title",
  level: "A1",
  category: "nouns",
  sources: [],
  summary: "Кратко",
  article: [
    "### Правило", "", "- I **read**. — Я читаю.", "",
    "| Пример | Смысл |", "| --- | --- |", "| I read. | Я читаю. |", "",
    "### Ошибки", "", "- ❌ I reads. → ✅ I read. — Правило.",
  ].join("\n"),
  keyPoints: ["Правило"],
  exercises: [
    { type: "input", q: "I ___ books.", hint: "not / read, форма на -ing", answers: ["am not reading"], explain: "Правило", ru: "Я не читаю книги." },
    { type: "input", q: "She ___ books.", hint: "read", answers: ["reads"], explain: "Правило", ru: "Она читает книги." },
    { type: "choice", q: "We ___ books.", options: ["read", "reads"], answer: 0, explain: "Правило" },
    { type: "order", words: ["They", "read", "books."], answer: "They read books.", explain: "Правило", ru: "Они читают книги." },
    { type: "fix", q: "You reads books.", wrong: "reads", correct: "You read books.", explain: "Правило" },
  ],
};

const overlay: GrammarOverlay = {
  topic: topic.id,
  lang: "es",
  title: "Títúlo de prueba",
  summary: "Resumen de prueba",
  article: [
    "### Regla", "", "- I **read**. — Leo.", "",
    "| Ejemplo | Significado |", "| --- | --- |", "| I read. | Leo. |", "",
    "### Errores", "", "- ❌ We reads. → ✅ We read. — Regla.",
  ].join("\n"),
  keyPoints: ["Regla"],
  exercises: [
    { explain: "Regla 1", translation: "Frase 1", hint: "not / read, forma en -ing" },
    { explain: "Regla 2", translation: "Frase 2" },
    { explain: "Regla 3" },
    { explain: "Regla 4", translation: "Frase 4" },
    { explain: "Regla 5" },
  ],
};

test("the grammar build writes minified language assets and omits bad or missing topics", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "english-trainer-grammar-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "content-src");
  const out = join(root, "content");
  const folder = join(source, "es", "grammar");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, topic.id + ".json");
  writeFileSync(file, JSON.stringify(overlay));
  writeFileSync(join(folder, "broken.json"), "{");
  writeFileSync(join(folder, "invalid.json"), JSON.stringify({ ...overlay, topic: "invalid", exercises: [] }));
  const topics = [topic, ...["broken", "invalid", "absent"].map((id) => ({ ...topic, id }))];
  const reports: string[] = [];
  buildGrammarContent(topics, source, out, (message) => reports.push(message));
  const spanish = join(out, "es", "grammar.json");
  const expected = { ...overlay, fingerprint: grammarFingerprint(topic.exercises) };
  assert.deepEqual(checkGrammarOverlay(file, topic, "es"), expected);
  assert.equal(readFileSync(spanish, "utf8"), JSON.stringify({ [topic.id]: expected }));
  assert.equal(readFileSync(join(out, "fr", "grammar.json"), "utf8"), "{}");
  assert.equal(readFileSync(join(out, "de", "grammar.json"), "utf8"), "{}");
  assert.equal(readFileSync(join(out, "pt", "grammar.json"), "utf8"), "{}");
  assert.throws(() => readFileSync(join(out, "ru", "grammar.json")), /ENOENT/);
  assert.ok(reports.some((message) => message.includes("broken: cannot read overlay JSON")));
  assert.ok(reports.some((message) => message.includes("invalid: exercises: expected 5 items")));
  assert.ok(reports.some((message) => message.includes("missing grammar overlays for 1/4 topics")));
  const [localized, ...fallbacks] = await readLearnerGrammar(topics, "es", async (path) => readFileSync(join(root, path), "utf8"));
  assert.equal(localized.article, overlay.article);
  assert.deepEqual(fallbacks, learnerGrammar(topics.slice(1), "es"));
});

test("grammar switch applies complete topic overlays and preserves English exercises and Russian content", async () => {
  const stale = { ...topic, id: "stale", exercises: [...topic.exercises].reverse() };
  const corrupt = { ...topic, id: "corrupt" };
  const absent = { ...topic, id: "absent" };
  const topics = [topic, stale, corrupt, absent];
  const before = structuredClone(topics);
  const paths: string[] = [];
  const read = async (path: string) => {
    paths.push(path);
    const built = { ...overlay, fingerprint: grammarFingerprint(topic.exercises) };
    if (path === "content/fr/grammar.json") return JSON.stringify({ [topic.id]: { ...built, lang: "fr", title: "Titre de test" } });
    if (path === "content/de/grammar.json") return JSON.stringify({ [topic.id]: { ...built, lang: "de", title: "Testtitel" } });
    if (path === "content/pt/grammar.json") throw new Error("missing");
    return JSON.stringify({
      [topic.id]: built,
      stale: { ...built, topic: stale.id },
      corrupt: { ...built, topic: corrupt.id, article: "<p>Broken</p>" },
    });
  };
  const select = async (language: Language) => {
    const i18n = await loadI18n(language);
    return readLearnerGrammar(topics, i18n.language, read);
  };
  const [localized, ...fallbacks] = await select("es");
  assert.deepEqual(localized, {
    ...topic,
    title: overlay.title,
    summary: overlay.summary,
    article: overlay.article,
    keyPoints: overlay.keyPoints,
    exercises: [
      { ...topic.exercises[0], explain: "Regla 1", ru: "Frase 1", hint: "not / read, forma en -ing" },
      { ...topic.exercises[1], explain: "Regla 2", ru: "Frase 2" },
      { ...topic.exercises[2], explain: "Regla 3", ru: undefined },
      { ...topic.exercises[3], explain: "Regla 4", ru: "Frase 4" },
      { ...topic.exercises[4], explain: "Regla 5", ru: undefined },
    ],
  });
  assert.deepEqual([...pickPractice(localized)].sort(), [0, 1, 2, 3, 4]);
  assert.deepEqual(fallbacks, learnerGrammar(topics.slice(1), "es"));
  const [french, ...frenchFallbacks] = await select("fr");
  assert.deepEqual(french, { ...localized, title: "Titre de test" });
  assert.deepEqual(frenchFallbacks, fallbacks);
  const [german, ...germanFallbacks] = await select("de");
  assert.deepEqual(german, { ...localized, title: "Testtitel" });
  assert.deepEqual(germanFallbacks, fallbacks);
  assert.deepEqual(await select("pt"), learnerGrammar(topics, "pt"));
  assert.equal(await select("ru"), topics);
  assert.deepEqual(topics, before);
  assert.deepEqual(paths, ["content/es/grammar.json", "content/fr/grammar.json", "content/de/grammar.json", "content/pt/grammar.json"]);
  const missing = await readLearnerGrammar(topics, "fr", async () => { throw new Error("missing"); });
  assert.deepEqual(missing, learnerGrammar(topics, "fr"));
  assert.equal(missing[0].title, topic.titleEn);
  assert.deepEqual([...pickPractice(missing[0])].sort(), [1, 2, 3, 4]);
  assert.deepEqual(await readLearnerGrammar(topics, "de", async () => "{"), missing);
});

test("exercise overlays keep conditional fields and every English part of mixed hints", () => {
  const check = (i: number, fields: Record<string, unknown>) => {
    const exercises = overlay.exercises.map((exercise, j) => i === j ? fields : exercise);
    return grammarOverlayProblem({ ...overlay, exercises }, topic, "es") ?? "";
  };
  const first = overlay.exercises[0];
  assert.match(check(0, { ...first, translation: undefined }), /exercises\[0\]: translation/);
  assert.match(check(0, { ...first, hint: "not / read, forma" }), /hint must keep.*-ing/);
  assert.match(check(0, { ...first, hint: "not / reader, forma en -ing" }), /hint must keep.*not \/ read/);
  assert.match(check(0, { ...first, hint: undefined }), /exercises\[0\]: hint/);
  assert.match(check(1, { ...overlay.exercises[1], hint: "read" }), /unexpected field hint/);
  assert.match(check(2, { explain: "3", translation: "Texto" }), /unexpected field translation/);
  for (const field of ["q", "options", "answer", "answers", "ru"]) {
    assert.match(check(2, { explain: "3", [field]: "extra" }), new RegExp("unexpected field " + field));
  }
  assert.match(check(2, { explain: " " }), /explain must be non-empty/);
  assert.match(check(2, { explain: "Ғ" }), /explain contains Cyrillic/);
  const accented = {
    ...topic,
    exercises: topic.exercises.map((exercise, i) => i === 0 ? { ...exercise, hint: "в сочетании this café" } : exercise),
  };
  const withHint = (hint: string) => ({ ...overlay, exercises: [{ ...first, hint }, ...overlay.exercises.slice(1)] });
  assert.equal(grammarOverlayProblem(withHint("usa this café"), accented, "es"), undefined);
  assert.match(grammarOverlayProblem(withHint("usa this cafe"), accented, "es") ?? "", /hint must keep.*this café/);
  const exercises = [...overlay.exercises];
  [exercises[1], exercises[2]] = [exercises[2], exercises[1]];
  assert.match(grammarOverlayProblem({ ...overlay, exercises }, topic, "es") ?? "", /exercises\[1\]: translation/);
});

test("article and key point structure are errors while changes to English examples are warnings", () => {
  const check = (article: string) => grammarOverlayProblem({ ...overlay, article }, topic, "es") ?? "";
  const article = overlay.article;
  assert.equal(check(article), "");
  assert.match(check(article.replace("### Regla", "## Regla")), /### headings only/);
  assert.match(check(article + "\n\nOtro\n==="), /### headings only/);
  assert.match(check(article.replace("### Errores", "Errores")), /expected 2 sections/);
  const [rule, mistakes] = article.split("\n### Errores");
  assert.match(check("### Errores" + mistakes + "\n" + rule), /keep the ✅\/❌ lines/);
  assert.match(check(article.replace("| I read. | Leo. |", "| I read. |")), /expected 2 columns/);
  assert.match(check(article.replace("| I read. | Leo. |", "")), /expected 3 rows/);
  assert.match(check(article.replace("| I read. | Leo. |", "| I read. | Leo. |\nExtra")), /expected 3 rows/);
  assert.match(check(article.replace("| --- | --- |", "")), /table count is 0, expected 1/);
  assert.match(check(article.replace("→ ✅", "→")), /keep the ✅\/❌ lines/);
  assert.match(check(article.replace("Leo.", "<a href='test'>Leo.</a>")), /contains HTML/);
  assert.match(check(article.replace("Leo.", "Я читаю.")), /contains Cyrillic/);
  assert.match(check(article.replace("**read**", "**read")), /unbalanced \*\*/);
  assert.match(check(article.replace("**read**", "r**ea**d")), /word boundaries/);
  assert.match(grammarOverlayProblem({ ...overlay, keyPoints: [] }, topic, "es") ?? "", /keyPoints: expected 1 items/);
  const warnings: string[] = [];
  const warn = (message: string) => warnings.push(message);
  assert.equal(grammarOverlayProblem(overlay, topic, "es", warn), undefined);
  assert.deepEqual(warnings, []);
  const changed = article.replaceAll("I **read**.", "I **write**.").replace("| I read.", "| I write.");
  assert.equal(grammarOverlayProblem({ ...overlay, article: changed }, topic, "es", warn), undefined);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /English cell changed: I read/);
  assert.match(warnings[1], /English example lines differ/);
});
