import type { Ctx } from "../controller.ts";
import { today } from "../data.ts";
import { buildChoice, checkTyped, findWordForm, rowKey, shuffle, type TypedResult } from "../quiz.ts";
import { dueLabel, isDue, type StoredCard } from "../srs.ts";
import { levelOf } from "../levels.ts";
import { normalizeWord } from "../table.ts";
import type { Grade, StudyRow, WordEntry } from "../types.ts";
import { button, h, icon, inline, levelChip, plural, posLabel, progressBar, speakButton, View } from "./dom.ts";

type Mode = "en-ru" | "ru-en" | "cloze" | "type";

interface Item {
  row: StudyRow;
  mode: Mode;
  prompt: string;
  /** Cloze: sentence parts around the blank and the Russian hint. */
  cloze?: { before: string; after: string; form: string; hint: string };
  options: string[];
  correctIndex: number;
  chosen: number | null;
  typed: string;
  result: TypedResult | null;
  isNew: boolean;
  /** Repeated after a mistake: shown again but not scheduled again. */
  retry: boolean;
  nextLabel: string | null;
}

interface Session {
  queue: Item[];
  pos: number;
  practice: boolean;
  correct: number;
  wrong: number;
  scheduled: Set<string>;
  startedAt: number;
}

const MODE_LABEL: Record<Mode, string> = {
  "en-ru": "Выберите перевод",
  "ru-en": "Выберите английское слово",
  cloze: "Вставьте слово в предложение",
  type: "Напишите слово по-английски",
};

const PRACTICE_SIZE = 10;

export class TrainView extends View {
  private ctx: Ctx;
  private rows: StudyRow[] = [];
  private session: Session | null = null;
  private dict = new Map<string, WordEntry>();
  private input: HTMLInputElement | null = null;

  constructor(ctx: Ctx) {
    super("ew-train");
    this.ctx = ctx;
    for (const pack of ctx.packs) for (const w of pack.words) this.dict.set(normalizeWord(w.word), w);
  }

  render(): void {
    if (this.session) this.renderItem();
    else void this.renderStart();
  }

  private card(row: StudyRow): StoredCard | undefined {
    return this.ctx.data.cards[rowKey(row)];
  }

  private plan(): { due: StudyRow[]; fresh: StudyRow[]; newLeft: number } {
    const now = new Date();
    const due = this.rows
      .filter((r) => isDue(this.card(r), now) && (this.card(r)?.reps ?? 0) > 0)
      .sort((a, b) => new Date(this.card(a)!.dueAt).getTime() - new Date(this.card(b)!.dueAt).getTime());
    const newLeft = Math.max(0, this.ctx.data.settings.dailyNewLimit - today(this.ctx.data).newWords);
    const fresh = this.rows.filter((r) => (this.card(r)?.reps ?? 0) === 0).slice(0, newLeft);
    return { due, fresh, newLeft };
  }

  // ---------- start ----------

  private async renderStart(): Promise<void> {
    // Rows without a translation (notes, unfinished lines) can't be asked.
    this.rows = (await this.ctx.readTrainRows()).filter((r) => r.translations.length > 0);
    const { due, fresh } = this.plan();
    const header = h("header", { cls: "ew-header" }, [
      h("div", {}, [
        h("h2", { cls: "ew-title", text: "Тренировка" }),
        h("p", { cls: "ew-subtitle", text: "Слова повторяются по расписанию FSRS: трудные — чаще, лёгкие — реже." }),
      ]),
    ]);

    if (this.rows.length === 0) {
      this.setContent(
        header,
        h("section", { cls: "ew-card ew-empty" }, [
          h("div", { cls: "ew-done-emoji", text: "📭" }),
          h("p", { text: "В Study Words пока нет слов." }),
          button("Найти новые слова", () => this.ctx.open("learn"), { cls: "ew-btn-primary", icon: "sparkles" }),
        ]),
      );
      return;
    }

    const total = due.length + fresh.length;
    const stats = h("div", { cls: "ew-tiles" }, [
      this.tile(String(due.length), "к повторению", "rotate-ccw"),
      this.tile(String(fresh.length), "новых сегодня", "sparkles"),
      this.tile(String(this.rows.length), "всего в списке", "list"),
    ]);

    if (total === 0) {
      const next = this.rows
        .map((r) => this.card(r))
        .filter((c): c is StoredCard => !!c)
        .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
      this.setContent(
        header,
        stats,
        h("section", { cls: "ew-card ew-empty" }, [
          h("div", { cls: "ew-done-emoji", text: "✅" }),
          h("p", { cls: "ew-strong", text: "На сегодня всё повторено" }),
          next ? h("p", { cls: "ew-muted", text: `Следующее повторение ${dueLabel(next)}.` }) : null,
          h("div", { cls: "ew-actions ew-actions-center" }, [
            button("Дополнительная практика", () => this.start(true), { cls: "ew-btn-secondary", icon: "dumbbell" }),
            button("Новые слова", () => this.ctx.open("learn"), { cls: "ew-btn-ghost", icon: "sparkles" }),
          ]),
          h("p", { cls: "ew-hint", text: "Дополнительная практика не меняет расписание повторений." }),
        ]),
      );
      return;
    }

    this.setContent(
      header,
      stats,
      h("section", { cls: "ew-card ew-start" }, [
        h("p", { cls: "ew-strong", text: `Сегодня: ${total} ${plural(total, "карточка", "карточки", "карточек")}` }),
        h("p", { cls: "ew-muted", text: `Примерно ${Math.max(1, Math.round(total * 0.2))} мин.` }),
        button("Начать тренировку", () => this.start(false), { cls: "ew-btn-primary ew-btn-lg", icon: "play" }),
      ]),
    );
    this.focus();
  }

