import { test } from "node:test";
import assert from "node:assert/strict";
import { englishVoices, genderOf, voiceLabel } from "../src/voices.ts";

const v = (name: string, lang: string) => ({ name, lang, voiceURI: `${name}-${lang}` });

test("voice gender comes from known names and Female/Male in the name", () => {
  assert.equal(genderOf(v("Samantha", "en-US")), "f");
  assert.equal(genderOf(v("Daniel (Enhanced)", "en-GB")), "m");
  assert.equal(genderOf(v("Microsoft Zira - English (United States)", "en-US")), "f");
  assert.equal(genderOf(v("Google UK English Male", "en-GB")), "m");
  assert.equal(genderOf(v("Google UK English Female", "en-GB")), "f");
  assert.equal(genderOf(v("Nova", "en-US")), null);
});

test("English voices: no joke voices, US first", () => {
  const list = englishVoices([v("Thomas", "fr-FR"), v("Daniel", "en-GB"), v("Bells", "en-US"), v("Samantha", "en-US"), v("Alex", "en-US")]);
  assert.deepEqual(list.map((x) => x.name), ["Alex", "Samantha", "Daniel"]);
  assert.equal(voiceLabel(v("Samantha", "en-US")), "Samantha · женский · США");
  assert.equal(voiceLabel(v("Nova", "en_AU")), "Nova · Австралия");
});

test("voices named in Russian (macOS / iOS with Russian system language)", () => {
  assert.equal(genderOf(v("Саманта", "en-US")), "f");
  assert.equal(genderOf(v("Дэниэл", "en-GB")), "m");
  assert.equal(voiceLabel(v("Eddy (английский (Соединенные Штаты Америки))", "en-US")), "Eddy · мужской · США");
  assert.deepEqual(englishVoices([v("Шепот", "en-US"), v("Плохие новости", "en-US"), v("Карен", "en-AU")]).map((x) => x.name), ["Карен"]);
});
