import type { Ctx, Page } from "../controller.ts";
import { accuracy, dayKey, lastDays, streak, today } from "../data.ts";
import { rowKey } from "../quiz.ts";
import { isDue, wordStatus } from "../srs.ts";
import { byLevels, levelsLabel } from "../levels.ts";
import { normalizeWord } from "../table.ts";
import type { Pack, StudyRow } from "../types.ts";
import { collectSamples, estimateVocabulary, PERSONAS, personaFor, type Estimate } from "../vocab.ts";
import { button, h, icon, plural, progressBar, View } from "./dom.ts";

const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];

export class HomeView extends View {
  private ctx: Ctx;

  constructor(ctx: Ctx) {
    super("ew-home");
    this.ctx = ctx;
    this.cleanups.push(ctx.onChange(() => this.render()));
  }

  render(): void {
    void this.draw();
  }

  private async draw(): Promise<void> {
    const rows = await this.ctx.readStudyRows();
    const data = this.ctx.data;
    const now = new Date();
    const counts = { new: 0, learning: 0, learned: 0 };
    let due = 0;
    for (const r of rows) {
      const card = data.cards[rowKey(r)];
      counts[wordStatus(card)]++;
      if (isDue(card, now) && (card?.reps ?? 0) > 0) due++;
    }
    const day = today(data, now);
    const newLeft = Math.min(counts.new, Math.max(0, data.settings.dailyNewLimit - day.newWords));
    const todo = due + newLeft;
    const goal = day.reviewed + todo;
    const days = streak(data, now);
    const acc = accuracy(data, 7, now);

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
      this.vocabCard(rows),
      this.todayCard(todo, due, newLeft, day.reviewed, goal),
      h("nav", { cls: "ew-nav", attr: { "aria-label": "Разделы" } }, [
        this.navItem("learn", "sparkles", "Learn New Words", "Тесты по темам: проверьте, какие слова уже знаете"),
        this.navItem("study", "table", "Study Words", `${rows.length} ${plural(rows.length, "слово", "слова", "слов")} в ваших таблицах`),
        this.navItem("train", "dumbbell", "Train", todo ? `${todo} ${plural(todo, "карточка", "карточки", "карточек")} на сегодня` : "На сегодня всё повторено", todo),
      ]),
      h("section", { cls: "ew-grid-2" }, [
        h("div", { cls: "ew-card" }, [
          h("h3", { cls: "ew-card-title", text: "Прогресс слов" }),
          this.statusBar(counts, rows.length),
          h("div", { cls: "ew-tiles ew-tiles-compact" }, [
            this.tile(counts.learned, "выучено", "ew-dot-learned"),
            this.tile(counts.learning, "изучаю", "ew-dot-learning"),
            this.tile(counts.new, "новые", "ew-dot-new"),
          ]),
          h("p", { cls: "ew-muted ew-small", text: acc === null ? "Точность появится после первых тренировок." : `Точность за 7 дней: ${acc}%` }),
        ]),
        h("div", { cls: "ew-card" }, [h("h3", { cls: "ew-card-title", text: "Активность за 2 недели" }), this.activity()]),
      ]),
      this.topics(rows, await this.ctx.readOwnPacks()),
    );
  }

  // ---------- vocabulary ----------

  private vocabCard(rows: StudyRow[]): HTMLElement {
    const data = this.ctx.data;
    const samples = collectSamples({ packs: this.ctx.packs, seen: data.seen, known: data.known, cards: data.cards, rows });
    const NEED = 20;
    if (samples.length < NEED) {
      return h("section", { cls: "ew-card ew-vocab ew-vocab-empty" }, [
        h("div", { cls: "ew-vocab-head" }, [icon("gauge"), h("span", { cls: "ew-card-title", text: "Ваш словарный запас" })]),
        h("div", { cls: "ew-vocab-q", text: "≈ ?" }),
        h("p", { cls: "ew-muted", text: `Ответьте на ${NEED} слов в «Новых словах», и мы оценим ваш словарный запас.` }),
        progressBar(samples.length, NEED),
        h("div", { cls: "ew-vocab-foot" }, [
          h("span", { cls: "ew-muted ew-small", text: `${samples.length} из ${NEED}` }),
          button("Пройти тест", () => this.ctx.open("learn"), { cls: "ew-btn-primary", icon: "sparkles" }),
        ]),
      ]);
    }

    const est = estimateVocabulary(samples);
    const history = this.recordHistory(est.words);
    const weekAgo = this.historyAt(history, 7);
    const delta = weekAgo === null ? null : est.words - weekAgo;
    const yesterday = this.historyAt(history, 1);
    const levelUp = yesterday !== null && est.words > yesterday && personaFor(yesterday) !== est.persona;
    const idx = PERSONAS.indexOf(est.persona);
    const next = PERSONAS[idx + 1];

    const number = h("span", { cls: "ew-vocab-num", text: "0" });
    this.countUp(number, yesterday ?? Math.round(est.words * 0.6), est.words);

    return h("section", { cls: `ew-card ew-vocab ${levelUp ? "is-levelup" : ""}` }, [
      h("div", { cls: "ew-vocab-head" }, [
        icon("gauge"),
        h("span", { cls: "ew-card-title", text: "Ваш словарный запас" }),
        levelUp ? h("span", { cls: "ew-chip ew-chip-ok ew-levelup" }, [icon("party-popper"), h("span", { text: "Новый уровень!" })]) : null,
      ]),
      h("div", { cls: "ew-vocab-main" }, [
        h("div", { cls: "ew-vocab-big" }, [h("span", { cls: "ew-vocab-approx", text: "≈" }), number, h("span", { cls: "ew-vocab-unit", text: "слов" })]),
        delta !== null && delta !== 0
          ? h("span", { cls: `ew-vocab-delta ${delta > 0 ? "is-up" : "is-down"}` }, [icon(delta > 0 ? "trending-up" : "trending-down"), h("span", { text: `${delta > 0 ? "+" : "−"}${Math.abs(delta)} за неделю` })])
          : null,
      ]),
      h("div", { cls: "ew-vocab-persona" }, [
        h("span", { text: "как у " }),
        h("strong", { text: est.persona.who }),
        h("span", { cls: "ew-chip ew-vocab-cefr", text: est.persona.cefr }),
      ]),
      h("div", { cls: "ew-muted ew-small", text: `Хватает на: ${est.persona.can}` }),
      this.ladder(est),
      h("div", { cls: "ew-vocab-foot" }, [
        next
          ? h("span", { cls: "ew-small" }, [h("span", { cls: "ew-muted", text: `До уровня ${next.cefr} ещё ` }), h("strong", { text: `≈ ${Math.max(50, Math.round((next.min - est.words) / 50) * 50)} слов` })])
          : h("strong", { cls: "ew-small", text: "Вы на вершине шкалы 🎓" }),
        this.sparkline(history),
      ]),
      h("div", { cls: "ew-hint ew-vocab-note", text: `Оценка по ${est.sample} проверенным словам с учётом уровней. Чем больше слов проходите, тем она точнее.` }),
    ]);
  }

  /** Stores today's estimate and returns the whole history. */
  private recordHistory(words: number): Record<string, number> {
    const history = this.ctx.data.vocabHistory;
    const key = dayKey();
    if (history[key] !== words) {
      history[key] = words;
      this.ctx.persist();
    }
    return history;
  }

  /** The latest recorded estimate at least `daysAgo` days old. */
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

  /** A0 … C2 scale with a "you are here" marker. */
  private ladder(est: Estimate): HTMLElement {
    const idx = PERSONAS.indexOf(est.persona);
    const next = PERSONAS[idx + 1];
    const within = next ? Math.min(1, (est.words - est.persona.min) / (next.min - est.persona.min)) : 1;
    const pos = ((idx + within) / (PERSONAS.length - 1)) * 100;
    return h("div", { cls: "ew-ladder", attr: { role: "img", "aria-label": `Уровень ${est.persona.cefr}` } }, [
      h("div", { cls: "ew-ladder-track" }, [
        h("div", { cls: "ew-ladder-fill", style: { width: `${Math.min(100, pos)}%` } }),
        h("div", { cls: "ew-ladder-marker", style: { left: `${Math.min(100, pos)}%` } }),
      ]),
      h("div", { cls: "ew-ladder-steps" }, PERSONAS.map((p, i) =>
        h("span", { cls: `ew-ladder-step ${i < idx ? "is-done" : i === idx ? "is-current" : ""}`, text: p.cefr, attr: { title: `${p.cefr}: от ${p.min} слов — как у ${p.who}` } }),
      )),
    ]);
  }

  /** Last 30 days of the estimate. */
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
    svg.setAttribute("aria-label", "Рост словарного запаса за месяц");
    svg.innerHTML = `<path d="${line} L${w},${hgt} L0,${hgt} Z" class="ew-spark-area"/><path d="${line}" class="ew-spark-line"/><circle cx="${xy[xy.length - 1][0]}" cy="${xy[xy.length - 1][1]}" r="3" class="ew-spark-dot"/>`;
    return svg as unknown as HTMLElement;
  }

  private todayCard(todo: number, due: number, newLeft: number, reviewed: number, goal: number): HTMLElement {
    const pct = goal ? Math.round((reviewed / goal) * 100) : 100;
    const r = 30;
    const c = 2 * Math.PI * r;
    const ring = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    ring.setAttribute("viewBox", "0 0 72 72");
    ring.setAttribute("class", "ew-ring");
    ring.setAttribute("role", "img");
    ring.setAttribute("aria-label", `Выполнено ${pct}%`);
    ring.innerHTML = `<circle cx="36" cy="36" r="${r}" class="ew-ring-track"/><circle cx="36" cy="36" r="${r}" class="ew-ring-fill" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct / 100)}"/>`;
    return h("section", { cls: "ew-card ew-today" }, [
      h("div", { cls: "ew-ring-wrap" }, [ring, h("span", { cls: "ew-ring-label", text: `${pct}%` })]),
      h("div", { cls: "ew-today-text" }, [
        h("div", { cls: "ew-card-title", text: "Сегодня" }),
        h("div", { cls: "ew-strong", text: todo ? `Осталось ${todo}: ${due} ${plural(due, "повтор", "повтора", "повторов")} и ${newLeft} ${plural(newLeft, "новое", "новых", "новых")}` : reviewed ? "Цель дня выполнена 🎉" : "Добавьте слова, чтобы начать" }),
        h("div", { cls: "ew-muted ew-small", text: `Повторено сегодня: ${reviewed}` }),
      ]),
      todo
        ? button("Тренировать", () => this.ctx.open("train"), { cls: "ew-btn-primary", icon: "play" })
        : button("Новые слова", () => this.ctx.open("learn"), { cls: "ew-btn-secondary", icon: "sparkles" }),
    ]);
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

  private activity(): HTMLElement {
    const list = lastDays(this.ctx.data, 14);
    const max = Math.max(1, ...list.map((d) => d.stat?.reviewed ?? 0));
    return h("div", { cls: "ew-activity" }, list.map(({ date, stat }, i) => {
      const n = stat?.reviewed ?? 0;
      const isToday = i === list.length - 1;
      return h("div", { cls: `ew-act-col ${isToday ? "is-today" : ""}`, attr: { title: `${date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}: ${n}` } }, [
        h("div", { cls: "ew-act-track" }, [h("div", { cls: `ew-act-bar ${n ? "" : "is-zero"}`, style: { height: `${n ? Math.max(8, (n / max) * 100) : 4}%` } })]),
        h("span", { cls: "ew-act-label", text: WEEKDAYS[date.getDay()] }),
      ]);
    }));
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
