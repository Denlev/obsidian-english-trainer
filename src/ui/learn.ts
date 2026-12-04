import type { Ctx, PageIntent } from "../controller.ts";
import { DAILY_MAX_QUESTIONS, loadDailyPlan, nextStep, remainingWords, stepCount, type DailyPlan } from "../daily.ts";
import { today } from "../data.ts";
import { buildChoice, entryPools, shuffle, translationLabel } from "../quiz.ts";
import { normalizeWord } from "../table.ts";
import { byLevels } from "../levels.ts";
import type { Pack, WordEntry } from "../types.ts";
import { button, h, icon, keyHint, levelChip, levelPicker, nextButton, plural, posLabel, progressBar, speakButton, View } from "./dom.ts";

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
  /** Step 2 of the daily lesson: number of steps today, and unknown words to find. */
  daily: boolean;
  steps: number;
  findGoal: number;
}

export class LearnView extends View {
  private ctx: Ctx;
  private session: Session | null = null;
  private autoTimer: number | null = null;
  private studyKeys = new Set<string>();
  private own: Pack[] = [];

  private daily: boolean;
  /** Daily lesson, step 2: a click on a dictionary starts the step with it instead of a plain test. */
  private pick: ((pack: Pack) => void) | null = null;

  constructor(ctx: Ctx, intent: PageIntent = {}) {
    super("ew-learn");
    this.ctx = ctx;
    this.daily = !!intent.daily;
  }

  render(): void {
    if (this.session) this.renderQuiz();
    else if (this.daily) void this.startDaily();
    else void this.renderTopics();
  }

  // ---------- daily lesson ----------

  /** Step 2 of "Занятие на сегодня": a few new words from the dictionary in progress. */
  private async startDaily(): Promise<void> {
    this.daily = false;
    const plan = await loadDailyPlan(this.ctx);
    if (!plan.wordsDone && plan.pack) {
      await this.renderDailyChoose(plan);
      return;
    }
    const next = nextStep(plan, 2);
    if (next) this.ctx.open(next.page, next.intent);
    else void this.renderDailyDone(null);
  }

