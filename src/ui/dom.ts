import type { I18n, LabelKey } from "../i18n/index.ts";
import { setIcon } from "obsidian";
import { LEVEL_INFO, LEVELS } from "../levels.ts";
import { taggedGloss } from "../table.ts";
import type { Level, StudyRow } from "../types.ts";

type Child = Node | string | null | undefined | false;

interface Props {
  cls?: string;
  text?: string;
  attr?: Record<string, string>;
  style?: Record<string, string>;
  on?: { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void };
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, children: Child[] = []): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.cls) el.className = props.cls;
  if (props.text !== undefined) el.textContent = props.text;
  for (const [k, v] of Object.entries(props.attr ?? {})) el.setAttribute(k, v);
  for (const [k, v] of Object.entries(props.style ?? {})) el.style.setProperty(k, v);
  for (const [k, fn] of Object.entries(props.on ?? {})) el.addEventListener(k, fn as EventListener);
  for (const c of children) if (c) el.append(c);
  return el;
}

export function icon(name: string, cls = "ew-icon"): HTMLSpanElement {
  const el = h("span", { cls, attr: { "aria-hidden": "true" } });
  setIcon(el, name);
  return el;
}

export function button(
  label: string,
  onClick: () => void,
  opts: { cls?: string; icon?: string; iconAfter?: string; title?: string; disabled?: boolean } = {},
): HTMLButtonElement {
  const b = h("button", { cls: `ew-btn ${opts.cls ?? ""}`.trim(), attr: { type: "button" } }, [
    opts.icon ? icon(opts.icon) : null,
    label ? h("span", { text: label }) : null,
    opts.iconAfter ? icon(opts.iconAfter) : null,
  ]);
  if (opts.title) {
    b.setAttribute("aria-label", opts.title);
    b.title = opts.title;
  }
  if (opts.disabled) b.disabled = true;
  b.addEventListener("click", (e) => {
    e.preventDefault();
    onClick();
  });
  return b;
}

/**
 * A small window over the page with a short list to choose from (a bottom sheet on phones).
 * Closes on Esc, a click outside, or the close button; returns the function that closes it.
 */
export function openSheet(i18n: I18n, host: HTMLElement, opts: { title: string; subtitle?: string; body: Child[]; foot?: Child[]; onClose?: () => void }): () => void {
  const prevFocus = document.activeElement as HTMLElement | null;
  const panel = h("div", { cls: "ew-sheet", attr: { role: "dialog", "aria-modal": "true", "aria-label": opts.title } }, [
    h("div", { cls: "ew-sheet-head" }, [
      h("div", { cls: "ew-sheet-titles" }, [h("h3", { cls: "ew-sheet-title", text: opts.title }), opts.subtitle ? h("p", { cls: "ew-muted ew-small", text: opts.subtitle }) : null]),
      button("", () => close(), { cls: "ew-btn-icon", icon: "x", title: i18n.t("close") }),
    ]),
    h("div", { cls: "ew-sheet-body" }, opts.body),
    opts.foot?.length ? h("div", { cls: "ew-sheet-foot" }, opts.foot) : null,
  ]);
  const backdrop = h("div", { cls: "ew-sheet-backdrop" }, [panel]);
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };
  function close(): void {
    opts.onClose?.();
    backdrop.removeEventListener("keydown", onKey);
    backdrop.remove();
    prevFocus?.focus?.({ preventScroll: true });
  }
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.addEventListener("keydown", onKey);
  host.append(backdrop);
  panel.querySelector<HTMLElement>(".ew-sheet-body button")?.focus({ preventScroll: true });
  return close;
}

