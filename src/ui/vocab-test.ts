import type { I18n } from "../i18n/index.ts";
import type { Ctx } from "../controller.ts";
import type { WordEntry } from "../types.ts";
import { estimateVocab, sampleVocabQuestions, vocabTestCeiling, type VocabAnswer, type VocabBand, type VocabQuestion } from "../vocab-test.ts";
import { button, h, keyHint, progressBar, View } from "./dom.ts";

function estimateLabel(i18n: I18n, estimate: number, ceiling: number, approximate = true): string {
  // At the top of the test: it cannot tell more, so say "at least".
  if (ceiling > 0 && estimate >= ceiling) return `${i18n.number(Math.floor(ceiling / 500) * 500)}+`;
  return `${approximate ? "~" : ""}${i18n.number(estimate)}`;
}

function words(i18n: I18n, estimate: number): string {
  return " " + i18n.plural("wordUnit", estimate);
}

function levelHint(i18n: I18n, estimate: number): string {
  if (estimate < 1000) return i18n.t("bandBeginner");
  if (estimate < 2500) return i18n.t("bandElementary");
  if (estimate < 4000) return i18n.t("bandIntermediate");
  return i18n.t("bandUpperIntermediate");
}

export function vocabTestCard(ctx: Ctx, bands: VocabBand[], start: () => void): HTMLElement {
  const last = ctx.data.vocabTests.at(-1);
  return h("section", { cls: "ew-card ew-vocab-promo" }, [
    h("div", { cls: "ew-vocab-promo-copy" }, [
      h("h3", { cls: "ew-card-title", text: ctx.i18n.t("vocabTestTitle") }),
      h("p", { cls: "ew-muted ew-small", text: ctx.i18n.t("vocabTestDescription") }),
      last ? h("p", { cls: "ew-small", text: ctx.i18n.t("vocabLastResult", { estimate: estimateLabel(ctx.i18n, last.estimate, vocabTestCeiling(bands)), unit: words(ctx.i18n, last.estimate), date: ctx.i18n.date(new Date(last.at), { day: "numeric", month: "long" }) }) }) : null,
    ]),
    button(ctx.i18n.t("start"), start, { cls: "ew-btn-secondary", icon: "play", disabled: !bands.length }),
  ]);
}

export class VocabTestView extends View {
  private ctx: Ctx;
  private bands: VocabBand[];
  private exit: () => void;
  private questions: VocabQuestion[] = [];
  private answers: VocabAnswer[] = [];
  private pending = false;
  private result: ReturnType<typeof estimateVocab> | null = null;
  private unfamiliar: WordEntry[] = [];
  private added = 0;
  private addStatus: "idle" | "adding" | "done" | "failed" = "idle";

  constructor(ctx: Ctx, bands: VocabBand[], exit: () => void) {
    super("ew-vocab-test");
    this.ctx = ctx;
    this.bands = bands;
    this.exit = exit;
    this.start();
  }

  private start(): void {
    this.questions = sampleVocabQuestions(this.bands);
    this.answers = [];
    this.result = null;
    this.unfamiliar = [];
    this.added = 0;
    this.addStatus = "idle";
  }

  render(): void {
    const question = this.questions[this.answers.length];
    if (this.result) this.renderResult(this.result);
    else if (question) this.renderQuestion(question);
    else this.setContent(
      h("p", { cls: "ew-muted", text: this.ctx.i18n.t("vocabNotEnoughWords") }),
      button(this.ctx.i18n.t("backHome"), this.exit, { cls: "ew-btn-secondary" }),
    );
    this.focus();
  }

