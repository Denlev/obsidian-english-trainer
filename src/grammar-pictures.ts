import type { GrammarTopic, PictureEx } from "./grammar.ts";
import { shuffle } from "./quiz.ts";

/** A drawing for one English word (src/grammar-drawings.ts has one for each `word`), with a caption in the learner's language. */
export interface GrammarPicture {
  word: string;
  text: string;
  /** "The ball is ___ the box." Without it the picture is only shown in the article. */
  q?: string;
  /** Why the word fits the picture. Required with `q`. */
  explain?: string;
  /** Other words that also describe this picture, so a question never has two right answers. */
  also?: string[];
}

const DISTRACTORS = 3;

const noun = (p: GrammarPicture) => /(\w+)\W*$/.exec(p.q ?? "")?.[1] ?? "";
const thing = (p: GrammarPicture) => noun(p).replace(/e?s$/, "");
const plural = (p: GrammarPicture) => noun(p) !== thing(p);

function exercise(target: GrammarPicture, mode: PictureEx["mode"], others: GrammarPicture[]): PictureEx | null {
  if (others.length < DISTRACTORS) return null;
  const options = shuffle([target, ...others.slice(0, DISTRACTORS)]).map((p) => p.word);
  return { type: "picture", mode, q: target.q!, options, answer: options.indexOf(target.word), explain: target.explain ?? "" };
}

/** Two questions for a picture: name what it shows, and find it among others. */
export function pictureExercises(pictures: GrammarPicture[]): PictureEx[] {
  const asked = pictures.filter((p) => p.q);
  const fits = (word: string, p: GrammarPicture) => word === p.word || !!p.also?.includes(word);
  const name = asked.map((target) =>
    exercise(target, "word", shuffle(asked.filter((p) => !fits(p.word, target) && (plural(target) || !plural(p))))));
  const find = asked.map((target) => {
    const others = shuffle(asked.filter((p) => !fits(target.word, p)));
    // With no other box or road among the options the noun alone would give the answer away.
    const similar = others.filter((p) => thing(p) === thing(target));
    return similar.length ? exercise(target, "image", [...similar, ...others.filter((p) => !similar.includes(p))]) : null;
  });
  return [...name, ...find].filter((ex) => ex !== null);
}

/** Adds picture questions after the written ones, so saved exercise indexes stay valid. */
export function withPictureExercises(topic: GrammarTopic): GrammarTopic {
  return topic.pictures?.length ? { ...topic, exercises: [...topic.exercises, ...pictureExercises(topic.pictures)] } : topic;
}

/** Pictures of the words an exercise is about, for the explanation after a mistake. */
export function picturesIn(topic: GrammarTopic, text: string): GrammarPicture[] {
  let rest = ` ${text.toLowerCase()} `;
  const found = new Set<string>();
  for (const { word } of [...(topic.pictures ?? [])].sort((a, b) => b.word.length - a.word.length)) {
    const parts = rest.split(new RegExp(`(?<![\\w’'])${word.toLowerCase()}(?![\\w’'])`));
    if (parts.length < 2) continue;
    found.add(word);
    rest = parts.join(" | ");
  }
  return (topic.pictures ?? []).filter((p) => found.has(p.word));
}
