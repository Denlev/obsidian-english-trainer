import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkOverlay } from "../scripts/build-content.ts";
import { learnerPacks } from "../src/i18n/content.ts";
import { I18n } from "../src/i18n/index.ts";
import { LANGUAGES, type Language } from "../src/i18n/language.ts";
import { PACKS } from "../src/packs/index.ts";
import { rowKey } from "../src/quiz.ts";
import { SharedTranslations, typedShared } from "../src/shared-translations.ts";
import { normalizeWord } from "../src/table.ts";
import type { StudyRow, WordEntry } from "../src/types.ts";

const row = (word: string, translations: string[], glossLanguage?: StudyRow["glossLanguage"]): StudyRow =>
  ({ word, translations, glossLanguage, explanation: [], examples: [], n: null });

/** Dictionaries of a language, built straight from content-src so the test needs no generated files. */
function dictionary(language: Language): WordEntry[] {
  if (language === "ru") return PACKS.flatMap(({ words }) => words);
  const overlays = Object.fromEntries(PACKS.map((pack) =>
    [pack.id, checkOverlay(fileURLToPath(new URL(`../content-src/${language}/packs/${pack.id}.json`, import.meta.url)), pack, language)]));
  return learnerPacks(PACKS, new I18n(language), overlays).flatMap(({ words }) => words);
}

for (const language of Object.keys(LANGUAGES) as Language[]) {
  test(`${language}: any word with the asked translation counts and names the right word`, () => {
    const entries = dictionary(language);
    assert.ok(entries.every(({ glossLanguage }) => (glossLanguage ?? "ru") === language), "every dictionary is translated");
    const index = new SharedTranslations(entries);
    let pairs = 0;
    for (const entry of entries) {
      const asked = row(entry.word, entry.translations, entry.glossLanguage);
      const shared = index.of(asked);
      assert.ok(!shared.has(rowKey(asked)), `${entry.word} is not its own synonym`);
      for (const word of shared.values()) {
        pairs++;
        assert.deepEqual(typedShared(word, shared), { word, result: "correct" }, `${entry.word}: ${word}`);
      }
    }
    assert.ok(pairs > 1000, `${language}: ${pairs}`);
    // Checked against the plain definition: an identical translation text always makes two words shared.
    const byText = new Map<string, WordEntry[]>();
    for (const entry of entries) for (const text of entry.translations) byText.set(text, [...byText.get(text) ?? [], entry]);
    for (const [text, group] of byText) {
      const [first, ...rest] = group;
      const shared = index.of(row(first.word, first.translations, first.glossLanguage));
      for (const other of rest) {
        const key = normalizeWord(other.word);
        assert.ok(key === normalizeWord(first.word) || shared.has(key), `${text}: ${first.word} / ${other.word}`);
      }
    }
  });

  test(`${language}: the note names both words`, () => {
    const text = new I18n(language).t("sharedTranslation", { typed: "jail", word: "prison" });
    assert.ok(text.includes("jail") && text.includes("prison") && !/[{}]/.test(text), text);
  });
}

test("jail counts for prison, an unrelated word does not", () => {
  const shared = new SharedTranslations(dictionary("ru")).of(row("prison", ["тюрьма", "место заключения"]));
  assert.deepEqual(typedShared(" Jail ", shared), { word: "jail", result: "correct" });
  assert.equal(typedShared("house", shared), null);
  assert.equal(typedShared("", shared), null);
});

test("a typo in the other word is still a typo, and “to” before a verb is ignored", () => {
  const shared = new SharedTranslations([row("forbid", ["запрещать"]), row("prohibit", ["запрещать"])]).of(row("forbid", ["запрещать"]));
  assert.deepEqual(typedShared("to prohibit", shared), { word: "prohibit", result: "correct" });
  assert.deepEqual(typedShared("prohibt", shared), { word: "prohibit", result: "typo" });
});

test("notes in brackets, languages and German capitals keep different translations apart", () => {
  const words = (asked: StudyRow, ...others: StudyRow[]) => [...new SharedTranslations([asked, ...others]).of(asked).keys()];
  assert.deepEqual(words(row("a", ["ключ (от двери)"]), row("b", ["ключ (к шифру)"]), row("c", ["ключ"])), ["c"]);
  assert.deepEqual(words(row("a", ["Ёлка"]), row("b", ["елка"])), ["b"]);
  assert.deepEqual(words(row("a", ["normal"], "es"), row("b", ["normal"], "pt")), []);
  assert.deepEqual(words(row("life", ["Leben"], "de"), row("live", ["leben"], "de"), row("being", ["Leben"], "de")), ["being"]);
  assert.deepEqual(words(row("a", ["Carta"], "es"), row("b", ["carta"], "es")), ["b"]);
});
