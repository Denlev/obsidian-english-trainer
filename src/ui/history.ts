import type { Ctx } from "../controller.ts";
import { allUnits } from "../course.ts";
import type { TopicStatus } from "../grammar.ts";
import { buildHistory, nextTraining, type HistoryDay, type HistoryEntry, type HistoryUnit, type NextTraining } from "../history.ts";
import type { WordStatus } from "../srs.ts";
import { button, h, icon, levelChip, plural, speakButton, View } from "./dom.ts";

export type HistoryFilter = "all" | HistoryEntry["kind"];

const FILTERS: Record<HistoryFilter, string> = { all: "Всё", grammar: "Грамматика", words: "Слова", materials: "Материалы" };
const TOPIC_STATUS: Record<TopicStatus, string> = { new: "Новая тема", read: "Прочитано", practiced: "Практика пройдена", due: "Пора повторить" };
const WORD_STATUS: Record<WordStatus, string> = { new: "Новое", learning: "Изучаю", learned: "Выучено" };

export class HistoryView extends View {
  private ctx: Ctx;
  private filter: HistoryFilter;
  private onFilter: (filter: HistoryFilter) => void;
  private summary = h("div");
  private filters = h("div", { cls: "ew-chip-row", attr: { role: "group", "aria-label": "Фильтр истории" } });
  private list = h("div", { cls: "ew-history-list" });
  private days: HistoryDay[] | null = null;
  private expanded = new Set<string | null>();
  private loadId = 0;

  constructor(ctx: Ctx, filter: HistoryFilter, onFilter: (filter: HistoryFilter) => void) {
    super("ew-history");
    this.ctx = ctx;
    this.filter = filter;
    this.onFilter = onFilter;
    this.cleanups.push(ctx.onChange(() => void this.load()), () => { this.loadId++; });
  }

  render(): void {
    for (const filter of Object.keys(FILTERS) as HistoryFilter[]) {
      const chip = h("button", { cls: "ew-filter-chip", text: FILTERS[filter], attr: { type: "button" } });
      chip.addEventListener("click", () => {
        this.filter = filter;
        this.onFilter(filter);
        this.updateFilters();
        this.drawList();
      });
      this.filters.append(chip);
    }
    this.updateFilters();
    this.list.append(h("p", { cls: "ew-muted", text: "Загрузка истории…" }));
    this.setContent(h("h2", { cls: "ew-title", text: "История" }), this.summary, this.filters, this.list);
    void this.load();
  }

  private async load(): Promise<void> {
    const id = ++this.loadId;
    const [rows, units] = await Promise.all([this.ctx.readTrainRows(), this.loadUnits()]);
    if (id !== this.loadId) return;
    const { data, grammar } = this.ctx;
    const now = new Date();
    this.days = buildHistory(data, rows, grammar, units, now);
    this.summary.replaceChildren(this.summaryCard(nextTraining(data, rows, grammar, now)));
    this.drawList();
  }

  private async loadUnits(): Promise<HistoryUnit[]> {
    const { materials } = this.ctx.data;
    if (!Object.keys(materials).length) return [];
    const courses = await this.ctx.listCourses();
    const units = await Promise.all(courses.flatMap((course) => allUnits(course)
      .filter((ref) => {
        const progress = materials[course.id]?.[ref.id];
        return progress?.readAt || Object.keys(progress?.ex ?? {}).length;
      })
      .map(async (ref) => {
        const unit = await this.ctx.readCourseUnit(course.id, ref.id);
        return unit ? { course, unit } : null;
      })));
    return units.filter((unit) => unit !== null);
  }

  private summaryCard(next: NextTraining): HTMLElement {
    let label = "Не запланирована";
    if (next.kind === "scheduled") label = next.label;
    if (next.kind === "due") {
      const { words, grammar } = next.counts;
      label = `Сейчас: ${words} ${plural(words, "слово", "слова", "слов")}, ${grammar} ${plural(grammar, "тема", "темы", "тем")} грамматики`;
    }
    return h("section", { cls: "ew-card ew-history-row" }, [
      h("div", { cls: "ew-history-copy" }, [
        h("h3", { cls: "ew-card-title", text: "Следующая тренировка" }),
        h("p", { text: label }),
      ]),
      next.kind === "due" ? button("Тренировать", () => this.ctx.open("train"), { cls: "ew-btn-primary", icon: "dumbbell" }) : null,
    ]);
  }

  private updateFilters(): void {
    Object.keys(FILTERS).forEach((filter, i) => {
      const chip = this.filters.children[i];
      chip.classList.toggle("is-on", filter === this.filter);
      chip.setAttribute("aria-pressed", String(filter === this.filter));
    });
  }

