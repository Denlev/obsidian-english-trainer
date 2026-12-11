import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultData, dayKey, streak } from "../src/data.ts";
import { PACKS } from "../src/packs/index.ts";
import { buildChoice, checkTyped, entryExclude, entryLabel, entryPools, findWordForm, plainTranslation, translationLabel } from "../src/quiz.ts";
import { isDue, Srs, wordStatus } from "../src/srs.ts";
import { appendEntry, formatRow, parseStudyTable, TABLE_HEADER } from "../src/table.ts";

// Rows in the same format as the user's "Words 💬 (2).md" (padded columns, <br>, bold, numbered items).
const USER_TABLE = `**#### Previous part: [[Words 💬]]

| Слово           | Перевод                     | Объяснение                    | Пример                         | #   |
| --------------- | --------------------------- | ----------------------------- | ------------------------------ | --- |
| **copper**      | 1) медь                     | A reddish-brown metal used especially for electrical wires and pipes.<br>(Красновато-коричневый металл, часто используемый для проводов и труб.) | 1) The wires are made of copper.<br>(Провода сделаны из меди.)<br>2) Copper conducts electricity very well.<br>(Медь очень хорошо проводит электричество.) | 502 |
| **retain** | 1) сохранять <br>2) удерживать <br>3) запоминать <br>4) оставлять за собой | To keep something, continue having it, or remember information. <br>(Сохранять что-то, продолжать владеть этим или удерживать информацию в памяти.) | 1) The company wants to **retain** its best employees. <br>(Компания хочет удержать своих лучших сотрудников.) <br> <br>2) It's difficult to **retain** all the information you learn. <br>(Трудно запомнить всю информацию, которую изучаешь.) | 597 |

Some text after the table.
`;

test("parses the user's table format", () => {
  const rows = parseStudyTable(USER_TABLE);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].word, "copper");
  assert.deepEqual(rows[0].translations, ["медь"]);
  assert.equal(rows[0].n, 502);
  assert.equal(rows[0].explanation.length, 2);
  assert.deepEqual(rows[0].examples[1], { en: "Copper conducts electricity very well.", ru: "Медь очень хорошо проводит электричество." });
  assert.deepEqual(rows[1].translations, ["сохранять", "удерживать", "запоминать", "оставлять за собой"]);
  assert.equal(rows[1].examples.length, 2);
  assert.equal(rows[1].examples[0].en, "The company wants to retain its best employees.");
});

test("appends a row after the table, keeps the rest of the note and numbers it", () => {
  const entry = PACKS[0].words[0];
  const next = appendEntry(USER_TABLE, entry);
  assert.ok(next);
  const rows = parseStudyTable(next);
  assert.equal(rows.length, 3);
  assert.equal(rows[2].word, entry.word);
  assert.equal(rows[2].n, 598);
  assert.ok(next.includes("Some text after the table."));
  assert.ok(next.indexOf(`**${entry.word}**`) < next.indexOf("Some text after"));
  assert.equal(appendEntry(next, entry), null, "duplicates are skipped");
});

test("creates the table in an empty note and round-trips every dictionary entry", () => {
  let md = "";
  const all = PACKS.flatMap((p) => p.words);
  const unique = new Map(all.map((w) => [w.word.toLowerCase(), w]));
  for (const w of unique.values()) md = appendEntry(md, w) ?? md;
  assert.ok(md.startsWith(TABLE_HEADER));
  const rows = parseStudyTable(md);
  assert.equal(rows.length, unique.size);
  for (const row of rows) {
    const w = unique.get(row.word.toLowerCase())!;
    assert.deepEqual(row.translations, w.translations, w.word);
    assert.deepEqual(row.examples, w.examples, w.word);
    assert.equal(row.explanation.length, w.senses.length * 2, w.word);
  }
});

test("formatRow matches the user's cell format", () => {
  const row = formatRow(
    { word: "sink", translations: ["раковина", "тонуть"], senses: [{ en: "A basin.", ru: "Раковина." }], examples: [{ en: "The ship began to sink.", ru: "Корабль начал тонуть." }] },
    7,
  );
  assert.equal(row, "| **sink** | 1) раковина<br>2) тонуть | A basin.<br>(Раковина.) | 1) The ship began to sink.<br>(Корабль начал тонуть.) | 7 |");
});

test("pipes inside cells are escaped and parsed back", () => {
  const md = appendEntry("", { word: "a|b", translations: ["x | y"], senses: [{ en: "e", ru: "r" }], examples: [] })!;
  const [row] = parseStudyTable(md);
  assert.equal(row.word, "a|b");
  assert.deepEqual(row.translations, ["x | y"]);
});

