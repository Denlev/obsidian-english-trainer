import type { I18n, LabelKey } from "../i18n/index.ts";
import { checkInput, checkOrder, exerciseText, finalPunct, fixTokens, GAP, isWrongToken, orderTokens, type Exercise } from "../grammar.ts";
import { button, h, icon } from "./dom.ts";
import { addHints } from "./hints.ts";
import { drawing } from "./picture.ts";

const LABEL: Record<Exercise["type"], LabelKey> = {
  choice: "chooseAnswer",
  input: "fillGap",
  order: "buildSentence",
  fix: "findMistake",
  picture: "chooseAnswer",
};

export function exerciseLabel(ex: Exercise): LabelKey {
  return ex.type === "picture" && ex.mode === "image" ? "choosePicture" : LABEL[ex.type];
}

type OptionsEx = Extract<Exercise, { type: "choice" | "picture" }>;
const hasOptions = (ex: Exercise): ex is OptionsEx => ex.type === "choice" || ex.type === "picture";

/**
 * One grammar exercise with its answer area and feedback. The owner puts `el` on the page,
 * passes keys to `handleKey` and moves on after `onResult`.
 */
export class ExerciseCard {
  readonly el: HTMLElement;
  result: boolean | null = null;
  private readonly i18n: I18n;
  private ex: Exercise;
  private onResult: (right: boolean) => void;
  private chosen: number | null = null;
  private typed = "";
  private tokens: string[] = [];
  private picked: number[] = [];
  private fixPick: number | null = null;
  private input: HTMLInputElement | null = null;
  private onRender: () => void;

  /** onRender runs after the card redraws itself (the owner keeps keyboard focus with it). */
  constructor(i18n: I18n, ex: Exercise, onResult: (right: boolean) => void, onRender: () => void = () => {}) {
    this.i18n = i18n;
    this.ex = ex;
    this.onResult = onResult;
    this.onRender = onRender;
    if (ex.type === "order") this.tokens = orderTokens(ex);
    this.el = h("div", { cls: "ew-ex" });
    this.render();
  }

  get done(): boolean {
    return this.result !== null;
  }

  focusInput(): void {
    if (this.input && !this.done) this.input.focus({ preventScroll: true });
  }

  /** Returns true when the key was used. */
  handleKey(e: KeyboardEvent): boolean {
    if (this.done || e.target instanceof HTMLInputElement) return false;
    const ex = this.ex;
    if (hasOptions(ex) && /^[1-9]$/.test(e.key) && Number(e.key) <= ex.options.length) {
      this.choose(Number(e.key) - 1);
      return true;
    }
    if (ex.type === "order") {
      if (e.key === "Backspace" && this.picked.length) {
        this.picked.pop();
        this.render();
        return true;
      }
      if (e.key === "Enter" && this.picked.length === this.tokens.length) {
        this.checkOrder();
        return true;
      }
    }
    return false;
  }

  private finish(right: boolean): void {
    if (this.done) return;
    this.result = right;
    this.render();
    this.onResult(right);
  }

  private choose(i: number): void {
    if (this.done || !hasOptions(this.ex)) return;
    this.chosen = i;
    this.finish(i === this.ex.answer);
  }

  private submitTyped(): void {
    if (this.done || this.ex.type !== "input") return;
    this.typed = this.input?.value ?? "";
    if (!this.typed.trim()) return;
    this.finish(checkInput(this.typed, this.ex.answers));
  }

  private checkOrder(): void {
    if (this.done || this.ex.type !== "order") return;
    this.finish(checkOrder(this.picked.map((i) => this.tokens[i]), this.ex.answer));
  }

  private pickFix(i: number, token: string): void {
    if (this.done || this.ex.type !== "fix") return;
    this.fixPick = i;
    this.finish(isWrongToken(token, this.ex));
  }

