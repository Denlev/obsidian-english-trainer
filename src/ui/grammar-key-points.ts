import { picturesIn } from "../grammar-pictures.ts";
import { exerciseText, type Exercise, type GrammarTopic } from "../grammar.ts";
import type { Language } from "../i18n/language.ts";
import { h, inline } from "./dom.ts";
import { addHints } from "./hints.ts";
import { pictureGrid } from "./picture.ts";

export function grammarKeyPoints(topic: GrammarTopic, language: Language): HTMLUListElement {
  return addHints(h("ul", {}, topic.keyPoints.map((point) => h("li", {}, [inline(point)]))), language);
}

/** Drawings of the words the exercise is about, shown with the key points after a mistake. */
export function exercisePictures(topic: GrammarTopic, ex: Exercise): HTMLElement | null {
  const options = ex.type === "choice" || ex.type === "picture" ? ex.options : [];
  const pictures = picturesIn(topic, [exerciseText(ex), ...options].join(" | "));
  return pictures.length ? pictureGrid(pictures, "is-compact") : null;
}
