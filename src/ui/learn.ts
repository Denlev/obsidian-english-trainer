import type { Ctx, PageIntent } from "../controller.ts";
import { DAILY_MAX_QUESTIONS, loadDailyPlan, nextStep, stepCount } from "../daily.ts";
import { openStep } from "./daily-choice.ts";
import { today } from "../data.ts";
import { buildChoice, entryExclude, entryLabel, entryPools, shuffle } from "../quiz.ts";
import { normalizeWord } from "../table.ts";
import { byLevels, LEVEL_INFO, LEVELS } from "../levels.ts";
import { searchWords, wordMatcher, type Found } from "../search.ts";
import type { Level, Pack, WordEntry } from "../types.ts";
import { button, h, icon, keyHint, levelChip, levelPicker, nextButton, posLabel, progressBar, speakButton, View } from "./dom.ts";
import { addFoundToStudy, foundCard, isInStudy, wordStateChip } from "./word-card.ts";

interface Item {
  entry: WordEntry;
  options: string[];
  correctIndex: number;
  chosen: number | null;
  added: boolean;
  /** Answer revealed without choosing (after "Add to study"). */
  revealed: boolean;
}

interface Session {
  pack: Pack;
  queue: WordEntry[];
  items: Item[];
  pos: number;
  correct: number;
  wrong: number;
  addedCount: number;
  /** Step 2 of the daily lesson: number of steps today, and unknown words to find. */
  daily: boolean;
  steps: number;
  findGoal: number;
}

const LEVEL_EMOJI: Record<Level, string> = { A1: "🌱", A2: "🌿", B1: "🌳", B2: "⛰️", C1: "🚀" };

/** A «По уровням» set (built in Learn, not a dictionary of its own). */
function isLevelPack(pack: Pack): boolean {
  return pack.id.startsWith("level-");
}

export class LearnView extends View {
  private ctx: Ctx;
  private session: Session | null = null;
  private autoTimer: number | null = null;
  private studyKeys = new Set<string>();
  private own: Pack[] = [];
  /** Word search on the dictionary list. */
  private query = "";
  /** The open topic's word list is shown instead of the current question. */
  private listOpen = false;
  /** Filter typed in the topic's word list. */
  private listQuery = "";
  /** The list of level sets is open (from the «Все слова по уровню» card). */
  private levelsOpen = false;
  /** «По уровням» sets, built once from the dictionaries. */
  private levelSets: Pack[] | null = null;
  /** Word → ids of the built-in dictionaries that have it. */
  private homeIndex: Map<string, string[]> | null = null;

  private daily: boolean;
  /** Daily lesson, step 2: the dictionary picked in the "Новые слова" window. */
  private dailyPackId: string | null;

  constructor(ctx: Ctx, intent: PageIntent = {}) {
    super("ew-learn");
    this.ctx = ctx;
    this.daily = !!intent.daily;
    this.dailyPackId = intent.pack ?? null;
  }

  render(): void {
    if (this.session && this.listOpen) this.renderPackList();
    else if (this.session) this.renderQuiz();
    else if (this.daily) void this.startDaily();
    else if (this.levelsOpen) this.renderLevels();
    else void this.renderTopics();
  }

  // ---------- daily lesson ----------

  /** Step 2 of "Занятие на сегодня": a few new words from the dictionary in progress. */
  private async startDaily(): Promise<void> {
    this.daily = false;
    const plan = await loadDailyPlan(this.ctx);
    const own = await this.ctx.readOwnPacks();
    if (!this.root.isConnected) return;
    const picked = [...this.ctx.packs, ...own].find((p) => p.id === this.dailyPackId) ?? plan.pack;
    if (!plan.wordsDone && picked) await this.start(picked, { daily: true, steps: stepCount(plan), findGoal: plan.findGoal });
    else void this.renderDailyDone(null);
  }

