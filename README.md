# English Trainer

Learn English inside Obsidian: words, grammar and reading materials. The plugin opens as one tab (ribbon icon or command "Открыть English Trainer") with a tab bar:

- **Главная** — "Занятие на сегодня": one button runs the day's plan: 1) reviews (words and due grammar); 2) new words: a small window offers a short list of dictionaries (the last one first, your own tables, the rest), and its words are tested until 5–20 unknown ones are found (known words don't count; at most 60 questions a day); 3) a new grammar topic, every other day by default (every day or off in settings), with the topic picked in a small window when the step starts. The card shows the estimated time; each step can also be opened on its own. Below: "Знаю N слов" with a goal and growth, 2-week activity, the menu, and a folded "Статистика и словари" block (progress, known words by CEFR level, dictionaries).
- **Новые слова** — choose word levels (A1–C1+, CEFR) and a dictionary (grouped into your own tables, frequent words, phrasal verbs and topics), then answer 4-option quizzes. Dictionaries: the 5000 most frequent words in ten packs of 500 (Топ 1–500 … Топ 4501–5000, no word repeats across them); five "Ещё слова" packs (A1–A2, B1, B2, C1 ×2; 796 words) with the Oxford 3000/5000 words the frequency list misses — everyday words (banana, homework), -ing/-ed adjectives (boring, tired) and phrases (because of, used to); 150 phrasal verbs, and 12 topics of 100 words and phrases each (food, work, health, home, shopping, feelings, nature and weather, sport, gadgets and the internet, family, films/music/hobbies, news and society) plus travel and programming. Wrong answers are added to your word table automatically; "Add to study" and "I know this word" buttons; back button to the previous word; keyboard 1–4 / Enter / ←.
- **Поиск слова** — the search box on "Новые слова" finds a word in all dictionaries by English or by Russian translation (ё = е; the word whose main translation matches comes first). Results are cards one under another: transcription, pronunciation, translations, meaning, example and the dictionary; "Добавить для изучения" puts the word into the word table (or into training for your own tables). Words of locked dictionaries show the translation and a "Полная версия" button.
- **Фразовые глаголы** — 150 frequent phrasal verbs in three topics of "Новые слова" (most frequent first; the first 50 are free). They work like words: quiz, wrong answers go to the word table (Таблица слов), then FSRS training. Options are other phrasal verbs (give up / give in / give back), and gap-fills find any form of the verb, also split by an object ("She ___ the TV ___." → turned … off).
- **Грамматика** — topics from A1 to C1+, filtered by level, section and search. Each topic is a short article in Russian (rules, forms, examples, typical mistakes of Russian speakers) followed by 10 exercises: multiple choice, typing the missing words, building a sentence from words, and finding the mistake. Every answer is explained. After practice the topic comes back in training on its own schedule (switch "Повторять в тренировке" per topic).
- **Тренировка** — spaced repetition with [FSRS](https://github.com/open-spaced-repetition/ts-fsrs). Exercises get harder as you learn a word: recognition (EN→RU), recall (RU→EN), fill-in-the-blank, typing, and dictation (hear a sentence and type the missing word; slow replay; needs speech on). After each answer you see the definition and example from your table and when the word comes back. Grammar topics that are due add three exercises each (up to three topics per session), mixed in between the word cards.

How grammar is remembered: the plugin uses the methods with the strongest evidence for learning rules — explicit explanation followed by practice with immediate corrective feedback, retrieval practice spaced over growing intervals (the same FSRS scheduler as for words, one card per topic, graded by the share of right answers), interleaving topics with each other and with words, and mostly production tasks (typing, word order, error correction) in reviews, with new sentences each time.
- **Таблица слов** — opens your word table, a plain Markdown note, in a new Obsidian tab: `| Слово | Перевод | Объяснение | Пример | # |`. You can point the plugin at an existing table in the same format.

The window follows your theme (light/dark, any accent colour). Pronunciation uses your system's text-to-speech and works offline.

## Languages

Choose **Русский**, **Español**, **Français** or **Deutsch** from the globe on Home or from the interface language setting. Russian is the default. Progress and existing notes carry over when you switch. New Markdown word tables use the selected language for their headers. Tables you add yourself are always shown as you wrote them.

Spanish, French and German use localized interface text, dictionary entries and grammar topics where available. Packs without translations use English definitions. Grammar topics without translations and bundled courses use the available English practice.

## Disclosures

- Free and personal: every dictionary and every grammar topic is open, there is no paid version.
- **No network use.** Nothing is sent anywhere: no telemetry, no ads, no account.

## Files and data

**Your own tables.** Settings → "Мои таблицы" → "Добавить файл" adds any note with a table in the same format. Tables are read straight from the notes, so rows you add later show up right away. Each table is a topic in "Новые слова": a right answer counts as known; a wrong answer or "Добавить для изучения" sends the word to training without changing any note. Training shows the word table plus the words you sent this way. Both layouts work: examples on separate lines (`1) Sentence.<br>(Перевод.)`) and in one line (`1) Sentence. (Перевод.) 2) …`). Rows without a translation are skipped in training.

The only note the plugin creates is `EnglishWords/Таблица слов.md` (path configurable); an existing file is never overwritten. Learning progress (FSRS schedule, daily stats) is stored in the plugin's `data.json` in your vault, so the word table stays clean.

## Development

```bash
npm install
npm run dev        # watch build to main.js
npm run build:dev  # one-off dev build
npm run build      # production build
npm test           # logic tests: table parsing, quiz options, FSRS, streaks, grammar
npm run validate:grammar  # checks every grammar topic (build merges valid ones into data/grammar.json)
npm run release-assets # prepares the optional content files to attach to the manifest version
npm run harness    # builds harness/dist: the real views in a browser with a stubbed Obsidian API
```

Copy `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/english-words-trainer/`.

For offline Spanish, French and German word, grammar and free-course translations, copy the generated `content/` folder from the same build alongside `main.js`, keeping its language subfolders intact. For an entirely offline local install, `npm run install-vault -- /path/to/Vault` also includes the shared free courses.

To exercise download feedback in the browser harness, use `?download=success` or `?download=failure`. Both use local content files.

## Network use

Choosing Spanish, French or German in Home or Settings downloads missing or outdated word, grammar and course translations from the [GitHub release](https://github.com/Denlev/obsidian-english-trainer/releases) for the installed plugin version. The first selection also downloads the shared free English courses (0.60 MB). Current language assets are Spanish 4.25 MB, French 4.59 MB and German 4.48 MB. The plugin verifies and caches the files locally. Re-select the language to refresh its content after an update. Downloads start only when you select a language, request a refresh, or tap Retry. Russian and bundled English fallback are available offline, and no vault data is sent.

## Word data

- Word frequency: [top-english-wordlists](https://github.com/david47k/top-english-wordlists) (david47k), derived from Google Books Ngrams (2012), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). `scripts/build-wordlist.mjs` turns it into `data/wordlist-5000.txt` (`--target 5000`; its first 2500 lines are `data/wordlist-2500.txt`; junk lemmas and narrow terms (medicine, chemistry, law…) are dropped from Top 2501–5000 via `data/source/skip-learner.txt`; lemmas via [wink-lemmatizer](https://github.com/winkjs/wink-lemmatizer), MIT; validity via WordNet lemmas from wink-lexicon).
- Word levels: the Oxford 3000 and Oxford 5000 word lists (© Oxford University Press, https://www.oxfordlearnersdictionaries.com/wordlists/oxford3000-5000), saved in `data/source/oxford-3000-5000.txt`, take priority; they also define the "Ещё слова" packs (`data/wordlist-more.txt`, entries written for this project). Other words: The CEFR-J Wordlist Version 1.5. Compiled by Yukio Tono, Tokyo University of Foreign Studies. Retrieved from http://www.cefr-j.org/download.html (via [olp-en-cefrj](https://github.com/openlanguageprofiles/olp-en-cefrj)); free for research and commercial use with citation. CEFR-J covers A1–B2; a phrase takes the level of its hardest word, topic words CEFR-J lacks are levelled by hand in `data/source/levels-topics.txt`, other words are shown as C1+. `scripts/assign-levels.mjs` writes `data/levels.json`.
- Phrasal verbs: the list follows the idea of the PHaVE List (Garnier & Schmitt, 2015: the most frequent phrasal verbs and their main senses); the entries in `data/phrasal/*.txt` were written for this project, levels are the author's estimate in the style of the English Vocabulary Profile. `npm run phrasal` builds `data/packs/phrasal-*.json`.
- Dictionary entries in `data/packs/` (translations, definitions, examples) were written for this project and are checked by `npm run validate`.
- Grammar topic list: based on the CEFR-J Grammar Profile Version 20180315 (Tono Laboratory, Tokyo University of Foreign Studies), retrieved from http://www.cefr-j.org/download.html via [olp-en-cefrj](https://github.com/openlanguageprofiles/olp-en-cefrj); free for research and commercial use with citation. Its levels also draw on the British Council / EAQUALS Core Inventory and the English Grammar Profile columns of that file. Articles and exercises in `data/grammar/` were written for this project and are checked by `npm run validate:grammar`.

## Licence

The code is under the [MIT licence](LICENSE). Third-party data keeps its own terms, listed above and in each `courses/<id>/SOURCES.md` (CC BY, CC BY-SA, public domain; the Oxford 3000/5000 list is © Oxford University Press). Books used privately in `materials/` are never part of this repository.