  private render(): void {
    this.input = null;
    const ex = this.ex;
    const parts: (HTMLElement | null)[] = [];
    // The translation helps with meaning; for choice and fix it would give the answer away, so it comes after.
    const ru = ex.ru && (ex.type === "input" || ex.type === "order") ? h("div", { cls: "ew-ex-ru", text: ex.ru }) : null;
    if (ex.type === "picture" && ex.mode === "word") {
      parts.push(h("div", { cls: "ew-ex-picture" }, [drawing(ex.draw, this.i18n.t("picture"))]));
    }
    if (ex.type === "picture" && ex.mode === "image") parts.push(this.pictureSentence(ex));
    else if (hasOptions(ex) || ex.type === "input") parts.push(this.gapSentence(), ru);
    if (ex.type === "order") parts.push(ru, this.orderArea());
    if (ex.type === "fix") parts.push(this.fixSentence());
    if (hasOptions(ex)) parts.push(this.options());
    if (ex.type === "input") parts.push(this.typeRow());
    if (this.done) parts.push(this.feedback());
    this.el.replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
    if (this.ex.type !== "input" || this.done) this.onRender();
  }

  private pictureSentence(ex: Extract<Exercise, { type: "picture" }>): HTMLElement {
    const [before, after] = ex.q.split(GAP);
    return h("div", { cls: "ew-ex-sentence", attr: { lang: "en" } }, [before, h("strong", { cls: "ew-ex-word", text: ex.word }), after]);
  }

  private gapSentence(): HTMLElement {
    const ex = this.ex as Extract<Exercise, { type: "choice" | "input" | "picture" }>;
    const [before, after] = ex.q.split(GAP);
    let gap: HTMLElement;
    if (!this.done) {
      gap = h("span", { cls: "ew-blank", text: ex.type === "input" && ex.hint ? ex.hint : "   " });
      if (ex.type === "input" && ex.hint) gap.classList.add("ew-blank-hint");
    } else {
      const right = hasOptions(ex) ? ex.options[ex.answer] : ex.answers[0];
      const given = hasOptions(ex) ? (this.chosen !== null ? ex.options[this.chosen] : "") : this.typed.trim();
      gap = this.result
        ? h("span", { cls: "ew-blank is-correct", text: given || right })
        : h("span", { cls: "ew-blank is-wrong" }, [given ? h("s", { text: given }) : null, h("span", { text: ` ${right}` })]);
    }
    return h("div", { cls: "ew-ex-sentence", attr: { lang: "en" } }, [before, gap, after]);
  }

  private options(): HTMLElement {
    const ex = this.ex as OptionsEx;
    const images = ex.type === "picture" && ex.mode === "image";
    return h(
      "div",
      { cls: `ew-options ${images ? "ew-pic-options" : ""}`.trim(), attr: { role: "group", "aria-label": this.i18n.t("answerOptions") } },
      ex.options.map((text, i) => {
        let state = "";
        if (this.done) state = i === ex.answer ? "is-correct" : i === this.chosen ? "is-wrong" : "is-dim";
        const b = h("button", { cls: `ew-option ${state}`, attr: { type: "button" } }, [
          h("span", { cls: "ew-option-key", text: String(i + 1) }),
          images ? drawing(text, this.i18n.t("picture")) : h("span", { cls: "ew-option-text", text, attr: { lang: "en" } }),
          state === "is-correct" ? icon("check", "ew-icon ew-option-mark") : null,
          state === "is-wrong" ? icon("x", "ew-icon ew-option-mark") : null,
        ]);
        if (this.done) b.setAttribute("aria-disabled", "true");
        b.addEventListener("click", () => this.choose(i));
        return b;
      }),
    );
  }