  private renderQuestion(question: VocabQuestion): void {
    const answered = this.answers.length;
    const total = this.questions.length;
    const progress = progressBar(answered, total, "ew-bar-thin");
    progress.setAttribute("aria-label", this.ctx.i18n.t("vocabTestProgress"));
    const skip = button(this.ctx.i18n.t("idk"), () => this.choose(null), { cls: "ew-btn-secondary" });
    skip.setAttribute("aria-keyshortcuts", "0 5");
    this.setContent(
      h("header", { cls: "ew-quiz-top ew-vocab-top" }, [
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: this.ctx.i18n.t("vocabTestTitle") }),
          h("span", { cls: "ew-muted ew-small", text: `${answered + 1} / ${total}` }),
        ]),
        button(this.ctx.i18n.t("stopTest"), this.exit, { cls: "ew-btn-ghost", icon: "x" }),
      ]),
      progress,
      h("section", { cls: "ew-card ew-word-card" }, [h("h2", { cls: "ew-word", text: question.entry.word, attr: { lang: "en" } })]),
      h("div", { cls: "ew-options" }, question.options.map((text, i) => h("button", {
        cls: "ew-option",
        attr: { type: "button", "aria-keyshortcuts": String(i + 1), lang: question.entry.glossLanguage ?? "ru" },
        on: { click: () => this.choose(i) },
      }, [
        h("span", { cls: "ew-option-key", text: String(i + 1), attr: { "aria-hidden": "true" } }),
        h("span", { cls: "ew-option-text", text }),
      ]))),
      h("div", { cls: "ew-actions ew-actions-center" }, [skip]),
      keyHint(this.ctx.i18n, ["keyVocabChoose"]),
    );
  }

  private choose(index: number | null): void {
    const question = this.questions[this.answers.length];
    if (this.pending || !question) return;
    const outcome = index === null ? "unknown" : index === question.correctIndex ? "right" : "wrong";
    this.answers.push({ band: question.band, outcome });
    if (outcome !== "right") this.unfamiliar.push(question.entry);

    this.pending = true;
    const buttons = this.root.querySelectorAll<HTMLButtonElement>("button[aria-keyshortcuts]");
    for (const b of buttons) b.setAttribute("aria-disabled", "true");
    if (index !== null) buttons[index].classList.add(outcome === "right" ? "is-correct" : "is-wrong");

    if (this.answers.length === this.questions.length) {
      this.result = estimateVocab(this.bands, this.answers);
      this.ctx.data.vocabTests = [...this.ctx.data.vocabTests, { at: new Date().toISOString(), estimate: this.result.estimate }].slice(-20);
      this.ctx.persist();
    }
    this.later(() => {
      this.pending = false;
      this.render();
      if (this.result) this.root.closest(".ew-view")?.scrollTo({ top: 0 });
    }, 180);
  }

  protected onKey(e: KeyboardEvent): void {
    if (this.result || !this.questions.length || e.metaKey || e.ctrlKey || e.altKey || !/^[0-5]$/.test(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) this.choose(e.key === "0" || e.key === "5" ? null : Number(e.key) - 1);
  }

  private renderResult(result: ReturnType<typeof estimateVocab>): void {
    const count = this.unfamiliar.length;
    const ceiling = vocabTestCeiling(this.bands);
    const adding = this.addStatus === "adding";
    const history = this.ctx.data.vocabTests.slice(-5).map(({ at, estimate }) =>
      `${this.ctx.i18n.date(new Date(at), { day: "numeric", month: "short" }).replace(/\.$/, "")} — ${estimateLabel(this.ctx.i18n, estimate, ceiling, false)}`,
    ).join(" · ");
    const added = this.added ? this.ctx.i18n.t("vocabAdded", { count: this.added, unit: words(this.ctx.i18n, this.added) }) : "";
    const status = this.addStatus === "done" ? added || this.ctx.i18n.t("vocabAlreadyAdded")
      : this.addStatus === "failed" ? this.ctx.i18n.t("vocabAddFailed", { added: added }).trim() : "";
    this.setContent(
      h("section", { cls: "ew-card" }, [
        h("h2", { cls: "ew-title", text: `${estimateLabel(this.ctx.i18n, result.estimate, ceiling)}${words(this.ctx.i18n, result.estimate)}` }),
        h("p", { cls: "ew-muted", text: this.ctx.i18n.t("vocabLevel", { level: levelHint(this.ctx.i18n, result.estimate) }) }),
        result.estimate >= ceiling ? h("p", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("vocabCeiling") }) : null,
        h("p", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("vocabUnknown", { unknown: result.unknown, total: this.questions.length }) }),
        h("p", { cls: "ew-muted ew-small", text: history, attr: { "aria-label": this.ctx.i18n.t("vocabHistory", { history: history }) } }),
      ]),
      h("section", { cls: "ew-card" }, [
        h("h3", { cls: "ew-card-title", text: this.ctx.i18n.t("vocabByFrequency") }),
        h("div", { cls: "ew-vocab-bands" }, result.bands.map(({ label, share }) => {
          const bar = progressBar(share, 1, "ew-bar-thin");
          bar.setAttribute("aria-label", this.ctx.i18n.t("vocabKnownShare", { band: label }));
          return h("div", { cls: "ew-vocab-band ew-small" }, [
            h("span", { text: label }), bar, h("span", { cls: "ew-muted", text: `${Math.round(share * 100)}%` }),
          ]);
        })),
      ]),
      h("div", { cls: "ew-actions ew-vocab-actions" }, [
        this.addStatus !== "done" ? button(adding ? this.ctx.i18n.t("addingWords") : this.ctx.i18n.t("vocabAddUnknown", { count: count }), () => void this.addUnfamiliar(), {
          cls: "ew-btn-primary", icon: "bookmark-plus", disabled: !count || adding,
        }) : null,
        button(this.ctx.i18n.t("tryAgain"), () => {
          this.start();
          this.render();
          this.root.closest(".ew-view")?.scrollTo({ top: 0 });
        }, { cls: "ew-btn-secondary", icon: "rotate-ccw", disabled: adding }),
        button(this.ctx.i18n.t("backHome"), this.exit, { cls: "ew-btn-ghost", disabled: adding }),
      ]),
      status ? h("p", { cls: "ew-muted ew-small", text: status, attr: { role: "status" } }) : null,
    );
  }

  private async addUnfamiliar(): Promise<void> {
    if (this.addStatus === "adding" || !this.unfamiliar.length) return;
    this.addStatus = "adding";
    this.render();
    try {
      while (this.root.isConnected && this.unfamiliar.length) {
        const status = await this.ctx.addToStudy(this.unfamiliar[0]);
        this.unfamiliar.shift();
        if (status === "added") this.added++;
      }
      this.addStatus = "done";
    } catch {
      this.addStatus = "failed";
    } finally {
      if (this.root.isConnected) this.render();
    }
  }
}
