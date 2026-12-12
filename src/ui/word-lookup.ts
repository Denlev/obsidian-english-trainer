import type { Ctx } from "../controller.ts";
import type { CourseGlossaryEntry } from "../course.ts";
import { lookupWord } from "../lookup.ts";
import type { Found } from "../search.ts";
import { normalizeWord } from "../table.ts";
import { button, h } from "./dom.ts";
import { closePopoverOnScroll, hasPopover, placePopover } from "./hints.ts";
import { addFoundToStudy, foundCard, isInStudy, wordStateChip } from "./word-card.ts";

const MD = ".ew-mat-md";
const SKIP = "a, button, input, select, textarea, label, summary, code, pre, [contenteditable], [role='button'], .ew-term, .ew-term-tip";
const TOKEN = /[\p{L}\p{M}\p{N}]+(?:['’‘-][\p{L}\p{M}\p{N}]+)*/gu;
const ENGLISH = /^[a-z]+(?:['’‘-][a-z]+)*$/i;

/** Keep words as selectable inline text, including across Markdown emphasis. */
export function wrapLookupWords(md: HTMLElement): void {
  if (!hasPopover()) return;
  const walker = document.createTreeWalker(md, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => node.parentElement?.closest(`${SKIP}, .ew-lookup-word`) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const parts: (Node | string)[] = [];
    let end = 0;
    for (const match of node.data.matchAll(TOKEN)) {
      if (!ENGLISH.test(match[0])) continue;
      parts.push(node.data.slice(end, match.index), h("span", { cls: "ew-lookup-word", text: match[0] }));
      end = match.index + match[0].length;
    }
    if (parts.length) node.replaceWith(...parts, node.data.slice(end));
  }
}

type Anchor = { rect: () => DOMRect; word?: HTMLElement };

/** A single native popover for a unit's Markdown parts. All dictionary reads stay local. */
export function attachWordLookup(root: HTMLElement, ctx: Ctx, glossary: readonly CourseGlossaryEntry[] = []): () => void {
  if (!hasPopover()) return () => {};
  const tip = h("div", { cls: "ew-lookup-tip", attr: { popover: "auto", role: "dialog", "aria-label": ctx.i18n.t("translation") } });
  root.append(tip);
  const events = new AbortController();
  const { signal } = events;
  let active: Anchor | null = null;
  let stopOnScroll: (() => void) | undefined;
  let mouseDown = false;
  let selectionTimer = 0;
  let lastRange: Range | null = null;

  const place = () => {
    if (active) placePopover(tip, active.rect());
  };
  tip.addEventListener("beforetoggle", (event) => {
    if ((event as ToggleEvent).newState !== "closed") return;
    stopOnScroll?.();
    active?.word?.classList.remove("is-active");
    active = null;
  });

  const open = async (text: string, anchor: Anchor) => {
    if (tip.matches(":popover-open")) tip.hidePopover();
    active = anchor;
    tip.replaceChildren(h("div", { cls: "ew-muted", text: ctx.i18n.t("lookingUpWord") }));
    tip.showPopover();
    anchor.word?.classList.add("is-active");
    stopOnScroll = closePopoverOnScroll(tip);
    place();
    try {
      const own = await ctx.readOwnPacks();
      if (active !== anchor) return;
      const hit = lookupWord(text, [...own, ...ctx.packs], glossary);
      if (hit.kind === "dictionary") {
        const rows = await ctx.readStudyRows();
        if (active !== anchor) return;
        tip.replaceChildren(dictionaryCard(ctx, hit, new Set(rows.map((row) => normalizeWord(row.word))), place));
      } else if (hit.kind === "glossary") {
        tip.replaceChildren(
          h("div", { cls: "ew-find-word", text: hit.entry.word, attr: { lang: "en" } }),
          hit.entry.ru ? h("div", { cls: "ew-find-tr", text: hit.entry.ru }) : "",
          h("div", { text: hit.entry.en, attr: { lang: "en" } }),
        );
      } else {
        tip.replaceChildren(h("div", { cls: "ew-find-word", text, attr: { lang: "en" } }), h("div", { cls: "ew-muted", text: ctx.i18n.t("notInDictionary") }));
      }
    } catch {
      if (active !== anchor) return;
      tip.replaceChildren(h("div", { text: ctx.i18n.t("dictionaryReadFailed") }));
    }
    place();
  };

  const showSelection = () => {
    const selection = document.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) {
      lastRange = null;
      return;
    }
    const range = selection.getRangeAt(0);
    const start = nodeElement(range.startContainer);
    const end = nodeElement(range.endContainer);
    const md = start?.closest(MD);
    if (!md || !root.contains(md) || end?.closest(MD) !== md || start?.closest(SKIP) || end?.closest(SKIP)) return;
    if (lastRange && range.compareBoundaryPoints(Range.START_TO_START, lastRange) === 0 && range.compareBoundaryPoints(Range.END_TO_END, lastRange) === 0) return;
    const text = selection.toString().trim();
    if (!/[a-z]/i.test(text) || range.cloneContents().querySelector(SKIP)) return;
    lastRange = range.cloneRange();
    void open(text, { rect: () => range.getBoundingClientRect() });
  };

  root.addEventListener("pointerdown", (e) => {
    mouseDown = e.pointerType === "mouse" && e.button === 0 && e.target instanceof Element && !!e.target.closest(MD);
  }, { signal });
  document.addEventListener("pointerup", () => {
    if (!mouseDown) return;
    mouseDown = false;
    showSelection();
  }, { signal });
  document.addEventListener("pointercancel", () => { mouseDown = false; }, { signal });
  document.addEventListener("selectionchange", () => {
    window.clearTimeout(selectionTimer);
    // Touch selection handles don't dispatch pointerup to the page.
    if (!mouseDown) selectionTimer = window.setTimeout(showSelection, 250);
  }, { signal });
  root.addEventListener("click", (e) => {
    if (!(e.target instanceof Element) || !document.getSelection()?.isCollapsed) return;
    const word = e.target.closest<HTMLElement>(".ew-lookup-word");
    if (word?.textContent) void open(word.textContent, { word, rect: () => word.getBoundingClientRect() });
  }, { signal });
  window.addEventListener("resize", place, { signal });

  return () => {
    events.abort();
    window.clearTimeout(selectionTimer);
    if (tip.matches(":popover-open")) tip.hidePopover();
    tip.remove();
  };
}

function nodeElement(node: Node): Element | null {
  return node instanceof Element ? node : node.parentElement;
}

function dictionaryCard(ctx: Ctx, found: Found, studyKeys: Set<string>, place: () => void): HTMLElement {
  const foot = h("div", { cls: "ew-find-foot" });
  const card = foundCard(ctx, found, foot, { compact: true });
  let expanded = false;
  const details = button(ctx.i18n.t("wordCard"), () => {
    expanded = !expanded;
    card.showDetails(expanded);
    details.setAttribute("aria-expanded", String(expanded));
    place();
  }, { cls: "ew-btn-secondary ew-btn-sm" });
  details.setAttribute("aria-expanded", "false");

  const { entry, pack } = found;
  const key = normalizeWord(entry.word);
  const renderActions = () => {
    let state: string | undefined;
    if (isInStudy(ctx, found, studyKeys)) state = pack.own ? ctx.i18n.t("inTraining") : ctx.i18n.t("inWordTable");
    else if (studyKeys.has(key)) state = ctx.i18n.t("inWordTable");
    else if (ctx.data.known.includes(key)) state = ctx.i18n.t("known");
    if (state) {
      foot.replaceChildren(details, wordStateChip(state));
      place();
      return;
    }
    const apply = async (action: () => Promise<void>) => {
      study.disabled = known.disabled = true;
      try {
        await action();
        renderActions();
      } catch {
        study.disabled = known.disabled = false;
        ctx.notice(ctx.i18n.t("saveWordFailed"));
      }
    };
    const study = button(ctx.i18n.t("studyAction"), () => void apply(async () => {
      await addFoundToStudy(ctx, found);
      studyKeys.add(key);
    }), { cls: "ew-btn-primary ew-btn-sm" });
    const known = button(ctx.i18n.t("known"), () => void apply(() => ctx.markKnown(entry.word)), { cls: "ew-btn-ghost ew-btn-sm" });
    foot.replaceChildren(details, study, known);
  };
  renderActions();
  return card.el;
}
