import { DRAWINGS } from "../grammar-drawings.ts";
import type { GrammarPicture } from "../grammar-pictures.ts";
import { h } from "./dom.ts";

const NS = "http://www.w3.org/2000/svg";

/** `label` is for screen readers; leave it out when the caption is next to the drawing. */
export function drawing(word: string, label?: string): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 96 72");
  svg.setAttribute("class", "ew-pic");
  if (label) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
  } else svg.setAttribute("aria-hidden", "true");
  for (const [tag, cls, attrs] of DRAWINGS[word] ?? []) {
    const el = document.createElementNS(NS, tag);
    el.setAttribute("class", `ew-pic-${cls}`);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
    svg.append(el);
  }
  return svg;
}

export function pictureGrid(pictures: GrammarPicture[], cls = ""): HTMLElement {
  return h("ul", { cls: `ew-pic-grid ${cls}`.trim() }, pictures.map(({ word, text }) =>
    h("li", { cls: "ew-pic-card" }, [
      drawing(word),
      h("strong", { text: word, attr: { lang: "en" } }),
      text ? h("span", { cls: "ew-muted ew-small", text }) : null,
    ])));
}
