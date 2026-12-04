import type { Ctx, Page } from "../controller.ts";
import { CATEGORY_LABEL, dueTopics, type GrammarTopic } from "../grammar.ts";
import { accuracy, dayKey, lastDays, streak, today, type DayStat } from "../data.ts";
import { dailyPlan, newTopics, remainingWords, type DailyPlan } from "../daily.ts";
import { rowKey } from "../quiz.ts";
import { wordStatus } from "../srs.ts";
import { byLevels, LEVEL_INFO, LEVELS, levelsLabel } from "../levels.ts";
import { normalizeWord } from "../table.ts";
import type { Level, Pack, StudyRow } from "../types.ts";
import { countKnown, nextMilestone } from "../vocab.ts";
import { button, h, icon, levelChip, plural, progressBar, View } from "./dom.ts";

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export class HomeView extends View {
  private ctx: Ctx;
  /** Which list of the daily card is open: dictionaries or grammar topics. */
  private picker_: "pack" | "topic" | null = null;

  constructor(ctx: Ctx) {
    super("ew-home");
    this.ctx = ctx;
    this.cleanups.push(ctx.onChange(() => this.render()));
  }

  render(): void {
    void this.draw();
  }

  private async draw(): Promise<void> {
    const [rows, studyRows, own] = await Promise.all([this.ctx.readTrainRows(), this.ctx.readStudyRows(), this.ctx.readOwnPacks()]);
    const data = this.ctx.data;
    const now = new Date();
    const counts = { new: 0, learning: 0, learned: 0 };
    for (const r of rows) counts[wordStatus(data.cards[rowKey(r)])]++;
    const days = streak(data, now);
    const acc = accuracy(data, 7, now);
    const plan = dailyPlan({ data, trainRows: rows, studyRows, packs: this.ctx.packs, grammar: this.ctx.grammar, isUnlocked: (p) => this.ctx.isUnlocked(p), isTopicUnlocked: (t) => this.ctx.isTopicUnlocked(t), now });
    const vocab = countKnown({ packs: this.ctx.packs, seen: data.seen, known: data.known, cards: data.cards, rows });

    this.setContent(
      h("header", { cls: "ew-header ew-home-header" }, [
        h("div", {}, [
          h("h2", { cls: "ew-title", text: "English Words" }),
          h("p", { cls: "ew-subtitle", text: now.toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long" }) }),
        ]),
        h("div", { cls: "ew-header-side" }, [
          h("span", { cls: `ew-streak ${days ? "is-on" : ""}`, attr: { title: "Дней подряд" } }, [icon("flame"), h("span", { text: `${days} ${plural(days, "день", "дня", "дней")}` })]),
          button("", () => this.ctx.openSettings(), { cls: "ew-btn-icon", icon: "settings", title: "Настройки" }),
        ]),
      ]),
      this.dailyCard(plan, today(data, now), days, new Set(studyRows.map((r) => normalizeWord(r.word)))),
      h("div", { cls: "ew-home-row" }, [this.vocabCard(vocab), this.activityCard(now)]),
      h("nav", { cls: "ew-nav", attr: { "aria-label": "Разделы" } }, [
        this.navItem("learn", "sparkles", "Новые слова", "Тесты по словарям и темам"),
        this.grammarNav(now),
        this.navItem("study", "table", "Study Words", `${rows.length} ${plural(rows.length, "слово", "слова", "слов")} в тренировке`),
        this.navItem("train", "dumbbell", "Тренировка", plan.reviews ? `${plan.reviews} ${plural(plan.reviews, "карточка", "карточки", "карточек")} к повторению` : "Повторения на сегодня нет", plan.reviews),
      ]),
      this.details([
        h("section", { cls: "ew-card" }, [
          h("h3", { cls: "ew-card-title", text: "Прогресс слов в тренировке" }),
          this.statusBar(counts, rows.length),
          h("div", { cls: "ew-tiles ew-tiles-compact" }, [
            this.tile(counts.learned, "выучено", "ew-dot-learned"),
            this.tile(counts.learning, "изучаю", "ew-dot-learning"),
            this.tile(counts.new, "новые", "ew-dot-new"),
          ]),
          h("p", { cls: "ew-muted ew-small", text: acc === null ? "Точность появится после первых тренировок." : `Точность за 7 дней: ${acc}%` }),
        ]),
        h("section", { cls: "ew-card" }, [
          h("h3", { cls: "ew-card-title", text: "Знакомые слова по уровням" }),
          this.levelBreakdown(vocab.byLevel),
          h("p", { cls: "ew-hint", text: "Считаются слова, отмеченные «Знаю», верно отвеченные в тестах и выученные в тренировке." }),
        ]),
        this.topics(rows, own),
      ]),
    );
  }

  // ---------- daily lesson ----------

  private dailyCard(plan: DailyPlan, day: DayStat, days: number, studyKeys: Set<string>): HTMLElement {
    if (plan.done) return this.dailyDone(day, days);
    const { reviewDone, wordsDone } = plan;
    const grammarDone = plan.grammarDone || !plan.topic;

    const parts = [
      plan.reviews ? `${plan.reviews} ${plural(plan.reviews, "повтор", "повтора", "повторов")}` : "",
      plan.fresh ? `${plan.fresh} ${plural(plan.fresh, "новая", "новые", "новых")}` : "",
      plan.grammar ? `${plan.grammar} ${plural(plan.grammar, "тема", "темы", "тем")} грамматики` : "",
    ].filter(Boolean);
    const step1Sub = reviewDone ? (day.reviewed ? `Готово: ${day.reviewed} ${plural(day.reviewed, "карточка", "карточки", "карточек")}` : "Сегодня повторять нечего") : parts.join(" · ");
    const step2Sub = wordsDone
      ? plan.found ? `Готово: ${plan.found} ${plural(plan.found, "незнакомое слово", "незнакомых слова", "незнакомых слов")}` : plan.pack ? "Готово" : "Все словари пройдены"
      : plan.found
        ? `Найдено ${plan.found} из ${plan.findGoal} незнакомых`
        : `Найти ${plan.findGoal} незнакомых слов`;
    const step3Sub = grammarDone ? "Новая тема пройдена" : plan.topic!.title;

    // The first unfinished step is "now"; the main button starts it.
    const order = [!reviewDone, !wordsDone, plan.grammarStep && !grammarDone];
    const current = order.findIndex(Boolean) + 1;
    const state = (n: number, done: boolean) => (done ? "done" : n === current ? "current" : "next") as "done" | "current" | "next";
    const go = (n: number) => {
      if (n === 1) this.ctx.open("train", { daily: true });
      else if (n === 2) this.ctx.open("learn", { daily: true });
      else this.ctx.open("grammar", { daily: true, topic: plan.topic?.id });
    };
    // A finished step opens its section as usual (extra practice, other dictionaries) instead of the lesson.
    const open = (n: number, done: boolean) => () => {
      if (!done) go(n);
      else this.ctx.open(n === 1 ? "train" : n === 2 ? "learn" : "grammar");
    };
    const steps = plan.grammarStep ? 3 : 2;
    const doneSteps = [reviewDone, wordsDone, grammarDone].slice(0, steps).filter(Boolean).length;
    const link = (done: boolean) => h("span", { cls: `ew-daily-link ${done ? "is-done" : ""}`, attr: { "aria-hidden": "true" } });
    const labels = ["", "Начать занятие", "Шаг 2: новые слова", "Шаг 3: грамматика"];

    return h("section", { cls: `ew-card ew-daily ${steps === 3 ? "has-3" : ""}` }, [
      h("div", { cls: "ew-daily-head" }, [
        h("div", { cls: "ew-daily-title" }, [icon("calendar-check"), h("span", { text: "Занятие на сегодня" })]),
        h("span", { cls: "ew-chip ew-daily-time" }, [icon("clock"), h("span", { text: `≈ ${plan.minutes} мин` })]),
      ]),
      h("div", { cls: "ew-daily-steps" }, [
        this.step(1, "repeat", "Повторение", step1Sub, state(1, reviewDone), open(1, reviewDone)),
        link(reviewDone),
        this.step(2, "sparkles", "Новые слова", step2Sub, state(2, wordsDone), open(2, wordsDone)),
        plan.grammarStep ? link(wordsDone) : null,
        plan.grammarStep ? this.step(3, "book-open", "Грамматика", step3Sub, state(3, grammarDone), open(3, grammarDone)) : null,
      ]),
      wordsDone ? null : this.packPicker(plan.pack, studyKeys),
      plan.topic ? this.topicPicker(plan.topic) : null,
      h("div", { cls: "ew-daily-foot" }, [
        h("div", { cls: "ew-daily-progress", attr: { "aria-label": `Выполнено шагов: ${doneSteps} из ${steps}` } }, Array.from({ length: steps }, (_, i) => h("span", { cls: i < doneSteps ? "is-on" : "" }))),
        button(current === 1 && plan.started ? "Продолжить занятие" : labels[current], () => go(current), { cls: "ew-btn-primary ew-daily-go", icon: "play" }),
      ]),
    ]);
  }

  /** A row "label: value ▾" that opens a list of choices inside the card. */
  private picker(id: "pack" | "topic", label: string, value: string, options: () => HTMLElement[]): HTMLElement {
    const open = this.picker_ === id;
    const toggle = h("button", { cls: "ew-daily-pack", attr: { type: "button", "aria-expanded": String(open) } }, [
      h("span", { text: value }),
      icon(open ? "chevron-up" : "chevron-down"),
    ]);
    toggle.addEventListener("click", () => {
      this.picker_ = open ? null : id;
      this.render();
    });
    return h("div", { cls: "ew-daily-source" }, [
      h("div", { cls: "ew-daily-source-row" }, [h("span", { cls: "ew-muted ew-small", text: label }), toggle]),
      open ? h("div", { cls: "ew-daily-picker", attr: { role: "listbox", "aria-label": label } }, options()) : null,
    ]);
  }

  private option(opts: { emoji: string | HTMLElement; title: string; sub: string; active: boolean; locked?: boolean; disabled?: boolean; onPick: () => void }): HTMLElement {
    const b = h("button", {
      cls: `ew-daily-option ${opts.active ? "is-active" : ""} ${opts.locked ? "is-locked" : ""}`,
      attr: { type: "button", role: "option", "aria-selected": String(opts.active) },
    }, [
      typeof opts.emoji === "string" ? h("span", { cls: "ew-daily-option-emoji", text: opts.emoji }) : opts.emoji,
      h("span", { cls: "ew-daily-option-text" }, [h("span", { cls: "ew-daily-option-title", text: opts.title }), h("span", { cls: "ew-daily-option-sub", text: opts.sub })]),
      opts.active ? icon("check") : opts.locked ? icon("lock") : null,
    ]);
    if (opts.disabled) b.disabled = true;
    else b.addEventListener("click", opts.onPick);
    return b;
  }

  /** "Новые слова из: 🥇 Топ 1–500 ▾" — choose the dictionary for the new words. */
  private packPicker(current: Pack | null, studyKeys: Set<string>): HTMLElement {
    const data = this.ctx.data;
    return this.picker("pack", "Новые слова из:", current ? `${current.emoji} ${current.title}` : "Выбрать словарь", () =>
      this.ctx.packs.map((pack) => {
        const unlocked = this.ctx.isUnlocked(pack);
        const left = remainingWords(pack, data, studyKeys);
        return this.option({
          emoji: pack.emoji,
          title: pack.title,
          sub: !unlocked ? "в полной версии" : left ? `осталось ${left}` : "пройден",
          active: pack.id === current?.id,
          locked: !unlocked,
          disabled: unlocked && !left,
          onPick: () => {
            if (!unlocked) return this.ctx.showUnlock();
            data.settings.dailyPack = pack.id;
            this.pick();
          },
        });
      }),
    );
  }

  /** "Тема грамматики: Present Simple ▾" — the next new topics of the chosen levels. */
  private topicPicker(current: GrammarTopic): HTMLElement {
    const data = this.ctx.data;
    return this.picker("topic", "Тема грамматики:", current.title, () =>
      newTopics(this.ctx.grammar, data, () => true)
        .slice(0, 12)
        .map((t) => {
          const unlocked = this.ctx.isTopicUnlocked(t);
          return this.option({
            emoji: levelChip(t.level) ?? t.level,
            title: t.title,
            sub: !unlocked ? "в полной версии" : CATEGORY_LABEL[t.category],
            active: t.id === current.id,
            locked: !unlocked,
            onPick: () => {
              if (!unlocked) return this.ctx.showUnlock();
              data.settings.dailyTopic = t.id;
              this.pick();
            },
          });
        }),
    );
  }

  private pick(): void {
    this.ctx.persist();
    this.picker_ = null;
    this.render();
  }

  private step(n: number, iconName: string, title: string, sub: string, state: "done" | "current" | "next", onClick: () => void): HTMLElement {
    const label = state === "done" ? "готово" : state === "current" ? "сейчас" : "дальше";
    const b = h("button", { cls: `ew-daily-step is-${state}`, attr: { type: "button", "aria-label": `Шаг ${n}: ${title}, ${label}. ${sub}` } }, [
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
          h("div", { cls: "ew-daily-done-title", text: "Занятие на сегодня выполнено" }),
          h("div", { cls: "ew-muted", text: total ? `${total} ${plural(total, "карточка", "карточки", "карточек")} и слов за сегодня. Возвращайтесь завтра!` : "На сегодня ничего не запланировано. Возвращайтесь завтра!" }),
          days ? h("span", { cls: "ew-streak is-on ew-daily-streak" }, [icon("flame"), h("span", { text: `${days} ${plural(days, "день", "дня", "дней")} подряд` })]) : null,
        ]),
      ]),
      h("div", { cls: "ew-daily-more" }, [
        button("Ещё слова", () => this.ctx.open("learn"), { cls: "ew-btn-secondary", icon: "sparkles" }),
        button("Грамматика", () => this.ctx.open("grammar"), { cls: "ew-btn-secondary", icon: "book-open" }),
      ]),
    ]);
  }

  /** Statistics and topics, folded away so the page reads at a glance. */
  private details(children: HTMLElement[]): HTMLElement {
    const settings = this.ctx.data.settings;
    const el = h("details", { cls: "ew-more" }, [
      h("summary", { cls: "ew-more-summary" }, [icon("bar-chart-3"), h("span", { text: "Статистика и словари" }), icon("chevron-down", "ew-icon ew-more-chevron")]),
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
        h("div", { cls: "ew-vocab-head" }, [icon("book-open-check"), h("span", { cls: "ew-card-title", text: "Знаю слов" })]),
        h("div", { cls: "ew-vocab-q", text: "0" }),
        h("p", { cls: "ew-muted", text: "Проходите тесты в «Новых словах» и отмечайте знакомые слова: здесь будет расти число слов, которые вы знаете." }),
        h("div", { cls: "ew-vocab-foot" }, [h("span"), button("Пройти тест", () => this.ctx.open("learn"), { cls: "ew-btn-primary", icon: "sparkles" })]),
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
        h("span", { cls: "ew-card-title", text: "Знаю слов" }),
        reached ? h("span", { cls: "ew-chip ew-chip-ok ew-levelup" }, [icon("party-popper"), h("span", { text: `Цель ${prev} достигнута!` })]) : null,
      ]),
      h("div", { cls: "ew-vocab-main" }, [
        h("div", { cls: "ew-vocab-big" }, [number, h("span", { cls: "ew-vocab-unit", text: plural(c.known, "слово", "слова", "слов") })]),
        delta !== null && delta !== 0
          ? h("span", { cls: `ew-vocab-delta ${delta > 0 ? "is-up" : "is-down"}` }, [icon(delta > 0 ? "trending-up" : "trending-down"), h("span", { text: `${delta > 0 ? "+" : "−"}${Math.abs(delta)} за неделю` })])
          : null,
        this.sparkline(history),
      ]),
      c.learning ? h("div", { cls: "ew-muted", text: `и ещё ${c.learning} ${plural(c.learning, "слово", "слова", "слов")} изучаю в тренировке` }) : null,
      next
        ? h("div", { cls: "ew-goal" }, [
            h("div", { cls: "ew-goal-text" }, [h("span", { cls: "ew-muted", text: `Цель: ${next} слов` }), h("strong", { text: `ещё ${next - c.known}` })]),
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
    const fmt = (n: number) => n.toLocaleString("ru-RU");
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
    svg.setAttribute("aria-label", "Рост числа знакомых слов за месяц");
    svg.innerHTML = `<path d="${line} L${w},${hgt} L0,${hgt} Z" class="ew-spark-area"/><path d="${line}" class="ew-spark-line"/><circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="3" class="ew-spark-dot"/>`;
    return svg as unknown as HTMLElement;
  }

  private grammarNav(now: Date): HTMLElement {
    const topics = this.ctx.grammar;
    const done = topics.filter((t) => this.ctx.data.grammar[t.id]?.practicedAt).length;
    const due = dueTopics(topics, this.ctx.data.grammar, now).length;
    const desc = !topics.length
      ? "Статьи и практика по уровням"
      : `${done} из ${topics.length} ${plural(topics.length, "темы", "тем", "тем")} пройдено${due ? ` · ${due} к повторению` : ""}`;
    return this.navItem("grammar", "book-open", "Грамматика", desc, due);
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
    return h("div", { cls: "ew-stack", attr: { role: "img", "aria-label": `Выучено ${counts.learned}, изучаю ${counts.learning}, новые ${counts.new}` } }, total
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
      const tip = `${date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}: ${stat?.reviewed ?? 0} ${plural(stat?.reviewed ?? 0, "повтор", "повтора", "повторов")}, ${stat?.quizzed ?? 0} новых слов`;
      return h("div", { cls: `ew-act-col ${isToday ? "is-today" : ""}`, attr: { title: tip } }, [
        h("div", { cls: "ew-act-track" }, [
          h("div", { cls: `ew-act-bar ${n ? "" : "is-zero"}`, style: { height: `${n ? Math.max(8, (n / max) * 100) : 4}%`, "animation-delay": `${i * 25}ms` } }),
        ]),
        h("span", { cls: "ew-act-label", text: WEEKDAYS[date.getDay()] }),
      ]);
    }));
    return h("section", { cls: "ew-card ew-act-card" }, [
      h("div", { cls: "ew-act-head" }, [
        h("span", { cls: "ew-act-title" }, [icon("activity"), h("span", { cls: "ew-card-title", text: "Активность" })]),
        h("span", { cls: `ew-chip ${todayN ? "ew-chip-accent" : ""}`, text: `сегодня ${todayN}` }),
      ]),
      bars,
      h("div", { cls: "ew-muted ew-small", text: total ? `${active} из 14 дней · ${total} ${plural(total, "карточка", "карточки", "карточек")} и слов` : "Здесь появятся ваши занятия по дням" }),
    ]);
  }

  private topics(rows: StudyRow[], own: Pack[]): HTMLElement {
    const inStudy = new Set(rows.map((r) => normalizeWord(r.word)));
    const known = new Set(this.ctx.data.known);
    return h("section", { cls: "ew-card" }, [
      h("div", { cls: "ew-card-head" }, [
        h("h3", { cls: "ew-card-title" }, [
          h("span", { text: "Темы" }),
          h("button", { cls: "ew-levels-link", text: `· ${levelsLabel(this.ctx.data.settings.levels)}`, attr: { type: "button", title: "Выбрать уровень слов" }, on: { click: () => this.ctx.open("learn") } }),
        ]),
        this.ctx.packs.some((p) => !this.ctx.isUnlocked(p))
          ? button("Открыть все словари", () => this.ctx.showUnlock(), { cls: "ew-btn-ghost ew-btn-sm", icon: "lock-open" })
          : h("span", { cls: "ew-chip ew-chip-ok" }, [icon("badge-check"), h("span", { text: "Полная версия" })]),
      ]),
      h("div", { cls: "ew-topic-list" }, [...own, ...this.ctx.packs].map((pack) => {
        const seen = new Set(this.ctx.data.seen[pack.id] ?? []);
        const words = byLevels(pack.words, this.ctx.data.settings.levels);
        const done = words.filter((w) => {
          const k = normalizeWord(w.word);
          return seen.has(k) || known.has(k) || (!pack.own && inStudy.has(k));
        }).length;
        const unlocked = this.ctx.isUnlocked(pack);
        const rowEl = h("button", { cls: "ew-topic-row", attr: { type: "button" } }, [
          h("span", { cls: "ew-topic-emoji", text: pack.emoji }),
          h("span", { cls: "ew-topic-row-main" }, [
            h("span", { cls: "ew-topic-row-title" }, [h("span", { text: pack.title }), unlocked ? null : icon("lock", "ew-icon ew-muted")]),
            progressBar(done, words.length),
          ]),
          h("span", { cls: "ew-muted ew-small ew-nowrap", text: `${done} / ${words.length}` }),
        ]);
        rowEl.addEventListener("click", () => (unlocked ? this.ctx.open("learn") : this.ctx.showUnlock()));
        return rowEl;
      })),
    ]);
  }
}