test("dictionaries are complete and every word gets 4 distinct options", () => {
  const ids = new Set<string>();
  for (const pack of PACKS) {
    assert.ok(!ids.has(pack.id));
    ids.add(pack.id);
    const others = PACKS.filter((p) => p !== pack).flatMap((p) => p.words);
    for (const w of pack.words) {
      assert.ok(w.translations.length > 0 && w.senses.length > 0 && w.examples.length > 0, `${pack.id}/${w.word}`);
      for (const ex of w.examples) assert.ok(ex.en && ex.ru, `${w.word}: example needs both languages`);
      const { preferred, fallback } = entryPools(w, pack.words, others);
      const correct = entryLabel(w);
      const c = buildChoice(correct, preferred, fallback, entryExclude(w));
      assert.equal(c.options.length, 4, w.word);
      assert.equal(new Set(c.options.map((o) => o.toLowerCase())).size, 4, w.word);
      assert.equal(c.options[c.correctIndex], correct);
    }
  }
});

test("finds word forms for cloze questions", () => {
  assert.deepEqual(findWordForm("The system retains user data.", "retain"), { start: 11, end: 18 });
  assert.ok(findWordForm("She achieved her goal.", "achieve"));
  // Irregular verbs and plurals.
  assert.ok(findWordForm("Many families fled when the river rose.", "flee"));
  assert.ok(findWordForm("One of my front teeth feels loose.", "tooth"));
  assert.ok(findWordForm("The butter knives are in the top drawer.", "knife"));
  assert.ok(findWordForm("There were no casualties in the fire.", "casualty"));
  assert.ok(findWordForm("We went through customs quickly.", "customs"));
  assert.ok(findWordForm("Did you test the edge cases?", "edge case"));
  assert.equal(findWordForm("Nothing here.", "copper"), null);
});

test("typed answers accept one typo in longer words", () => {
  assert.equal(checkTyped("Retain", "retain"), "correct");
  assert.equal(checkTyped("retian", "retain"), "wrong");
  assert.equal(checkTyped("retai", "retain"), "typo");
  assert.equal(checkTyped("cat", "car"), "wrong");
});

test("FSRS scheduling: good pushes the word out, again brings it back soon", async () => {
  const srs = await Srs.create();
  const now = new Date("2026-11-29T10:00:00Z");
  const c1 = srs.review(undefined, "good", now);
  assert.equal(wordStatus(c1), "learning");
  assert.ok(!isDue(c1, now));
  const roundTrip = JSON.parse(JSON.stringify(c1));
  const later = new Date(new Date(c1.dueAt).getTime() + 1000);
  assert.ok(isDue(roundTrip, later));
  let card = c1;
  let t = later;
  for (let i = 0; i < 4; i++) {
    card = srs.review(card, "good", t);
    t = new Date(new Date(card.dueAt).getTime() + 1000);
  }
  assert.equal(wordStatus(card), "learned");
  const failed = srs.review(card, "again", t);
  assert.ok(new Date(failed.dueAt).getTime() - t.getTime() <= 24 * 3600 * 1000, "a forgotten word returns within a day");
});

test("streak counts consecutive active days and survives until today's practice", () => {
  const data = defaultData();
  const now = new Date(2026, 10, 29, 12);
  const d = (offset: number) => dayKey(new Date(2026, 10, 29 + offset));
  data.days[d(-1)] = { reviewed: 5, correct: 4, newWords: 1, added: 0 };
  data.days[d(-2)] = { reviewed: 0, correct: 0, newWords: 0, added: 2 };
  data.days[d(-4)] = { reviewed: 3, correct: 3, newWords: 0, added: 0 };
  assert.equal(streak(data, now), 2);
  data.days[d(0)] = { reviewed: 1, correct: 1, newWords: 0, added: 0 };
  assert.equal(streak(data, now), 3);
});

test("distractors never share a meaning with the correct answer", () => {
  for (let i = 0; i < 50; i++) {
    const c = buildChoice("управлять, суметь", ["справляться, обращаться с", "управление", "полагаться", "измерять", "собирать", "вести себя"], [], ["управлять", "суметь", "справиться"]);
    const wrong = c.options.filter((_, k) => k !== c.correctIndex);
    assert.ok(!wrong.some((o) => /справл|управл/.test(o)), wrong.join(" | "));
  }
});

test("every shipped word has a CEFR level and level filters work", async () => {
  const { byLevels, levelsLabel } = await import("../src/levels.ts");
  for (const p of PACKS) for (const w of p.words) assert.ok(w.level, `${p.id}/${w.word} has no level`);
  const words = PACKS.flatMap((p) => p.words);
  const a = byLevels(words, ["A1", "A2"]);
  assert.ok(a.length > 0 && a.every((w) => w.level === "A1" || w.level === "A2"));
  assert.equal(byLevels(words, ["A1", "A2", "B1", "B2", "C1"]).length, words.length);
  assert.equal(levelsLabel(["A1", "A2", "B1", "B2", "C1"]), "все уровни");
  assert.equal(levelsLabel(["A2", "B1", "B2"]), "A2–B2");
  assert.equal(levelsLabel(["A1", "C1"]), "A1, C1+");
});