  private tile(value: string, label: string, iconName: string): HTMLElement {
    return h("div", { cls: "ew-tile" }, [icon(iconName), h("div", { cls: "ew-tile-value", text: value }), h("div", { cls: "ew-tile-label", text: label })]);
  }

  private start(practice: boolean): void {
    let rows: StudyRow[];
    if (practice) {
      rows = shuffle(this.rows).slice(0, PRACTICE_SIZE);
    } else {
      const { due, fresh } = this.plan();
      rows = [...due, ...shuffle(fresh)];
    }
    const queue = rows.map((r) => this.makeItem(r, practice));
    this.session = { queue, pos: 0, practice, correct: 0, wrong: 0, scheduled: new Set(), startedAt: Date.now() };
    this.renderItem();
  }

  // ---------- items ----------

  private pickMode(row: StudyRow, practice: boolean): Mode {
    const card = this.card(row);
    const hasCloze = row.examples.some((e) => findWordForm(e.en, row.word));
    const r = Math.random();
    if (practice) {
      const modes: Mode[] = ["en-ru", "ru-en", "type", ...(hasCloze ? (["cloze"] as Mode[]) : [])];
      return modes[Math.floor(r * modes.length)];
    }
    if (!card || card.reps === 0) return "en-ru";
    if (card.stability < 3) return r < 0.5 ? "en-ru" : "ru-en";
    if (card.stability < 21) return hasCloze && r < 0.5 ? "cloze" : "ru-en";
    return r < 0.6 ? "type" : hasCloze ? "cloze" : "ru-en";
  }

  private makeItem(row: StudyRow, practice: boolean, forced?: Mode): Item {
    const mode = forced ?? this.pickMode(row, practice);
    const key = rowKey(row);
    const others = this.rows.filter((r) => rowKey(r) !== key);
    const dictOthers = [...this.dict.values()].filter((w) => normalizeWord(w.word) !== key);
    const base: Item = {
      row,
      mode,
      prompt: row.word,
      options: [],
      correctIndex: -1,
      chosen: null,
      typed: "",
      result: null,
      isNew: (this.card(row)?.reps ?? 0) === 0,
      retry: false,
      nextLabel: null,
    };
    const ruPrompt = row.translations.slice(0, 3).join(", ") || row.explanation[0] || row.word;

    if (mode === "en-ru") {
      const correct = row.translations[Math.floor(Math.random() * row.translations.length)] ?? row.word;
      const choice = buildChoice(
        correct,
        others.flatMap((r) => r.translations),
        dictOthers.flatMap((w) => w.translations),
        row.translations,
      );
      return { ...base, ...choice };
    }
    if (mode === "ru-en" || mode === "cloze") {
      const choice = buildChoice(row.word, others.map((r) => r.word), dictOthers.map((w) => w.word));
      if (mode === "cloze") {
        const ex = row.examples.find((e) => findWordForm(e.en, row.word));
        const m = ex ? findWordForm(ex.en, row.word) : null;
        if (ex && m) {
          return { ...base, ...choice, prompt: "", cloze: { before: ex.en.slice(0, m.start), after: ex.en.slice(m.end), form: ex.en.slice(m.start, m.end), hint: ex.ru } };
        }
        return { ...base, ...choice, mode: "ru-en", prompt: ruPrompt };
      }
      return { ...base, ...choice, prompt: ruPrompt };
    }
    return { ...base, prompt: ruPrompt };
  }

  private get item(): Item | null {
    const s = this.session;
    return s ? s.queue[s.pos] ?? null : null;
  }

