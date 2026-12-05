import type { Ctx } from "../controller.ts";
import { levelOf } from "../levels.ts";
import { rowKey } from "../quiz.ts";
import { dueLabel, isDue, wordStatus, type StoredCard, type WordStatus } from "../srs.ts";
import type { StudyRow } from "../types.ts";
import { button, h, icon, inline, levelChip, plural, speakButton, View } from "./dom.ts";

type Filter = "all" | WordStatus | "due";
type Sort = "added" | "abc" | "review";

const STATUS_LABEL: Record<WordStatus, string> = { new: "Новое", learning: "Изучаю", learned: "Выучено" };

interface Item {
  row: StudyRow;
  /** Position in the table: later rows were added later. */
  index: number;
  card: StoredCard | undefined;
  status: WordStatus;
  due: boolean;
}

/** The words in training as a table inside the plugin; the note itself opens with a button. */
export class WordsView extends View {
  private ctx: Ctx;
  private items: Item[] = [];
  private query = "";
  private filter: Filter = "all";
  private sort: Sort = "added";
  private open = new Set<string>();
  private list = h("div", { cls: "ew-words-list" });
  private filters = h("div", { cls: "ew-seg-ctl ew-words-filters", attr: { role: "group", "aria-label": "Какие слова показать" } });
  private sorts = h("div", { cls: "ew-seg-ctl", attr: { role: "group", "aria-label": "Порядок" } });
  private trainBox = h("div", { cls: "ew-words-train" });

  constructor(ctx: Ctx) {
    super("ew-words");
    this.ctx = ctx;
    this.cleanups.push(ctx.onChange(() => void this.load()));
  }