test("known words: marked, answered right and learned count; learning is separate", async () => {
  const { countKnown, nextMilestone } = await import("../src/vocab.ts");
  const srs = await Srs.create();
  const now = new Date("2026-01-01T00:00:00Z");
  let learned = srs.review(undefined, "good", now);
  for (let i = 0; i < 4; i++) learned = srs.review(learned, "good", new Date(new Date(learned.dueAt).getTime() + 1000));
  const learning = srs.review(undefined, "good", now);
  const row = (word: string) => ({ word, translations: ["x"], explanation: [], examples: [], n: 1 });
  const c = countKnown({
    packs: PACKS,
    // achieve: right answer; approach: wrong answer (it went to the study list)
    seen: { "core-1": ["achieve", "approach"] },
    known: ["benefit"],
    cards: { retain: learned, copper: learning, approach: srs.review(undefined, "again", now) },
    rows: [row("approach"), row("retain"), row("copper")],
  });
  assert.equal(c.known, 3); // achieve, benefit, retain
  assert.equal(c.learning, 2); // copper, approach
  assert.equal(Object.values(c.byLevel).reduce((a, b) => a + b, 0), 3);
  assert.deepEqual(nextMilestone(42), { prev: 25, next: 50 });
  assert.deepEqual(nextMilestone(0), { prev: 0, next: 25 });
});

test("reads older tables: inline examples, nested brackets, notes in translations", () => {
  const md = `| Слово | Перевод | Объяснение | Пример | # |
| --- | --- | --- | --- | --- |
| **admit** | признавать | to agree that something is true | 1 )He admitted his mistake. (он признал свою ошибку) 2) I wasn't honest with him, I admit. (Признаюсь, я был нечестен с ним.) | 1 |
| **tune** | 1) мелодия, мотив<br>2) (разг.) манера | a series of notes | 1) That's a catchy tune (= easy to remember). (Это запоминающаяся мелодия (= легко запомнить).)<br>2) change your tune → «поменять мнение» | 2 |
| **cougar** | 1) пума mainly US<br>(UK usually puma) | A large wild cat. | 1) The cougar lives in the mountains.<br>(Пума живёт в горах.)     пума | 3 |
| **persuade** | 1) уговаривать<br>2) убеждать<br>«склонить к действию» | To convince someone. | 1) She persuaded him.<br>(Она уговорила его.) | 4 |
| **posse up** |  | When people group together. |  | 5 |`;
  const rows = parseStudyTable(md);
  const by = Object.fromEntries(rows.map((r) => [r.word, r]));
  assert.deepEqual(by.admit.examples, [
    { en: "He admitted his mistake.", ru: "он признал свою ошибку" },
    { en: "I wasn't honest with him, I admit.", ru: "Признаюсь, я был нечестен с ним." },
  ]);
  assert.deepEqual(by.tune.examples, [{ en: "That's a catchy tune (= easy to remember).", ru: "Это запоминающаяся мелодия (= легко запомнить)." }]);
  assert.deepEqual(by.tune.translations, ["мелодия, мотив", "(разг.) манера"]);
  assert.deepEqual(by.cougar.translations, ["пума mainly US (UK usually puma)"]);
  assert.deepEqual(by.cougar.examples, [{ en: "The cougar lives in the mountains.", ru: "Пума живёт в горах." }]);
  assert.deepEqual(by.persuade.translations, ["уговаривать", "убеждать «склонить к действию»"]);
  assert.deepEqual(by["posse up"].translations, []);
});

test("CEFR levels are known for common words outside the plugin's dictionaries", async () => {
  const { levelOf } = await import("../src/levels.ts");
  assert.ok(levelOf("abandon"));
  assert.ok(levelOf("**Furniture**"));
  assert.equal(levelOf("zzzz"), undefined);
});

test("no promise callback returns an Obsidian component (they are thenables and freeze the app)", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const files = ["src/main.ts", ...readdirSync("src/ui").map((f) => `src/ui/${f}`)];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    // ".then((x) => something.setX(...))" without braces returns the component itself.
    const bad = src.match(/\.then\(\s*\(?[\w\s,]*\)?\s*=>\s*(?!\{)[\w.]+\.(set|add)\w*\(/g);
    assert.equal(bad, null, `${f}: ${bad}`);
  }
});

test("a review stamped in the future (clock skew between devices) is still accepted", async () => {
  const srs = await Srs.create();
  const now = new Date("2026-12-04T10:00:00Z");
  const ahead = new Date(now.getTime() + 3 * 3600000);
  const card = srs.review(undefined, "good", ahead);
  const next = srs.review(card, "good", now);
  assert.ok(next.reps > card.reps);
});

test("A1–A2 answer options show one translation without brackets", () => {
  const base = { senses: [], examples: [] };
  const of = { ...base, word: "of", level: "A1" as const, translations: ["из (часть)", "чей (принадлежность)"] };
  const rare = { ...base, word: "modest", level: "B2" as const, translations: ["скромный (о человеке)", "умеренный"] };
  assert.equal(plainTranslation("в течение (срок)"), "в течение");
  assert.equal(entryLabel(of), "из");
  assert.equal(entryLabel(rare), translationLabel(rare.translations));
  // Other meanings stay out of the distractors, with or without their brackets.
  const c = buildChoice(entryLabel(of), ["чей", "из", "и", "к", "в"], [], entryExclude(of));
  assert.ok(!c.options.includes("чей"));
  assert.equal(c.options.filter((o) => o === "из").length, 1);
});
