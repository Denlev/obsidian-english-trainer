import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readGrammarTopics } from "../scripts/build-content.ts";
import { DIALOGUES, exampleSpeech } from "../src/dialogues.ts";

const root = join(import.meta.dirname, "..");
const topics = readGrammarTopics(root);

test("every topic has a short dialogue in all languages, with the rule in bold", () => {
  assert.deepEqual(Object.keys(DIALOGUES).sort(), topics.map(({ id }) => id).sort());
  for (const [id, lines] of Object.entries(DIALOGUES)) {
    assert.ok(lines.length >= 4 && lines.length <= 6, id);
    assert.ok(lines.filter(({ en }) => /\*\*[^*]+\*\*/.test(en)).length >= 2, id);
    for (const line of lines) {
      assert.deepEqual(Object.keys(line).sort(), ["de", "en", "es", "fr", "pt", "ru"], id);
      for (const [language, text] of Object.entries(line)) {
        assert.ok(text.trim() && !text.includes("'"), `${id} ${language}: ${text}`);
        assert.equal(/[а-яё]/i.test(text), language === "ru", `${id} ${language}: ${text}`);
        assert.equal(text.split("**").length % 2, 1, `${id}: ${text}`);
        if (language !== "en") assert.ok(!text.includes("**"), `${id} ${language}`);
      }
    }
  }
});

test("only the right English sentence of an example is read aloud", () => {
  assert.equal(exampleSpeech("I watched a film yesterday. — Вчера я смотрел фильм."), "I watched a film yesterday.");
  assert.equal(exampleSpeech("❌ This socks are dry. → ✅ These socks are dry. — Носков много — these."), "These socks are dry.");
  assert.equal(exampleSpeech("Are you ready? — Yes, I am. — Ты готов? — Да."), "Are you ready? — Yes, I am.");
  assert.equal(exampleSpeech("Do здесь не нужен: Are you ready? — так."), null);
  assert.equal(exampleSpeech("Tom’s bike — велосипед Тома"), null);
  assert.equal(exampleSpeech("❌ This socks are dry."), null);
});

test("articles in every language offer the same examples to listen to, and nothing in the learner's language", () => {
  const spoken = (article: string) => article.split("\n").filter((line) => line.startsWith("- "))
    .map((line) => ({ fix: line.includes("✅"), text: exampleSpeech(line.slice(2).replace(/\*\*|`/g, "")) }))
    .filter((example): example is { fix: boolean; text: string } => !!example.text);
  const strange: string[] = [];
  for (const topic of topics) {
    const base = spoken(topic.article);
    assert.ok(base.length >= 1, `${topic.id}: ${base.length} examples`);
    const known = new Set(base.map(({ text }) => text));
    for (const language of ["es", "fr", "de", "pt"]) {
      const { article } = JSON.parse(readFileSync(join(root, "content-src", language, "grammar", `${topic.id}.json`), "utf8")) as { article: string };
      for (const { fix, text } of spoken(article)) if (!fix && !known.has(text)) strange.push(`${language} ${topic.id}: ${text}`);
    }
  }
  assert.deepEqual(strange, []);
});