  render(): void {
    const search = h("input", {
      cls: "ew-input ew-search",
      attr: { type: "search", placeholder: "Найти: слово или перевод", "aria-label": "Поиск по таблице слов" },
    });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.drawList();
    });
    this.setContent(
      h("header", { cls: "ew-header" }, [
        h("div", {}, [h("h2", { cls: "ew-title", text: "Таблица слов" }), h("p", { cls: "ew-subtitle ew-words-sub" })]),
        h("div", { cls: "ew-header-side" }, [
          button("Открыть файл", () => this.ctx.open("study"), { cls: "ew-btn-secondary", icon: "file-text", title: "Открыть заметку с таблицей, чтобы править её" }),
        ]),
      ]),
      search,
      h("div", { cls: "ew-words-controls" }, [this.filters, this.sorts]),
      this.trainBox,
      this.list,
    );
    void this.load();
  }

  private async load(): Promise<void> {
    const rows = await this.ctx.readTrainRows();
    const now = new Date();
    this.items = rows.map((row, index) => {
      const card = this.ctx.data.cards[rowKey(row)];
      return { row, index, card, status: wordStatus(card), due: isDue(card, now) && (card?.reps ?? 0) > 0 };
    });
    const count = (f: Filter) => this.items.filter((it) => this.matches(it, f)).length;
    const sub = this.root.querySelector(".ew-words-sub");
    if (sub) {
      const n = this.items.length;
      sub.textContent = n
        ? `${n} ${plural(n, "слово", "слова", "слов")} в тренировке · выучено ${count("learned")} · изучаю ${count("learning")} · новых ${count("new")}`
        : "Слов пока нет.";
    }
    this.filters.replaceChildren(
      ...(
        [
          ["all", "Все"],
          ["due", "К повтору"],
          ["new", "Новые"],
          ["learning", "Изучаю"],
          ["learned", "Выучено"],
        ] as [Filter, string][]
      ).map(([f, label]) =>
        this.segButton(`${label} ${count(f)}`, this.filter === f, () => {
          this.filter = f;
          void this.load();
        }),
      ),
    );
    this.sorts.replaceChildren(
      ...(
        [
          ["added", "Недавние", "history"],
          ["abc", "А–Я", "arrow-down-a-z"],
          ["review", "По повтору", "calendar-clock"],
        ] as [Sort, string, string][]
      ).map(([s, label, iconName]) =>
        this.segButton(label, this.sort === s, () => {
          this.sort = s;
          void this.load();
        }, iconName),
      ),
    );
    this.drawList();
  }

  private segButton(label: string, on: boolean, onClick: () => void, iconName?: string): HTMLButtonElement {
    const b = h("button", { cls: `ew-seg-btn ${on ? "is-on" : ""}`, attr: { type: "button", "aria-pressed": String(on) } }, [
      iconName ? icon(iconName) : null,
      h("span", { text: label }),
    ]);
    b.addEventListener("click", () => !on && onClick());
    return b;
  }

  private matches(it: Item, f: Filter): boolean {
    if (f === "all") return true;
    if (f === "due") return it.due;
    return it.status === f;
  }

  private drawList(): void {
    const q = this.query.trim().toLowerCase();
    const shown = this.items
      .filter((it) => this.matches(it, this.filter))
      .filter((it) => !q || it.row.word.toLowerCase().includes(q) || it.row.translations.some((t) => t.toLowerCase().includes(q)));
    const time = (it: Item) => (it.card && it.card.reps > 0 ? new Date(it.card.dueAt).getTime() : Infinity);
    if (this.sort === "added") shown.sort((a, b) => b.index - a.index);
    else if (this.sort === "abc") shown.sort((a, b) => a.row.word.localeCompare(b.row.word, "en"));
    else shown.sort((a, b) => time(a) - time(b) || a.index - b.index);
    this.drawTrain(shown);

    if (!this.items.length) {
      this.list.replaceChildren(
        h("div", { cls: "ew-card ew-words-empty" }, [
          h("p", { text: "Здесь появятся слова, которые вы отправите в тренировку." }),
          button("Новые слова", () => this.ctx.open("learn"), { cls: "ew-btn-primary", icon: "sparkles" }),
        ]),
      );
      return;
    }
    if (!shown.length) {
      this.list.replaceChildren(h("p", { cls: "ew-muted ew-words-none", text: "Ничего не найдено." }));
      return;
    }
    this.list.replaceChildren(
      h("table", { cls: "ew-words-table" }, [
        h("thead", {}, [h("tr", {}, [h("th", { text: "Слово" }), h("th", { text: "Перевод" }), h("th", { text: "Статус" })])]),
        h("tbody", {}, shown.flatMap((it) => this.rowEls(it))),
      ]),
    );
  }

  /** "Тренировать N": the words of the current filter and search, now. */
  private drawTrain(shown: Item[]): void {
    // Rows without a translation can't be asked in training.
    const words = shown.filter((it) => it.row.translations.length > 0).map((it) => rowKey(it.row));
    this.trainBox.replaceChildren(
      words.length
        ? button(`Тренировать ${words.length} ${plural(words.length, "слово", "слова", "слов")}`, () => this.ctx.open("train", { words }), {
            cls: "ew-btn-primary",
            icon: "dumbbell",
            title: "Тренировать слова, которые сейчас показаны в таблице",
          })
        : "",
    );
  }

  private rowEls(it: Item): HTMLElement[] {
    const key = rowKey(it.row);
    const expanded = this.open.has(key);
    const now = new Date();
    const when = it.card && it.card.reps > 0 ? (it.due ? "повторить сейчас" : `повтор ${dueLabel(it.card, now)}`) : "ещё не было";
    const tr = h("tr", { cls: `ew-words-row ${expanded ? "is-open" : ""}`, attr: { tabindex: "0", "aria-expanded": String(expanded) } }, [
      h("td", { cls: "ew-words-word" }, [
        h("span", { cls: "ew-words-en", text: it.row.word, attr: { lang: "en" } }),
        levelChip(levelOf(it.row.word)),
        speakButton(this.ctx, it.row.word),
      ]),
      h("td", { cls: "ew-words-tr", text: it.row.translations.join(", ") }),
      h("td", { cls: "ew-words-status" }, [
        h("span", { cls: "ew-words-state" }, [h("span", { cls: `ew-dot ew-dot-${it.status}` }), h("span", { text: STATUS_LABEL[it.status] })]),
        h("span", { cls: `ew-words-when ${it.due ? "is-due" : ""}`, text: when }),
      ]),
    ]);
    const toggle = (e: Event) => {
      if ((e.target as HTMLElement).closest("button")) return;
      if (expanded) this.open.delete(key);
      else this.open.add(key);
      this.drawList();
    };
    tr.addEventListener("click", toggle);
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle(e);
      }
    });
    if (!expanded) return [tr];
    const details = h("tr", { cls: "ew-words-details" }, [
      h("td", { attr: { colspan: "3" } }, [
        ...it.row.explanation.map((line) => inline(line, "ew-words-expl", "p")),
        ...it.row.examples.map((ex) =>
          h("div", { cls: "ew-words-ex" }, [inline(ex.en, "ew-words-ex-en", "div"), ex.ru ? h("div", { cls: "ew-muted", text: ex.ru }) : null]),
        ),
        it.card && it.card.reps > 0
          ? h("p", { cls: "ew-muted ew-small", text: `Повторений: ${it.card.reps} · ошибок после изучения: ${it.card.lapses}` })
          : null,
      ]),
    ]);
    return [tr, details];
  }
}
