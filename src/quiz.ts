import { normalizeWord } from "./table.ts";
import { IRREGULAR, IRREGULAR_PLURAL, verbForms } from "./verbs.ts";
import type { Pos, StudyRow, WordEntry } from "./types.ts";

export type Rng = () => number;

export function shuffle<T>(items: T[], rng: Rng = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е");

export interface Choice {
  options: string[];
  correctIndex: number;
}

type ChoiceOption = string | { label: string; equivalents: string[] };

const normalizeEquivalent = (text: string) => text.normalize("NFC").toLowerCase()
  .replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

/** Rough word stems, so "справляться" and "справиться" count as the same meaning. */
export function stems(text: string): string[] {
  // English phrases (phrasal verbs) are compared whole: "give up" and "give in" are different answers.
  if (/^[a-z' -]+$/i.test(text.trim()) && text.trim().includes(" ")) return [norm(text)];
  return norm(text)
    .split(/[^a-zа-я0-9-]+/i)
    .filter((w) => w.length >= 4)
    .map((w) => w.slice(0, 5));
}

/**
 * Builds a 4-option question. Distractors come from `preferred` first (same topic and part of speech,
 * so the answer can't be guessed from the form), then from `fallback`. Options never repeat
 * and never coincide with any of the `exclude` texts (other meanings of the same word)
 * or share an equivalent. Russian keeps its word-stem comparison.
 */
export function buildChoice(
  correct: string,
  preferred: ChoiceOption[],
  fallback: ChoiceOption[],
  exclude: string[] = [],
  count = 4,
  rng: Rng = Math.random,
  answerLanguage: WordEntry["glossLanguage"] = "ru",
): Choice {
  const normalize = answerLanguage === "ru" ? norm : normalizeEquivalent;
  const stem = answerLanguage === "ru" ? stems : () => [];
  const used = new Set([correct, ...exclude].map(normalize));
  const taken = new Set([correct, ...exclude].flatMap(stem));
  const picked: string[] = [];
  for (const pool of [shuffle(preferred, rng), shuffle(fallback, rng)]) {
    for (const option of pool) {
      if (picked.length >= count - 1) break;
      const label = typeof option === "string" ? option : option.label;
      const keys = typeof option === "string" ? [normalize(label)] : [normalize(label), ...option.equivalents.map(normalize)];
      const optionStems = stem(label);
      if (!keys[0] || keys.some((key) => used.has(key)) || optionStems.some((st) => taken.has(st))) continue;
      keys.forEach((key) => used.add(key));
      optionStems.forEach((st) => taken.add(st));
      picked.push(label);
    }
  }
  const options = shuffle([correct, ...picked], rng);
  return { options, correctIndex: options.indexOf(correct) };
}

/** Text shown for a dictionary word as an answer option. */
export function translationLabel(translations: string[], max = 2): string {
  return translations.slice(0, max).join(", ");
}

/** A translation without its note in brackets: «из (часть)» → «из». */
export function plainTranslation(t: string): string {
  return t.replace(/\s*\([^)]*\)/g, "").trim() || t;
}

/** A1–A2 words show one plain translation, so a beginner is not overloaded. */
function isBasic(entry: WordEntry): boolean {
  return entry.level === "A1" || entry.level === "A2";
}

/** Answer option text for a dictionary word. */
export function entryLabel(entry: WordEntry): string {
  if (entry.glossLanguage === "en") return entry.translations[0] ?? "";
  return isBasic(entry) && entry.translations.length ? plainTranslation(entry.translations[0]) : translationLabel(entry.translations);
}

/** Texts a distractor must not match: the word's other meanings, with and without brackets. */
export function entryExclude(entry: Pick<WordEntry, "translations" | "glossLanguage">): string[] {
  return entry.glossLanguage === "en" ? entry.translations : [...entry.translations, ...entry.translations.map(plainTranslation)];
}

/** The equivalents are worked out only for the options a question looks at: the pools hold every word of the dictionaries. */
class TranslationOption {
  readonly label: string;
  private readonly entry: Pick<WordEntry, "translations" | "glossLanguage">;
  constructor(entry: Pick<WordEntry, "translations" | "glossLanguage">, label: string) {
    this.entry = entry;
    this.label = label;
  }
  get equivalents(): string[] { return entryExclude(this.entry); }
}

export function translationOption(
  entry: Pick<WordEntry, "translations" | "glossLanguage">,
  label: string,
): ChoiceOption {
  const language = entry.glossLanguage ?? "ru";
  return language === "en" ? label : new TranslationOption(entry, label);
}

/** Distractor pools for a dictionary word: same pack and part of speech first. */
export function entryPools(entry: WordEntry, pack: WordEntry[], others: WordEntry[]): { preferred: ChoiceOption[]; fallback: ChoiceOption[] } {
  const key = normalizeWord(entry.word);
  const samePos = (e: WordEntry, pos?: Pos) => !pos || !e.pos || e.pos === pos;
  // For an A1–A2 word every option is one plain translation, so the answer can't be told by its form.
  const label = isBasic(entry) && entry.glossLanguage !== "en" ? (e: WordEntry) => plainTranslation(e.translations[0] ?? "") : entryLabel;
  const notSelf = (e: WordEntry) => normalizeWord(e.word) !== key && (e.glossLanguage ?? "ru") === (entry.glossLanguage ?? "ru");
  const option = (e: WordEntry) => translationOption(e, label(e));
  return {
    preferred: pack.filter((e) => notSelf(e) && samePos(e, entry.pos)).map(option),
    fallback: [...pack.filter(notSelf), ...others.filter(notSelf)].map(option),
  };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export interface Span {
  start: number;
  end: number;
}

/**
 * Finds the word in a sentence and returns the parts to hide in a gap-fill.
 * Single words match their forms (retains, blossomed, went). Phrasal verbs match any form
 * of the verb followed by the particle, also with an object in between
 * ("turned the TV off" gives two parts: "turned" and "off").
 */
export function findWordParts(sentence: string, word: string): Span[] | null {
  const w = word.trim();
  if (!w) return null;
  const tokens = w.split(/\s+/);
  if (tokens.length === 1) {
    const stem = w.length > 4 && /e$/i.test(w) ? w.slice(0, -1) : w;
    const lower = w.toLowerCase();
    const alts = [`${esc(stem)}[a-z]{0,4}`, ...(IRREGULAR[lower] ?? []).map(esc)];
    if (IRREGULAR_PLURAL[lower]) alts.push(esc(IRREGULAR_PLURAL[lower]));
    // Short verbs ending in -e: dive → diving (the stem rule keeps the -e for 4-letter words).
    if (/[^e]e$/i.test(w)) alts.push(`${esc(w.slice(0, -1))}ing`);
    // casualty → casualties, knife → knives, leaf → leaves.
    if (/[^aeiou]y$/i.test(w)) alts.push(`${esc(w.slice(0, -1))}ie[a-z]{0,2}`);
    if (/fe?$/i.test(w)) alts.push(`${esc(w.replace(/fe?$/i, ""))}ves`);
    const m = new RegExp(`\\b(?:${alts.join("|")})\\b`, "i").exec(sentence);
    return m ? [{ start: m.index, end: m.index + m[0].length }] : null;
  }
  const [verb, ...rest] = tokens;
  const forms = verbForms(verb).sort((a, b) => b.length - a.length).map(esc).join("|");
  const particle = rest.map(esc).join("\\s+");
  // Verb, then up to three words of an object, then the particle(s).
  const re = new RegExp(`\\b(${forms})\\b((?:\\s+[\\w'’-]+){0,3}?)\\s+(${particle})\\b`, "i");
  const m = re.exec(sentence);
  if (!m) {
    const i = sentence.toLowerCase().indexOf(w.toLowerCase());
    return i >= 0 ? [{ start: i, end: i + w.length }] : null;
  }
  const verbEnd = m.index + m[1].length;
  const partEnd = m.index + m[0].length;
  const partStart = partEnd - m[3].length;
  if (!m[2]) return [{ start: m.index, end: partEnd }];
  return [
    { start: m.index, end: verbEnd },
    { start: partStart, end: partEnd },
  ];
}

/** The whole stretch from the first to the last part of the word in the sentence. */
export function findWordForm(sentence: string, word: string): Span | null {
  const parts = findWordParts(sentence, word);
  return parts ? { start: parts[0].start, end: parts[parts.length - 1].end } : null;
}

/** Levenshtein distance, used to accept small typos as "almost right". */
export function editDistance(a: string, b: string): number {
  const s = norm(a);
  const t = norm(b);
  const dp = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (s[i - 1] === t[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[t.length];
}

export type TypedResult = "correct" | "typo" | "wrong";

export function checkTyped(input: string, word: string): TypedResult {
  const d = editDistance(input, word);
  if (d === 0) return "correct";
  if (word.length >= 5 && d === 1) return "typo";
  return "wrong";
}

/** First letters and a dash for every other letter: "carry on" → "c____ o_". */
export const letterHint = (word: string): string => word.replace(/\p{L}+/gu, ([first, ...rest]) => first + "_".repeat(rest.length));

/** Legacy notes without translations are skipped. A fallback row can still supply cloze or dictation. */
export function canTrainRow(row: StudyRow, canListen: boolean): boolean {
  return row.translations.length > 0 || (row.glossLanguage === "en"
    && (canListen || row.examples.some(({ en }) => findWordParts(en, row.word))));
}

export function rowKey(row: StudyRow): string {
  return normalizeWord(row.word);
}
