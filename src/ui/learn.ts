import type { Ctx } from "../controller.ts";
import { buildChoice, entryPools, shuffle, translationLabel } from "../quiz.ts";
import { normalizeWord } from "../table.ts";
import { byLevels, LEVEL_INFO, LEVELS } from "../levels.ts";
import type { Pack, WordEntry } from "../types.ts";
import { button, h, icon, levelChip, plural, posLabel, progressBar, speakButton, View } from "./dom.ts";

interface Item {
  entry: WordEntry;
  options: string[];
  correctIndex: number;
  chosen: number | null;
  added: boolean;
  /** Answer revealed without choosing (after "Add to study"). */
  revealed: boolean;
}

interface Session {
  pack: Pack;
  queue: WordEntry[];
  items: Item[];
  pos: number;
  correct: number;
  wrong: number;
  addedCount: number;
}

export class LearnView extends View {
  private ctx: Ctx;
  private session: Session | null = null;
  private autoTimer: number | null = null;
  private studyKeys = new Set<string>();
  private own: Pack[] = [];

  constructor(ctx: Ctx) {
    super("ew-learn");
    this.ctx = ctx;
  }

  render(): void {
    if (this.session) this.renderQuiz();
    else void this.renderTopics();
  }

  // ---------- topics ----------

  private async renderTopics(): Promise<void> {
    const rows = await this.ctx.readStudyRows();
    this.studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
    this.own = await this.ctx.readOwnPacks();
    const locked = this.ctx.packs.filter((p) => !this.ctx.isUnlocked(p));
    const cards = this.ctx.packs.map((pack) => this.topicCard(pack));
    const ownCards = this.own.length
      ? this.own.map((pack) => this.topicCard(pack))
      : [
          h("button", { cls: "ew-topic ew-topic-add", attr: { type: "button" }, on: { click: () => this.ctx.openSettings() } }, [
            h("div", { cls: "ew-topic-head" }, [h("span", { cls: "ew-topic-emoji", text: "➕" })]),
            h("div", { cls: "ew-topic-title", text: "Подключить свою таблицу" }),
            h("div", { cls: "ew-topic-desc", text: "Заметка с таблицей Слово | Перевод | Объяснение | Пример | #. Настройки → «Мои таблицы»." }),
          ]),
        ];

    this.setContent(
      h("header", { cls: "ew-header" }, [
        h("div", {}, [
          h("h2", { cls: "ew-title", text: "Новые слова" }),
          h("p", { cls: "ew-subtitle", text: "Выберите тему и проверьте себя. Слова, в которых ошиблись, сами попадут в Study Words." }),
        ]),
      ]),
      this.levelPicker(),
      h("div", { cls: "ew-section-head" }, [
        h("h3", { cls: "ew-section-title", text: "Мои таблицы" }),
        this.own.length ? this.orderToggle() : null,
      ]),
      h("div", { cls: "ew-topic-grid" }, ownCards),
      h("h3", { cls: "ew-section-title", text: "Словари" }),
      h("div", { cls: "ew-topic-grid" }, cards),
      locked.length
        ? h("div", { cls: "ew-banner" }, [
            icon("sparkles"),
            h("div", { cls: "ew-banner-text" }, [
              h("strong", { text: "Все словари — одним платежом" }),
              h("span", { cls: "ew-muted", text: `${locked.map((p) => p.title).join(", ")} и новые темы в будущих версиях.` }),
            ]),
            button("Открыть", () => this.ctx.showUnlock(), { cls: "ew-btn-primary" }),
          ])
        : null,
    );
  }

  /** "По порядку / Вперемешку" for the user's own tables. */
  private orderToggle(): HTMLElement {
    const current = this.ctx.data.settings.ownOrder ?? "sequential";
    const option = (value: "sequential" | "random", label: string, iconName: string) => {
      const on = current === value;
      const b = h("button", { cls: `ew-seg-btn ${on ? "is-on" : ""}`, attr: { type: "button", "aria-pressed": String(on) } }, [icon(iconName), h("span", { text: label })]);
      b.addEventListener("click", () => {
        if (on) return;
        this.ctx.setOwnOrder(value);
        void this.renderTopics();
      });
      return b;
    };
    return h("div", { cls: "ew-seg-ctl", attr: { role: "group", "aria-label": "Порядок слов в ваших таблицах" } }, [
      option("sequential", "По порядку", "list-ordered"),
      option("random", "Вперемешку", "shuffle"),
    ]);
  }

