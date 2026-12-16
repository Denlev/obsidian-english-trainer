import type { LabelKey } from "../i18n/index.ts";
import type { Ctx, PageIntent } from "../controller.ts";
import { trainingDueCounts } from "../history.ts";
import type { View } from "./dom.ts";
import { h, icon, keepFieldInView } from "./dom.ts";
import { GrammarView } from "./grammar.ts";
import { HistoryView, type HistoryFilter } from "./history.ts";
import { HomeView } from "./home.ts";
import { LearnView } from "./learn.ts";
import { MaterialsView } from "./materials.ts";
import { TrainView } from "./train.ts";
import { WordsView } from "./words.ts";

export type ShellPage = "home" | "learn" | "grammar" | "train" | "history" | "words" | "materials";

export function isShellPage(value: unknown): value is ShellPage {
  return TABS.some(({ page }) => page === value) || value === "words" || value === "materials";
}

const TABS: { page: ShellPage; label: LabelKey; icon: string }[] = [
  { page: "home", label: "home", icon: "home" },
  { page: "learn", label: "newWords", icon: "sparkles" },
  { page: "grammar", label: "grammar", icon: "book-open" },
  { page: "train", label: "training", icon: "dumbbell" },
  { page: "history", label: "history", icon: "history" },
];

/** One window for the whole plugin: a tab bar on top and the current page below. */
export class Shell {
  readonly root: HTMLElement;
  page: ShellPage = "home";
  private ctx: Ctx;
  private host: HTMLElement;
  private tabs = new Map<ShellPage, HTMLButtonElement>();
  private badge: HTMLElement;
  private historyFilter: HistoryFilter = "all";
  private current: View | null = null;
  private pausedTraining: TrainView | null = null;
  private onPage: (page: ShellPage) => void;
  private unsubscribe: () => void;
  private focusLanguage = false;

  constructor(ctx: Ctx, onPage: (page: ShellPage) => void = () => {}) {
    this.ctx = ctx;
    this.onPage = onPage;
    this.badge = h("span", { cls: "ew-tab-badge" });
    const nav = h("nav", { cls: "ew-tabs", attr: { role: "tablist", "aria-label": ctx.i18n.t("appName") } });
    for (const tab of TABS) {
      const b = h("button", { cls: "ew-tab", attr: { type: "button", role: "tab", title: ctx.i18n.t(tab.label) } }, [
        icon(tab.icon),
        h("span", { cls: "ew-tab-label", text: ctx.i18n.t(tab.label) }),
        tab.page === "train" ? this.badge : null,
      ]);
      b.addEventListener("click", () => this.navigate(tab.page));
      this.tabs.set(tab.page, b);
      nav.append(b);
    }
    const study = h("button", { cls: "ew-tab ew-tab-study", attr: { type: "button", role: "tab", title: ctx.i18n.t("wordTable") } }, [
      icon("table"),
      h("span", { cls: "ew-tab-label", text: ctx.i18n.t("wordTable") }),
    ]);
    study.addEventListener("click", () => this.navigate("words"));
    this.tabs.set("words", study);
    // Extra materials (textbooks) stay apart from the main sections.
    const materials = h("button", { cls: "ew-tab ew-tab-study", attr: { type: "button", role: "tab", title: ctx.i18n.t("materials") } }, [
      icon("library"),
      h("span", { cls: "ew-tab-label", text: ctx.i18n.t("materials") }),
    ]);
    materials.addEventListener("click", () => this.navigate("materials"));
    this.tabs.set("materials", materials);
    nav.append(h("span", { cls: "ew-tabs-spacer" }), study, materials);

    this.host = h("div", { cls: "ew-page" });
    this.root = h("div", { cls: "ew-shell", attr: { lang: ctx.i18n.language } }, [nav, this.host]);
    keepFieldInView(this.root);
    this.unsubscribe = ctx.onChange(() => void this.updateBadge());
  }

  mount(parent: HTMLElement): void {
    parent.append(this.root);
    this.navigate(this.page, true);
  }

  refreshLanguage(): void {
    this.pausedTraining?.destroy();
    this.pausedTraining = null;
    const active = document.activeElement;
    this.focusLanguage = !!active && this.root.contains(active)
      && !!active.closest(".ew-language-button, .ew-sheet");
    const { i18n } = this.ctx;
    this.root.lang = i18n.language;
    for (const [page, button] of this.tabs) {
      const key = page === "words" ? "wordTable" : page === "materials" ? "materials" : TABS.find((tab) => tab.page === page)!.label;
      button.title = i18n.t(key);
      button.querySelector(".ew-tab-label")!.textContent = button.title;
    }
    this.navigate(this.page, true);
    this.focusLanguage = false;
  }

  navigate(page: ShellPage, force = false, intent: PageIntent = {}): void {
    if (page === this.page && this.current && !force) {
      // Clicking the active tab returns to the start of that page (e.g. the topic list).
      this.current.destroy();
      this.current = null;
    }
    this.page = page;
    if (page === "grammar" && intent.fromTraining && this.current instanceof TrainView) {
      this.pausedTraining = this.current;
    } else {
      this.current?.destroy();
    }
    const resume = page === "train" && Object.keys(intent).length === 0 ? this.pausedTraining : null;
    if (page === "train") {
      if (!resume) this.pausedTraining?.destroy();
      this.pausedTraining = null;
    }
    this.host.replaceChildren();
    for (const [p, b] of this.tabs) {
      b.classList.toggle("is-active", p === page);
      b.setAttribute("aria-selected", String(p === page));
    }
    this.current =
      resume ?? (page === "learn"
        ? new LearnView(this.ctx, intent)
        : page === "grammar"
          ? new GrammarView(this.ctx, intent)
          : page === "train"
            ? new TrainView(this.ctx, intent)
            : page === "history"
              ? new HistoryView(this.ctx, this.historyFilter, (filter) => { this.historyFilter = filter; })
              : page === "words"
                ? new WordsView(this.ctx)
                : page === "materials"
                  ? new MaterialsView(this.ctx, intent)
                  : new HomeView(this.ctx, this.focusLanguage));
    this.current.mount(this.host);
    resume?.root.focus({ preventScroll: true });
    this.root.parentElement?.scrollTo?.({ top: 0 });
    this.onPage(page);
    void this.updateBadge();
  }

  private async updateBadge(): Promise<void> {
    const rows = await this.ctx.readTrainRows();
    const { words, grammar } = trainingDueCounts(this.ctx.data, rows, this.ctx.grammar);
    const due = words + grammar;
    this.badge.textContent = due ? this.ctx.i18n.number(due) : "";
    this.badge.toggleAttribute("hidden", !due);
  }

  destroy(): void {
    this.current?.destroy();
    this.current = null;
    this.pausedTraining?.destroy();
    this.pausedTraining = null;
    this.unsubscribe();
  }
}