  /** End of step 2: on to grammar if it is part of today's lesson, otherwise the lesson is done. */
  private async renderDailyDone(s: Session | null): Promise<void> {
    const plan = await loadDailyPlan(this.ctx);
    if (!this.root.isConnected) return;
    const next = nextStep(plan, 2, this.ctx.i18n);
    const found = today(this.ctx.data).found ?? 0;
    // Too few unknown words in this dictionary: the step stopped at the question limit.
    const tooEasy = !!s && found < s.findGoal && s.items.length > 0 && (today(this.ctx.data).quizzed ?? 0) >= DAILY_MAX_QUESTIONS;
    const answered = s ? s.correct + s.wrong : 0;
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: next ? "✨" : "🎉" }),
        h("h2", { cls: "ew-title", text: next ? this.ctx.i18n.t("foundNewWords") : this.ctx.i18n.t("dailyComplete") }),
        answered
          ? h("p", { cls: "ew-subtitle", text: this.ctx.i18n.plural("dailyLearnResult", answered, { found: found }) })
          : h("p", { cls: "ew-subtitle", text: this.ctx.i18n.t("newWordsDoneToday") }),
        tooEasy ? h("p", { cls: "ew-hint", text: this.ctx.i18n.t("packAlmostKnown") }) : null,
        next ? null : h("p", { cls: "ew-hint", text: this.ctx.i18n.t("nextLessonTomorrow") }),
        h("div", { cls: "ew-actions ew-actions-center" }, [
          next
            ? button(this.ctx.i18n.t("nextStep", { step: next.step, label: next.label }), () => openStep(this.ctx, this.root, plan, next.step), { cls: "ew-btn-primary", iconAfter: "arrow-right" })
            : button(this.ctx.i18n.t("backHome"), () => this.ctx.open("home"), { cls: "ew-btn-primary", icon: "home" }),
          tooEasy ? button(this.ctx.i18n.t("anotherDictionary"), () => this.exit(), { cls: "ew-btn-secondary", icon: "layout-grid" }) : null,
          s && !tooEasy ? button(this.ctx.i18n.t("moreWords"), () => void this.start(s.pack), { cls: "ew-btn-secondary", icon: "sparkles" }) : null,
          next ? button(this.ctx.i18n.t("backHome"), () => this.ctx.open("home"), { cls: "ew-btn-ghost", icon: "home" }) : null,
        ]),
      ]),
    );
    this.focus();
  }

  // ---------- topics ----------

  private async renderTopics(): Promise<void> {
    const rows = await this.ctx.readStudyRows();
    if (!this.root.isConnected) return;
    this.studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
    this.own = await this.ctx.readOwnPacks();
    if (!this.root.isConnected) return;
    const sections = this.packSections();
    const ownCards = this.own.length
      ? this.own.map((pack) => this.topicCard(pack))
      : [
          h("button", { cls: "ew-topic ew-topic-add", attr: { type: "button" }, on: { click: () => this.ctx.openSettings() } }, [
            h("div", { cls: "ew-topic-head" }, [h("span", { cls: "ew-topic-emoji", text: "➕" })]),
            h("div", { cls: "ew-topic-title", text: this.ctx.i18n.t("connectTable") }),
            h("div", { cls: "ew-topic-desc", text: this.ctx.i18n.t("connectTableDescription") }),
          ]),
        ];

    const results = h("div", { cls: "ew-find-list", attr: { "aria-live": "polite" } });
    const browse = h("div", { cls: "ew-browse" });
    const fallback = h("p", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("wordsWithDefinitions") });
    const hasFallback = this.ctx.packs.some((pack) => pack.words.some((word) => word.glossLanguage === "en"));
    const search = h("input", {
      cls: "ew-input ew-search",
      attr: { type: "search", placeholder: this.ctx.i18n.t("findWord"), "aria-label": this.ctx.i18n.t("findWordLabel") },
    });
    search.value = this.query;
    const update = () => {
      this.query = search.value;
      const on = this.query.trim().length > 0;
      browse.hidden = on;
      results.hidden = !on;
      if (on) {
        const found = searchWords([...this.own, ...this.ctx.packs], this.query, undefined, this.ctx.i18n.language);
        fallback.hidden = !found.some(({ pack, entry }) => !pack.own && entry.glossLanguage === "en");
        results.replaceChildren(...(found.length ? found.map((hit) => this.foundCard(hit))
          : [h("div", { cls: "ew-empty ew-muted", text: this.ctx.i18n.t("wordMissing") })]));
      } else {
        fallback.hidden = !hasFallback;
      }
    };
    search.addEventListener("input", update);

    this.setContent(
      h("header", { cls: "ew-header" }, [
        h("div", {}, [
          h("h2", { cls: "ew-title", text: this.ctx.i18n.t("newWords") }),
          h("p", { cls: "ew-subtitle", text: this.ctx.i18n.t("learnDescription") }),
          fallback,
        ]),
      ]),
      search,
      results,
      browse,
    );
    browse.append(
      this.levelPicker(),
      h("div", { cls: "ew-section-head" }, [
        h("h3", { cls: "ew-section-title", text: this.ctx.i18n.t("myTables") }),
        this.own.length ? this.orderToggle() : null,
      ]),
      h("div", { cls: "ew-topic-grid" }, ownCards),
      ...sections,
    );
    update();
  }

  // ---------- word search ----------

  /** A found word: translation, meaning, example and a button to study it. */
  private foundCard(f: Found): HTMLElement {
    const { entry, pack } = f;
    const foot = h("div", { cls: "ew-find-foot" });
    const fill = () => {
      const source = h("span", { cls: "ew-muted ew-small", text: `${pack.emoji} ${pack.title}` });
      let action: HTMLElement;
      if (isInStudy(this.ctx, f, this.studyKeys)) action = wordStateChip(pack.own ? this.ctx.i18n.t("inTraining") : this.ctx.i18n.t("inWordTable"));
      else
        action = button(this.ctx.i18n.t("addToStudy"), async () => {
          (action as HTMLButtonElement).disabled = true;
          await addFoundToStudy(this.ctx, f);
          this.studyKeys.add(normalizeWord(entry.word));
          fill();
        }, { cls: "ew-btn-secondary", icon: "bookmark-plus" });
      foot.replaceChildren(source, h("span", { cls: "ew-spacer" }), action);
    };
    fill();
    return foundCard(this.ctx, f, foot).el;
  }

  /** Built-in dictionaries in groups: frequent words, phrasal verbs, topics. */
  /** Words already answered: a level set counts answers given in any dictionary. */
  private seenFor(pack: Pack): Set<string> {
    if (!isLevelPack(pack)) return new Set(this.ctx.data.seen[pack.id] ?? []);
    return new Set(Object.values(this.ctx.data.seen).flat());
  }

  /** One set per CEFR level: every built-in word of that level, most frequent first. */
  private levelPacks(): Pack[] {
    if (this.levelSets) return this.levelSets;
    const byLevel = new Map<Level, WordEntry[]>(LEVELS.map((l) => [l, []]));
    const taken = new Set<string>();
    for (const pack of this.ctx.packs) {
      for (const w of pack.words) {
        const key = normalizeWord(w.word);
        if (taken.has(key)) continue;
        taken.add(key);
        byLevel.get(w.level ?? "C1")!.push(w);
      }
    }
    this.levelSets = LEVELS.map((level) => ({
      id: `level-${level.toLowerCase()}`,
      title: this.ctx.i18n.t("levelTitle", { level: LEVEL_INFO[level].label }),
      emoji: LEVEL_EMOJI[level],
      description: this.ctx.i18n.t("levelDescription", { level: this.ctx.i18n.t(LEVEL_INFO[level].name) }),
      words: byLevel.get(level)!,
    }));
    return this.levelSets;
  }

  private packSections(): HTMLElement[] {
    const groups: { title: string; hint: string; test: (p: Pack) => boolean }[] = [
      { title: this.ctx.i18n.t("frequentWords"), hint: this.ctx.i18n.t("frequentWordsDescription"), test: (p) => p.id.startsWith("core-") || p.id.startsWith("more-") },
      { title: this.ctx.i18n.t("phrasalVerbs"), hint: this.ctx.i18n.t("phrasalDescription"), test: (p) => p.id.startsWith("phrasal-") },
      { title: this.ctx.i18n.t("topics"), hint: this.ctx.i18n.t("topicPackDescription"), test: () => true },
    ];
    const used = new Set<string>();
    return groups.flatMap((g, i) => {
      const packs = this.ctx.packs.filter((p) => !used.has(p.id) && g.test(p));
      packs.forEach((p) => used.add(p.id));
      if (!packs.length) return [];
      return [
        h("div", { cls: "ew-section-head" }, [h("h3", { cls: "ew-section-title", text: g.title }), h("span", { cls: "ew-muted ew-small", text: g.hint })]),
        // «Все слова по уровню» opens the first group.
        h("div", { cls: "ew-topic-grid" }, [i === 0 ? this.levelsCard() : null, ...packs.map((pack) => this.topicCard(pack))]),
      ];
    });
  }

  /** Done / total words of a level set (words answered in any dictionary count). */
  private levelProgress(pack: Pack): { done: number; total: number } {
    const seen = this.seenFor(pack);
    const known = new Set(this.ctx.data.known);
    return { done: pack.words.filter((w) => this.isDone(pack, w.word, seen, known)).length, total: pack.words.length };
  }

  /** One card for all level sets; it opens the list of levels. */
  private levelsCard(): HTMLButtonElement {
    let done = 0;
    let total = 0;
    for (const pack of this.levelPacks()) {
      const p = this.levelProgress(pack);
      done += p.done;
      total += p.total;
    }
    const card = h("button", { cls: "ew-topic", attr: { type: "button" } }, [
      h("div", { cls: "ew-topic-head" }, [h("span", { cls: "ew-topic-emoji", text: "📊" })]),
      h("div", { cls: "ew-topic-title", text: this.ctx.i18n.t("allWordsByLevel") }),
      h("div", { cls: "ew-topic-desc", text: this.ctx.i18n.t("allWordsByLevelDescription") }),
      h("div", { cls: "ew-topic-foot" }, [progressBar(done, total), h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("outOf", { done: done, total: total }) })]),
    ]);
    card.addEventListener("click", () => {
      this.levelsOpen = true;
      this.renderLevels();
    });
    return card;
  }

  /** The list of level sets: level, progress, tap to study. */
  private renderLevels(): void {
    const rows = this.levelPacks().map((pack, i) => {
      const level = LEVELS[i];
      const { done, total } = this.levelProgress(pack);
      const row = h("button", { cls: "ew-level-set", attr: { type: "button" } }, [
        h("span", { cls: `ew-chip ew-lv ew-lv-${level.toLowerCase()}`, text: LEVEL_INFO[level].label }),
        h("span", { cls: "ew-level-set-name", text: this.ctx.i18n.t(LEVEL_INFO[level].name) }),
        h("span", { cls: "ew-level-set-bar" }, [progressBar(done, total)]),
        h("span", { cls: "ew-muted ew-small ew-level-set-count", text: this.ctx.i18n.t("outOf", { done: done, total: total }) }),
        icon("chevron-right", "ew-icon ew-level-set-go"),
      ]);
      row.addEventListener("click", () => void this.start(pack));
      return row;
    });
    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.closeLevels(), { cls: "ew-btn-icon", icon: "arrow-left", title: this.ctx.i18n.t("backDictionaries") }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: this.ctx.i18n.t("allWordsByLevelHeading") }),
          h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("singleLevelDescription") }),
        ]),
        h("span", { cls: "ew-btn-icon-spacer" }),
      ]),
      h("div", { cls: "ew-card ew-level-sets" }, rows),
    );
  }

  private closeLevels(): void {
    this.levelsOpen = false;
    void this.renderTopics();
  }

  /** "По порядку / Вперемешку" for the user's own tables. */
  private orderToggle(): HTMLElement {
    const current = this.ctx.data.settings.ownOrder ?? "sequential";
    const option = (value: "sequential" | "random", label: string, iconName: string) => {
      const on = current === value;
      const b = h("button", { cls: `ew-seg-btn ${on ? "is-on" : ""}`, attr: { type: "button", "aria-pressed": String(on) } }, [icon(iconName), h("span", { text: label })]);
      b.addEventListener("click", () => {
        if (on) return;
        this.ctx.setOwnOrder(value);
        void this.renderTopics();
      });
      return b;
    };
    return h("div", { cls: "ew-seg-ctl", attr: { role: "group", "aria-label": this.ctx.i18n.t("ownWordOrder") } }, [
      option("sequential", this.ctx.i18n.t("inOrder"), "list-ordered"),
      option("random", this.ctx.i18n.t("randomOrder"), "shuffle"),
    ]);
  }

  /** Words of a topic already answered: the user's own words are in the study list anyway. */
  private isDone(pack: Pack, word: string, seen: Set<string>, known: Set<string>): boolean {
    const k = normalizeWord(word);
    return seen.has(k) || known.has(k) || (pack.own ? this.ctx.data.trainOwn.includes(k) : this.studyKeys.has(k));
  }

  private topicCard(pack: Pack): HTMLButtonElement {
    const seen = this.seenFor(pack);
    const known = new Set(this.ctx.data.known);
    const words = isLevelPack(pack) ? pack.words : byLevels(pack.words, this.ctx.data.settings.levels);
    const done = words.filter((w) => this.isDone(pack, w.word, seen, known)).length;
    const empty = words.length === 0;
    const card = h("button", { cls: `ew-topic ${empty ? "is-empty" : ""}`, attr: { type: "button" } }, [
      h("div", { cls: "ew-topic-head" }, [
        h("span", { cls: "ew-topic-emoji", text: pack.emoji }),
      ]),
      h("div", { cls: "ew-topic-title", text: pack.title }),
      pack.own || pack.description ? h("div", { cls: "ew-topic-desc", text: pack.own ? this.ctx.i18n.plural("ownPackSize", pack.words.length) : pack.description }) : null,
      h("div", { cls: "ew-topic-foot" }, [
        progressBar(done, words.length),
        h("span", { cls: "ew-muted ew-small", text: empty ? this.ctx.i18n.t("noWordsAtLevel") : this.ctx.i18n.t("outOf", { done: done, total: words.length }) }),
      ]),
    ]);
    if (empty) card.disabled = true;
    card.addEventListener("click", () => void this.start(pack));
    return card;
  }

  private async start(pack: Pack, opts: { limit?: number; daily?: boolean; steps?: number; findGoal?: number } = {}): Promise<void> {
    // The dictionary opened last is where the daily lesson takes new words from.
    if (!isLevelPack(pack) && this.ctx.data.settings.dailyPack !== pack.id) {
      this.ctx.data.settings.dailyPack = pack.id;
      this.ctx.persist();
    }
    const rows = await this.ctx.readStudyRows();
    if (!this.root.isConnected) return;
    this.studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
    const seen = this.seenFor(pack);
    const known = new Set(this.ctx.data.known);
    const fresh = (isLevelPack(pack) ? pack.words : byLevels(pack.words, this.ctx.data.settings.levels)).filter((w) => !this.isDone(pack, w.word, seen, known));
    // Own tables: in the order of the note, or shuffled, as the user chose.
    const ordered = pack.own && this.ctx.data.settings.ownOrder === "random" ? shuffle(fresh) : fresh;
    const queue = opts.limit ? ordered.slice(0, opts.limit) : ordered;
    this.session = { pack, queue, items: [], pos: -1, correct: 0, wrong: 0, addedCount: 0, daily: !!opts.daily, steps: opts.steps ?? 2, findGoal: opts.findGoal ?? 0 };
    this.next();
  }

  /** Level filter: toggles; at least one level stays on. */
  private levelPicker(): HTMLElement {
    return levelPicker(this.ctx.i18n, this.ctx.data.settings.levels, this.ctx.i18n.t("wordLevel"), (levels) => {
      this.ctx.setLevels(levels);
      void this.renderTopics();
    });
  }


  // ---------- quiz ----------

  private makeItem(entry: WordEntry, pack: Pack): Item | null {
    const others = this.ctx.packs.filter((p) => p.id !== pack.id).flatMap((p) => p.words);
    const { preferred, fallback } = entryPools(entry, pack.words, others);
    const label = entryLabel(entry);
    const choice = buildChoice(label, preferred, fallback, entryExclude(entry), 4, Math.random, entry.glossLanguage);
    // The user's table in another language has no dictionary to borrow wrong answers from.
    if (!label || choice.options.length < 2) return null;
    return { entry, ...choice, chosen: null, added: false, revealed: false };
  }

  private get item(): Item | null {
    const s = this.session;
    return s && s.pos >= 0 ? s.items[s.pos] ?? null : null;
  }

  private next(): void {
    const s = this.session;
    if (!s) return;
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    if (s.pos < s.items.length - 1) {
      s.pos++;
    } else {
      // Daily lesson: stop once enough unknown words are found (or after the question limit).
      const day = today(this.ctx.data);
      const enough = s.daily && ((day.found ?? 0) >= s.findGoal || (day.quizzed ?? 0) >= DAILY_MAX_QUESTIONS);
      let item: Item | null = null;
      while (!enough && !item && s.queue.length) {
        item = this.makeItem(s.queue.shift()!, s.pack);
      }
      if (!item) {
        s.pos = s.items.length;
        this.renderDone();
        return;
      }
      s.items.push(item);
      s.pos = s.items.length - 1;
    }
    this.renderQuiz();
  }

  private back(): void {
    const s = this.session;
    if (!s || s.pos <= 0) return;
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    s.pos = Math.min(s.pos, s.items.length) - 1;
    this.renderQuiz();
  }

  private answered(it: Item): boolean {
    return it.chosen !== null || it.revealed;
  }

  private async choose(i: number): Promise<void> {
    const s = this.session;
    const it = this.item;
    if (!s || !it || this.answered(it)) return;
    it.chosen = i;
    const right = i === it.correctIndex;
    if (right) s.correct++;
    else s.wrong++;
    await this.markSeen(s.pack, it.entry.word);
    if (s.pack.own && right) await this.ctx.markKnown(it.entry.word);
    else if (!right) await this.add(it, false);
    if (!this.root.isConnected) return;
    if (right && s.pos === s.items.length - 1) {
      this.autoTimer = this.later(() => this.next(), this.ctx.data.settings.autoAdvanceMs);
    }
    this.renderQuiz();
  }

  private async add(it: Item, render = true): Promise<void> {
    const s = this.session;
    if (!s || it.added) return;
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    // Own tables: the row stays in the user's note, the word just joins training.
    let status: "added" | "exists" = "added";
    if (s.pack.own) await this.ctx.addToTraining(it.entry.word);
    else status = await this.ctx.addToStudy(it.entry);
    it.added = true;
    if (status === "added") {
      s.addedCount++;
      const day = today(this.ctx.data);
      day.found = (day.found ?? 0) + 1;
      this.ctx.persist();
    }
    this.studyKeys.add(normalizeWord(it.entry.word));
    if (!this.answered(it)) {
      it.revealed = true;
      await this.markSeen(s.pack, it.entry.word);
    }
    if (render && this.root.isConnected) this.renderQuiz();
  }

  private async know(it: Item): Promise<void> {
    const s = this.session;
    if (!s) return;
    await this.ctx.markKnown(it.entry.word);
    await this.markSeen(s.pack, it.entry.word);
    if (!this.answered(it)) it.revealed = true;
    if (this.root.isConnected) this.next();
  }

  private renderQuiz(): void {
    const s = this.session;
    const it = this.item;
    if (!s || !it) return;
    const done = this.answered(it);
    const total = s.items.length + s.queue.length;
    const found = today(this.ctx.data).found ?? 0;
    const position = s.pos + 1;
    const isLatest = s.pos === s.items.length - 1;
    const right = it.chosen === it.correctIndex;

    const options = it.options.map((text, i) => {
      let state = "";
      if (done) {
        if (i === it.correctIndex) state = "is-correct";
        else if (i === it.chosen) state = "is-wrong";
        else state = "is-dim";
      }
      const b = h("button", { cls: `ew-option ${state}`, attr: { type: "button", "aria-keyshortcuts": String(i + 1) } }, [
        h("span", { cls: "ew-option-key", text: String(i + 1) }),
        h("span", { cls: "ew-option-text", text, attr: { lang: it.entry.glossLanguage ?? "ru" } }),
        state === "is-correct" ? icon("check", "ew-icon ew-option-mark") : null,
        state === "is-wrong" ? icon("x", "ew-icon ew-option-mark") : null,
      ]);
      if (done) b.setAttribute("aria-disabled", "true");
      b.addEventListener("click", () => void this.choose(i));
      return b;
    });

    let feedback: HTMLElement | null = null;
    if (done) {
      const ex = it.entry.examples[0];
      const title = it.revealed && it.chosen === null
        ? h("div", { cls: "ew-feedback-title" }, [icon("bookmark-plus"), h("span", { text: this.ctx.i18n.t("addedToStudy") })])
        : right
          ? h("div", { cls: "ew-feedback-title" }, [icon("check-circle-2"), h("span", { text: this.ctx.i18n.t("correct") })])
          : h("div", { cls: "ew-feedback-title" }, [icon("x-circle"), h("span", { text: s.pack.own ? this.ctx.i18n.t("wrongAddedTraining") : this.ctx.i18n.t("wrongAddedTable") })]);
      feedback = h("div", { cls: `ew-feedback ${right ? "is-correct" : it.chosen === null ? "is-info" : "is-wrong"}`, attr: { role: "status" } }, [
        title,
        h("div", { cls: "ew-feedback-def", text: it.entry.senses.map((x) => x.ru || x.en).filter(Boolean).join(" · "), attr: { lang: it.entry.glossLanguage ?? "ru" } }),
        ex ? h("div", { cls: "ew-example" }, [h("div", { text: ex.en, attr: { lang: "en" } }), ex.ru ? h("div", { cls: "ew-muted", text: ex.ru, attr: { lang: it.entry.glossLanguage ?? "ru" } }) : null]) : null,
      ]);
    }

    const autoBar = done && right && isLatest && this.autoTimer !== null
      ? h("div", { cls: "ew-auto", style: { "--ew-auto-ms": `${this.ctx.data.settings.autoAdvanceMs}ms` } })
      : null;

    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.back(), { cls: "ew-btn-icon", icon: "arrow-left", title: this.ctx.i18n.t("previousWord"), disabled: s.pos <= 0 }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: s.daily ? this.ctx.i18n.t("learnDailyStep", { steps: s.steps, pack: s.pack.title }) : `${s.pack.emoji} ${s.pack.title}` }),
          s.daily
            ? h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("unknownProgress", { found: Math.min(found, s.findGoal), goal: s.findGoal }) })
            : h("span", { cls: "ew-muted ew-small", text: `${position} / ${total}` }),
        ]),
        button("", () => this.openList(), { cls: "ew-btn-icon", icon: "list", title: this.ctx.i18n.t("allTopicWords") }),
        button("", () => this.exit(), { cls: "ew-btn-icon", icon: "layout-grid", title: this.ctx.i18n.t("backTopics") }),
      ]),
      s.daily ? progressBar(found, Math.max(s.findGoal, 1), "ew-bar-thin") : progressBar(position - (done ? 0 : 1), Math.max(total, 1), "ew-bar-thin"),
      h("section", { cls: "ew-card ew-word-card" }, [
        h("div", { cls: "ew-card-top" }, [
          levelChip(this.ctx.i18n, it.entry.level),
          posLabel(this.ctx.i18n, it.entry.pos) ? h("span", { cls: "ew-chip", text: posLabel(this.ctx.i18n, it.entry.pos) }) : null,
        ]),
        h("div", { cls: "ew-word", text: it.entry.word, attr: { lang: "en" } }),
        h("div", { cls: "ew-ipa-row" }, [
          it.entry.ipa ? h("span", { cls: "ew-ipa", text: `/${it.entry.ipa}/` }) : null,
          speakButton(this.ctx, it.entry.word),
        ]),
      ]),
      h("div", { cls: "ew-options", attr: { role: "group", "aria-label": this.ctx.i18n.t(it.entry.glossLanguage === "en" ? "definitionOptions" : "translationOptions") } }, options),
      autoBar,
      feedback,
      h("footer", { cls: "ew-actions" }, [
        it.added
          ? h("span", { cls: "ew-chip ew-chip-ok" }, [icon("check"), h("span", { text: s.pack.own ? this.ctx.i18n.t("inTraining") : this.ctx.i18n.t("inWordTable") })])
          : button(this.ctx.i18n.t("addToStudy"), () => void this.add(it), { cls: "ew-btn-secondary", icon: "bookmark-plus" }),
        done ? null : button(this.ctx.i18n.t("knowThisWord"), () => void this.know(it), { cls: "ew-btn-ghost", icon: "check-check" }),
        h("span", { cls: "ew-spacer" }),
        done ? nextButton(isLatest ? this.ctx.i18n.t("next") : this.ctx.i18n.t("forward"), () => this.next()) : null,
      ]),
      keyHint(this.ctx.i18n, ["keyChoose", "keyNext", "keyBack"]),
    );
    this.focus();
  }

  private renderDone(): void {
    const s = this.session;
    if (!s) return;
    if (s.daily) {
      void this.renderDailyDone(s);
      return;
    }
    const answered = s.correct + s.wrong;
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: "🎉" }),
        h("h2", { cls: "ew-title", text: answered ? this.ctx.i18n.t("topicComplete") : this.ctx.i18n.t("topicAlreadyComplete") }),
        answered
          ? h("p", { cls: "ew-subtitle", text: this.ctx.i18n.plural("packLearnResult", s.addedCount, { correct: s.correct, total: answered }) })
          : h("p", { cls: "ew-subtitle", text: this.ctx.i18n.t("topicCompleteNext") }),
        h("div", { cls: "ew-actions ew-actions-center" }, [
          s.addedCount ? button(this.ctx.i18n.t("trainAction"), () => this.ctx.open("train"), { cls: "ew-btn-primary", icon: "dumbbell" }) : null,
          button(this.ctx.i18n.t("backTopics"), () => this.exit(), { cls: "ew-btn-secondary", icon: "layout-grid" }),
          button(this.ctx.i18n.t("restartTopic"), () => void this.restart(s.pack), { cls: "ew-btn-ghost", icon: "rotate-ccw" }),
        ]),
      ]),
    );
  }

  // ---------- the open topic's word list ----------

  private openList(): void {
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    this.listOpen = true;
    this.renderPackList();
  }

  private closeList(): void {
    this.listOpen = false;
    this.renderQuiz();
  }

  /** Where a word of the topic stands for the user. */
  private wordState(pack: Pack, word: string, seen: Set<string>, known: Set<string>): { dot: string; label: string } {
    const key = normalizeWord(word);
    if (pack.own ? this.ctx.data.trainOwn.includes(key) : this.studyKeys.has(key)) return { dot: "learning", label: this.ctx.i18n.t("learning") };
    if (known.has(key)) return { dot: "learned", label: this.ctx.i18n.t("known") };
    if (seen.has(key)) return { dot: "new", label: this.ctx.i18n.t("completed") };
    return { dot: "new", label: this.ctx.i18n.t("fresh") };
  }

  /** All words of the open topic as a table: word, translation, status. */
  private renderPackList(): void {
    const s = this.session;
    if (!s) return;
    const pack = s.pack;
    const seen = this.seenFor(pack);
    const known = new Set(this.ctx.data.known);
    const rows = pack.words.map((entry) => ({ entry, state: this.wordState(pack, entry.word, seen, known) }));
    const studying = rows.filter((r) => r.state.label === this.ctx.i18n.t("learning")).length;
    const knownCount = rows.filter((r) => r.state.label === this.ctx.i18n.t("known")).length;

    const body = h("tbody");
    const none = h("p", { cls: "ew-muted ew-words-none", text: this.ctx.i18n.t("nothingFound") });
    const fold = (t: string) => t.toLowerCase().replace(/ё/g, "е");
    const draw = () => {
      const q = fold(this.listQuery.trim());
      const match = wordMatcher(this.listQuery);
      const shown = !q ? rows : this.ctx.i18n.language === "ru"
        ? rows.filter((r) => fold(r.entry.word).includes(q) || r.entry.translations.some((t) => fold(t).includes(q)))
        : rows.map((row) => ({ ...row, score: match(row.entry) }))
          .filter((row) => Number.isFinite(row.score)).sort((a, b) => a.score - b.score);
      none.hidden = shown.length > 0;
      body.replaceChildren(...shown.map(({ entry, state }) =>
        h("tr", { cls: "ew-words-row ew-pack-row" }, [
          h("td", { cls: "ew-words-word" }, [
            h("span", { cls: "ew-words-en", text: entry.word, attr: { lang: "en" } }),
            levelChip(this.ctx.i18n, entry.level),
            speakButton(this.ctx, entry.word),
          ]),
          h("td", { cls: "ew-words-tr", text: entry.translations.join(", "), attr: { lang: entry.glossLanguage ?? "ru" } }),
          h("td", { cls: "ew-words-status" }, [
            h("span", { cls: "ew-words-state" }, [h("span", { cls: `ew-dot ew-dot-${state.dot}` }), h("span", { text: state.label })]),
          ]),
        ]),
      ));
    };
    const search = h("input", {
      cls: "ew-input ew-search",
      attr: { type: "search", placeholder: this.ctx.i18n.t("searchTopicWord"), "aria-label": this.ctx.i18n.t("searchTopicWordLabel") },
    });
    search.value = this.listQuery;
    search.addEventListener("input", () => {
      this.listQuery = search.value;
      draw();
    });
    draw();

    this.setContent(
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.closeList(), { cls: "ew-btn-icon", icon: "arrow-left", title: this.ctx.i18n.t("backWords") }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: `${pack.emoji} ${pack.title}` }),
          h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.plural("packWordStats", pack.words.length, { learning: studying, known: knownCount }) }),
        ]),
        button("", () => this.exit(), { cls: "ew-btn-icon", icon: "layout-grid", title: this.ctx.i18n.t("backTopics") }),
      ]),
      search,
      h("table", { cls: "ew-words-table" }, [
        h("thead", {}, [h("tr", {}, [h("th", { text: this.ctx.i18n.t("word") }), h("th", { text: this.ctx.i18n.t("translation") }), h("th", { text: this.ctx.i18n.t("status") })])]),
        body,
      ]),
      none,
      h("footer", { cls: "ew-actions" }, [
        h("span", { cls: "ew-spacer" }),
        button(this.ctx.i18n.t("backWords"), () => this.closeList(), { cls: "ew-btn-primary", icon: "sparkles" }),
      ]),
    );
  }

  private async restart(pack: Pack): Promise<void> {
    if (isLevelPack(pack)) this.resetLevel(pack);
    else await this.ctx.resetPack(pack.id);
    await this.start(pack);
  }

  /** Dictionaries that have a word (built-in only), by its normalised form. */
  private homePacks(word: string): string[] {
    if (!this.homeIndex) {
      this.homeIndex = new Map();
      for (const p of this.ctx.packs) {
        for (const w of p.words) {
          const key = normalizeWord(w.word);
          const ids = this.homeIndex.get(key);
          if (ids) ids.push(p.id);
          else this.homeIndex.set(key, [p.id]);
        }
      }
    }
    return this.homeIndex.get(normalizeWord(word)) ?? [];
  }

  /** An answered word. In a level set it counts in every dictionary that has the word. */
  private async markSeen(pack: Pack, word: string): Promise<void> {
    const homes = isLevelPack(pack) ? this.homePacks(word) : [];
    if (!homes.length) return this.ctx.markSeen(pack.id, word);
    const key = normalizeWord(word);
    for (const id of homes.slice(1)) {
      const list = (this.ctx.data.seen[id] ??= []);
      if (!list.includes(key)) list.push(key);
    }
    // One call, so the day's quiz count goes up once.
    await this.ctx.markSeen(homes[0], word);
  }

  /** «Пройти заново» for a level set: its words become new again in every dictionary. */
  private resetLevel(pack: Pack): void {
    const words = new Set(pack.words.map((w) => normalizeWord(w.word)));
    const { data } = this.ctx;
    delete data.seen[pack.id];
    for (const id of Object.keys(data.seen)) data.seen[id] = data.seen[id].filter((k) => !words.has(k));
    data.known = data.known.filter((k) => !words.has(k));
    this.ctx.persist();
  }

  private exit(): void {
    this.cancel(this.autoTimer);
    this.autoTimer = null;
    this.session = null;
    this.listOpen = false;
    this.listQuery = "";
    if (this.levelsOpen) this.renderLevels();
    else void this.renderTopics();
  }

  protected onKey(e: KeyboardEvent): void {
    const it = this.item;
    if (!this.session || !it || this.listOpen || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^[1-4]$/.test(e.key) && !this.answered(it)) {
      e.preventDefault();
      void this.choose(Number(e.key) - 1);
    } else if ((e.key === "Enter" || e.key === " " || e.key === "ArrowRight") && this.answered(it)) {
      e.preventDefault();
      this.next();
    } else if (e.key === "ArrowLeft" || e.key === "Backspace") {
      e.preventDefault();
      this.back();
    }
  }
}
