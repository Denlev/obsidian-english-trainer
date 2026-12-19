# English Trainer

Learn English in Obsidian with vocabulary quizzes, grammar exercises, reading courses, and spaced repetition.

[![Release 0.1.0](https://img.shields.io/badge/release-0.1.0-blue)](https://github.com/Denlev/obsidian-english-trainer/releases)
[![MIT licence](https://img.shields.io/badge/licence-MIT-green)](LICENSE)
![Requires Obsidian 1.5.0 or newer](https://img.shields.io/badge/Obsidian-1.5.0%2B-7C3AED)

![English Trainer Home in Spanish, showing the daily lesson and progress](docs/screenshots/home.png)

*Home · Spanish*

## What you can do

- **Learn new words.** Filter by CEFR level (A1–C1+) and quiz yourself on 5,000 common words grouped by frequency, phrasal verbs with simple synonyms, or themed vocabulary.
- **Practise grammar.** Read short explanations, see rules as drawings and time lines, listen to the examples, and follow a mini dialogue in every topic. Exercises include filling gaps, putting words in order, and correcting mistakes; sentences you got wrong come back first.
- **Tell similar rules apart.** **Don’t mix up** cards compare rules such as *will* and *be going to*, and **Similar topics** mixes questions about them without saying which rule you need.
- **Review with spaced repetition.** FSRS schedules word and grammar reviews. Word practice includes recall, typing, and dictation.
- **Work through free courses.** Find everyday phrases, short stories, classics, and VOA Learning English articles in **Materials**. Read, listen, and do exercises, including dictation in the phrases course.
- **Build a daily routine.** Start with reviews, find new words, and practise grammar when it’s scheduled. Take a vocabulary-size test on Home and see your past activity in History.
- **Study from your notes.** Save words to a Markdown word table in your vault or use tables from your own notes.

English Trainer works on desktop and mobile and follows Obsidian’s light or dark theme. Pronunciation and dictation use your device’s English text-to-speech.

## Languages

The interface, vocabulary translations, and explanations are available in **Russian**, **Spanish**, **French**, **German**, and **Portuguese (Brazil)**. Russian is built in and selected by default.

Choose a language using the globe on Home or in the plugin settings. The first time you select Spanish (4.38 MB), French (4.72 MB), German (4.61 MB), or Portuguese (4.33 MB), the plugin downloads its pack from the GitHub release for your installed version. It checks the file size and SHA-256 before caching the pack for offline use. Your progress carries over when you switch languages.

## Screenshots

| | |
| --- | --- |
| ![New words in French](docs/screenshots/learn.png)<br>**New words** · French | ![Grammar article in German](docs/screenshots/grammar-article.png)<br>**Grammar article** · German |
| ![Course unit in Spanish](docs/screenshots/course-unit.png)<br>**Course unit** · Spanish | ![Training card in French in dark theme](docs/screenshots/train.png)<br>**Training card** · French, dark theme |
| <img src="docs/screenshots/mobile-home.png" width="180" alt="Mobile Home in Russian in dark theme"><br>**Mobile Home** · Russian, dark theme | |

## Install

Requires Obsidian **1.5.0 or newer**.

**With BRAT.** Add `Denlev/obsidian-english-trainer` in BRAT, then enable **English Trainer** under **Settings → Community plugins**.

**Manually.** Download `main.js`, `manifest.json`, and `styles.css` from the [latest release][releases]. Put all three in `<vault>/.obsidian/plugins/english-words-trainer/`. Reload Obsidian and enable **English Trainer** under **Settings → Community plugins**.

## Get started

1. Click the English Trainer icon in the ribbon, or search for **English Trainer** in the command palette.
2. On Home, click the globe to choose your language. To use the free courses for the first time, open **Materials** and choose **Download free courses** if prompted.
3. Start **Today’s lesson** on Home and follow the steps.

## Network use and privacy

Select **Download free courses** in **Materials** to download `free-courses.json` (0.6 MB). Selecting or refreshing Spanish, French, German, or Portuguese downloads the corresponding `content-es.json`, `content-fr.json`, `content-de.json`, or `content-pt.json` if it’s missing or outdated. This also downloads the free courses if they aren’t already cached. Downloads start only when you take one of these actions or tap **Retry**. Both the verified language packs and the shared courses work offline.

The plugin’s network requests only fetch those release files. It sends no vault data or study activity and has no telemetry or account. Progress and settings stay in the plugin’s `data.json` inside your vault. Original audio links in course units open external sites. For offline speech, use a local English voice on your device.

## Content and licences

The code is under the [MIT licence](LICENSE). Third-party content keeps its own terms. Private materials in `materials/` stay out of the repository and release assets.

### Vocabulary and grammar

- Frequency data comes from david47k’s word lists, based on Google Books Ngrams (2012), under CC BY 3.0. [Word lists](https://github.com/david47k/top-english-wordlists) · [Licence](https://creativecommons.org/licenses/by/3.0/)
- Word levels draw on the Oxford 3000 and 5000 (© Oxford University Press) and the CEFR-J Wordlist v1.5, compiled by Yukio Tono at Tokyo University of Foreign Studies. The grammar syllabus draws on the CEFR-J Grammar Profile (20180315) from the Tono Laboratory. [Oxford word lists](https://www.oxfordlearnersdictionaries.com/wordlists/oxford3000-5000) · [CEFR-J profiles](https://github.com/openlanguageprofiles/olp-en-cefrj)
- The PHaVE List (Garnier & Schmitt, 2015) inspired the phrasal verb selection. Dictionary entries, grammar explanations, and grammar exercises were written for this project.

### Courses

- **Everyday phrases** come from Tatoeba contributors, under CC BY 2.0 FR. [Sentence credits](courses/phrases/SOURCES.md)
- **Short stories** come from African Storybook via Global Storybooks, under CC BY 3.0 or 4.0. [Story credits](courses/stories-a1-a2/SOURCES.md)
- **Classics** use public-domain texts from Project Gutenberg by Aesop (translated by George Fyler Townsend), O. Henry, and Arthur Conan Doyle. [Text and LibriVox credits](courses/classics/SOURCES.md)
- **VOA news** uses public-domain articles from VOA Learning English. [Article credits](courses/voa-news/SOURCES.md)

## Development

```bash
npm install
npm run dev               # Watch build
npm run build:dev         # One-off development build
npm run build             # Production build
npm test                  # Logic and content tests
npm run harness           # Browser harness in harness/dist
npm run content           # Generate language content
npm run release-assets    # Prepare GitHub release downloads
```

For a local install with the language content and free courses already in place, run `npm run install-vault -- "/path/to/Vault"`. Run `npm run validate:grammar` to check the grammar sources.

[releases]: https://github.com/Denlev/obsidian-english-trainer/releases
