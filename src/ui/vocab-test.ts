import type { Ctx } from "../controller.ts";
import type { WordEntry } from "../types.ts";
import { estimateVocab, sampleVocabQuestions, vocabTestCeiling, type VocabAnswer, type VocabBand, type VocabQuestion } from "../vocab-test.ts";
import { button, h, keyHint, plural, progressBar, View } from "./dom.ts";

const number = new Intl.NumberFormat("ru-RU");
const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });

function estimateLabel(estimate: number, ceiling: number, approximate = true): string {
  // At the top of the test: it cannot tell more, so say "at least".
  if (ceiling > 0 && estimate >= ceiling) return `${number.format(Math.floor(ceiling / 500) * 500)}+`;
  return `${approximate ? "~" : ""}${number.format(estimate)}`;
}

function words(estimate: number): string {
  return ` ${plural(estimate, "слово", "слова", "слов")}`;
}

function levelHint(estimate: number): string {
  if (estimate < 1000) return "начальный";
  if (estimate < 2500) return "элементарный";
  if (estimate < 4000) return "средний";
  return "выше среднего";
}

export function vocabTestCard(ctx: Ctx, bands: VocabBand[], start: () => void): HTMLElement {
  const last = ctx.data.vocabTests.at(-1);
  return h("section", { cls: "ew-card ew-vocab-promo" }, [
    h("div", { cls: "ew-vocab-promo-copy" }, [
      h("h3", { cls: "ew-card-title", text: "Проверь словарный запас" }),
      h("p", { cls: "ew-muted ew-small", text: "Примерно сколько английских слов вы знаете — 3 минуты" }),
      last ? h("p", { cls: "ew-small", text: `В прошлый раз: ${estimateLabel(last.estimate, vocabTestCeiling(bands))}${words(last.estimate)}, ${date.format(new Date(last.at))}` }) : null,
    ]),
    button("Начать", start, { cls: "ew-btn-secondary", icon: "play", disabled: !bands.length }),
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
      h("p", { cls: "ew-muted", text: "Для теста не хватает слов в словарях." }),
      button("На главную", this.exit, { cls: "ew-btn-secondary" }),
    );
    this.focus();
  }

  private renderQuestion(question: VocabQuestion): void {
    const answered = this.answers.length;
    const total = this.questions.length;
    const progress = progressBar(answered, total, "ew-bar-thin");
    progress.setAttribute("aria-label", "Прогресс теста");
    const skip = button("Не знаю", () => this.choose(null), { cls: "ew-btn-secondary" });
    skip.setAttribute("aria-keyshortcuts", "0 5");
    this.setContent(
      h("header", { cls: "ew-quiz-top ew-vocab-top" }, [
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: "Проверь словарный запас" }),
          h("span", { cls: "ew-muted ew-small", text: `${answered + 1} / ${total}` }),
        ]),
        button("Прервать", this.exit, { cls: "ew-btn-ghost", icon: "x" }),
      ]),
      progress,
      h("section", { cls: "ew-card ew-word-card" }, [h("h2", { cls: "ew-word", text: question.entry.word, attr: { lang: "en" } })]),
      h("div", { cls: "ew-options" }, question.options.map((text, i) => h("button", {
        cls: "ew-option",
        attr: { type: "button", "aria-keyshortcuts": String(i + 1) },
        on: { click: () => this.choose(i) },
      }, [
        h("span", { cls: "ew-option-key", text: String(i + 1), attr: { "aria-hidden": "true" } }),
        h("span", { cls: "ew-option-text", text }),
      ]))),
      h("div", { cls: "ew-actions ew-actions-center" }, [skip]),
      keyHint("1–4 — выбрать, 0 или 5 — «Не знаю»"),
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

    this.later(() => {
      this.pending = false;
      if (this.answers.length === this.questions.length) {
        this.result = estimateVocab(this.bands, this.answers);
        this.ctx.data.vocabTests = [...this.ctx.data.vocabTests, { at: new Date().toISOString(), estimate: this.result.estimate }].slice(-20);
        this.ctx.persist();
      }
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
      `${shortDate.format(new Date(at)).replace(/\.$/, "")} — ${estimateLabel(estimate, ceiling, false)}`,
    ).join(" · ");
    const added = this.added ? `Добавлено для изучения — ${this.added}${words(this.added)}.` : "";
    const status = this.addStatus === "done" ? added || "Эти слова уже есть в таблице."
      : this.addStatus === "failed" ? `${added} Не удалось добавить все слова. Можно повторить попытку.`.trim() : "";
    this.setContent(
      h("section", { cls: "ew-card" }, [
        h("h2", { cls: "ew-title", text: `${estimateLabel(result.estimate, ceiling)}${words(result.estimate)}` }),
        h("p", { cls: "ew-muted", text: `Примерный уровень — ${levelHint(result.estimate)}` }),
        result.estimate >= ceiling ? h("p", { cls: "ew-muted ew-small", text: "Достигнут предел теста." }) : null,
        h("p", { cls: "ew-muted ew-small", text: `«Не знаю» — ${result.unknown} из ${this.questions.length}` }),
        h("p", { cls: "ew-muted ew-small", text: history, attr: { "aria-label": `Последние результаты. ${history}` } }),
      ]),
      h("section", { cls: "ew-card" }, [
        h("h3", { cls: "ew-card-title", text: "Знакомые слова по частотности" }),
        h("div", { cls: "ew-vocab-bands" }, result.bands.map(({ label, share }) => {
          const bar = progressBar(share, 1, "ew-bar-thin");
          bar.setAttribute("aria-label", `Доля знакомых слов, ${label}`);
          return h("div", { cls: "ew-vocab-band ew-small" }, [
            h("span", { text: label }), bar, h("span", { cls: "ew-muted", text: `${Math.round(share * 100)}%` }),
          ]);
        })),
      ]),
      h("div", { cls: "ew-actions ew-vocab-actions" }, [
        this.addStatus !== "done" ? button(adding ? "Добавляем слова…" : `Добавить незнакомые слова в изучение (${count})`, () => void this.addUnfamiliar(), {
          cls: "ew-btn-primary", icon: "bookmark-plus", disabled: !count || adding,
        }) : null,
        button("Пройти ещё раз", () => {
          this.start();
          this.render();
          this.root.closest(".ew-view")?.scrollTo({ top: 0 });
        }, { cls: "ew-btn-secondary", icon: "rotate-ccw", disabled: adding }),
        button("На главную", this.exit, { cls: "ew-btn-ghost", disabled: adding }),
      ]),
      status ? h("p", { cls: "ew-muted ew-small", text: status, attr: { role: "status" } }) : null,
    );
  }

  private async addUnfamiliar(): Promise<void> {
    if (this.addStatus === "adding" || !this.unfamiliar.length) return;
    this.addStatus = "adding";
    this.render();
    try {
      while (this.unfamiliar.length) {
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