  /** Words of a topic already answered: the user's own words are in the study list anyway. */
  private isDone(pack: Pack, word: string, seen: Set<string>, known: Set<string>): boolean {
    const k = normalizeWord(word);
    return seen.has(k) || known.has(k) || (pack.own ? this.ctx.data.trainOwn.includes(k) : this.studyKeys.has(k));
  }

  private topicCard(pack: Pack): HTMLButtonElement {
    const unlocked = this.ctx.isUnlocked(pack);
    const seen = new Set(this.ctx.data.seen[pack.id] ?? []);
    const known = new Set(this.ctx.data.known);
    const words = byLevels(pack.words, this.ctx.data.settings.levels);
    const done = words.filter((w) => this.isDone(pack, w.word, seen, known)).length;
    const empty = words.length === 0;
    const card = h("button", { cls: `ew-topic ${unlocked ? "" : "is-locked"} ${empty ? "is-empty" : ""}`, attr: { type: "button" } }, [
      h("div", { cls: "ew-topic-head" }, [
        h("span", { cls: "ew-topic-emoji", text: pack.emoji }),
        unlocked ? null : h("span", { cls: "ew-chip ew-chip-lock" }, [icon("lock"), h("span", { text: "Полная версия" })]),
      ]),
      h("div", { cls: "ew-topic-title", text: pack.title }),
      h("div", { cls: "ew-topic-desc", text: pack.own ? `${pack.words.length} ${plural(pack.words.length, "слово", "слова", "слов")} из вашей заметки` : pack.description }),
      h("div", { cls: "ew-topic-foot" }, [
        progressBar(done, words.length),
        h("span", { cls: "ew-muted ew-small", text: empty ? "Нет слов выбранного уровня" : `${done} из ${words.length}` }),
      ]),
    ]);
    if (empty) card.disabled = true;
    card.addEventListener("click", () => (unlocked ? void this.start(pack) : this.ctx.showUnlock()));
    return card;
  }

  private async start(pack: Pack): Promise<void> {
    const rows = await this.ctx.readStudyRows();
    this.studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
    const seen = new Set(this.ctx.data.seen[pack.id] ?? []);
    const known = new Set(this.ctx.data.known);
    const fresh = byLevels(pack.words, this.ctx.data.settings.levels).filter((w) => !this.isDone(pack, w.word, seen, known));
    // Own tables: in the order of the note, or shuffled, as the user chose.
    const queue = pack.own && this.ctx.data.settings.ownOrder === "random" ? shuffle(fresh) : fresh;
    this.session = { pack, queue, items: [], pos: -1, correct: 0, wrong: 0, addedCount: 0 };
    this.next();
  }

  /** Level filter: toggles; at least one level stays on. */
  private levelPicker(): HTMLElement {
    const chosen = new Set(this.ctx.data.settings.levels);
    return h("div", { cls: "ew-levels", attr: { role: "group", "aria-label": "Уровень слов" } }, [
      h("span", { cls: "ew-levels-label", text: "Уровень слов" }),
      h("div", { cls: "ew-levels-row" }, LEVELS.map((level) => {
        const on = chosen.has(level);
        const b = h("button", { cls: `ew-level ew-lv-${level.toLowerCase()} ${on ? "is-on" : ""}`, attr: { type: "button", "aria-pressed": String(on) } }, [
          h("span", { cls: "ew-level-code", text: LEVEL_INFO[level].label }),
          h("span", { cls: "ew-level-name", text: LEVEL_INFO[level].name }),
        ]);
        b.addEventListener("click", () => {
          const next = new Set(chosen);
          if (on) next.delete(level);
          else next.add(level);
          if (next.size === 0) return;
          this.ctx.setLevels(LEVELS.filter((l) => next.has(l)));
          void this.renderTopics();
        });
        return b;
      })),
    ]);
  }

  // ---------- quiz ----------

  private makeItem(entry: WordEntry, pack: Pack): Item {
    const others = this.ctx.packs.filter((p) => p.id !== pack.id).flatMap((p) => p.words);
    const { preferred, fallback } = entryPools(entry, pack.words, others);
    const correct = translationLabel(entry.translations);
    const choice = buildChoice(correct, preferred, fallback, entry.translations);
    return { entry, ...choice, chosen: null, added: false, revealed: false };
  }

  private get item(): Item | null {
    const s = this.session;
    return s && s.pos >= 0 ? s.items[s.pos] ?? null : null;
  }

