import type { Ctx, Page } from "../controller.ts";
import { accuracy, lastDays, streak, today } from "../data.ts";
import { rowKey } from "../quiz.ts";
import { isDue, wordStatus } from "../srs.ts";
import { byLevels, levelsLabel } from "../levels.ts";
import { normalizeWord } from "../table.ts";
import type { StudyRow } from "../types.ts";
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
      this.todayCard(todo, due, newLeft, day.reviewed, goal),
      h("nav", { cls: "ew-nav", attr: { "aria-label": "Разделы" } }, [
        this.navItem("learn", "sparkles", "Learn New Words", "Тесты по темам: проверьте, какие слова уже знаете"),
        this.navItem("study", "table", "Study Words", `${rows.length} ${plural(rows.length, "слово", "слова", "слов")} в таблице`),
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
      this.topics(rows),
    );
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

  private topics(rows: StudyRow[]): HTMLElement {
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
      h("div", { cls: "ew-topic-list" }, this.ctx.packs.map((pack) => {
        const seen = new Set(this.ctx.data.seen[pack.id] ?? []);
        const words = byLevels(pack.words, this.ctx.data.settings.levels);
        const done = words.filter((w) => {
          const k = normalizeWord(w.word);
          return seen.has(k) || inStudy.has(k) || known.has(k);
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
