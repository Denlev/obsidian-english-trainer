import data from "../data/grammar/contrasts.json" with { type: "json" };
import type { Exercise, GrammarProgress, GrammarTopic } from "./grammar.ts";
import type { Language } from "./i18n/language.ts";
import { shuffle } from "./quiz.ts";

/** One of two or three rules that are easy to mix up. `when` says when to choose it. */
export interface ContrastSide {
  topic: string;
  label: string;
  /** English, the form in **bold**. */
  example: string;
  when: Record<Language, string>;
}

export interface Contrast {
  id: string;
  sides: ContrastSide[];
  /** `options` follow the order of `sides`; an empty one is left out because it would also be right. */
  questions: { q: string; options: string[]; side: number }[];
}

export const CONTRASTS = data as Contrast[];
export const CONTRAST_PRACTICE_SIZE = 12;

export const contrastsOf = (topic: string): Contrast[] => CONTRASTS.filter(({ sides }) => sides.some((s) => s.topic === topic));

/** Contrasts whose rules the user has already read about or practised. */
export function studiedContrasts(progress: Record<string, GrammarProgress>): Contrast[] {
  return CONTRASTS.filter(({ sides }) => sides.every(({ topic }) => progress[topic]?.readAt || progress[topic]?.practicedAt));
}

const rule = ({ label, when }: ContrastSide, language: Language) => `**${label}** — ${when[language]}`;

/** A topic made of one contrast, so training can ask it like any grammar topic. The title must not name the rules. */
export function contrastTopic({ id, sides, questions }: Contrast, language: Language, title: string): GrammarTopic {
  const exercises = questions.map(({ q, options, side }): Exercise => {
    const shown = shuffle(options.filter(Boolean));
    return { type: "choice", q, options: shown, answer: shown.indexOf(options[side]), explain: rule(sides[side], language).replaceAll("**", "") };
  });
  return { id: `contrast:${id}`, title, titleEn: "", level: "A2", category: "tenses", summary: "", sources: [], article: "", keyPoints: sides.map((side) => rule(side, language)), exercises };
}

/** Questions in turn from up to three contrasts, never two in a row from one while others remain. */
export function pickContrasts(contrasts: Contrast[], size = CONTRAST_PRACTICE_SIZE): { contrast: Contrast; indexes: number[] }[] {
  const chosen = shuffle(contrasts).slice(0, 3);
  return chosen.map((contrast) => ({
    contrast,
    indexes: shuffle(contrast.questions.map((_, i) => i)).slice(0, Math.ceil(size / chosen.length)),
  }));
}
