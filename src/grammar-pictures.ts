import type { GrammarTopic, PictureEx } from "./grammar.ts";
import { shuffle } from "./quiz.ts";

/** A drawing for one English word (src/grammar-drawings.ts has one for each `word`, or for `draw`), with a caption in the learner's language. */
export interface GrammarPicture {
  word: string;
  text: string;
  /** "The ball is ___ the box." Without it the picture is only shown in the article. */
  q?: string;
  /** Why the word fits the picture. Required with `q`. */
  explain?: string;
  /** Other words that also describe this picture, so a question never has two right answers. */
  also?: string[];
  /** Time lines and scenes: `word` is the label, `form` goes into the gap of `q`, `draw` names the drawing. */
  form?: string;
  draw?: string;
  /** Other forms to choose from, wrong for this drawing. */
  wrong?: string[];
  /** Other drawings to choose from, wrong for this sentence. */
  vs?: string[];
}

const DISTRACTORS = 3;

const noun = (p: GrammarPicture) => /(\w+)\W*$/.exec(p.q ?? "")?.[1] ?? "";
const thing = (p: GrammarPicture) => noun(p).replace(/e?s$/, "");
const plural = (p: GrammarPicture) => noun(p) !== thing(p);

function exercise(target: GrammarPicture, mode: PictureEx["mode"], others: GrammarPicture[]): PictureEx | null {
  if (others.length < DISTRACTORS) return null;
  const options = shuffle([target, ...others.slice(0, DISTRACTORS)]).map((p) => p.word);
  return { type: "picture", mode, q: target.q!, word: target.word, draw: target.word, options, answer: options.indexOf(target.word), explain: target.explain ?? "" };
}

function formExercises({ q = "", form = "", draw = "", wrong = [], vs = [], explain = "" }: GrammarPicture): PictureEx[] {
  const ask = (mode: PictureEx["mode"], right: string, others: string[]): PictureEx => {
    const options = shuffle([right, ...others]);
    return { type: "picture", mode, q, word: form, draw, options, answer: options.indexOf(right), explain };
  };
  return [ask("word", form, wrong), ask("image", draw, vs)];
}

/** Two questions for a picture: name what it shows, and find it among others. */
export function pictureExercises(pictures: GrammarPicture[]): PictureEx[] {
  const asked = pictures.filter((p) => p.q && !p.form);
  const fits = (word: string, p: GrammarPicture) => word === p.word || !!p.also?.includes(word);
  const name = asked.map((target) =>
    exercise(target, "word", shuffle(asked.filter((p) => !fits(p.word, target) && (plural(target) || !plural(p))))));
  const find = asked.map((target) => {
    const others = shuffle(asked.filter((p) => !fits(target.word, p)));
    // With no other box or road among the options the noun alone would give the answer away.
    const similar = others.filter((p) => thing(p) === thing(target));
    return similar.length ? exercise(target, "image", [...similar, ...others.filter((p) => !similar.includes(p))]) : null;
  });
  return [...[...name, ...find].filter((ex) => ex !== null), ...pictures.filter((p) => p.form).flatMap(formExercises)];
}

/** Adds picture questions after the written ones, so saved exercise indexes stay valid. */
export function withPictureExercises(topic: GrammarTopic): GrammarTopic {
  return topic.pictures?.length ? { ...topic, exercises: [...topic.exercises, ...pictureExercises(topic.pictures)] } : topic;
}

/** Pictures whose difference is the point: a few of them, each with its own sentence. */
export const hasContrast = (topic: GrammarTopic): boolean => !!topic.pictures?.some((p) => p.form) && topic.pictures.length <= 4;

/** Pictures of the words an exercise is about, for the explanation after a mistake. */
export function picturesIn(topic: GrammarTopic, text: string): GrammarPicture[] {
  const pictures = topic.pictures ?? [];
  if (hasContrast(topic)) return pictures;
  let rest = ` ${text.toLowerCase()} `;
  const found = new Set<string>();
  const name = ({ word, form }: GrammarPicture) => (form ?? word).toLowerCase();
  for (const word of [...new Set(pictures.map(name))].sort((a, b) => b.length - a.length)) {
    const parts = rest.split(new RegExp(`(?<![\\w’'])${word}(?![\\w’'])`));
    if (parts.length < 2) continue;
    found.add(word);
    rest = parts.join(" | ");
  }
  return pictures.filter((p) => found.has(name(p)));
}
