import type { Ctx, PageIntent } from "../controller.ts";
import { dailyTopic, loadDailyPlan, newTopics } from "../daily.ts";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  dueTopics,
  pickPractice,
  topicStatus,
  type GrammarCategory,
  type GrammarProgress,
  type GrammarTopic,
  type TopicStatus,
} from "../grammar.ts";
import { LEVEL_INFO, LEVELS } from "../levels.ts";
import { dueLabel } from "../srs.ts";
import { button, h, icon, inline, keyHint, levelChip, levelPicker, nextButton, plural, progressBar, View } from "./dom.ts";
import { ExerciseCard, EXERCISE_LABEL } from "./exercise.ts";

interface PracticeItem {
  index: number;
  retry: boolean;
  card: ExerciseCard | null;
}

interface Practice {
  topic: GrammarTopic;
  queue: PracticeItem[];
  pos: number;
  /** First answers only: retries after a mistake do not change the score. */
  correct: number;
  total: number;
  shown: number[];
}

type Screen = { kind: "list" } | { kind: "choose" } | { kind: "topic"; topic: GrammarTopic } | { kind: "practice"; practice: Practice } | { kind: "result"; topic: GrammarTopic; score: number; progress: GrammarProgress };

const STATUS_ICON: Record<TopicStatus, string> = {
  new: "circle",
  read: "book-open",
  practiced: "check-circle-2",
  due: "rotate-ccw",
};

export class GrammarView extends View {
  private ctx: Ctx;
  private screen: Screen = { kind: "list" };
  private query = "";
  private category: GrammarCategory | "all" = "all";
  private articleCleanup: (() => void) | null = null;
  /** Opened as step 3 of the daily lesson. */
  private daily: boolean;

  constructor(ctx: Ctx, intent: PageIntent = {}) {
    super("ew-grammar");
    this.ctx = ctx;
    this.cleanups.push(() => this.articleCleanup?.());
    this.daily = !!intent.daily;
    const topic = intent.topic ? ctx.grammar.find((t) => t.id === intent.topic) : undefined;
    if (topic && ctx.isTopicUnlocked(topic)) this.screen = { kind: "topic", topic };
    else if (this.daily) this.screen = { kind: "choose" };
  }

  render(): void {
    const s = this.screen;
    if (s.kind === "list") this.renderList();
    else if (s.kind === "choose") this.renderChoose();
    else if (s.kind === "topic") void this.renderTopic(s.topic);
    else if (s.kind === "practice") this.renderPractice();
    else this.renderResult();
  }

  private go(screen: Screen): void {
    this.articleCleanup?.();
    this.articleCleanup = null;
    this.screen = screen;
    this.render();
    this.root.parentElement?.closest(".ew-view, .view-content")?.scrollTo?.({ top: 0 });
    this.root.scrollIntoView?.({ block: "start" });
  }

  private progress(id: string): GrammarProgress | undefined {
    return this.ctx.data.grammar[id];
  }

  private levels() {
    return this.ctx.data.settings.grammarLevels ?? LEVELS;
  }

  // ---------- list ----------

