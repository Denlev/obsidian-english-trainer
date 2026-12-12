import { russian, type I18n } from "./i18n/index.ts";
import { buildChoice, entryExclude, entryLabel, entryPools, shuffle, type Choice, type Rng } from "./quiz.ts";
import { normalizeWord } from "./table.ts";
import type { Pack, WordEntry } from "./types.ts";

export interface VocabBand {
  label: string;
  words: WordEntry[];
}

export interface VocabQuestion extends Choice {
  band: VocabBand;
  entry: WordEntry;
}

export interface VocabAnswer {
  band: VocabBand;
  outcome: "right" | "wrong" | "unknown";
}

export function vocabBands(packs: Pack[], i18n: I18n = russian): VocabBand[] {
  const seen = new Set<string>();
  const unique = (entries: WordEntry[]) => entries.filter((entry) => {
    const key = normalizeWord(entry.word);
    if (!key || seen.has(key) || !entryLabel(entry).trim()) return false;
    seen.add(key);
    return true;
  });

  const bands: VocabBand[] = [];
  // Every "Топ" pack is a band of 500 words, in frequency order (core-1 … core-15).
  const core = packs.filter((p) => /^core-\d+$/.test(p.id)).sort((a, b) => Number(a.id.slice(5)) - Number(b.id.slice(5)));
  for (const pack of core) {
    const i = Number(pack.id.slice(5));
    if (pack.words.length) bands.push({ label: `${i18n.number((i - 1) * 500 + 1)}–${i18n.number(i * 500)}`, words: unique(pack.words) });
  }
  const more = packs.filter((p) => /^more-\d+$/.test(p.id)).flatMap((p) => p.words);
  bands.push({ label: i18n.t("moreWords"), words: unique(more) });
  return bands.filter((band) => band.words.length > 0);
}

export function sampleVocabQuestions(bands: VocabBand[], rng: Rng = Math.random): VocabQuestion[] {
  // About 44 questions in all: 4 per band for 11 bands, 3 per band once there are more.
  const perBand = Math.max(3, Math.round(44 / Math.max(1, bands.length)));
  const questions = bands.flatMap((band, index) => {
    const others = bands.filter((b) => b !== band).flatMap((b) => b.words);
    const sampled: { question: VocabQuestion; order: number }[] = [];
    for (const entry of shuffle(band.words, rng)) {
      const { preferred, fallback } = entryPools(entry, band.words, others);
      const choice = buildChoice(entryLabel(entry), preferred, fallback, entryExclude(entry), 4, rng, entry.glossLanguage);
      if (choice.options.length < 4) continue;
      // Jitter overlaps nearby bands while keeping the broad easy-to-hard progression.
      sampled.push({ question: { band, entry, ...choice }, order: index + rng() * 2 });
      if (sampled.length === perBand) break;
    }
    return sampled;
  });
  return questions.sort((a, b) => a.order - b.order).map(({ question }) => question);
}

const roundEstimate = (count: number) => Math.round(count / 50) * 50;

export function vocabTestCeiling(bands: VocabBand[]): number {
  return roundEstimate(bands.reduce((total, band) => total + band.words.length, 0));
}

export function estimateVocab(bands: VocabBand[], answers: VocabAnswer[]) {
  const breakdown = bands.map((band) => {
    const asked = answers.filter((answer) => answer.band === band);
    const right = asked.filter((answer) => answer.outcome === "right").length;
    const wrong = asked.filter((answer) => answer.outcome === "wrong").length;
    const share = asked.length ? Math.max(0, (right - wrong / 3) / asked.length) : 0;
    return { label: band.label, share, size: band.words.length };
  });
  return {
    estimate: roundEstimate(breakdown.reduce((total, band) => total + band.share * band.size, 0)),
    bands: breakdown,
    unknown: answers.filter((answer) => answer.outcome === "unknown").length,
  };
}