  private drawList(): void {
    if (!this.days) return;
    const groups = this.days.flatMap(({ day, label, entries }) => {
      const shown = entries.filter((entry) => this.filter === "all" || entry.kind === this.filter);
      return shown.length ? [h("section", { cls: "ew-history-day" }, [
        h("h3", { cls: "ew-history-date", text: label }),
        ...shown.map((entry) => this.entryCard(entry, day)),
      ])] : [];
    });
    this.list.replaceChildren(...(groups.length ? groups : [h("section", { cls: "ew-card ew-empty" }, [
      h("p", { text: this.days.length ? "В этой категории пока нет записей." : "Вы пока ничего не изучали." }),
    ])]));
  }

  private entryCard(entry: HistoryEntry, day: string | null): HTMLElement {
    if (entry.kind === "words") return this.wordsCard(entry, day);
    if (entry.kind === "grammar") {
      const { topic, status, last, best, nextReview } = entry;
      return h("article", { cls: "ew-card ew-history-row" }, [
        h("div", { cls: "ew-history-copy" }, [
          h("h4", { cls: "ew-history-title" }, [levelChip(topic.level), topic.title]),
          h("p", { cls: "ew-muted ew-small", text: [TOPIC_STATUS[status], last !== undefined ? `Последний ${last}%` : null, best !== undefined ? `Лучший ${best}%` : null].filter(Boolean).join(" · ") }),
          h("p", { cls: "ew-small", text: `Следующая тренировка: ${nextReview ?? "не запланирована"}` }),
        ]),
        button("Тренировать", () => this.ctx.open("grammar", { topic: topic.id, practice: true }), { cls: "ew-btn-secondary", icon: "play" }),
      ]);
    }

    const { course, unit, score, activityDate } = entry;
    return h("article", { cls: "ew-card ew-history-row" }, [
      h("div", { cls: "ew-history-copy" }, [
        h("p", { cls: "ew-muted ew-small", text: course.title }),
        h("h4", { cls: "ew-history-title", text: unit.title }),
        h("p", { cls: "ew-muted ew-small", text: `Последняя активность: ${activityDate}` }),
        score.total ? h("p", { cls: "ew-small", text: `Упражнения: ${score.done} из ${score.total}${score.asked ? ` · Верно ${score.correct} из ${score.asked}` : ""}` }) : null,
      ]),
      unit.exercises.length ? button("Повторить упражнения", () => this.ctx.open("materials", { course: course.id, unit: unit.id, exercises: true }), { cls: "ew-btn-secondary", icon: "pencil" }) : null,
    ]);
  }

  private wordsCard(entry: Extract<HistoryEntry, { kind: "words" }>, day: string | null): HTMLElement {
    const { words } = entry;
    const keys = words.filter(({ row }) => row.translations.length > 0).map(({ key }) => key);
    const count = words.length;
    const title = `Добавлено ${count} ${plural(count, "слово", "слова", "слов")}`;
    const list = h("ul", { cls: "ew-history-words" });
    const toggle = h("button", { cls: "ew-history-disclosure", attr: { type: "button" } }, [icon("chevron-right"), title]);
    const drawWords = () => {
      const open = this.expanded.has(day);
      toggle.setAttribute("aria-expanded", String(open));
      list.hidden = !open;
      if (!open || list.childElementCount) return;
      for (const { row, status, nextReview } of words) {
        list.append(h("li", { cls: "ew-history-word" }, [
          h("span", { cls: `ew-dot ew-dot-${status}`, attr: { role: "img", "aria-label": WORD_STATUS[status], title: WORD_STATUS[status] } }),
          h("div", { cls: "ew-history-copy" }, [
            h("strong", { text: row.word, attr: { lang: "en" } }),
            h("p", { cls: "ew-small", text: row.translations.join(" · ") }),
            h("p", { cls: "ew-muted ew-small", text: nextReview ?? "ещё не было повторений" }),
          ]),
          speakButton(this.ctx, row.word),
        ]));
      }
    };
    toggle.addEventListener("click", () => {
      if (!this.expanded.delete(day)) this.expanded.add(day);
      drawWords();
    });
    drawWords();
    return h("article", { cls: "ew-card" }, [
      h("div", { cls: "ew-history-row" }, [
        h("h4", { cls: "ew-history-copy ew-history-title" }, [toggle]),
        keys.length ? button("Тренировать эти слова", () => this.ctx.open("train", { words: keys }), { cls: "ew-btn-secondary", icon: "dumbbell" }) : null,
      ]),
      list,
    ]);
  }
}
