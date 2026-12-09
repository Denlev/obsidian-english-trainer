import { buildChoice, entryPools, shuffle, translationLabel, type Choice, type Rng } from "./quiz.ts";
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

const number = new Intl.NumberFormat("ru-RU");

export function vocabBands(packs: Pack[]): VocabBand[] {
  const seen = new Set<string>();
  const unique = (entries: WordEntry[]) => entries.filter((entry) => {
    const key = normalizeWord(entry.word);
    if (!key || seen.has(key) || !translationLabel(entry.translations).trim()) return false;
    seen.add(key);
    return true;
  });

  const bands: VocabBand[] = [];
  for (let i = 1; i <= 10; i++) {
    const pack = packs.find((p) => p.id === `core-${i}`);
    if (pack) bands.push({ label: `${number.format((i - 1) * 500 + 1)}–${number.format(i * 500)}`, words: unique(pack.words) });
  }
  const more = packs.filter((p) => /^more-[1-5]$/.test(p.id)).flatMap((p) => p.words);
  bands.push({ label: "5 000+", words: unique(more) });
  return bands.filter((band) => band.words.length > 0);
}

export function sampleVocabQuestions(bands: VocabBand[], rng: Rng = Math.random): VocabQuestion[] {
  const questions = bands.flatMap((band, index) => {
    const others = bands.filter((b) => b !== band).flatMap((b) => b.words);
    const sampled: { question: VocabQuestion; order: number }[] = [];
    for (const entry of shuffle(band.words, rng)) {
      const { preferred, fallback } = entryPools(entry, band.words, others);
      const choice = buildChoice(translationLabel(entry.translations), preferred, fallback, entry.translations, 4, rng);
      if (choice.options.length < 4) continue;
      // Jitter overlaps nearby bands while keeping the broad easy-to-hard progression.
      sampled.push({ question: { band, entry, ...choice }, order: index + rng() * 2 });
      if (sampled.length === 4) break;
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
