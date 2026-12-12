import type { Ctx, Page } from "../controller.ts";
import { dueTopics } from "../grammar.ts";
import { accuracy, dayKey, lastDays, streak, today, type DayStat } from "../data.ts";
import { dailyPlan, type DailyPlan } from "../daily.ts";
import { languageButton } from "./language.ts";
import { openStep } from "./daily-choice.ts";
import { rowKey } from "../quiz.ts";
import { wordStatus } from "../srs.ts";
import { byLevels, LEVEL_INFO, LEVELS, levelsLabel } from "../levels.ts";
import { normalizeWord } from "../table.ts";
import type { Level, Pack, StudyRow } from "../types.ts";
import { countKnown, nextMilestone } from "../vocab.ts";
import { vocabBands, type VocabBand } from "../vocab-test.ts";
import { button, h, icon, progressBar, View } from "./dom.ts";
import { vocabTestCard, VocabTestView } from "./vocab-test.ts";

export class HomeView extends View {
  private ctx: Ctx;
  private vocabBands: VocabBand[];
  private vocabTest: VocabTestView | null = null;

  private focusLanguage: boolean;

  constructor(ctx: Ctx, focusLanguage = false) {
    super("ew-home");
    this.ctx = ctx;
    this.focusLanguage = focusLanguage;
    this.vocabBands = vocabBands(ctx.packs, ctx.i18n);
    this.cleanups.push(ctx.onChange(() => this.render()), () => this.vocabTest?.destroy());
  }

  render(): void {
    if (!this.vocabTest && !this.root.querySelector(".ew-language-options")) void this.draw();
  }

  private async draw(): Promise<void> {
    const [rows, studyRows, own] = await Promise.all([this.ctx.readTrainRows(), this.ctx.readStudyRows(), this.ctx.readOwnPacks()]);
    if (this.vocabTest || !this.root.isConnected || this.root.querySelector(".ew-language-options")) return;
    const data = this.ctx.data;
    const now = new Date();
    const counts = { new: 0, learning: 0, learned: 0 };
    for (const r of rows) counts[wordStatus(data.cards[rowKey(r)])]++;
    const days = streak(data, now);
    const acc = accuracy(data, 7, now);
    const plan = dailyPlan({ data, trainRows: rows, studyRows, packs: [...this.ctx.packs, ...own], grammar: this.ctx.grammar, now });
    const vocab = countKnown({ packs: this.ctx.packs, seen: data.seen, known: data.known, cards: data.cards, rows });

    const language = languageButton(this.ctx, this.root);
    this.setContent(
      h("header", { cls: "ew-header ew-home-header" }, [
        h("div", {}, [
          h("h2", { cls: "ew-title", text: this.ctx.i18n.t("appName") }),
          h("p", { cls: "ew-subtitle", text: this.ctx.i18n.date(now, { weekday: "long", day: "numeric", month: "long" }) }),
        ]),
        language,
        h("div", { cls: "ew-header-side" }, [
          h("span", { cls: `ew-streak ${days ? "is-on" : ""}`, attr: { title: this.ctx.i18n.t("streakTitle") } }, [icon("flame"), h("span", { text: this.ctx.i18n.plural("streakDays", days) })]),
          button("", () => this.ctx.openSettings(), { cls: "ew-btn-icon", icon: "settings", title: this.ctx.i18n.t("settings") }),
        ]),
      ]),
      this.dailyCard(plan, today(data, now), days),
      h("div", { cls: "ew-home-row" }, [this.vocabCard(vocab), this.activityCard(now)]),
      vocabTestCard(this.ctx, this.vocabBands, () => this.startVocabTest()),
      h("nav", { cls: "ew-nav", attr: { "aria-label": this.ctx.i18n.t("sections") } }, [
        this.navItem("learn", "sparkles", this.ctx.i18n.t("newWords"), this.ctx.i18n.t("learnNavDescription")),
        this.grammarNav(now),
        this.navItem("words", "table", this.ctx.i18n.t("wordTable"), this.ctx.i18n.plural("wordsInTraining", rows.length)),
        this.navItem("train", "dumbbell", this.ctx.i18n.t("training"), plan.reviews ? this.ctx.i18n.plural("cardsDue", plan.reviews) : this.ctx.i18n.t("noReviewToday"), plan.reviews),
        this.navItem("materials", "library", this.ctx.i18n.t("materials"), this.ctx.i18n.t("materialsNavDescription")),
      ]),
      this.details([
        h("section", { cls: "ew-card" }, [
          h("h3", { cls: "ew-card-title", text: this.ctx.i18n.t("trainingProgress") }),
          this.statusBar(counts, rows.length),
          h("div", { cls: "ew-tiles ew-tiles-compact" }, [
            this.tile(counts.learned, this.ctx.i18n.t("learnedLower"), "ew-dot-learned"),
            this.tile(counts.learning, this.ctx.i18n.t("learningLower"), "ew-dot-learning"),
            this.tile(counts.new, this.ctx.i18n.t("freshPluralLower"), "ew-dot-new"),
          ]),
          h("p", { cls: "ew-muted ew-small", text: acc === null ? this.ctx.i18n.t("accuracyEmpty") : this.ctx.i18n.t("weeklyAccuracy", { percent: acc }) }),
        ]),
        h("section", { cls: "ew-card" }, [
          h("h3", { cls: "ew-card-title", text: this.ctx.i18n.t("knownByLevel") }),
          this.levelBreakdown(vocab.byLevel),
          h("p", { cls: "ew-hint", text: this.ctx.i18n.t("knownByLevelDescription") }),
        ]),
        this.topics(rows, own),
      ]),
    );
    if (this.focusLanguage) {
      this.focusLanguage = false;
      language.focus({ preventScroll: true });
    }
  }