/** A row of a sheet list: emoji or chip, title, a short note, and a mark for the current choice. */
export function sheetOption(opts: { lead: string | HTMLElement | null; title: string; sub?: string; active?: boolean; onPick: () => void }): HTMLButtonElement {
  const b = h("button", { cls: `ew-sheet-option ${opts.active ? "is-active" : ""}`, attr: { type: "button" } }, [
    typeof opts.lead === "string" ? h("span", { cls: "ew-sheet-lead", text: opts.lead }) : opts.lead,
    h("span", { cls: "ew-sheet-option-text" }, [h("span", { cls: "ew-sheet-option-title", text: opts.title }), opts.sub ? h("span", { cls: "ew-sheet-option-sub", text: opts.sub }) : null]),
    opts.active ? icon("check") : icon("chevron-right", "ew-icon ew-sheet-chevron"),
  ]);
  b.addEventListener("click", opts.onPick);
  return b;
}

/**
 * The primary "next" button after an answer. On phones it spans the full width and, once
 * shown, scrolls itself above Obsidian's bottom toolbar so it is never covered.
 */
export function nextButton(label: string, onClick: () => void): HTMLButtonElement {
  const b = button(label, onClick, { cls: "ew-btn-primary ew-next", iconAfter: "arrow-right" });
  if (document.body.classList.contains("is-mobile")) {
    requestAnimationFrame(() => {
      if (b.isConnected) b.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }
  return b;
}

/**
 * A hint line like "1–4 — выбрать · Enter — дальше". Parts about the keyboard are dropped on
 * phones and tablets, where there is no keyboard; the rest (e.g. "Нажмите на слово") stays.
 */
export function keyHint(i18n: I18n, keys: LabelKey[], touch?: LabelKey): HTMLElement | null {
  const mobile = document.body.classList.contains("is-mobile");
  const parts = [...(touch ? [touch] : []), ...(mobile ? [] : keys)].map((key) => i18n.t(key));
  return parts.length ? h("div", { cls: "ew-hint", text: parts.join(" · ") }) : null;
}

/** Renders text with **bold** segments; any other markup is shown as plain text. */
export function inline(text: string, cls?: string, tag: "div" | "span" | "p" = "span"): HTMLElement {
  const el = h(tag, { cls });
  const clean = text.replace(/<[^>]+>/g, "");
  clean.split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
    if (!part) return;
    if (part.startsWith("**") && part.endsWith("**")) el.append(h("strong", { text: part.slice(2, -2) }));
    else el.append(part);
  });
  return el;
}

export function wordExplanation(row: StudyRow, cls: string, tag: "div" | "p"): HTMLElement[] {
  if (row.glossLanguage === "en") return [];
  return row.explanation.map((line) => {
    if (!row.glossLanguage || row.glossLanguage === "ru") return inline(line, cls, tag);
    const gloss = taggedGloss(line, row.glossLanguage);
    const element = inline(gloss ?? line, cls, tag);
    element.lang = gloss ? row.glossLanguage : "en";
    return element;
  });
}

export function progressBar(value: number, max: number, cls = ""): HTMLElement {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return h("div", { cls: `ew-bar ${cls}`.trim(), attr: { role: "progressbar", "aria-valuenow": String(pct), "aria-valuemin": "0", "aria-valuemax": "100" } }, [
    h("div", { cls: "ew-bar-fill", style: { width: `${pct}%` } }),
  ]);
}

export function speakButton(ctx: { i18n: I18n; speak(text: string): void; data: { settings: { tts: boolean } } }, text: string): HTMLButtonElement | null {
  if (!ctx.data.settings.tts) return null;
  return button("", () => ctx.speak(text), { cls: "ew-btn-icon ew-speak", icon: "volume-2", title: ctx.i18n.t("pronounce") });
}

export function levelChip(i18n: I18n, level?: string): HTMLElement | null {
  if (!level) return null;
  const label = level === "C1" ? "C1+" : level;
  return h("span", { cls: `ew-chip ew-lv ew-lv-${level.toLowerCase()}`, text: label, attr: { title: i18n.t("cefrLevel") } });
}

