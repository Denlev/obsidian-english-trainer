import { DRAWINGS, SCENES, TIMELINES } from "../grammar-drawings.ts";
import type { GrammarPicture } from "../grammar-pictures.ts";
import { GAP } from "../grammar.ts";
import { h } from "./dom.ts";

const NS = "http://www.w3.org/2000/svg";

/** `label` is for screen readers; leave it out when the caption is next to the drawing. */
export function drawing(word: string, label?: string): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  const timeline = TIMELINES[word];
  svg.setAttribute("viewBox", timeline ? "0 0 144 60" : "0 0 96 72");
  svg.setAttribute("class", timeline ? "ew-pic is-timeline" : "ew-pic");
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else svg.setAttribute("aria-hidden", "true");
  for (const [tag, cls, attrs] of timeline ?? SCENES[word] ?? DRAWINGS[word] ?? []) {
    const el = document.createElementNS(NS, tag);
    el.setAttribute("class", `ew-pic-${cls}`);
    for (const [name, value] of Object.entries(attrs)) {
      if (name === "text") el.textContent = String(value);
      else el.setAttribute(name, String(value));
    }
    svg.append(el);
  }
  return svg;
}

export function pictureGrid(pictures: GrammarPicture[], cls = ""): HTMLElement {
  const wide = pictures.some(({ draw = "" }) => TIMELINES[draw]) ? "is-wide" : pictures.some((p) => p.form) ? "is-scene" : "";
  return h("ul", { cls: `ew-pic-grid ${cls} ${wide}`.trim() }, pictures.map(({ word, text, draw, q, form }) =>
    h("li", { cls: "ew-pic-card" }, [
      drawing(draw ?? word),
      h("strong", { text: word, attr: { lang: "en" } }),
      q && form ? h("span", { cls: "ew-pic-example", attr: { lang: "en" } }, [q.split(GAP)[0], h("b", { text: form }), q.split(GAP)[1]]) : null,
      text ? h("span", { cls: "ew-muted ew-small", text }) : null,
    ])));
}
