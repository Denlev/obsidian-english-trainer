/**
 * Tap-hints for parts of speech in grammar texts. Each found term becomes a button that
 * opens a small popover with the plain explanation.
 *
 * Built on the HTML Popover API (popover + popovertarget): the browser gives one open hint
 * at a time, closing on a tap outside, on the term again and on Escape, plus aria-expanded
 * on the button. Obsidian's setTooltip was not used: it shows on mouse hover only, not on
 * a tap on the phone. Where the Popover API is missing, the term keeps a plain title.
 */
import { findTerms, type GlossaryTerm } from "../glossary.ts";
import type { Language } from "../i18n/language.ts";
import { h } from "./dom.ts";

const SKIP = "code, pre, a, button, h1, h2, h3, h4, h5, h6, [lang='en'], .ew-term, .ew-term-tip";
let seq = 0;

export const hasPopover = (): boolean => typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;
const canHover = (): boolean => window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;

/** Turns parts-of-speech names inside `root` into tap-hints and returns `root`. Safe to call twice. */
export function addHints<T extends HTMLElement>(root: T, language: Language): T {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) wrapTerms(node, language);
  return root;
}

function wrapTerms(node: Text, language: Language): void {
  const text = node.data;
  const found = findTerms(text, language);
  if (!found.length) return;
  const parts: Node[] = [];
  let at = 0;
  for (const m of found) {
    if (m.start > at) parts.push(document.createTextNode(text.slice(at, m.start)));
    parts.push(...termHint(text.slice(m.start, m.end), m.term));
    at = m.end;
  }
  if (at < text.length) parts.push(document.createTextNode(text.slice(at)));
  node.replaceWith(...parts);
}

/** The term button and its popover, placed side by side in the text. */
function termHint(word: string, term: GlossaryTerm): Node[] {
  if (!hasPopover()) return [h("span", { cls: "ew-term", text: word, attr: { title: term.hint } })];
  const id = `ew-term-${++seq}`;
  const tip = h("span", { cls: "ew-term-tip", attr: { id, popover: "auto", role: "tooltip" } }, [
    h("strong", { text: term.name }),
    h("span", { text: term.hint }),
  ]);
  const btn = h("button", { cls: "ew-term", text: word, attr: { type: "button", popovertarget: id, "aria-describedby": id, "aria-expanded": "false" } });
  // Hidden for the moment between opening and placing, so it never flashes elsewhere.
  tip.addEventListener("beforetoggle", (e) => {
    if ((e as Event & { newState?: string }).newState === "open") tip.style.visibility = "hidden";
  });
  let stopOnScroll: (() => void) | undefined;
  tip.addEventListener("toggle", (e) => {
    const open = (e as Event & { newState?: string }).newState === "open";
    btn.setAttribute("aria-expanded", String(open));
    stopOnScroll?.();
    stopOnScroll = undefined;
    if (!open) return;
    placePopover(tip, btn.getBoundingClientRect());
    stopOnScroll = closePopoverOnScroll(tip);
    tip.style.visibility = "";
  });
  if (canHover()) hoverOpen(btn, tip);
  return [btn, tip];
}

/** Puts the popover under the term (above it when there is no room), inside the window. */
export function placePopover(tip: HTMLElement, r: DOMRect): void {
  const w = tip.offsetWidth;
  const th = tip.offsetHeight;
  const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
  const below = r.bottom + 6;
  const top = below + th > window.innerHeight - 8 ? Math.max(8, r.top - th - 6) : below;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

/** Close a fixed popover when the page scrolls away from its anchor. */
export function closePopoverOnScroll(tip: HTMLElement): () => void {
  const stop = () => window.removeEventListener("scroll", close, true);
  const close = (e: Event) => {
    if (e.target instanceof Node && tip.contains(e.target)) return;
    stop();
    if (tip.matches(":popover-open")) tip.hidePopover();
  };
  window.addEventListener("scroll", close, { capture: true, passive: true });
  return stop;
}

/** On a computer the hint also opens while the mouse is over the term. */
function hoverOpen(btn: HTMLElement, tip: HTMLElement): void {
  let timer = 0;
  let byHover = false;
  const open = () => {
    window.clearTimeout(timer);
    if (tip.matches(":popover-open")) return;
    tip.showPopover();
    byHover = true;
  };
  // A click on a hint the mouse has just opened keeps it open instead of toggling it shut.
  btn.addEventListener("click", (e) => {
    if (byHover && tip.matches(":popover-open")) e.preventDefault();
    byHover = false;
  });
  const close = () => {
    timer = window.setTimeout(() => tip.matches(":popover-open") && tip.hidePopover(), 200);
  };
  btn.addEventListener("mouseenter", open);
  btn.addEventListener("mouseleave", close);
  tip.addEventListener("mouseenter", () => window.clearTimeout(timer));
  tip.addEventListener("mouseleave", close);
}
