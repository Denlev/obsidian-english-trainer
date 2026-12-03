# English Words Trainer

Learn English words inside Obsidian. The plugin opens as one tab (ribbon icon or command "Открыть English Words") with a tab bar:

- **Главная** — "Знаю N слов" (words marked known, answered right or learned in training, by CEFR level, with a goal and growth), today's goal, streak, word progress, 2-week activity and a menu.
- **Новые слова** — choose word levels (A1–C1+, CEFR) and a topic, then answer 4-option quizzes. Wrong answers are added to your word table automatically; "Add to study" and "I know this word" buttons; back button to the previous word; keyboard 1–4 / Enter / ←.
- **Тренировка** — spaced repetition with [FSRS](https://github.com/open-spaced-repetition/ts-fsrs). Exercises get harder as you learn a word: recognition (EN→RU), recall (RU→EN), fill-in-the-blank, typing. After each answer you see the definition and example from your table and when the word comes back.
- **Study Words** — opens your word table, a plain Markdown note, in a new Obsidian tab: `| Слово | Перевод | Объяснение | Пример | # |`. You can point the plugin at an existing table in the same format.

The window follows your theme (light/dark, any accent colour). Pronunciation uses your system's text-to-speech and works offline.

## Pricing and disclosures

- **Payment is required for full access.** The "Popular words" topic is free. A one-time purchase (no subscription) unlocks all other topics, including topics added in later versions.
- **Network use:** only to activate and re-check a license key with Lemon Squeezy (`api.lemonsqueezy.com`), at most once a week. Nothing else is sent. If the server can't be reached, an activated license keeps working.
- No telemetry, no ads, no account.

## Files and data

**Your own tables.** Settings → "Мои таблицы" → "Добавить файл" adds any note with a table in the same format. Tables are read straight from the notes, so rows you add later show up right away. Each table is a topic in "Новые слова": a right answer counts as known; a wrong answer or "Добавить для изучения" sends the word to training without changing any note. Training shows Study Words plus the words you sent this way. Both layouts work: examples on separate lines (`1) Sentence.<br>(Перевод.)`) and in one line (`1) Sentence. (Перевод.) 2) …`). Rows without a translation are skipped in training.

The only note the plugin creates is `EnglishWords/Study Words.md` (path configurable); an existing file is never overwritten. Learning progress (FSRS schedule, daily stats) is stored in the plugin's `data.json` in your vault, so the word table stays clean.

## Development

```bash
npm install
npm run dev        # watch build to main.js
npm run build:dev  # one-off dev build (accepts the test key DEV-UNLOCK)
npm run build      # production build
npm test           # logic tests: table parsing, quiz options, FSRS, streaks
npm run harness    # builds harness/dist: the real views in a browser with a stubbed Obsidian API
```

Copy `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/english-words-trainer/`.

Before selling: create the product in Lemon Squeezy and fill `LICENSE_CONFIG` in `src/license.ts` (store id, product id, checkout URL).

## Word data

- Word frequency: [top-english-wordlists](https://github.com/david47k/top-english-wordlists) (david47k), derived from Google Books Ngrams (2012), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). `scripts/build-wordlist.mjs` turns it into `data/wordlist-2500.txt` (lemmas via [wink-lemmatizer](https://github.com/winkjs/wink-lemmatizer), MIT; validity via WordNet lemmas from wink-lexicon).
- Word levels: The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo University of Foreign Studies. Retrieved from http://www.cefr-j.org/download.html (via [olp-en-cefrj](https://github.com/openlanguageprofiles/olp-en-cefrj)); free for research and commercial use with citation. CEFR-J covers A1–B2; other words are shown as C1+. `scripts/assign-levels.mjs` writes `data/levels.json`.
- Dictionary entries in `data/packs/` (translations, definitions, examples) were written for this project and are checked by `npm run validate`.