  private next(): void {
    const s = this.session;
    if (!s) return;
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    if (s.pos < s.items.length - 1) {
      s.pos++;
    } else {
      const entry = s.queue.shift();
      if (!entry) {
        s.pos = s.items.length;
        this.renderDone();
        return;
      }
      s.items.push(this.makeItem(entry, s.pack));
      s.pos = s.items.length - 1;
    }
    this.renderQuiz();
  }

  private back(): void {
    const s = this.session;
    if (!s || s.pos <= 0) return;
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    s.pos = Math.min(s.pos, s.items.length) - 1;
    this.renderQuiz();
  }

  private answered(it: Item): boolean {
    return it.chosen !== null || it.revealed;
  }

  private async choose(i: number): Promise<void> {
    const s = this.session;
    const it = this.item;
    if (!s || !it || this.answered(it)) return;
    it.chosen = i;
    const right = i === it.correctIndex;
    if (right) s.correct++;
    else s.wrong++;
    await this.ctx.markSeen(s.pack.id, it.entry.word);
    if (s.pack.own && right) await this.ctx.markKnown(it.entry.word);
    else if (!right) await this.add(it, false);
    if (right && s.pos === s.items.length - 1) {
      this.autoTimer = this.later(() => this.next(), this.ctx.data.settings.autoAdvanceMs);
    }
    this.renderQuiz();
  }

  private async add(it: Item, render = true): Promise<void> {
    const s = this.session;
    if (!s || it.added) return;
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    // Own tables: the row stays in the user's note, the word just joins training.
    let status: "added" | "exists" = "added";
    if (s.pack.own) await this.ctx.addToTraining(it.entry.word);
    else status = await this.ctx.addToStudy(it.entry);
    it.added = true;
    if (status === "added") s.addedCount++;
    this.studyKeys.add(normalizeWord(it.entry.word));
    if (!this.answered(it)) {
      it.revealed = true;
      await this.ctx.markSeen(s.pack.id, it.entry.word);
    }
    if (render) this.renderQuiz();
  }

  private async know(it: Item): Promise<void> {
    const s = this.session;
    if (!s) return;
    await this.ctx.markKnown(it.entry.word);
    await this.ctx.markSeen(s.pack.id, it.entry.word);
    if (!this.answered(it)) it.revealed = true;
    this.next();
  }