  private startVocabTest(): void {
    this.vocabTest = new VocabTestView(this.ctx, this.vocabBands, () => {
      this.vocabTest?.destroy();
      this.vocabTest = null;
      this.setContent();
      this.render();
    });
    this.setContent(h("div", { cls: "ew-home-test-language" }, [languageButton(this.ctx, this.root)]));
    this.vocabTest.mount(this.root);
    this.root.closest(".ew-view")?.scrollTo({ top: 0 });
  }

  // ---------- daily lesson ----------

  private dailyCard(plan: DailyPlan, day: DayStat, days: number): HTMLElement {
    if (plan.done) return this.dailyDone(day, days);
    const { reviewDone, wordsDone } = plan;
    const grammarDone = plan.grammarDone || !plan.topic;

    const parts = [
      plan.reviews ? this.ctx.i18n.plural("reviewCount", plan.reviews) : "",
      plan.fresh ? this.ctx.i18n.plural("freshCards", plan.fresh) : "",
      plan.grammar ? this.ctx.i18n.plural("grammarCount", plan.grammar) : "",
    ].filter(Boolean);
    const step1Sub = reviewDone ? (day.reviewed ? this.ctx.i18n.plural("cardsDone", day.reviewed) : this.ctx.i18n.t("nothingToReviewToday")) : parts.join(" · ");
    const step2Sub = wordsDone
      ? plan.found ? this.ctx.i18n.plural("unknownWordsDone", plan.found) : plan.pack ? this.ctx.i18n.t("done") : this.ctx.i18n.t("allPacksComplete")
      : this.ctx.i18n.t("dailyFindChoice", { progress: plan.found ? this.ctx.i18n.t("dailyFoundProgress", { found: plan.found, goal: plan.findGoal }) : this.ctx.i18n.t("dailyFindGoal", { goal: plan.findGoal }) });
    const step3Sub = grammarDone ? this.ctx.i18n.t("newTopicComplete") : this.ctx.i18n.t("chooseNewTopic");

    // The first unfinished step is "now"; the main button starts it.
    const order = [!reviewDone, !wordsDone, plan.grammarStep && !grammarDone];
    const current = order.findIndex(Boolean) + 1;
    const state = (n: number, done: boolean) => (done ? "done" : n === current ? "current" : "next") as "done" | "current" | "next";
    // Reviews start at once; new words and grammar first ask what to take, in a small window.
    const go = (n: number) => openStep(this.ctx, this.root, plan, n);
    // A finished step opens its section as usual (extra practice, other dictionaries) instead of the lesson.
    const open = (n: number, done: boolean) => () => {
      if (!done) go(n);
      else this.ctx.open(n === 1 ? "train" : n === 2 ? "learn" : "grammar");
    };
    const steps = plan.grammarStep ? 3 : 2;
    const doneSteps = [reviewDone, wordsDone, grammarDone].slice(0, steps).filter(Boolean).length;
    const link = (done: boolean) => h("span", { cls: `ew-daily-link ${done ? "is-done" : ""}`, attr: { "aria-hidden": "true" } });
    const labels = ["", this.ctx.i18n.t("startLesson"), this.ctx.i18n.t("lessonStepTwo"), this.ctx.i18n.t("lessonStepThree")];

    return h("section", { cls: `ew-card ew-daily ${steps === 3 ? "has-3" : ""}` }, [
      h("div", { cls: "ew-daily-head" }, [
        h("div", { cls: "ew-daily-title" }, [icon("calendar-check"), h("span", { text: this.ctx.i18n.t("dailyLesson") })]),
        h("span", { cls: "ew-chip ew-daily-time" }, [icon("clock"), h("span", { text: this.ctx.i18n.t("aboutMinutes", { minutes: plan.minutes }) })]),
      ]),
      h("div", { cls: "ew-daily-steps" }, [
        this.step(1, "repeat", this.ctx.i18n.t("review"), step1Sub, state(1, reviewDone), open(1, reviewDone)),
        link(reviewDone),
        this.step(2, "sparkles", this.ctx.i18n.t("newWords"), step2Sub, state(2, wordsDone), open(2, wordsDone)),
        plan.grammarStep ? link(wordsDone) : null,
        plan.grammarStep ? this.step(3, "book-open", this.ctx.i18n.t("grammar"), step3Sub, state(3, grammarDone), open(3, grammarDone)) : null,
      ]),
      h("div", { cls: "ew-daily-foot" }, [
        h("div", { cls: "ew-daily-progress", attr: { "aria-label": this.ctx.i18n.t("stepsCompleted", { done: doneSteps, total: steps }) } }, Array.from({ length: steps }, (_, i) => h("span", { cls: i < doneSteps ? "is-on" : "" }))),
        button(current === 1 && plan.started ? this.ctx.i18n.t("continueLesson") : labels[current], () => go(current), { cls: "ew-btn-primary ew-daily-go", icon: "play" }),
      ]),
    ]);
  }