  private typeRow(): HTMLElement {
    const done = this.done;
    const input = h("input", {
      cls: `ew-input ${done ? (this.result ? "is-correct" : "is-wrong") : ""}`,
      attr: { type: "text", placeholder: this.i18n.t("missingWords"), autocomplete: "off", autocapitalize: "off", spellcheck: "false", lang: "en", "aria-label": this.i18n.t("answer") },
    });
    input.value = this.typed;
    if (done) input.readOnly = true;
    input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || done) return;
      e.preventDefault();
      e.stopPropagation();
      this.submitTyped();
    });
    this.input = input;
    return h("div", { cls: "ew-type-row" }, [input, done ? null : button(this.i18n.t("check"), () => this.submitTyped(), { cls: "ew-btn-primary" })]);
  }

  private orderArea(): HTMLElement {
    const ex = this.ex as Extract<Exercise, { type: "order" }>;
    const done = this.done;
    const built = h(
      "div",
      { cls: `ew-order-line ${done ? (this.result ? "is-correct" : "is-wrong") : ""}`, attr: { lang: "en", "aria-label": this.i18n.t("yourSentence") } },
      this.picked.length
        ? [
            ...this.picked.map((ti, pos) => {
              const b = h("button", { cls: "ew-token is-placed", text: this.tokens[ti], attr: { type: "button" } });
              if (done) b.disabled = true;
              b.addEventListener("click", () => {
                this.picked.splice(pos, 1);
                this.render();
              });
              return b;
            }),
            h("span", { cls: "ew-order-punct", text: finalPunct(ex.answer) }),
          ]
        : [h("span", { cls: "ew-muted ew-small", text: this.i18n.t("tapWordsInOrder") })],
    );
    const pool = h(
      "div",
      { cls: "ew-order-pool", attr: { lang: "en" } },
      this.tokens.map((t, i) => {
        const used = this.picked.includes(i);
        const b = h("button", { cls: `ew-token ${used ? "is-used" : ""}`, text: t, attr: { type: "button" } });
        if (used || done) b.disabled = true;
        b.addEventListener("click", () => {
          if (this.picked.includes(i) || this.done) return;
          this.picked.push(i);
          this.render();
        });
        return b;
      }),
    );
    const ready = this.picked.length === this.tokens.length;
    return h("div", { cls: "ew-order" }, [
      built,
      done ? null : pool,
      done
        ? null
        : h("div", { cls: "ew-order-actions" }, [
            button(this.i18n.t("reset"), () => {
              this.picked = [];
              this.render();
            }, { cls: "ew-btn-ghost", icon: "rotate-ccw", disabled: this.picked.length === 0 }),
            button(this.i18n.t("check"), () => this.checkOrder(), { cls: "ew-btn-primary", disabled: !ready }),
          ]),
    ]);
  }

  private fixSentence(): HTMLElement {
    const ex = this.ex as Extract<Exercise, { type: "fix" }>;
    const tokens = fixTokens(ex.q);
    return h(
      "div",
      { cls: "ew-ex-sentence ew-fix", attr: { lang: "en", role: "group", "aria-label": this.i18n.t("tapWrongWord") } },
      tokens.flatMap((t, i) => {
        let state = "";
        if (this.done) state = isWrongToken(t, ex) ? "is-correct" : i === this.fixPick ? "is-wrong" : "";
        const b = h("button", { cls: `ew-fix-word ${state}`, text: t, attr: { type: "button" } });
        if (this.done) b.disabled = true;
        b.addEventListener("click", () => this.pickFix(i, t));
        return [b, " "];
      }) as HTMLElement[],
    );
  }

  private feedback(): HTMLElement {
    const ex = this.ex;
    const right = this.result === true;
    const showSentence = ex.type === "fix" || ex.type === "order" || !right;
    const explain = h("div", { cls: "ew-ex-explain" }, [
      icon("lightbulb"), h("span", { text: ex.explain || this.i18n.t("grammarExplanationUnavailable") }),
    ]);
    if (ex.explain) addHints(explain, this.i18n.language);
    return h("section", { cls: `ew-card ew-reveal ew-ex-feedback is-${right ? "correct" : "wrong"}`, attr: { role: "status" } }, [
      h("div", { cls: "ew-reveal-head" }, [
        h("span", { cls: "ew-verdict" }, [icon(right ? "check-circle-2" : "x-circle"), h("span", { text: right ? this.i18n.t("correct") : this.i18n.t("incorrect") })]),
      ]),
      showSentence ? h("div", { cls: "ew-ex-answer", text: exerciseText(ex), attr: { lang: "en" } }) : null,
      ex.ru && (ex.type === "choice" || ex.type === "fix") ? h("div", { cls: "ew-muted", text: ex.ru }) : null,
      explain,
    ]);
  }
}