  private async finish(it: Item, result: TypedResult): Promise<void> {
    const s = this.session;
    if (!s || it.result) return;
    it.result = result;
    if (result === "wrong") s.wrong++;
    else s.correct++;
    const key = rowKey(it.row);
    if (!s.practice && !it.retry && !s.scheduled.has(key)) {
      s.scheduled.add(key);
      const grade: Grade = result === "correct" ? "good" : result === "typo" ? "hard" : "again";
      const card = await this.ctx.review(it.row.word, grade);
      it.nextLabel = dueLabel(card);
    }
    if (result === "wrong") {
      // Show the word once more at the end of the session, as a recognition question.
      const again = this.makeItem(it.row, s.practice, "en-ru");
      again.retry = true;
      s.queue.push(again);
    }
    this.renderItem();
  }

  private choose(i: number): void {
    const it = this.item;
    if (!it || it.result || it.mode === "type") return;
    it.chosen = i;
    void this.finish(it, i === it.correctIndex ? "correct" : "wrong");
  }

  private submitTyped(): void {
    const it = this.item;
    if (!it || it.result || it.mode !== "type") return;
    it.typed = this.input?.value ?? "";
    if (!it.typed.trim()) return;
    void this.finish(it, checkTyped(it.typed, it.row.word));
  }

  private next(): void {
    const s = this.session;
    if (!s) return;
    s.pos++;
    if (s.pos >= s.queue.length) this.renderSummary();
    else this.renderItem();
  }