  private step(n: number, iconName: string, title: string, sub: string, state: "done" | "current" | "next", onClick: () => void): HTMLElement {
    const label = state === "done" ? this.ctx.i18n.t("doneLower") : state === "current" ? this.ctx.i18n.t("now") : this.ctx.i18n.t("laterStep");
    const b = h("button", { cls: `ew-daily-step is-${state}`, attr: { type: "button", "aria-label": this.ctx.i18n.t("stepAccessible", { step: n, title: title, status: label, detail: sub }) } }, [
      h("span", { cls: "ew-daily-num" }, [state === "done" ? icon("check") : icon(iconName)]),
      h("span", { cls: "ew-daily-step-text" }, [
        h("span", { cls: "ew-daily-step-top" }, [h("span", { cls: "ew-daily-step-title", text: title }), h("span", { cls: "ew-daily-state", text: label })]),
        h("span", { cls: "ew-daily-step-sub", text: sub }),
      ]),
    ]);
    b.addEventListener("click", onClick);
    return b;
  }

  private dailyDone(day: DayStat, days: number): HTMLElement {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 52 52");
    svg.setAttribute("class", "ew-check-anim");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = '<circle cx="26" cy="26" r="24"/><path d="M15 27 l7 7 l15 -15"/>';
    const total = day.reviewed + (day.quizzed ?? 0);
    return h("section", { cls: "ew-card ew-daily is-done" }, [
      h("div", { cls: "ew-daily-done" }, [
        svg as unknown as HTMLElement,
        h("div", { cls: "ew-daily-done-text" }, [
          h("div", { cls: "ew-daily-done-title", text: this.ctx.i18n.t("dailyComplete") }),
          h("div", { cls: "ew-muted", text: total ? this.ctx.i18n.plural("todayCompleteCount", total) : this.ctx.i18n.t("nothingPlannedToday") }),
          days ? h("span", { cls: "ew-streak is-on ew-daily-streak" }, [icon("flame"), h("span", { text: this.ctx.i18n.plural("daysInARow", days) })]) : null,
        ]),
      ]),
      h("div", { cls: "ew-daily-more" }, [
        button(this.ctx.i18n.t("moreWords"), () => this.ctx.open("learn"), { cls: "ew-btn-secondary", icon: "sparkles" }),
        button(this.ctx.i18n.t("grammar"), () => this.ctx.open("grammar"), { cls: "ew-btn-secondary", icon: "book-open" }),
      ]),
    ]);
  }

