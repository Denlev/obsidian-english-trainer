import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build } from "esbuild";
import type { Ctx } from "../src/controller.ts";
import { defaultData } from "../src/data.ts";
import { recordGrammar, type GrammarTopic } from "../src/grammar.ts";
import { loadI18n } from "../src/i18n/index.ts";
import { Srs } from "../src/srs.ts";
import { PHRASAL_PACKS } from "../src/packs/index.ts";
import { appendEntry, parseStudyTable, TABLE_HEADER } from "../src/table.ts";

// Exercise the rendered training flow in Node. The stub supplies only the DOM
// operations used here; browser layout and native disclosure behavior are separate.
class ElementStub extends EventTarget {
  className = "";
  children: (ElementStub | string)[] = [];
  attributes = new Map<string, string>();
  classList = {
    contains: (cls: string) => this.className.split(" ").includes(cls),
    toggle: (cls: string, on: boolean) => {
      const classes = this.className.split(" ").filter((name) => name !== cls);
      if (on) classes.push(cls);
      this.className = classes.join(" ");
    },
  };
  style = { setProperty() {} };
  isConnected = true;

  tag: string;
  constructor(tag: string) {
    super();
    this.tag = tag;
  }

  get textContent(): string {
    return this.children.map((child) => typeof child === "string" ? child : child.textContent).join("");
  }
  set textContent(text: string) { this.children = [text]; }
  append(...children: (ElementStub | string)[]) { this.children.push(...children); }
  replaceChildren(...children: (ElementStub | string)[]) { this.children = children; }
  setAttribute(key: string, value: string) { this.attributes.set(key, value); }
  toggleAttribute(key: string, on: boolean) { if (on) this.attributes.set(key, ""); else this.attributes.delete(key); }
  focus() {}
  select() {}
  querySelectorAll(tags: string): ElementStub[] {
    return this.children.flatMap((child) => typeof child === "string" ? [] : [...(tags.split(", ").includes(child.tag) ? [child] : []), ...child.querySelectorAll(tags)]);
  }
  querySelector(tags: string): ElementStub | null { return this.querySelectorAll(tags)[0] ?? null; }
  closest(selectors: string) { return selectors.split(", ").includes(this.tag) ? this : null; }
  click() { this.dispatchEvent(new Event("click", { cancelable: true })); }

  find(predicate: (element: ElementStub) => boolean): ElementStub | undefined {
    if (predicate(this)) return this;
    for (const child of this.children) {
      if (typeof child === "string") continue;
      const found = child.find(predicate);
      if (found) return found;
    }
  }
}