  private renderQuiz(): void {
    const s = this.session;
    const it = this.item;
    if (!s || !it) return;
    const done = this.answered(it);
    const total = s.items.length + s.queue.length;
    const position = s.pos + 1;
    const isLatest = s.pos === s.items.length - 1;
    const right = it.chosen === it.correctIndex;

    const options = it.options.map((text, i) => {
      let state = "";
      if (done) {
        if (i === it.correctIndex) state = "is-correct";
        else if (i === it.chosen) state = "is-wrong";
        else state = "is-dim";
      }
      const b = h("button", { cls: `ew-option ${state}`, attr: { type: "button", "aria-keyshortcuts": String(i + 1) } }, [
        h("span", { cls: "ew-option-key", text: String(i + 1) }),
        h("span", { cls: "ew-option-text", text }),
        state === "is-correct" ? icon("check", "ew-icon ew-option-mark") : null,
        state === "is-wrong" ? icon("x", "ew-icon ew-option-mark") : null,
      ]);
      if (done) b.setAttribute("aria-disabled", "true");
      b.addEventListener("click", () => void this.choose(i));
      return b;
    });

    let feedback: HTMLElement | null = null;
    if (done) {
      const ex = it.entry.examples[0];
      const title = it.revealed && it.chosen === null
        ? h("div", { cls: "ew-feedback-title" }, [icon("bookmark-plus"), h("span", { text: "Добавлено для изучения" })])
        : right
          ? h("div", { cls: "ew-feedback-title" }, [icon("check-circle-2"), h("span", { text: "Верно!" })])
          : h("div", { cls: "ew-feedback-title" }, [icon("x-circle"), h("span", { text: s.pack.own ? "Неверно — слово добавлено в тренировку" : "Неверно — слово добавлено в Study Words" })]);
      feedback = h("div", { cls: `ew-feedback ${right ? "is-correct" : it.chosen === null ? "is-info" : "is-wrong"}`, attr: { role: "status" } }, [
        title,
        h("div", { cls: "ew-feedback-def", text: it.entry.senses.map((x) => x.ru || x.en).filter(Boolean).join(" · ") }),
        ex ? h("div", { cls: "ew-example" }, [h("div", { text: ex.en }), h("div", { cls: "ew-muted", text: ex.ru })]) : null,
      ]);
    }

    const autoBar = done && right && isLatest && this.autoTimer !== null
      ? h("div", { cls: "ew-auto", style: { "--ew-auto-ms": `${this.ctx.data.settings.autoAdvanceMs}ms` } })
      : null;

    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.back(), { cls: "ew-btn-icon", icon: "arrow-left", title: "Предыдущее слово", disabled: s.pos <= 0 }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: `${s.pack.emoji} ${s.pack.title}` }),
          h("span", { cls: "ew-muted ew-small", text: `${position} / ${total}` }),
        ]),
        button("", () => this.exit(), { cls: "ew-btn-icon", icon: "layout-grid", title: "К темам" }),
      ]),
      progressBar(position - (done ? 0 : 1), Math.max(total, 1), "ew-bar-thin"),
      h("section", { cls: "ew-card ew-word-card" }, [
        h("div", { cls: "ew-card-top" }, [
          levelChip(it.entry.level),
          posLabel(it.entry.pos) ? h("span", { cls: "ew-chip", text: posLabel(it.entry.pos) }) : null,
        ]),
        h("div", { cls: "ew-word", text: it.entry.word, attr: { lang: "en" } }),
        h("div", { cls: "ew-ipa-row" }, [
          it.entry.ipa ? h("span", { cls: "ew-ipa", text: `/${it.entry.ipa}/` }) : null,
          speakButton(this.ctx, it.entry.word),
        ]),
      ]),
      h("div", { cls: "ew-options", attr: { role: "group", "aria-label": "Варианты перевода" } }, options),
      autoBar,
      feedback,
      h("footer", { cls: "ew-actions" }, [
        it.added
          ? h("span", { cls: "ew-chip ew-chip-ok" }, [icon("check"), h("span", { text: s.pack.own ? "В тренировке" : "В Study Words" })])
          : button("Добавить для изучения", () => void this.add(it), { cls: "ew-btn-secondary", icon: "bookmark-plus" }),
        done ? null : button("Знаю это слово", () => void this.know(it), { cls: "ew-btn-ghost", icon: "check-check" }),
        h("span", { cls: "ew-spacer" }),
        done ? button(isLatest ? "Дальше" : "Вперёд", () => this.next(), { cls: "ew-btn-primary", iconAfter: "arrow-right" }) : null,
      ]),
      h("div", { cls: "ew-hint", text: "1–4 — выбрать · Enter — дальше · ← — назад" }),
    );
    this.focus();
  }

  private renderDone(): void {
    const s = this.session;
    if (!s) return;
    const answered = s.correct + s.wrong;
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: "🎉" }),
        h("h2", { cls: "ew-title", text: answered ? "Тема пройдена" : "В этой теме всё пройдено" }),
        answered
          ? h("p", { cls: "ew-subtitle", text: `Верно: ${s.correct} из ${answered}. Добавлено для изучения: ${s.addedCount} ${plural(s.addedCount, "слово", "слова", "слов")}.` })
          : h("p", { cls: "ew-subtitle", text: "Можно пройти тему заново или выбрать другую." }),
        h("div", { cls: "ew-actions ew-actions-center" }, [
          s.addedCount ? button("Тренировать", () => this.ctx.open("train"), { cls: "ew-btn-primary", icon: "dumbbell" }) : null,
          button("К темам", () => this.exit(), { cls: "ew-btn-secondary", icon: "layout-grid" }),
          button("Пройти заново", () => void this.restart(s.pack), { cls: "ew-btn-ghost", icon: "rotate-ccw" }),
        ]),
      ]),
    );
  }

  private async restart(pack: Pack): Promise<void> {
    await this.ctx.resetPack(pack.id);
    await this.start(pack);
  }

  private exit(): void {
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    this.session = null;
    void this.renderTopics();
  }

  protected onKey(e: KeyboardEvent): void {
    const it = this.item;
    if (!this.session || !it || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[1-4]$/.test(e.key) && !this.answered(it)) {
      e.preventDefault();
      void this.choose(Number(e.key) - 1);
    } else if ((e.key === "Enter" || e.key === " " || e.key === "ArrowRight") && this.answered(it)) {
      e.preventDefault();
      this.next();
    } else if (e.key === "ArrowLeft" || e.key === "Backspace") {
      e.preventDefault();
      this.back();
    }
  }
}