  private renderList(): void {
    const all = this.ctx.grammar;
    if (all.length === 0) {
      this.setContent(this.listHeader(), h("section", { cls: "ew-card ew-empty" }, [h("div", { cls: "ew-done-emoji", text: "📚" }), h("p", { text: "Темы грамматики скоро появятся." })]));
      return;
    }
    const levels = new Set(this.levels());
    const q = this.query.trim().toLowerCase();
    const shown = all.filter(
      (t) =>
        levels.has(t.level) &&
        (this.category === "all" || t.category === this.category) &&
        (!q || `${t.title} ${t.titleEn} ${t.summary}`.toLowerCase().includes(q)),
    );
    const due = dueTopics(all, this.ctx.data.grammar);
    const next = all.find((t) => levels.has(t.level) && this.ctx.isTopicUnlocked(t) && !this.progress(t.id)?.practicedAt);

    const search = h("input", { cls: "ew-input ew-search", attr: { type: "search", placeholder: "Поиск темы…", "aria-label": "Поиск темы" } });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.renderList();
      const again = this.root.querySelector<HTMLInputElement>(".ew-search");
      again?.focus();
      again?.setSelectionRange(again.value.length, again.value.length);
    });

    const chips = h("div", { cls: "ew-chip-row", attr: { role: "group", "aria-label": "Раздел" } }, [
      this.categoryChip("all", "Все"),
      ...CATEGORIES.filter((c) => all.some((t) => t.category === c && levels.has(t.level))).map((c) => this.categoryChip(c, CATEGORY_LABEL[c])),
    ]);

    const sections = LEVELS.filter((l) => levels.has(l)).map((level) => {
      const topics = shown.filter((t) => t.level === level);
      if (!topics.length) return null;
      const inLevel = all.filter((t) => t.level === level);
      const done = inLevel.filter((t) => this.progress(t.id)?.practicedAt).length;
      return h("section", { cls: "ew-gr-level" }, [
        h("div", { cls: "ew-section-head" }, [
          h("h3", { cls: "ew-section-title" }, [levelChip(level), h("span", { text: LEVEL_INFO[level].name })]),
          h("span", { cls: "ew-muted ew-small", text: `${done} из ${inLevel.length} пройдено` }),
        ]),
        h("div", { cls: "ew-gr-list" }, topics.map((t) => this.topicRow(t))),
      ]);
    });

    const locked = all.filter((t) => !this.ctx.isTopicUnlocked(t)).length;
    this.setContent(
      this.listHeader(),
      due.length
        ? h("div", { cls: "ew-banner ew-gr-due" }, [
            icon("rotate-ccw"),
            h("div", { cls: "ew-banner-text" }, [
              h("strong", { text: `${due.length} ${plural(due.length, "тема ждёт", "темы ждут", "тем ждут")} повторения` }),
              h("span", { cls: "ew-muted", text: "Задания по ним уже добавлены в тренировку, между словами." }),
            ]),
            button("Тренировка", () => this.ctx.open("train"), { cls: "ew-btn-primary", icon: "dumbbell" }),
          ])
        : null,
      next && !q && this.category === "all"
        ? h("button", { cls: "ew-card ew-gr-next", attr: { type: "button" }, on: { click: () => this.go({ kind: "topic", topic: next }) } }, [
            h("span", { cls: "ew-nav-icon" }, [icon("play")]),
            h("span", { cls: "ew-nav-text" }, [
              h("span", { cls: "ew-nav-desc", text: this.progress(next.id)?.readAt ? "Продолжить" : "Следующая тема" }),
              h("span", { cls: "ew-nav-title", text: next.title }),
            ]),
            levelChip(next.level),
            icon("chevron-right", "ew-icon ew-nav-chevron"),
          ])
        : null,
      levelPicker(this.levels(), "Уровень тем", (l) => {
        this.ctx.data.settings.grammarLevels = l;
        this.ctx.persist();
        this.renderList();
      }),
      h("div", { cls: "ew-gr-filters" }, [search, chips]),
      ...(shown.length ? sections : [h("p", { cls: "ew-muted ew-center", text: "Ничего не найдено." })]),
      locked
        ? h("div", { cls: "ew-banner" }, [
            icon("sparkles"),
            h("div", { cls: "ew-banner-text" }, [
              h("strong", { text: "Вся грамматика и все словари — одним платежом" }),
              h("span", { cls: "ew-muted", text: `Темы A1 бесплатны. Ещё ${locked} ${plural(locked, "тема", "темы", "тем")} A2–C1 в полной версии.` }),
            ]),
            button("Открыть", () => this.ctx.showUnlock(), { cls: "ew-btn-primary" }),
          ])
        : null,
    );
  }

  private listHeader(): HTMLElement {
    const all = this.ctx.grammar;
    const done = all.filter((t) => this.progress(t.id)?.practicedAt).length;
    return h("header", { cls: "ew-header" }, [
      h("div", {}, [
        h("h2", { cls: "ew-title", text: "Грамматика" }),
        h("p", { cls: "ew-subtitle", text: "Короткая статья, затем практика. Пройденные темы возвращаются в тренировке, чтобы правило не забылось." }),
      ]),
      all.length ? h("div", { cls: "ew-header-side" }, [h("span", { cls: "ew-chip", text: `${done} / ${all.length} тем` })]) : null,
    ]);
  }

  private categoryChip(value: GrammarCategory | "all", label: string): HTMLElement {
    const on = this.category === value;
    const b = h("button", { cls: `ew-filter-chip ${on ? "is-on" : ""}`, text: label, attr: { type: "button", "aria-pressed": String(on) } });
    b.addEventListener("click", () => {
      this.category = on && value !== "all" ? "all" : value;
      this.renderList();
    });
    return b;
  }

  private statusText(t: GrammarTopic, p: GrammarProgress | undefined): string {
    const st = topicStatus(p);
    if (st === "due") return "повторить";
    if (st === "practiced") return p?.review && p.card ? `${p.best ?? 0}% · ${dueLabel(p.card)}` : `${p?.best ?? 0}%`;
    if (st === "read") return "прочитано";
    return "";
  }

  private topicRow(t: GrammarTopic): HTMLElement {
    const unlocked = this.ctx.isTopicUnlocked(t);
    const p = this.progress(t.id);
    const st = topicStatus(p);
    const b = h("button", { cls: `ew-gr-row is-${st} ${unlocked ? "" : "is-locked"}`, attr: { type: "button" } }, [
      h("span", { cls: "ew-gr-status", attr: { title: { new: "Новая", read: "Прочитана", practiced: "Пройдена", due: "Пора повторить" }[st] } }, [icon(unlocked ? STATUS_ICON[st] : "lock")]),
      h("span", { cls: "ew-gr-text" }, [
        h("span", { cls: "ew-gr-title" }, [h("span", { text: t.title }), t.titleEn && t.titleEn !== t.title ? h("span", { cls: "ew-gr-en", text: t.titleEn, attr: { lang: "en" } }) : null]),
        inline(t.summary, "ew-gr-summary"),
      ]),
      h("span", { cls: "ew-gr-side ew-small", text: this.statusText(t, p) }),
    ]);
    b.addEventListener("click", () => (unlocked ? this.go({ kind: "topic", topic: t }) : this.ctx.showUnlock()));
    return b;
  }

  /** Step 3 of the daily lesson starts with a choice of the new topic. */
  private renderChoose(): void {
    const list = newTopics(this.ctx.grammar, this.ctx.data, () => true);
    const suggested = dailyTopic(this.ctx.grammar, this.ctx.data, (t) => this.ctx.isTopicUnlocked(t));
    const others = list.filter((t) => t.id !== suggested?.id).slice(0, 15);
    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.ctx.open("home"), { cls: "ew-btn-icon", icon: "arrow-left", title: "На главную" }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: "Занятие · шаг 3 из 3" }),
          h("span", { cls: "ew-muted ew-small", text: "грамматика" }),
        ]),
      ]),
      h("header", { cls: "ew-header" }, [
        h("div", {}, [
          h("h2", { cls: "ew-title", text: "Какую тему пройти сегодня?" }),
          h("p", { cls: "ew-subtitle", text: "Короткая статья и 10 упражнений. Потом тема будет возвращаться в тренировке." }),
        ]),
      ]),
      suggested
        ? h("button", { cls: "ew-card ew-gr-next ew-daily-continue", attr: { type: "button" }, on: { click: () => this.chooseTopic(suggested) } }, [
            h("span", { cls: "ew-nav-icon" }, [icon("play")]),
            h("span", { cls: "ew-nav-text" }, [
              h("span", { cls: "ew-nav-desc", text: "Следующая по порядку" }),
              h("span", { cls: "ew-nav-title", text: suggested.title }),
              h("span", { cls: "ew-nav-desc", text: CATEGORY_LABEL[suggested.category] }),
            ]),
            levelChip(suggested.level),
            icon("chevron-right", "ew-icon ew-nav-chevron"),
          ])
        : h("p", { cls: "ew-muted", text: "Все темы выбранных уровней пройдены." }),
      levelPicker(this.levels(), "Уровень тем", (levels) => {
        this.ctx.data.settings.grammarLevels = levels;
        this.ctx.persist();
        this.renderChoose();
      }),
      others.length ? h("div", { cls: "ew-section-head" }, [h("h3", { cls: "ew-section-title", text: "Или выберите другую" })]) : null,
      others.length ? h("div", { cls: "ew-gr-list" }, others.map((t) => this.topicRow(t))) : null,
      h("div", { cls: "ew-actions ew-actions-center" }, [button("Все темы", () => this.go({ kind: "list" }), { cls: "ew-btn-ghost", icon: "list" })]),
    );
    this.focus();
  }

  private chooseTopic(t: GrammarTopic): void {
    this.ctx.data.settings.dailyTopic = t.id;
    this.ctx.persist();
    this.openTopic(t);
  }

  // ---------- article ----------

  private neighbour(topic: GrammarTopic, step: 1 | -1): GrammarTopic | null {
    const list = this.ctx.grammar;
    const i = list.findIndex((t) => t.id === topic.id);
    return list[i + step] ?? null;
  }

  private async renderTopic(topic: GrammarTopic): Promise<void> {
    this.ctx.markGrammarRead(topic.id);
    const p = this.progress(topic.id);
    const article = h("div", { cls: "ew-article markdown-rendered" });
    const prev = this.neighbour(topic, -1);
    const next = this.neighbour(topic, 1);
    const n = Math.min(10, topic.exercises.length);

    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.go({ kind: "list" }), { cls: "ew-btn-icon", icon: "arrow-left", title: "Все темы" }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: this.daily ? "Занятие · грамматика" : "Грамматика" }),
          h("span", { cls: "ew-muted ew-small", text: CATEGORY_LABEL[topic.category] }),
        ]),
        levelChip(topic.level),
      ]),
      h("section", { cls: "ew-gr-hero" }, [
        h("h2", { cls: "ew-title", text: topic.title }),
        topic.titleEn ? h("div", { cls: "ew-gr-en ew-gr-hero-en", text: topic.titleEn, attr: { lang: "en" } }) : null,
        inline(topic.summary, "ew-subtitle", "p"),
      ]),
      article,
      h("section", { cls: "ew-card ew-gr-key" }, [
        h("h3", { cls: "ew-card-title" }, [icon("list-checks"), h("span", { text: "Главное" })]),
        h("ul", {}, topic.keyPoints.map((k) => h("li", {}, [inline(k)]))),
      ]),
      h("section", { cls: "ew-card ew-start ew-gr-cta" }, [
        h("p", { cls: "ew-strong", text: `Практика: ${n} ${plural(n, "задание", "задания", "заданий")}` }),
        h("p", { cls: "ew-muted", text: "Выбор, вставка, порядок слов и поиск ошибки. После каждого ответа — объяснение." }),
        p?.practicedAt ? this.reviewLine(topic, p) : null,
        button(p?.practicedAt ? "Пройти ещё раз" : "Начать практику", () => this.startPractice(topic), { cls: "ew-btn-primary ew-btn-lg", icon: "play" }),
      ]),
      h("footer", { cls: "ew-gr-pager" }, [
        prev ? button(prev.title, () => this.openTopic(prev), { cls: "ew-btn-ghost", icon: "chevron-left" }) : h("span"),
        next ? button(next.title, () => this.openTopic(next), { cls: "ew-btn-ghost", iconAfter: "chevron-right" }) : h("span"),
      ]),
    );
    this.focus();
    this.articleCleanup?.();
    this.articleCleanup = await this.ctx.renderMarkdown(topic.article, article);
  }

  private openTopic(t: GrammarTopic): void {
    if (this.ctx.isTopicUnlocked(t)) this.go({ kind: "topic", topic: t });
    else this.ctx.showUnlock();
  }

  /** "Лучший результат 90% · повторение через 3 дн." with the review switch. */
  private reviewLine(topic: GrammarTopic, p: GrammarProgress): HTMLElement {
    const box = h("input", { attr: { type: "checkbox" } });
    box.checked = p.review;
    box.addEventListener("change", () => {
      this.ctx.setGrammarReview(topic.id, box.checked);
      this.render();
    });
    const when = p.review && p.card ? ` · повторение ${dueLabel(p.card)}` : "";
    return h("div", { cls: "ew-gr-review" }, [
      p.best !== undefined ? h("span", { cls: "ew-muted ew-small", text: `Лучший результат ${p.best}%${when}` }) : null,
      h("label", { cls: "ew-switch" }, [box, h("span", { text: "Повторять в тренировке" })]),
    ]);
  }

  // ---------- practice ----------

  private startPractice(topic: GrammarTopic): void {
    const queue = pickPractice(topic).map((index) => ({ index, retry: false, card: null }));
    this.go({ kind: "practice", practice: { topic, queue, pos: 0, correct: 0, total: 0, shown: queue.map((q) => q.index) } });
  }

  private get practice(): Practice | null {
    return this.screen.kind === "practice" ? this.screen.practice : null;
  }

  private renderPractice(): void {
    const pr = this.practice;
    if (!pr) return;
    const it = pr.queue[pr.pos];
    const ex = pr.topic.exercises[it.index];
    it.card ??= new ExerciseCard(
      ex,
      (right) => {
        if (!it.retry) {
          pr.total++;
          if (right) pr.correct++;
        }
        if (!right && !it.retry) pr.queue.push({ index: it.index, retry: true, card: null });
        this.renderPractice();
      },
      () => this.focus(),
    );
    const done = it.card.done;
    const firstCount = pr.queue.filter((q) => !q.retry).length;
    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.go({ kind: "topic", topic: pr.topic }), { cls: "ew-btn-icon", icon: "arrow-left", title: "К статье" }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: pr.topic.title }),
          h("span", { cls: "ew-muted ew-small", text: `${Math.min(pr.pos + 1, pr.queue.length)} / ${pr.queue.length}` }),
        ]),
        levelChip(pr.topic.level),
      ]),
      progressBar(Math.min(pr.total, firstCount), firstCount, "ew-bar-thin"),
      h("section", { cls: "ew-card ew-word-card ew-ex-card" }, [
        h("div", { cls: "ew-card-top" }, [
          h("span", { cls: "ew-chip", text: EXERCISE_LABEL[ex.type] }),
          it.retry ? h("span", { cls: "ew-chip", text: "ещё раз" }) : null,
        ]),
        it.card.el,
      ]),
      done
        ? h("footer", { cls: "ew-actions" }, [h("span", { cls: "ew-spacer" }), nextButton("Дальше", () => this.nextExercise())])
        : null,
      keyHint(this.hint(ex.type, done)),
    );
    if (!done && ex.type === "input") it.card.focusInput();
    else this.focus();
  }

  private hint(type: string, done: boolean): string {
    if (done) return "Enter — дальше";
    if (type === "choice") return "1–4 — выбрать";
    if (type === "input") return "Enter — проверить";
    if (type === "order") return "Нажимайте на слова по порядку · Backspace — убрать последнее · Enter — проверить";
    return "Нажмите на слово с ошибкой";
  }

  private nextExercise(): void {
    const pr = this.practice;
    if (!pr) return;
    pr.pos++;
    if (pr.pos < pr.queue.length) {
      this.renderPractice();
      return;
    }
    const progress = this.ctx.recordGrammar(pr.topic.id, { correct: pr.correct, total: pr.total, shown: pr.shown, practice: true });
    this.go({ kind: "result", topic: pr.topic, score: pr.total ? Math.round((pr.correct / pr.total) * 100) : 0, progress });
  }

  private renderResult(): void {
    if (this.screen.kind !== "result") return;
    const { topic, score, progress } = this.screen;
    const next = this.neighbour(topic, 1);
    const message = score >= 90 ? "Отлично! Правило усвоено." : score >= 60 ? "Хорошо. Повторение в тренировке закрепит правило." : "Стоит перечитать статью и пройти ещё раз.";
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: score >= 90 ? "🏆" : score >= 60 ? "💪" : "📚" }),
        h("h2", { cls: "ew-title", text: topic.title }),
        h("div", { cls: "ew-gr-score", text: `${score}%` }),
        h("p", { cls: "ew-muted", text: message }),
        this.reviewLine(topic, progress),
        h("p", { cls: "ew-hint", text: "Повторения приходят всё реже: сначала через пару дней, потом через недели. Так правило переходит в долгую память." }),
        this.daily ? this.dailyActions() : null,
        h("div", { cls: "ew-actions ew-actions-center" }, [
          score < 60 ? button("Перечитать статью", () => this.go({ kind: "topic", topic }), { cls: "ew-btn-secondary", icon: "book-open" }) : null,
          next ? button("Следующая тема", () => this.openTopic(next), { cls: score >= 60 && !this.daily ? "ew-btn-primary" : "ew-btn-secondary", iconAfter: "arrow-right" }) : null,
          button("Все темы", () => this.go({ kind: "list" }), { cls: "ew-btn-ghost", icon: "list" }),
        ]),
      ]),
    );
    this.focus();
  }

  /** End of step 3: "Занятие выполнено" or back to the steps still left. */
  private dailyActions(): HTMLElement {
    const box = h("div", { cls: "ew-actions ew-actions-center" });
    void loadDailyPlan(this.ctx).then((plan) => {
      box.replaceChildren(
        button(plan.done ? "Занятие на сегодня выполнено" : "Вернуться к занятию", () => this.ctx.open("home"), { cls: "ew-btn-primary", icon: plan.done ? "party-popper" : "home" }),
      );
    });
    return box;
  }

  protected onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const pr = this.practice;
    if (!pr) return;
    const card = pr.queue[pr.pos]?.card;
    if (!card) return;
    if (card.handleKey(e)) {
      e.preventDefault();
      return;
    }
    if (e.target instanceof HTMLInputElement && !card.done) return;
    if (card.done && (e.key === "Enter" || e.key === " " || e.key === "ArrowRight")) {
      e.preventDefault();
      this.nextExercise();
    }
  }
}