  /** Statistics and topics, folded away so the page reads at a glance. */
  private details(children: HTMLElement[]): HTMLElement {
    const settings = this.ctx.data.settings;
    const el = h("details", { cls: "ew-more" }, [
      h("summary", { cls: "ew-more-summary" }, [icon("bar-chart-3"), h("span", { text: this.ctx.i18n.t("statsAndDictionaries") }), icon("chevron-down", "ew-icon ew-more-chevron")]),
      h("div", { cls: "ew-more-body" }, children),
    ]);
    el.open = settings.homeDetails;
    el.addEventListener("toggle", () => {
      if (settings.homeDetails === el.open) return;
      settings.homeDetails = el.open;
      this.ctx.persist();
    });
    return el;
  }

  // ---------- known words ----------

  private vocabCard(c: ReturnType<typeof countKnown>): HTMLElement {
    if (c.known === 0 && c.learning === 0) {
      return h("section", { cls: "ew-card ew-vocab ew-vocab-empty" }, [
        h("div", { cls: "ew-vocab-head" }, [icon("book-open-check"), h("span", { cls: "ew-card-title", text: this.ctx.i18n.t("knownWords") })]),
        h("div", { cls: "ew-vocab-q", text: "0" }),
        h("p", { cls: "ew-muted", text: this.ctx.i18n.t("knownWordsEmpty") }),
        h("div", { cls: "ew-vocab-foot" }, [h("span"), button(this.ctx.i18n.t("takeQuiz"), () => this.ctx.open("learn"), { cls: "ew-btn-primary", icon: "sparkles" })]),
      ]);
    }

    const history = this.recordHistory(c.known);
    const weekAgo = this.historyAt(history, 7);
    const delta = weekAgo === null ? null : c.known - weekAgo;
    const yesterday = this.historyAt(history, 1);
    const { prev, next } = nextMilestone(c.known);
    const reached = yesterday !== null && yesterday < prev && c.known >= prev;

    const number = h("span", { cls: "ew-vocab-num", text: "0" });
    this.countUp(number, yesterday ?? 0, c.known);

    return h("section", { cls: `ew-card ew-vocab ${reached ? "is-levelup" : ""}` }, [
      h("div", { cls: "ew-vocab-head" }, [
        icon("book-open-check"),
        h("span", { cls: "ew-card-title", text: this.ctx.i18n.t("knownWords") }),
        reached ? h("span", { cls: "ew-chip ew-chip-ok ew-levelup" }, [icon("party-popper"), h("span", { text: this.ctx.i18n.t("goalReached", { goal: prev }) })]) : null,
      ]),
      h("div", { cls: "ew-vocab-main" }, [
        h("div", { cls: "ew-vocab-big" }, [number, h("span", { cls: "ew-vocab-unit", text: this.ctx.i18n.plural("wordUnit", c.known) })]),
        delta !== null && delta !== 0
          ? h("span", { cls: `ew-vocab-delta ${delta > 0 ? "is-up" : "is-down"}` }, [icon(delta > 0 ? "trending-up" : "trending-down"), h("span", { text: this.ctx.i18n.t("weeklyChange", { sign: delta > 0 ? "+" : "−", count: Math.abs(delta) }) })])
          : null,
        this.sparkline(history),
      ]),
      c.learning ? h("div", { cls: "ew-muted", text: this.ctx.i18n.plural("moreLearning", c.learning) }) : null,
      next
        ? h("div", { cls: "ew-goal" }, [
            h("div", { cls: "ew-goal-text" }, [h("span", { cls: "ew-muted", text: this.ctx.i18n.t("wordGoal", { goal: next }) }), h("strong", { text: this.ctx.i18n.t("goalRemaining", { count: next - c.known }) })]),
            progressBar(c.known - prev, next - prev, "ew-goal-bar"),
          ])
        : null,
    ]);
  }

  /** Known words per CEFR level as small bars. */
  private levelBreakdown(byLevel: Record<Level, number>): HTMLElement {
    const max = Math.max(1, ...LEVELS.map((l) => byLevel[l]));
    return h("div", { cls: "ew-lvbars", attr: { role: "img", "aria-label": LEVELS.map((l) => `${LEVEL_INFO[l].label}: ${byLevel[l]}`).join(", ") } }, LEVELS.map((l) =>
      h("div", { cls: `ew-lvbar ew-lv-${l.toLowerCase()}` }, [
        h("div", { cls: "ew-lvbar-track" }, [h("div", { cls: "ew-lvbar-fill", style: { height: `${byLevel[l] ? Math.max(8, (byLevel[l] / max) * 100) : 0}%` } })]),
        h("span", { cls: "ew-lvbar-count", text: String(byLevel[l]) }),
        h("span", { cls: "ew-lvbar-label", text: LEVEL_INFO[l].label }),
      ]),
    ));
  }