  /** Step 2 starts with a choice: go on with the last dictionary or pick another one (own tables too). */
  private async renderDailyChoose(plan: DailyPlan): Promise<void> {
    const rows = await this.ctx.readStudyRows();
    this.studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
    this.own = await this.ctx.readOwnPacks();
    const opts = { daily: true, steps: stepCount(plan), findGoal: plan.findGoal };
    this.pick = (pack) => void this.start(pack, opts);
    const last = plan.pack;
    const left = last ? remainingWords(last, this.ctx.data, this.studyKeys) : 0;
    const go = last
      ? h("button", { cls: "ew-card ew-gr-next ew-daily-continue", attr: { type: "button" }, on: { click: () => void this.start(last, opts) } }, [
          h("span", { cls: "ew-nav-icon" }, [icon("play")]),
          h("span", { cls: "ew-nav-text" }, [
            h("span", { cls: "ew-nav-desc", text: this.ctx.data.settings.dailyPack === last.id ? "Продолжить" : "Предлагаем" }),
            h("span", { cls: "ew-nav-title", text: `${last.emoji} ${last.title}` }),
            h("span", { cls: "ew-nav-desc", text: `осталось ${left} ${plural(left, "слово", "слова", "слов")}` }),
          ]),
          icon("chevron-right", "ew-icon ew-nav-chevron"),
        ])
      : null;
    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.ctx.open("home"), { cls: "ew-btn-icon", icon: "arrow-left", title: "На главную" }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: `Занятие · шаг 2 из ${opts.steps}` }),
          h("span", { cls: "ew-muted ew-small", text: "новые слова" }),
        ]),
      ]),
      h("header", { cls: "ew-header" }, [
        h("div", {}, [
          h("h2", { cls: "ew-title", text: "Откуда взять новые слова?" }),
          h("p", { cls: "ew-subtitle", text: `Слова пойдут, пока не найдётся ${plan.toFind} ${plural(plan.toFind, "незнакомое", "незнакомых", "незнакомых")}. Знакомые не считаются.` }),
        ]),
      ]),
      go,
      levelPicker(this.ctx.data.settings.levels, "Уровень слов", (levels) => {
        this.ctx.setLevels(levels);
        void loadDailyPlan(this.ctx).then((p) => this.renderDailyChoose(p));
      }),
      this.own.length ? h("div", { cls: "ew-section-head" }, [h("h3", { cls: "ew-section-title", text: "Мои таблицы" }), this.orderToggle(() => void this.renderDailyChoose(plan))]) : null,
      this.own.length ? h("div", { cls: "ew-topic-grid" }, this.own.map((pack) => this.topicCard(pack))) : null,
      ...this.packSections(),
    );
    this.focus();
  }

  /** End of step 2: on to grammar if it is part of today's lesson, otherwise the lesson is done. */
  private async renderDailyDone(s: Session | null): Promise<void> {
    const plan = await loadDailyPlan(this.ctx);
    const next = nextStep(plan, 2);
    const found = today(this.ctx.data).found ?? 0;
    // Too few unknown words in this dictionary: the step stopped at the question limit.
    const tooEasy = !!s && found < s.findGoal && s.items.length > 0 && (today(this.ctx.data).quizzed ?? 0) >= DAILY_MAX_QUESTIONS;
    const answered = s ? s.correct + s.wrong : 0;
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: next ? "✨" : "🎉" }),
        h("h2", { cls: "ew-title", text: next ? "Новые слова найдены" : "Занятие на сегодня выполнено" }),
        answered
          ? h("p", { cls: "ew-subtitle", text: `Проверено ${answered} ${plural(answered, "слово", "слова", "слов")}, незнакомых ${found}: они уже в тренировке.` })
          : h("p", { cls: "ew-subtitle", text: "Новые слова на сегодня найдены." }),
        tooEasy ? h("p", { cls: "ew-hint", text: "В этом словаре вы знаете почти всё. Выберите словарь или уровень посложнее." }) : null,
        next ? null : h("p", { cls: "ew-hint", text: "Завтра здесь будет новое занятие: повторения придут по расписанию." }),
        h("div", { cls: "ew-actions ew-actions-center" }, [
          next
            ? button(`Шаг ${next.step}: ${next.label}`, () => this.ctx.open(next.page, next.intent), { cls: "ew-btn-primary", iconAfter: "arrow-right" })
            : button("На главную", () => this.ctx.open("home"), { cls: "ew-btn-primary", icon: "home" }),
          tooEasy ? button("Другой словарь", () => this.exit(), { cls: "ew-btn-secondary", icon: "layout-grid" }) : null,
          s && !tooEasy ? button("Ещё слова", () => void this.start(s.pack), { cls: "ew-btn-secondary", icon: "sparkles" }) : null,
          next ? button("На главную", () => this.ctx.open("home"), { cls: "ew-btn-ghost", icon: "home" }) : null,
        ]),
      ]),
    );
    this.focus();
  }

  // ---------- topics ----------

  private async renderTopics(): Promise<void> {
    this.pick = null;
    const rows = await this.ctx.readStudyRows();
    this.studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
    this.own = await this.ctx.readOwnPacks();
    const locked = this.ctx.packs.filter((p) => !this.ctx.isUnlocked(p));
    const sections = this.packSections();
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
      ...sections,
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

  /** Built-in dictionaries in groups: frequent words, phrasal verbs, topics. */
  private packSections(): HTMLElement[] {
    const groups: { title: string; hint: string; test: (p: Pack) => boolean }[] = [
      { title: "Частые слова", hint: "Самые нужные слова английского, от частых к редким", test: (p) => p.id.startsWith("core-") },
      { title: "Фразовые глаголы", hint: "give up, look after, run out… Учатся так же, как слова", test: (p) => p.id.startsWith("phrasal-") },
      { title: "Темы", hint: "Слова для работы, поездок и хобби", test: () => true },
    ];
    const used = new Set<string>();
    return groups.flatMap((g) => {
      const packs = this.ctx.packs.filter((p) => !used.has(p.id) && g.test(p));
      packs.forEach((p) => used.add(p.id));
      if (!packs.length) return [];
      return [
        h("div", { cls: "ew-section-head" }, [h("h3", { cls: "ew-section-title", text: g.title }), h("span", { cls: "ew-muted ew-small", text: g.hint })]),
        h("div", { cls: "ew-topic-grid" }, packs.map((pack) => this.topicCard(pack))),
      ];
    });
  }

  /** "По порядку / Вперемешку" for the user's own tables. */
  private orderToggle(redraw: () => void = () => void this.renderTopics()): HTMLElement {
    const current = this.ctx.data.settings.ownOrder ?? "sequential";
    const option = (value: "sequential" | "random", label: string, iconName: string) => {
      const on = current === value;
      const b = h("button", { cls: `ew-seg-btn ${on ? "is-on" : ""}`, attr: { type: "button", "aria-pressed": String(on) } }, [icon(iconName), h("span", { text: label })]);
      b.addEventListener("click", () => {
        if (on) return;
        this.ctx.setOwnOrder(value);
        redraw();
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
    card.addEventListener("click", () => {
      if (!unlocked) this.ctx.showUnlock();
      else if (this.pick) this.pick(pack);
      else void this.start(pack);
    });
    return card;
  }

  private async start(pack: Pack, opts: { limit?: number; daily?: boolean; steps?: number; findGoal?: number } = {}): Promise<void> {
    this.pick = null;
    // The dictionary opened last is where the daily lesson takes new words from.
    if (this.ctx.data.settings.dailyPack !== pack.id) {
      this.ctx.data.settings.dailyPack = pack.id;
      this.ctx.persist();
    }
    const rows = await this.ctx.readStudyRows();
    this.studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
    const seen = new Set(this.ctx.data.seen[pack.id] ?? []);
    const known = new Set(this.ctx.data.known);
    const fresh = byLevels(pack.words, this.ctx.data.settings.levels).filter((w) => !this.isDone(pack, w.word, seen, known));
    // Own tables: in the order of the note, or shuffled, as the user chose.
    const ordered = pack.own && this.ctx.data.settings.ownOrder === "random" ? shuffle(fresh) : fresh;
    const queue = opts.limit ? ordered.slice(0, opts.limit) : ordered;
    this.session = { pack, queue, items: [], pos: -1, correct: 0, wrong: 0, addedCount: 0, daily: !!opts.daily, steps: opts.steps ?? 2, findGoal: opts.findGoal ?? 0 };
    this.next();
  }

  /** Level filter: toggles; at least one level stays on. */
  private levelPicker(): HTMLElement {
    return levelPicker(this.ctx.data.settings.levels, "Уровень слов", (levels) => {
      this.ctx.setLevels(levels);
      void this.renderTopics();
    });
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
      // Daily lesson: stop once enough unknown words are found (or after the question limit).
      const day = today(this.ctx.data);
      const enough = s.daily && ((day.found ?? 0) >= s.findGoal || (day.quizzed ?? 0) >= DAILY_MAX_QUESTIONS);
      const entry = enough ? undefined : s.queue.shift();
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
    if (status === "added") {
      s.addedCount++;
      const day = today(this.ctx.data);
      day.found = (day.found ?? 0) + 1;
      this.ctx.persist();
    }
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
    const found = today(this.ctx.data).found ?? 0;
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
          h("span", { cls: "ew-quiz-topic", text: s.daily ? `Занятие · шаг 2 из ${s.steps} · ${s.pack.title}` : `${s.pack.emoji} ${s.pack.title}` }),
          s.daily
            ? h("span", { cls: "ew-muted ew-small", text: `незнакомых ${Math.min(found, s.findGoal)} из ${s.findGoal}` })
            : h("span", { cls: "ew-muted ew-small", text: `${position} / ${total}` }),
        ]),
        button("", () => this.exit(), { cls: "ew-btn-icon", icon: "layout-grid", title: "К темам" }),
      ]),
      s.daily ? progressBar(found, Math.max(s.findGoal, 1), "ew-bar-thin") : progressBar(position - (done ? 0 : 1), Math.max(total, 1), "ew-bar-thin"),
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
        done ? nextButton(isLatest ? "Дальше" : "Вперёд", () => this.next()) : null,
      ]),
      keyHint("1–4 — выбрать · Enter — дальше · ← — назад"),
    );
    this.focus();
  }

  private renderDone(): void {
    const s = this.session;
    if (!s) return;
    if (s.daily) {
      void this.renderDailyDone(s);
      return;
    }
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
