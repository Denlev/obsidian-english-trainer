import type { LabelKey } from "../i18n/index.ts";
import type { Ctx } from "../controller.ts";
import { levelOf } from "../levels.ts";
import { canTrainRow, rowKey } from "../quiz.ts";
import { wordMatcher } from "../search.ts";
import { dueLabel, isDue, wordStatus, type StoredCard, type WordStatus } from "../srs.ts";
import type { StudyRow } from "../types.ts";
import { button, h, icon, inline, levelChip, speakButton, View, wordExplanation } from "./dom.ts";

type Filter = "all" | WordStatus | "due";
type Sort = "added" | "abc" | "review";

const STATUS_LABEL: Record<WordStatus, LabelKey> = { new: "fresh", learning: "learning", learned: "learned" };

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
  private filters: HTMLDivElement;
  private sorts: HTMLDivElement;
  private trainBox = h("div", { cls: "ew-words-train" });

  constructor(ctx: Ctx) {
    super("ew-words");
    this.ctx = ctx;
    this.sorts = h("div", { cls: "ew-seg-ctl", attr: { role: "group", "aria-label": ctx.i18n.t("sortOrder") } });
    this.filters = h("div", { cls: "ew-seg-ctl ew-words-filters", attr: { role: "group", "aria-label": ctx.i18n.t("filterWords") } });
    this.cleanups.push(ctx.onChange(() => void this.load()));
  }

  render(): void {
    const search = h("input", {
      cls: "ew-input ew-search",
      attr: { type: "search", placeholder: this.ctx.i18n.t("searchTable"), "aria-label": this.ctx.i18n.t("searchTableLabel") },
    });
    search.value = this.query;
    search.addEventListener("input", () => {
      this.query = search.value;
      this.drawList();
    });
    this.setContent(
      h("header", { cls: "ew-header" }, [
        h("div", {}, [h("h2", { cls: "ew-title", text: this.ctx.i18n.t("wordTable") }), h("p", { cls: "ew-subtitle ew-words-sub" })]),
        h("div", { cls: "ew-header-side" }, [
          button(this.ctx.i18n.t("openFile"), () => this.ctx.open("study"), { cls: "ew-btn-secondary", icon: "file-text", title: this.ctx.i18n.t("editTableFile") }),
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
        ? this.ctx.i18n.plural("wordTableStats", n, { learned: count("learned"), learning: count("learning"), fresh: count("new") })
        : this.ctx.i18n.t("noWordsYet");
    }
    this.filters.replaceChildren(
      ...(
        [
          ["all", this.ctx.i18n.t("all")],
          ["due", this.ctx.i18n.t("reviewFilter")],
          ["new", this.ctx.i18n.t("freshPlural")],
          ["learning", this.ctx.i18n.t("learning")],
          ["learned", this.ctx.i18n.t("learned")],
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
          ["added", this.ctx.i18n.t("recent"), "history"],
          ["abc", this.ctx.i18n.t("alphabetical"), "arrow-down-a-z"],
          ["review", this.ctx.i18n.t("sortByReview"), "calendar-clock"],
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
    const ranked = !!q && this.ctx.i18n.language !== "ru";
    const match = wordMatcher(q);
    const shown = this.items
      .filter((it) => this.matches(it, this.filter))
      .map((it) => ({ ...it, score: ranked ? match(it.row) : 0 }))
      .filter((it) => ranked ? Number.isFinite(it.score)
        : !q || it.row.word.toLowerCase().includes(q) || it.row.translations.some((t) => t.toLowerCase().includes(q)));
    const time = (it: Item) => (it.card && it.card.reps > 0 ? new Date(it.card.dueAt).getTime() : Infinity);
    if (this.sort === "added") shown.sort((a, b) => b.index - a.index);
    else if (this.sort === "abc") shown.sort((a, b) => a.row.word.localeCompare(b.row.word, "en"));
    else shown.sort((a, b) => time(a) - time(b) || a.index - b.index);
    if (ranked) shown.sort((a, b) => a.score - b.score);
    this.drawTrain(shown);

    if (!this.items.length) {
      this.list.replaceChildren(
        h("div", { cls: "ew-card ew-words-empty" }, [
          h("p", { text: this.ctx.i18n.t("tableEmptyDescription") }),
          button(this.ctx.i18n.t("newWords"), () => this.ctx.open("learn"), { cls: "ew-btn-primary", icon: "sparkles" }),
        ]),
      );
      return;
    }
    if (!shown.length) {
      this.list.replaceChildren(h("p", { cls: "ew-muted ew-words-none", text: this.ctx.i18n.t("nothingFound") }));
      return;
    }
    this.list.replaceChildren(
      h("table", { cls: "ew-words-table" }, [
        h("thead", {}, [h("tr", {}, [h("th", { text: this.ctx.i18n.t("word") }), h("th", { text: this.ctx.i18n.t("translation") }), h("th", { text: this.ctx.i18n.t("status") })])]),
        h("tbody", {}, shown.flatMap((it) => this.rowEls(it))),
      ]),
    );
  }

  /** "Тренировать N": the words of the current filter and search, now. */
  private drawTrain(shown: Item[]): void {
    // Rows without a translation can't be asked in training.
    const words = shown.filter((it) => canTrainRow(it.row, this.ctx.data.settings.tts)).map((it) => rowKey(it.row));
    this.trainBox.replaceChildren(
      words.length
        ? button(this.ctx.i18n.plural("trainWordCount", words.length), () => this.ctx.open("train", { words }), {
            cls: "ew-btn-primary",
            icon: "dumbbell",
            title: this.ctx.i18n.t("trainVisibleTitle"),
          })
        : "",
    );
  }

  private rowEls(it: Item): HTMLElement[] {
    const key = rowKey(it.row);
    const expanded = this.open.has(key);
    const now = new Date();
    const when = it.card && it.card.reps > 0 ? (it.due ? this.ctx.i18n.t("reviewNow") : this.ctx.i18n.t("tableReviewDue", { when: dueLabel(it.card, now, this.ctx.i18n) })) : this.ctx.i18n.t("notYetReviewed");
    const tr = h("tr", { cls: `ew-words-row ${expanded ? "is-open" : ""}`, attr: { tabindex: "0", "aria-expanded": String(expanded) } }, [
      h("td", { cls: "ew-words-word" }, [
        h("span", { cls: "ew-words-en", text: it.row.word, attr: { lang: "en" } }),
        levelChip(this.ctx.i18n, levelOf(it.row.word)),
        speakButton(this.ctx, it.row.word),
      ]),
      h("td", { cls: "ew-words-tr", text: it.row.translations.join(", "), attr: { lang: it.row.glossLanguage ?? "ru" } }),
      h("td", { cls: "ew-words-status" }, [
        h("span", { cls: "ew-words-state" }, [h("span", { cls: `ew-dot ew-dot-${it.status}` }), h("span", { text: this.ctx.i18n.t(STATUS_LABEL[it.status]) })]),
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
        ...wordExplanation(it.row, "ew-words-expl", "p"),
        ...it.row.examples.map((ex) =>
          h("div", { cls: "ew-words-ex" }, [inline(ex.en, "ew-words-ex-en", "div"), ex.ru ? h("div", { cls: "ew-muted", text: ex.ru, attr: { lang: it.row.glossLanguage ?? "ru" } }) : null]),
        ),
        it.card && it.card.reps > 0
          ? h("p", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("wordReviewDetails", { reviews: it.card.reps, lapses: it.card.lapses }) })
          : null,
      ]),
    ]);
    return [tr, details];
  }
}