/** Level buttons A1…C1+; at least one stays on. */
export function levelPicker(i18n: I18n, chosen: Level[], label: string, onChange: (levels: Level[]) => void): HTMLElement {
  const on = new Set(chosen);
  return h("div", { cls: "ew-levels", attr: { role: "group", "aria-label": label } }, [
    h("span", { cls: "ew-levels-label", text: label }),
    h("div", { cls: "ew-levels-row" }, LEVELS.map((level) => {
      const active = on.has(level);
      const b = h("button", { cls: `ew-level ew-lv-${level.toLowerCase()} ${active ? "is-on" : ""}`, attr: { type: "button", "aria-pressed": String(active) } }, [
        h("span", { cls: "ew-level-code", text: LEVEL_INFO[level].label }),
        h("span", { cls: "ew-level-name", text: i18n.t(LEVEL_INFO[level].name) }),
      ]);
      b.addEventListener("click", () => {
        const next = new Set(on);
        if (active) next.delete(level);
        else next.add(level);
        if (next.size === 0) return;
        onChange(LEVELS.filter((l) => next.has(l)));
      });
      return b;
    })),
  ]);
}

const POS_LABEL: Partial<Record<string, LabelKey>> = {
  noun: "posNoun",
  verb: "posVerb",
  adj: "posAdjective",
  adv: "posAdverb",
  phrase: "posPhrase",
};

export function posLabel(i18n: I18n, pos?: string): string {
  const key = pos ? POS_LABEL[pos] : undefined;
  return key ? i18n.t(key) : "";
}

/** Base view: a focusable root that cleans up its listeners and timers on destroy. */
export abstract class View {
  root: HTMLElement;
  protected cleanups: (() => void)[] = [];
  private timers = new Set<number>();

  constructor(cls: string) {
    this.root = h("div", { cls: `ew-root ${cls}`, attr: { tabindex: "0" } });
    // Keep clicks inside the widget from moving the editor cursor in Live Preview.
    this.root.addEventListener("mousedown", (e) => e.stopPropagation());
    this.root.addEventListener("keydown", (e) => this.onKey(e));
  }

  mount(parent: HTMLElement): void {
    parent.append(this.root);
    this.render();
  }

  destroy(): void {
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers.clear();
  }

  protected later(fn: () => void, ms: number): number {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  protected cancel(id: number | null): void {
    if (id === null) return;
    window.clearTimeout(id);
    this.timers.delete(id);
  }

  protected focus(): void {
    // Only take focus if nothing else (like the editor) is being typed into.
    const active = document.activeElement;
    if (!active || active === document.body || this.root.contains(active)) this.root.focus({ preventScroll: true });
  }

  protected setContent(...children: Child[]): void {
    this.root.replaceChildren(...(children.filter(Boolean) as (Node | string)[]));
  }

  abstract render(): void;
  protected onKey(_e: KeyboardEvent): void {}
}

/**
 * Phones: when the on-screen keyboard opens, iOS and Obsidian re-lay out the page and the
 * plugin window can jump away from the field being typed into (to the end of the page).
 * For a short while after a text field gets focus, bring it back into view if it left.
 */
export function keepFieldInView(root: HTMLElement): void {
  if (!document.body.classList.contains("is-mobile")) return;
  root.addEventListener("focusin", (e) => {
    const field = e.target as HTMLInputElement;
    if (field.tagName !== "INPUT" || field.readOnly || !/^(text|search)$/.test(field.type)) return;
    const scroller = root.parentElement;
    const vv = window.visualViewport;
    let frame = 0;
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== field || !field.isConnected) return;
        const r = field.getBoundingClientRect();
        const top = root.querySelector(".ew-tabs")?.getBoundingClientRect().bottom ?? 0;
        const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
        if (r.top < top || r.bottom > bottom) field.scrollIntoView({ block: "center" });
      });
    };
    scroller?.addEventListener("scroll", check, { passive: true });
    vv?.addEventListener("resize", check);
    const timers = [100, 350, 700].map((ms) => window.setTimeout(check, ms));
    window.setTimeout(() => {
      scroller?.removeEventListener("scroll", check);
      vv?.removeEventListener("resize", check);
      timers.forEach((t) => window.clearTimeout(t));
    }, 1200);
  });
}