const bundle = await build({
  entryPoints: [fileURLToPath(new URL("../src/ui/shell.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  write: false,
  plugins: [{
    name: "obsidian-stub",
    setup(builder) {
      builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "test" }));
      builder.onLoad({ filter: /^obsidian$/, namespace: "test" }, () => ({ contents: "export function setIcon() {}" }));
    },
  }],
});
const { Shell } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`) as typeof import("../src/ui/shell.ts");

function click(root: ElementStub, label: string): void {
  const button = root.find((el) => el.tag === "button" && el.textContent === label);
  assert.ok(button, `Expected button: ${label}`);
  button.click();
}

function press(root: ElementStub, key: string, repeat = false): void {
  root.find((el) => el.classList.contains("ew-train"))!.dispatchEvent(
    Object.assign(new Event("keydown", { cancelable: true }), { key, repeat }),
  );
}

test("training recalls each rule before exercises and resumes wrong-answer feedback after opening the topic", async (t) => {
  const body = new ElementStub("body");
  const globals = {
    document: {
      body,
      activeElement: body,
      createElement: (tag: string) => new ElementStub(tag),
      createTreeWalker: () => ({ nextNode: () => false }),
    },
    Element: ElementStub,
    HTMLInputElement: class extends ElementStub {},
    NodeFilter: { SHOW_TEXT: 4 },
  };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => {
    for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
  });

  const i18n = await loadI18n("es");
  const data = defaultData();
  data.settings.tts = false;
  const srs = await Srs.create();
  const topic = (id: string, exerciseCount: number): GrammarTopic => ({
    id, title: `Tema ${id}`, titleEn: id, level: "A1", category: "verbs", summary: "", sources: [],
    article: `Artículo ${id}`, keyPoints: [`**Regla ${id}**`],
    exercises: Array.from({ length: exerciseCount }, () => ({
      type: "choice", q: `___ ${id}.`, options: ["Wrong", "Right"], answer: 1, explain: `Explicación ${id}`,
    })),
  });
  const grammar = [topic("A", 2), topic("B", 1)];
  for (const [i, item] of grammar.entries()) {
    recordGrammar(data, srs, item, { correct: 10, total: 10, shown: [], practice: true }, new Date(2020, 0, i + 1));
  }
  const records: [string, number, number][] = [];
  const ctx: Partial<Ctx> = {
    data, i18n, grammar, packs: [],
    readTrainRows: async () => [], readStudyRows: async () => [], readOwnPacks: async () => [],
    onChange: () => () => {},
    markGrammarRead: () => {},
    renderMarkdown: async (markdown, el) => { el.textContent = markdown; return () => {}; },
    open: (page, intent) => { assert.equal(page, "grammar"); shell.navigate("grammar", true, intent); },
    recordGrammar: (id, result) => {
      records.push([id, result.correct, result.total]);
      return recordGrammar(data, srs, grammar.find((item) => item.id === id)!, result);
    },
  };
  const shell: InstanceType<typeof Shell> = new Shell(ctx as Ctx);
  const root = shell.root as unknown as ElementStub;
  shell.navigate("train", true, { daily: true });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const beforeRecall = structuredClone(data);
  assert.match(root.textContent, /Tema A/);
  assert.doesNotMatch(root.textContent, /Regla A|1Wrong/);
  press(root, " ");
  assert.match(root.textContent, /Regla A/);
  assert.ok(root.find((el) => el.tag === "strong" && el.textContent === "Regla A"));
  press(root, " ", true);
  assert.doesNotMatch(root.textContent, /1Wrong/);
  press(root, "Enter");
  assert.match(root.textContent, /1Wrong/);
  assert.deepEqual(data, beforeRecall);
  assert.deepEqual(records, []);

  press(root, "1");
  assert.match(root.textContent, /Explicación A/);
  const details = root.find((el) => el.tag === "details");
  assert.ok(details);
  assert.match(details.textContent, /Regla A/);
  assert.equal(details.attributes.has("open"), false);
  click(root, i18n.t("openGrammarTopic"));
  assert.match(root.textContent, /Artículo A/);
  assert.equal(shell.page, "grammar");
  shell.navigate("train");
  assert.match(root.textContent, /Explicación A/);
  press(root, "Enter");

  assert.match(root.textContent, /Tema B/);
  assert.doesNotMatch(root.textContent, /Regla B|1Wrong/);
  click(root, i18n.t("showRule"));
  assert.match(root.textContent, /Regla B/);
  click(root, i18n.t("next"));
  press(root, "2");
  assert.deepEqual(records, [["B", 1, 1]]);
  assert.equal(root.find((el) => el.tag === "details"), undefined);
  press(root, "Enter");

  assert.match(root.find((el) => el.classList.contains("ew-ex-sentence"))!.textContent, /A\./);
  assert.doesNotMatch(root.textContent, /Regla A/);
  press(root, "2");
  assert.deepEqual(records, [["B", 1, 1], ["A", 1, 2]]);
  shell.destroy();
});

test("training can focus on words or grammar, and grammar practice keeps the schedule", async (t) => {
  const body = new ElementStub("body");
  const globals = {
    document: { body, activeElement: body, createElement: (tag: string) => new ElementStub(tag), createTreeWalker: () => ({ nextNode: () => false }) },
    Element: ElementStub,
    HTMLInputElement: class extends ElementStub {},
    NodeFilter: { SHOW_TEXT: 4 },
  };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => {
    for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
  });

  const i18n = await loadI18n("ru");
  const data = defaultData();
  data.settings.tts = false;
  const srs = await Srs.create();
  const topic: GrammarTopic = {
    id: "A", title: "Тема A", titleEn: "A", level: "A1", category: "verbs", summary: "", sources: [],
    article: "Статья A", keyPoints: ["**Правило A**"],
    exercises: [{ type: "choice", q: "___ A.", options: ["Wrong", "Right"], answer: 1, explain: "Пояснение A" }],
  };
  recordGrammar(data, srs, topic, { correct: 1, total: 1, shown: [], practice: true }, new Date(2020, 0, 1));
  const row = { word: "cat", translations: ["кошка"], explanation: [], examples: [], n: null };
  const records: string[] = [];
  const ctx: Partial<Ctx> = {
    data, i18n, grammar: [topic], packs: [],
    readTrainRows: async () => [row], readStudyRows: async () => [row], readOwnPacks: async () => [],
    onChange: () => () => {},
    setTrainFocus: (focus) => { data.settings.trainFocus = focus; },
    recordGrammar: (id, result) => {
      records.push(id);
      return recordGrammar(data, srs, topic, result);
    },
  };
  const shell: InstanceType<typeof Shell> = new Shell(ctx as Ctx);
  const root = shell.root as unknown as ElementStub;
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  shell.navigate("train", true);
  await settle();
  // All: one new word and one due topic.
  assert.ok(root.find((el) => el.classList.contains("ew-train-focus")));
  assert.match(root.textContent, /Тема A/);

  // Grammar only: the session starts with recalling the rule, without the word.
  click(root, `${i18n.t("grammar")}1`);
  await settle();
  assert.equal(data.settings.trainFocus, "grammar");
  click(root, i18n.t("startTraining"));
  assert.match(root.textContent, /Тема A/);
  click(root, i18n.t("showRule"));
  click(root, i18n.t("next"));
  press(root, "2");
  assert.deepEqual(records, ["A"]);
  press(root, "Enter");
  shell.navigate("train", true);
  await settle();

  // Nothing due in grammar: practise studied topics; the schedule stays as it is.
  const before = structuredClone(data.grammar);
  click(root, i18n.t("practiceStudiedTopics"));
  click(root, i18n.t("showRule"));
  click(root, i18n.t("next"));
  press(root, "1");
  assert.deepEqual(records, ["A"]);
  assert.deepEqual(data.grammar, before);

  // Words only: the word card, no grammar.
  shell.navigate("train", true);
  await settle();
  click(root, `${i18n.t("trainFocusWords")}1`);
  await settle();
  click(root, i18n.t("startTraining"));
  assert.doesNotMatch(root.textContent, /Тема A/);
  assert.match(root.textContent, /cat|кошка/);
  shell.destroy();
});

test("typed words: a letter hint while learning, a second try after a synonym, and forgetting", async (t) => {
  const body = new ElementStub("body");
  const globals = {
    document: { body, activeElement: body, createElement: (tag: string) => new ElementStub(tag), createTreeWalker: () => ({ nextNode: () => false }) },
    Element: ElementStub,
    HTMLInputElement: class extends ElementStub {},
    NodeFilter: { SHOW_TEXT: 4 },
  };
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => {
    for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
  });
  t.mock.method(Math, "random", () => 0.1);

  const i18n = await loadI18n("ru");
  const entry = PHRASAL_PACKS.flatMap(({ words }) => words).find(({ word }) => word === "carry on")!;
  const rows = parseStudyTable(appendEntry(`${TABLE_HEADER}\n`, entry)!);
  const srs = await Srs.create();
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

  // Types each answer in turn; null presses "I don't remember".
  const answerAt = async (stability: number, ...typed: (string | null)[]) => {
    const data = defaultData();
    data.settings.tts = false;
    const card = srs.review(undefined, "good", new Date(2020, 0, 1));
    data.cards["carry on"] = { ...card, stability, reps: 5, dueAt: new Date(2020, 1, 1).toISOString() };
    const grades: string[] = [];
    const ctx: Partial<Ctx> = {
      data, i18n, grammar: [], packs: [],
      readTrainRows: async () => rows, readStudyRows: async () => rows, readOwnPacks: async () => [],
      onChange: () => () => {},
      review: async (_word, grade) => { grades.push(grade); return data.cards["carry on"]; },
    };
    const shell = new Shell(ctx as Ctx);
    const root = shell.root as unknown as ElementStub;
    shell.navigate("train", true, { words: ["carry on"] });
    await settle();
    const screens: string[] = [root.textContent];
    for (const text of typed) {
      const input = root.find((el) => el.tag === "input") as (ElementStub & { value: string }) | undefined;
      assert.ok(input, root.textContent);
      if (text === null) click(root, i18n.t("forgotWord"));
      else {
        input.value = text;
        click(root, i18n.t("check"));
      }
      await settle();
      screens.push(root.textContent);
    }
    shell.destroy();
    return { grades, screens };
  };

  const answer = (...typed: string[]) => answerAt(60, ...typed);

  const hinted = await answer("continue", "carry on");
  assert.doesNotMatch(hinted.screens[0], /c____ o_/);
  assert.match(hinted.screens[1], /По смыслу подходит/);
  assert.match(hinted.screens[1], /c____ o_/);
  assert.doesNotMatch(hinted.screens[1], /≈|carry on/);
  assert.match(hinted.screens[2], /≈ continue/);
  assert.deepEqual(hinted.grades, ["hard"]);

  assert.deepEqual((await answer("carry on")).grades, ["good"]);
  assert.deepEqual((await answer("arrive")).grades, ["again"]);
  assert.deepEqual((await answer("continue", "continue")).grades, ["again"]);

  const learning = await answerAt(10, "carry on");
  assert.match(learning.screens[0], /c____ o_/);
  assert.doesNotMatch(learning.screens[1], /c____ o_/);
  assert.deepEqual(learning.grades, ["good"]);

  const forgotten = await answerAt(10, null);
  assert.match(forgotten.screens[1], /Ничего, скоро повторим/);
  assert.match(forgotten.screens[1], /≈ continue/);
  assert.doesNotMatch(forgotten.screens[1], /Неверно|Не помню/);
  assert.deepEqual(forgotten.grades, ["again"]);
});
