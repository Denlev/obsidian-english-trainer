import type { GrammarTopic } from "../grammar.ts";
import type { Language } from "../i18n/language.ts";
import { h, inline } from "./dom.ts";
import { addHints } from "./hints.ts";

export function grammarKeyPoints(topic: GrammarTopic, language: Language): HTMLUListElement {
  return addHints(h("ul", {}, topic.keyPoints.map((point) => h("li", {}, [inline(point)]))), language);
}