  private renderItem(): void {
    const s = this.session;
    const it = this.item;
    if (!s || !it) return;
    const done = it.result !== null;
    const entry = this.dict.get(rowKey(it.row));
    this.input = null;

    // Prompt
    let prompt: HTMLElement;
    if (it.mode === "en-ru") {
      prompt = h("div", { cls: "ew-word", text: it.row.word, attr: { lang: "en" } });
    } else if (it.mode === "cloze" && it.cloze) {
      prompt = h("div", { cls: "ew-cloze" }, [
        h("div", { cls: "ew-cloze-text", attr: { lang: "en" } }, [
          it.cloze.before,
          h("span", { cls: `ew-blank ${done ? (it.result === "wrong" ? "is-wrong" : "is-correct") : ""}`, text: done ? it.cloze.form : "   " }),
          it.cloze.after,
        ]),
        it.cloze.hint ? h("div", { cls: "ew-muted ew-small", text: it.cloze.hint }) : null,
      ]);
    } else {
      prompt = h("div", { cls: "ew-word ew-word-ru", text: it.prompt });
    }

    // Answer area
    let answer: HTMLElement;
    if (it.mode === "type") {
      const input = h("input", {
        cls: `ew-input ${done ? (it.result === "wrong" ? "is-wrong" : "is-correct") : ""}`,
        attr: { type: "text", placeholder: "Введите слово…", autocomplete: "off", autocapitalize: "off", spellcheck: "false", lang: "en", "aria-label": "Слово по-английски" },
      });
      input.value = it.typed;
      if (done) input.readOnly = true;
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          if (done) this.next();
          else this.submitTyped();
        }
      });
      this.input = input;
      answer = h("div", { cls: "ew-type-row" }, [
        input,
        done ? null : button("Проверить", () => this.submitTyped(), { cls: "ew-btn-primary" }),
      ]);
    } else {
      answer = h(
        "div",
        { cls: "ew-options", attr: { role: "group", "aria-label": "Варианты ответа" } },
        it.options.map((text, i) => {
          let state = "";
          if (done) state = i === it.correctIndex ? "is-correct" : i === it.chosen ? "is-wrong" : "is-dim";
          const b = h("button", { cls: `ew-option ${state}`, attr: { type: "button" } }, [
            h("span", { cls: "ew-option-key", text: String(i + 1) }),
            h("span", { cls: "ew-option-text", text, attr: it.mode === "en-ru" ? {} : { lang: "en" } }),
            state === "is-correct" ? icon("check", "ew-icon ew-option-mark") : null,
            state === "is-wrong" ? icon("x", "ew-icon ew-option-mark") : null,
          ]);
          if (done) b.setAttribute("aria-disabled", "true");
          b.addEventListener("click", () => this.choose(i));
          return b;
        }),
      );
    }

    // Reveal: the English word with its definition from the table.
    let reveal: HTMLElement | null = null;
    if (done) {
      const ex = it.row.examples[0];
      const verdict = it.result === "correct" ? "Верно!" : it.result === "typo" ? "Почти — опечатка" : "Неверно";
      reveal = h("section", { cls: `ew-card ew-reveal is-${it.result}`, attr: { role: "status" } }, [
        h("div", { cls: "ew-reveal-head" }, [
          h("span", { cls: "ew-verdict" }, [icon(it.result === "wrong" ? "x-circle" : "check-circle-2"), h("span", { text: verdict })]),
          it.nextLabel ? h("span", { cls: "ew-chip", attr: { title: "Следующее повторение" } }, [icon("calendar-clock"), h("span", { text: it.nextLabel })]) : null,
        ]),
        h("div", { cls: "ew-reveal-word" }, [
          h("span", { cls: "ew-word-sm", text: it.row.word, attr: { lang: "en" } }),
          entry?.ipa ? h("span", { cls: "ew-ipa", text: `/${entry.ipa}/` }) : null,
          speakButton(this.ctx, it.row.word),
        ]),
        h("div", { cls: "ew-reveal-tr", text: it.row.translations.join(" · ") }),
        it.row.explanation.length ? h("div", { cls: "ew-def" }, it.row.explanation.map((l) => inline(l, "ew-def-line", "div"))) : null,
        ex ? h("div", { cls: "ew-example" }, [inline(ex.en, "", "div"), ex.ru ? h("div", { cls: "ew-muted", text: ex.ru }) : null]) : null,
      ]);
    }

    const position = Math.min(s.pos + 1, s.queue.length);
    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.stop(), { cls: "ew-btn-icon", icon: "arrow-left", title: "Закончить тренировку" }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: s.practice ? "Дополнительная практика" : "Тренировка" }),
          h("span", { cls: "ew-muted ew-small", text: `${position} / ${s.queue.length}` }),
        ]),
        h("span", { cls: "ew-btn-spacer" }),
      ]),
      progressBar(s.pos + (done ? 1 : 0), s.queue.length, "ew-bar-thin"),
      h("section", { cls: "ew-card ew-word-card" }, [
        h("div", { cls: "ew-card-top" }, [
          h("span", { cls: "ew-chip", text: MODE_LABEL[it.mode] }),
          levelChip(entry?.level ?? levelOf(it.row.word)),
          it.isNew && !it.retry ? h("span", { cls: "ew-chip ew-chip-accent", text: "новое" }) : null,
          it.retry ? h("span", { cls: "ew-chip", text: "повтор" }) : null,
          posLabel(entry?.pos) && it.mode === "en-ru" ? h("span", { cls: "ew-chip", text: posLabel(entry?.pos) }) : null,
        ]),
        prompt,
        it.mode === "en-ru" && !done ? h("div", { cls: "ew-ipa-row" }, [entry?.ipa ? h("span", { cls: "ew-ipa", text: `/${entry.ipa}/` }) : null, speakButton(this.ctx, it.row.word)]) : null,
      ]),
      answer,
      reveal,
      done
        ? h("footer", { cls: "ew-actions" }, [h("span", { cls: "ew-spacer" }), button("Дальше", () => this.next(), { cls: "ew-btn-primary", iconAfter: "arrow-right" })])
        : null,
      h("div", { cls: "ew-hint", text: it.mode === "type" ? "Enter — проверить" : "1–4 — выбрать · Enter — дальше" }),
    );
    if (this.input && !done) this.input.focus({ preventScroll: true });
    else this.focus();
  }

  private stop(): void {
    const s = this.session;
    if (s && s.pos > 0) this.renderSummary();
    else {
      this.session = null;
      void this.renderStart();
    }
  }

  private renderSummary(): void {
    const s = this.session;
    if (!s) return;
    const answered = s.correct + s.wrong;
    const pct = answered ? Math.round((s.correct / answered) * 100) : 0;
    const minutes = Math.max(1, Math.round((Date.now() - s.startedAt) / 60000));
    this.session = null;
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: pct >= 80 ? "🏆" : pct >= 50 ? "💪" : "📚" }),
        h("h2", { cls: "ew-title", text: "Тренировка завершена" }),
        h("div", { cls: "ew-tiles" }, [
          this.tile(`${pct}%`, "точность", "target"),
          this.tile(String(s.scheduled.size || answered), s.practice ? "ответов" : plural(s.scheduled.size, "слово", "слова", "слов"), "layers"),
          this.tile(`${minutes}`, "мин", "timer"),
        ]),
        s.practice ? h("p", { cls: "ew-hint", text: "Это была практика без изменения расписания." }) : null,
        h("div", { cls: "ew-actions ew-actions-center" }, [
          button("На главную", () => this.ctx.open("home"), { cls: "ew-btn-secondary", icon: "home" }),
          button("Ещё раз", () => void this.renderStart(), { cls: "ew-btn-ghost", icon: "rotate-ccw" }),
        ]),
      ]),
    );
  }

  protected onKey(e: KeyboardEvent): void {
    const it = this.item;
    if (!this.session || !it || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement) return;
    if (/^[1-4]$/.test(e.key) && !it.result && it.mode !== "type") {
      e.preventDefault();
      this.choose(Number(e.key) - 1);
    } else if ((e.key === "Enter" || e.key === " " || e.key === "ArrowRight") && it.result) {
      e.preventDefault();
      this.next();
    }
  }
}