  /** Stores today's count and returns the whole history. */
  private recordHistory(words: number): Record<string, number> {
    const history = this.ctx.data.knownHistory;
    const key = dayKey();
    if (history[key] !== words) {
      history[key] = words;
      this.ctx.persist();
    }
    return history;
  }

  /** The latest recorded count at least `daysAgo` days old. */
  private historyAt(history: Record<string, number>, daysAgo: number): number | null {
    const limit = new Date();
    limit.setDate(limit.getDate() - daysAgo);
    const cut = dayKey(limit);
    const keys = Object.keys(history).filter((k) => k <= cut).sort();
    return keys.length ? history[keys[keys.length - 1]] : null;
  }

  private countUp(el: HTMLElement, from: number, to: number): void {
    const fmt = (n: number) => this.ctx.i18n.number(n);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || from === to) {
      el.textContent = fmt(to);
      return;
    }
    const start = performance.now();
    const ms = 900;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const eased = 1 - (1 - k) ** 3;
      el.textContent = fmt(Math.round((from + (to - from) * eased) / 10) * 10);
      if (k < 1) requestAnimationFrame(step);
      else el.textContent = fmt(to);
    };
    requestAnimationFrame(step);
  }

  /** Last 30 days of the known-words count. */
  private sparkline(history: Record<string, number>): HTMLElement | null {
    const points = lastDays(this.ctx.data, 30).map(({ key }) => history[key]).filter((v): v is number => typeof v === "number");
    if (points.length < 2) return null;
    const w = 120;
    const hgt = 32;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = Math.max(1, max - min);
    const xy = points.map((v, i) => [(i / (points.length - 1)) * w, hgt - 3 - ((v - min) / span) * (hgt - 6)]);
    const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`);
    svg.setAttribute("class", "ew-spark");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", this.ctx.i18n.t("knownGrowth"));
    svg.innerHTML = `<path d="${line} L${w},${hgt} L0,${hgt} Z" class="ew-spark-area"/><path d="${line}" class="ew-spark-line"/><circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="3" class="ew-spark-dot"/>`;
    return svg as unknown as HTMLElement;
  }

  private grammarNav(now: Date): HTMLElement {
    const topics = this.ctx.grammar;
    const done = topics.filter((t) => this.ctx.data.grammar[t.id]?.practicedAt).length;
    const due = dueTopics(topics, this.ctx.data.grammar, now).length;
    const desc = !topics.length
      ? this.ctx.i18n.t("grammarNavDescription")
      : this.ctx.i18n.plural("grammarDoneCount", topics.length, { done: done, suffix: due ? this.ctx.i18n.t("topicsDueSuffix", { count: due }) : "" });
    return this.navItem("grammar", "book-open", this.ctx.i18n.t("grammar"), desc, due);
  }

  private navItem(page: Page, iconName: string, title: string, desc: string, badge = 0): HTMLElement {
    const b = h("button", { cls: "ew-nav-item", attr: { type: "button" } }, [
      h("span", { cls: "ew-nav-icon" }, [icon(iconName)]),
      h("span", { cls: "ew-nav-text" }, [h("span", { cls: "ew-nav-title", text: title }), h("span", { cls: "ew-nav-desc", text: desc })]),
      badge ? h("span", { cls: "ew-badge", text: String(badge) }) : null,
      icon("chevron-right", "ew-icon ew-nav-chevron"),
    ]);
    b.addEventListener("click", () => this.ctx.open(page));
    return b;
  }

  private statusBar(counts: Record<"new" | "learning" | "learned", number>, total: number): HTMLElement {
    const seg = (n: number, cls: string) => (n ? h("div", { cls: `ew-seg ${cls}`, style: { flex: String(n) }, attr: { title: String(n) } }) : null);
    return h("div", { cls: "ew-stack", attr: { role: "img", "aria-label": this.ctx.i18n.t("trainingStatus", { learned: counts.learned, learning: counts.learning, fresh: counts.new }) } }, total
      ? [seg(counts.learned, "ew-dot-learned"), seg(counts.learning, "ew-dot-learning"), seg(counts.new, "ew-dot-new")]
      : [h("div", { cls: "ew-seg ew-seg-empty", style: { flex: "1" } })]);
  }

  private tile(value: number, label: string, dot: string): HTMLElement {
    return h("div", { cls: "ew-tile" }, [
      h("div", { cls: "ew-tile-value", text: String(value) }),
      h("div", { cls: "ew-tile-label" }, [h("span", { cls: `ew-dot ${dot}` }), h("span", { text: label })]),
    ]);
  }

  /** Last two weeks: reviews plus new words tested, today highlighted. */
  private activityCard(now: Date): HTMLElement {
    const list = lastDays(this.ctx.data, 14);
    const amount = (stat?: DayStat) => (stat?.reviewed ?? 0) + (stat?.quizzed ?? 0);
    const max = Math.max(1, ...list.map((d) => amount(d.stat)));
    const todayN = amount(today(this.ctx.data, now));
    const total = list.reduce((n, d) => n + amount(d.stat), 0);
    const active = list.filter((d) => amount(d.stat) > 0).length;
    const bars = h("div", { cls: "ew-activity" }, list.map(({ date, stat }, i) => {
      const n = amount(stat);
      const isToday = i === list.length - 1;
      const tip = this.ctx.i18n.t("activityDayDetails", { date: this.ctx.i18n.date(date, { day: "numeric", month: "short" }), reviews: this.ctx.i18n.plural("reviewCount", stat?.reviewed ?? 0), newWords: this.ctx.i18n.plural("newWordCount", stat?.quizzed ?? 0) });
      return h("div", { cls: `ew-act-col ${isToday ? "is-today" : ""}`, attr: { title: tip } }, [
        h("div", { cls: "ew-act-track" }, [
          h("div", { cls: `ew-act-bar ${n ? "" : "is-zero"}`, style: { height: `${n ? Math.max(8, (n / max) * 100) : 4}%`, "animation-delay": `${i * 25}ms` } }),
        ]),
        h("span", { cls: "ew-act-label", text: this.ctx.i18n.date(date, { weekday: "short" }).slice(0, 2) }),
      ]);
    }));
    return h("section", { cls: "ew-card ew-act-card" }, [
      h("div", { cls: "ew-act-head" }, [
        h("span", { cls: "ew-act-title" }, [icon("activity"), h("span", { cls: "ew-card-title", text: this.ctx.i18n.t("activity") })]),
        h("span", { cls: `ew-chip ${todayN ? "ew-chip-accent" : ""}`, text: this.ctx.i18n.t("activityToday", { count: todayN }) }),
      ]),
      bars,
      h("div", { cls: "ew-muted ew-small", text: total ? this.ctx.i18n.plural("activitySummary", total, { days: active }) : this.ctx.i18n.t("activityEmpty") }),
    ]);
  }

  private topics(rows: StudyRow[], own: Pack[]): HTMLElement {
    const inStudy = new Set(rows.map((r) => normalizeWord(r.word)));
    const known = new Set(this.ctx.data.known);
    return h("section", { cls: "ew-card" }, [
      h("div", { cls: "ew-card-head" }, [
        h("h3", { cls: "ew-card-title" }, [
          h("span", { text: this.ctx.i18n.t("topics") }),
          h("button", { cls: "ew-levels-link", text: `· ${levelsLabel(this.ctx.data.settings.levels, this.ctx.i18n)}`, attr: { type: "button", title: this.ctx.i18n.t("chooseWordLevel") }, on: { click: () => this.ctx.open("learn") } }),
        ]),
      ]),
      h("div", { cls: "ew-topic-list" }, [...own, ...this.ctx.packs].map((pack) => {
        const seen = new Set(this.ctx.data.seen[pack.id] ?? []);
        const words = byLevels(pack.words, this.ctx.data.settings.levels);
        const done = words.filter((w) => {
          const k = normalizeWord(w.word);
          return seen.has(k) || known.has(k) || (!pack.own && inStudy.has(k));
        }).length;
        const rowEl = h("button", { cls: "ew-topic-row", attr: { type: "button" } }, [
          h("span", { cls: "ew-topic-emoji", text: pack.emoji }),
          h("span", { cls: "ew-topic-row-main" }, [
            h("span", { cls: "ew-topic-row-title" }, [h("span", { text: pack.title })]),
            progressBar(done, words.length),
          ]),
          h("span", { cls: "ew-muted ew-small ew-nowrap", text: `${done} / ${words.length}` }),
        ]);
        rowEl.addEventListener("click", () => this.ctx.open("learn"));
        return rowEl;
      })),
    ]);
  }
}
