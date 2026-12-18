import type { Ctx, PageIntent } from "../controller.ts";
import { dailyTopic, loadDailyPlan } from "../daily.ts";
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
import { withoutAccents } from "../search.ts";
import { dueLabel } from "../srs.ts";
import { button, h, icon, inline, keyHint, levelChip, levelPicker, nextButton, progressBar, View, speakButton } from "./dom.ts";
import { ExerciseCard, exerciseLabel } from "./exercise.ts";
import { addHints } from "./hints.ts";
import { grammarKeyPoints } from "./grammar-key-points.ts";
import { contrastsOf, type Contrast } from "../contrasts.ts";
import { DIALOGUES, exampleSpeech, plainEnglish } from "../dialogues.ts";
import { pictureGrid } from "./picture.ts";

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
  missed: number[];
}

type Screen = { kind: "list" } | { kind: "topic"; topic: GrammarTopic } | { kind: "practice"; practice: Practice } | { kind: "result"; topic: GrammarTopic; score: number; progress: GrammarProgress };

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
    // Daily lesson: the topic picked in the "Грамматика" window, or the next one in order.
    const topic = intent.topic
      ? ctx.grammar.find((t) => t.id === intent.topic)
      : this.daily
        ? dailyTopic(ctx.grammar, ctx.data) ?? undefined
        : undefined;
    if (topic) this.screen = intent.practice ? this.practiceScreen(topic) : { kind: "topic", topic };
  }

  render(): void {
    const s = this.screen;
    if (s.kind === "list") this.renderList();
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
      this.setContent(this.listHeader(), h("section", { cls: "ew-card ew-empty" }, [h("div", { cls: "ew-done-emoji", text: "📚" }), h("p", { text: this.ctx.i18n.t("grammarEmpty") })]));
      return;
    }
    const levels = new Set(this.levels());
    const fold = (text: string) => this.ctx.i18n.language === "ru" ? text.toLowerCase() : withoutAccents(text.toLowerCase());
    const q = fold(this.query.trim());
    const shown = all.filter(
      (t) =>
        levels.has(t.level) &&
        (this.category === "all" || t.category === this.category) &&
        (!q || fold(`${t.title} ${t.titleEn} ${t.summary}`).includes(q)),
    );
    const due = dueTopics(all, this.ctx.data.grammar);
    const next = all.find((t) => levels.has(t.level) && !this.progress(t.id)?.practicedAt);

    const search = h("input", { cls: "ew-input ew-search", attr: { type: "search", placeholder: this.ctx.i18n.t("searchGrammarPlaceholder"), "aria-label": this.ctx.i18n.t("searchGrammar") } });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.renderList();
      const again = this.root.querySelector<HTMLInputElement>(".ew-search");
      again?.focus();
      again?.setSelectionRange(again.value.length, again.value.length);
    });

    const chips = h("div", { cls: "ew-chip-row", attr: { role: "group", "aria-label": this.ctx.i18n.t("section") } }, [
      this.categoryChip("all", this.ctx.i18n.t("all")),
      ...CATEGORIES.filter((c) => all.some((t) => t.category === c && levels.has(t.level))).map((c) => this.categoryChip(c, this.ctx.i18n.t(CATEGORY_LABEL[c]))),
    ]);

    const sections = LEVELS.filter((l) => levels.has(l)).map((level) => {
      const topics = shown.filter((t) => t.level === level);
      if (!topics.length) return null;
      const inLevel = all.filter((t) => t.level === level);
      const done = inLevel.filter((t) => this.progress(t.id)?.practicedAt).length;
      return h("section", { cls: "ew-gr-level" }, [
        h("div", { cls: "ew-section-head" }, [
          h("h3", { cls: "ew-section-title" }, [levelChip(this.ctx.i18n, level), h("span", { text: this.ctx.i18n.t(LEVEL_INFO[level].name) })]),
          h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("topicsDone", { done: done, total: inLevel.length }) }),
        ]),
        h("div", { cls: "ew-gr-list" }, topics.map((t) => this.topicRow(t))),
      ]);
    });

    this.setContent(
      this.listHeader(),
      due.length
        ? h("div", { cls: "ew-banner ew-gr-due" }, [
            icon("rotate-ccw"),
            h("div", { cls: "ew-banner-text" }, [
              h("strong", { text: this.ctx.i18n.plural("grammarTopicsDue", due.length) }),
              h("span", { cls: "ew-muted", text: this.ctx.i18n.t("grammarInTraining") }),
            ]),
            button(this.ctx.i18n.t("training"), () => this.ctx.open("train"), { cls: "ew-btn-primary", icon: "dumbbell" }),
          ])
        : null,
      next && !q && this.category === "all"
        ? h("button", { cls: "ew-card ew-gr-next", attr: { type: "button" }, on: { click: () => this.go({ kind: "topic", topic: next }) } }, [
            h("span", { cls: "ew-nav-icon" }, [icon("play")]),
            h("span", { cls: "ew-nav-text" }, [
              h("span", { cls: "ew-nav-desc", text: this.progress(next.id)?.readAt ? this.ctx.i18n.t("continue") : this.ctx.i18n.t("nextTopic") }),
              h("span", { cls: "ew-nav-title", text: next.title }),
            ]),
            levelChip(this.ctx.i18n, next.level),
            icon("chevron-right", "ew-icon ew-nav-chevron"),
          ])
        : null,
      levelPicker(this.ctx.i18n, this.levels(), this.ctx.i18n.t("topicLevel"), (l) => {
        this.ctx.data.settings.grammarLevels = l;
        this.ctx.persist();
        this.renderList();
      }),
      h("div", { cls: "ew-gr-filters" }, [search, chips]),
      ...(shown.length ? sections : [h("p", { cls: "ew-muted ew-center", text: this.ctx.i18n.t("nothingFound") })]),
    );
  }

  private listHeader(): HTMLElement {
    const all = this.ctx.grammar;
    const done = all.filter((t) => this.progress(t.id)?.practicedAt).length;
    return h("header", { cls: "ew-header" }, [
      h("div", {}, [
        h("h2", { cls: "ew-title", text: this.ctx.i18n.t("grammar") }),
        h("p", { cls: "ew-subtitle", text: this.ctx.i18n.t("grammarDescription") }),
      ]),
      all.length ? h("div", { cls: "ew-header-side" }, [h("span", { cls: "ew-chip", text: this.ctx.i18n.t("topicProgress", { done: done, total: all.length }) })]) : null,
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
    if (st === "due") return this.ctx.i18n.t("reviewActionLower");
    if (st === "practiced") return p?.review && p.card ? `${p.best ?? 0}% · ${dueLabel(p.card, undefined, this.ctx.i18n)}` : `${p?.best ?? 0}%`;
    if (st === "read") return this.ctx.i18n.t("readLower");
    return "";
  }

  private topicRow(t: GrammarTopic): HTMLElement {
    const p = this.progress(t.id);
    const st = topicStatus(p);
    const b = h("button", { cls: `ew-gr-row is-${st}`, attr: { type: "button" } }, [
      h("span", { cls: "ew-gr-status", attr: { title: { new: this.ctx.i18n.t("grammarNew"), read: this.ctx.i18n.t("grammarRead"), practiced: this.ctx.i18n.t("grammarDone"), due: this.ctx.i18n.t("due") }[st] } }, [icon(STATUS_ICON[st])]),
      h("span", { cls: "ew-gr-text" }, [
        h("span", { cls: "ew-gr-title" }, [h("span", { text: t.title }), t.titleEn && t.titleEn !== t.title ? h("span", { cls: "ew-gr-en", text: t.titleEn, attr: { lang: "en" } }) : null]),
        t.summary ? inline(t.summary, "ew-gr-summary") : null,
      ]),
      h("span", { cls: "ew-gr-side ew-small", text: this.statusText(t, p) }),
    ]);
    b.addEventListener("click", () => this.go({ kind: "topic", topic: t }));
    return b;
  }

  // ---------- article ----------

  private neighbour(topic: GrammarTopic, step: 1 | -1): GrammarTopic | null {
    const list = this.ctx.grammar;
    const i = list.findIndex((t) => t.id === topic.id);
    return list[i + step] ?? null;
  }

  private async renderTopic(topic: GrammarTopic): Promise<void> {
    const { language } = this.ctx.i18n;
    this.ctx.markGrammarRead(topic.id);
    const p = this.progress(topic.id);
    const article = h("div", { cls: "ew-article markdown-rendered" });
    const prev = this.neighbour(topic, -1);
    const next = this.neighbour(topic, 1);
    const n = Math.min(10, topic.exercises.filter((exercise) => !exercise.unavailable).length);

    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.go({ kind: "list" }), { cls: "ew-btn-icon", icon: "arrow-left", title: this.ctx.i18n.t("allTopics") }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: this.daily ? this.ctx.i18n.t("grammarLesson") : this.ctx.i18n.t("grammar") }),
          h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.t(CATEGORY_LABEL[topic.category]) }),
        ]),
        levelChip(this.ctx.i18n, topic.level),
      ]),
      h("section", { cls: "ew-gr-hero" }, [
        h("h2", { cls: "ew-title", text: topic.title }),
        topic.titleEn && topic.titleEn !== topic.title ? h("div", { cls: "ew-gr-en ew-gr-hero-en", text: topic.titleEn, attr: { lang: "en" } }) : null,
        topic.summary ? addHints(inline(topic.summary, "ew-subtitle", "p"), language) : null,
      ]),
      topic.pictures?.length ? h("section", { cls: "ew-gr-pictures" }, [
        h("h3", { cls: "ew-section-title", text: this.ctx.i18n.t("grammarPictures") }),
        pictureGrid(topic.pictures),
      ]) : null,
      topic.article ? article : h("p", { cls: "ew-muted", text: this.ctx.i18n.t("grammarArticleUnavailable") }),
      this.dialogueCard(topic),
      topic.keyPoints.length ? h("section", { cls: "ew-card ew-gr-key" }, [
        h("h3", { cls: "ew-card-title" }, [icon("list-checks"), h("span", { text: this.ctx.i18n.t("keyPoints") })]),
        grammarKeyPoints(topic, language),
      ]) : null,
      ...contrastsOf(topic.id).slice(0, 2).map((contrast) => this.contrastCard(contrast, topic)),
      n ? h("section", { cls: "ew-card ew-start ew-gr-cta" }, [
        h("p", { cls: "ew-strong", text: this.ctx.i18n.plural("grammarExerciseCount", n) }),
        h("p", { cls: "ew-muted", text: this.ctx.i18n.t("grammarPracticeDescription") }),
        p?.practicedAt ? this.reviewLine(topic, p) : null,
        button(p?.practicedAt ? this.ctx.i18n.t("tryAgain") : this.ctx.i18n.t("startGrammarPractice"), () => this.startPractice(topic), { cls: "ew-btn-primary ew-btn-lg", icon: "play" }),
      ]) : null,
      h("footer", { cls: "ew-gr-pager" }, [
        prev ? button(prev.title, () => this.openTopic(prev), { cls: "ew-btn-ghost", icon: "chevron-left" }) : h("span"),
        next ? button(next.title, () => this.openTopic(next), { cls: "ew-btn-ghost", iconAfter: "chevron-right" }) : h("span"),
      ]),
    );
    this.focus();
    this.articleCleanup?.();
    if (!topic.article) return;
    const cleanup = await this.ctx.renderMarkdown(topic.article, article);
    if (!article.isConnected) {
      cleanup();
      return;
    }
    this.articleCleanup = cleanup;
    addHints(article, language);
    this.addExampleAudio(article);
  }

  /** A button to hear the English sentence after every example in the article. */
  private addExampleAudio(article: HTMLElement): void {
    for (const item of article.querySelectorAll("li")) {
      const english = item.querySelector("ul, ol") ? null : exampleSpeech(item.textContent ?? "");
      const listen = english ? speakButton(this.ctx, english) : null;
      if (listen) (item.querySelector("p") ?? item).append(" ", listen);
    }
  }

  /** A short conversation that uses the rule, with its translation. */
  private dialogueCard(topic: GrammarTopic): HTMLElement | null {
    const { i18n } = this.ctx;
    const lines = DIALOGUES[topic.id];
    if (!lines) return null;
    const { language } = i18n;
    return h("section", { cls: "ew-card ew-gr-dialogue" }, [
      h("div", { cls: "ew-dialogue-head" }, [
        h("h3", { cls: "ew-card-title" }, [icon("messages-square"), h("span", { text: i18n.t("miniDialogue") })]),
        this.ctx.data.settings.tts
          ? button(i18n.t("listenDialogue"), () => this.ctx.speak(lines.map(({ en }) => plainEnglish(en)).join(" ")), { cls: "ew-btn-ghost", icon: "volume-2" })
          : null,
      ]),
      h("ol", { cls: "ew-dialogue" }, lines.map((line) => {
        const english = inline(line.en, "ew-dialogue-en");
        english.lang = "en";
        return h("li", {}, [
          h("div", { cls: "ew-dialogue-line" }, [english, speakButton(this.ctx, plainEnglish(line.en))]),
          h("div", { cls: "ew-muted ew-small", text: line[language] }),
        ]);
      })),
    ]);
  }

  /** "Don't mix up": the rules side by side, with links to their topics. */
  private contrastCard(contrast: Contrast, topic: GrammarTopic): HTMLElement {
    const { i18n } = this.ctx;
    return h("section", { cls: "ew-card ew-gr-contrast" }, [
      h("h3", { cls: "ew-card-title" }, [icon("git-compare"), h("span", { text: i18n.t("dontMixUp") })]),
      h("ul", { cls: "ew-contrast" }, contrast.sides.map((side) => {
        const other = side.topic === topic.id ? null : this.ctx.grammar.find((t) => t.id === side.topic);
        const label = other
          ? button(side.label, () => this.openTopic(other), { cls: "ew-contrast-link", iconAfter: "arrow-right", title: other.title })
          : h("strong", { text: side.label });
        label.lang = "en";
        const example = inline(side.example, "ew-contrast-example");
        example.lang = "en";
        return h("li", { cls: other ? "" : "is-current" }, [label, example, h("span", { cls: "ew-muted ew-small", text: side.when[i18n.language] })]);
      })),
      button(i18n.t("practiseDifference"), () => this.ctx.open("train", { contrast: contrast.id }), { cls: "ew-btn-secondary", icon: "shuffle" }),
    ]);
  }

  private openTopic(t: GrammarTopic): void {
    this.go({ kind: "topic", topic: t });
  }

  /** "Лучший результат 90% · повторение через 3 дн." with the review switch. */
  private reviewLine(topic: GrammarTopic, p: GrammarProgress): HTMLElement {
    const box = h("input", { attr: { type: "checkbox" } });
    box.checked = p.review;
    box.addEventListener("change", () => {
      this.ctx.setGrammarReview(topic.id, box.checked);
      this.render();
    });
    const when = p.review && p.card ? this.ctx.i18n.t("grammarReviewSuffix", { when: dueLabel(p.card, undefined, this.ctx.i18n) }) : "";
    return h("div", { cls: "ew-gr-review" }, [
      p.best !== undefined ? h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("grammarBest", { percent: p.best, when: when }) }) : null,
      h("label", { cls: "ew-switch" }, [box, h("span", { text: this.ctx.i18n.t("includeGrammarInTraining") })]),
    ]);
  }

  // ---------- practice ----------

  private startPractice(topic: GrammarTopic): void {
    this.go(this.practiceScreen(topic));
  }

  private practiceScreen(topic: GrammarTopic): Screen {
    const queue = pickPractice(topic, this.progress(topic.id)?.missed).map((index) => ({ index, retry: false, card: null }));
    if (!queue.length) return { kind: "topic", topic };
    return { kind: "practice", practice: { topic, queue, pos: 0, correct: 0, total: 0, shown: queue.map((q) => q.index), missed: [] } };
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
      this.ctx.i18n, ex,
      (right) => {
        if (!it.retry) {
          pr.total++;
          if (right) pr.correct++;
          else pr.missed.push(it.index);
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
        button("", () => this.go({ kind: "topic", topic: pr.topic }), { cls: "ew-btn-icon", icon: "arrow-left", title: this.ctx.i18n.t("backToArticle") }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: pr.topic.title }),
          h("span", { cls: "ew-muted ew-small", text: `${Math.min(pr.pos + 1, pr.queue.length)} / ${pr.queue.length}` }),
        ]),
        levelChip(this.ctx.i18n, pr.topic.level),
      ]),
      progressBar(Math.min(pr.total, firstCount), firstCount, "ew-bar-thin"),
      h("section", { cls: "ew-card ew-word-card ew-ex-card" }, [
        h("div", { cls: "ew-card-top" }, [
          h("span", { cls: "ew-chip", text: this.ctx.i18n.t(exerciseLabel(ex)) }),
          it.retry ? h("span", { cls: "ew-chip", text: this.ctx.i18n.t("againLower") }) : null,
        ]),
        it.card.el,
      ]),
      done
        ? h("footer", { cls: "ew-actions" }, [h("span", { cls: "ew-spacer" }), nextButton(this.ctx.i18n.t("next"), () => this.nextExercise())])
        : null,
      this.hint(ex.type, done),
    );
    if (!done && ex.type === "input") it.card.focusInput();
    else this.focus();
  }

  private hint(type: string, done: boolean): HTMLElement | null {
    const i18n = this.ctx.i18n;
    if (done) return keyHint(i18n, ["keyNext"]);
    if (type === "choice" || type === "picture") return keyHint(i18n, ["keyChoose"]);
    if (type === "input") return keyHint(i18n, ["keyCheck"]);
    if (type === "order") return keyHint(i18n, ["keyUndo", "keyCheck"], "tapWordsInOrder");
    return keyHint(i18n, [], "tapMistake");
  }

  private nextExercise(): void {
    const pr = this.practice;
    if (!pr) return;
    pr.pos++;
    if (pr.pos < pr.queue.length) {
      this.renderPractice();
      return;
    }
    const progress = this.ctx.recordGrammar(pr.topic.id, { correct: pr.correct, total: pr.total, shown: pr.shown, missed: pr.missed, practice: true });
    this.go({ kind: "result", topic: pr.topic, score: pr.total ? Math.round((pr.correct / pr.total) * 100) : 0, progress });
  }

  private renderResult(): void {
    if (this.screen.kind !== "result") return;
    const { topic, score, progress } = this.screen;
    const next = this.neighbour(topic, 1);
    const message = score >= 90 ? this.ctx.i18n.t("grammarGreat") : score >= 60 ? this.ctx.i18n.t("grammarGood") : this.ctx.i18n.t("grammarNeedsPractice");
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: score >= 90 ? "🏆" : score >= 60 ? "💪" : "📚" }),
        h("h2", { cls: "ew-title", text: topic.title }),
        h("div", { cls: "ew-gr-score", text: `${score}%` }),
        h("p", { cls: "ew-muted", text: message }),
        this.reviewLine(topic, progress),
        h("p", { cls: "ew-hint", text: this.ctx.i18n.t("grammarSpacing") }),
        this.daily ? this.dailyActions() : null,
        h("div", { cls: "ew-actions ew-actions-center" }, [
          score < 60 ? button(this.ctx.i18n.t("rereadArticle"), () => this.go({ kind: "topic", topic }), { cls: "ew-btn-secondary", icon: "book-open" }) : null,
          next ? button(this.ctx.i18n.t("nextTopic"), () => this.openTopic(next), { cls: score >= 60 && !this.daily ? "ew-btn-primary" : "ew-btn-secondary", iconAfter: "arrow-right" }) : null,
          button(this.ctx.i18n.t("allTopics"), () => this.go({ kind: "list" }), { cls: "ew-btn-ghost", icon: "list" }),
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
        button(plan.done ? this.ctx.i18n.t("dailyComplete") : this.ctx.i18n.t("backToLesson"), () => this.ctx.open("home"), { cls: "ew-btn-primary", icon: plan.done ? "party-popper" : "home" }),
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
