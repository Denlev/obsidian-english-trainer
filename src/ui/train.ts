import type { LabelKey } from "../i18n/index.ts";
import type { Ctx, PageIntent } from "../controller.ts";
import { loadDailyPlan, nextStep, stepCount } from "../daily.ts";
import { openStep } from "./daily-choice.ts";
import { today, type TrainFocus } from "../data.ts";
import { dueTopics, interleave, pickReview, REVIEW_TOPICS_PER_SESSION, roundRobin, type GrammarTopic } from "../grammar.ts";
import { buildChoice, canTrainRow, checkTyped, entryExclude, findWordParts, letterHint, plainTranslation, rowKey, shuffle, translationOption, type TypedResult } from "../quiz.ts";
import { dueLabel, isDue, type StoredCard } from "../srs.ts";
import { levelOf } from "../levels.ts";
import { normalizeWord } from "../table.ts";
import type { Grade, StudyRow, WordEntry } from "../types.ts";
import { button, h, icon, keyHint, levelChip, nextButton, posLabel, progressBar, speakButton, View } from "./dom.ts";
import { ExerciseCard, exerciseLabel } from "./exercise.ts";
import { CONTRASTS, contrastTopic, pickContrasts, studiedContrasts, type Contrast } from "../contrasts.ts";
import { hasContrast } from "../grammar-pictures.ts";
import { pictureGrid } from "./picture.ts";
import { exercisePictures, grammarKeyPoints } from "./grammar-key-points.ts";
import { SharedTranslations, typedShared } from "../shared-translations.ts";
import { isSynonym } from "../synonyms.ts";
import { rowDetails } from "./word-details.ts";

type Mode = "en-ru" | "ru-en" | "cloze" | "type" | "listen";

/** Modes answered by typing. */
const TYPED: Mode[] = ["type", "listen"];

/** Memory stability in days from which a word counts as well known and is typed without a letter hint. */
const WELL_KNOWN = 21;

interface Item {
  kind: "word";
  row: StudyRow;
  mode: Mode;
  prompt: string;
  /** Cloze: the sentence as text and gaps (a phrasal verb split by its object has two), and the Russian hint. */
  cloze?: { segments: (string | { gap: string })[]; hint: string };
  /** Dictation: what is spoken, the sentence with its gap (if any) and the translation shown after the answer. */
  listen?: { speak: string; segments: (string | { gap: string })[] | null; ru: string; played: boolean };
  /** Typed answer when it differs from the word itself (a form in a sentence, e.g. "went"). */
  answer?: string;
  options: string[];
  correctIndex: number;
  chosen: number | null;
  typed: string;
  /** A synonym was typed first: the answer gets one more try and counts as hard. */
  hinted?: boolean;
  /** Another word with the same translation was typed: it counts, as hard, and the card names the word that was meant. */
  shared?: string;
  /** Typed word that is still being learned: its first letters and length are shown. */
  letters?: string;
  /** "I don't remember": a mistake for the schedule, shown without blame. */
  forgot?: boolean;
  result: TypedResult | null;
  isNew: boolean;
  /** The answer moves the word's review schedule (off in practice and for words not due yet). */
  schedule: boolean;
  /** Repeated after a mistake: shown again but not scheduled again. */
  retry: boolean;
  nextLabel: string | null;
}

/** A grammar exercise from a topic due for review, placed between word cards. */
interface GrammarItem {
  kind: "grammar";
  topic: GrammarTopic;
  index: number;
  card: ExerciseCard | null;
}

interface RecallItem {
  kind: "recall";
  topic: GrammarTopic;
}

type QueueItem = Item | GrammarItem | RecallItem;

interface TopicTally {
  correct: number;
  total: number;
  expected: number;
  shown: number[];
  missed: number[];
  ruleRevealed: boolean;
}

interface Session {
  queue: QueueItem[];
  pos: number;
  practice: boolean;
  correct: number;
  wrong: number;
  scheduled: Set<string>;
  startedAt: number;
  grammar: Map<string, TopicTally>;
  topicsDone: number;
  /** Step 1 of the daily lesson. */
  daily: boolean;
  /** Words picked in the word table. */
  picked: boolean;
}

const MODE_LABEL: Record<Mode, LabelKey> = {
  "en-ru": "chooseTranslation",
  "ru-en": "chooseEnglishWord",
  cloze: "completeSentence",
  type: "typeEnglishWord",
  listen: "dictation",
};

const PRACTICE_SIZE = 10;

/** Puts a "recall the rule" card before the first exercise of each topic that has key points. */
function withRecall(items: QueueItem[]): QueueItem[] {
  const introduced = new Set<string>();
  return items.flatMap<QueueItem>((item) => {
    if (item.kind !== "grammar" || !item.topic.keyPoints.length || introduced.has(item.topic.id)) return [item];
    introduced.add(item.topic.id);
    return [{ kind: "recall", topic: item.topic }, item];
  });
}

export class TrainView extends View {
  private ctx: Ctx;
  private rows: StudyRow[] = [];
  private session: Session | null = null;
  private dict = new Map<string, WordEntry>();
  /** Words with a common translation, across all dictionaries and the word table. */
  private shared = new SharedTranslations([]);
  private input: HTMLInputElement | null = null;

  private daily: boolean;
  /** Words picked in the word table; training them starts at once. */
  private picked: Set<string> | null;
  /** Similar topics to start with: an id from CONTRASTS, or "all". */
  private contrast: string | undefined;
  /** Steps of today's lesson (2 or 3), for the "шаг 1 из N" label. */
  private steps = 2;

  constructor(ctx: Ctx, intent: PageIntent = {}) {
    super("ew-train");
    this.ctx = ctx;
    this.daily = !!intent.daily;
    this.contrast = intent.contrast;
    this.picked = intent.words ? new Set(intent.words) : null;
    for (const pack of ctx.packs) for (const w of pack.words) {
      const key = normalizeWord(w.word);
      if (w.glossLanguage !== "en" || !this.dict.has(key)) this.dict.set(key, w);
    }
  }

  render(): void {
    if (this.session) this.renderItem();
    else void this.renderStart();
  }

  private card(row: StudyRow): StoredCard | undefined {
    return this.ctx.data.cards[rowKey(row)];
  }

  private grammarDue(): GrammarTopic[] {
    return dueTopics(this.ctx.grammar, this.ctx.data.grammar).filter((topic) => topic.exercises.some((ex) => !ex.unavailable)).slice(0, REVIEW_TOPICS_PER_SESSION);
  }

  private plan(): { due: StudyRow[]; fresh: StudyRow[]; newLeft: number } {
    const now = new Date();
    const due = this.rows
      .filter((r) => isDue(this.card(r), now) && (this.card(r)?.reps ?? 0) > 0)
      .sort((a, b) => new Date(this.card(a)!.dueAt).getTime() - new Date(this.card(b)!.dueAt).getTime());
    const newLeft = Math.max(0, this.ctx.data.settings.dailyNewLimit - today(this.ctx.data).newWords);
    const fresh = this.rows.filter((r) => (this.card(r)?.reps ?? 0) === 0).slice(0, newLeft);
    return { due, fresh, newLeft };
  }

  // ---------- start ----------

  private async renderStart(): Promise<void> {
    const rows = await this.ctx.readTrainRows();
    if (!this.root.isConnected) return;
    this.rows = rows.filter((row) => canTrainRow(row, this.canListen()));
    this.shared = new SharedTranslations([...this.ctx.packs.flatMap(({ words }) => words), ...this.rows]);
    if (this.contrast) {
      const { contrast } = this;
      this.contrast = undefined;
      const chosen = contrast === "all" ? studiedContrasts(this.ctx.data.grammar) : CONTRASTS.filter(({ id }) => id === contrast);
      if (chosen.length) return this.startContrasts(chosen);
    }
    const { due, fresh } = this.plan();
    const topics = this.grammarDue();
    if (this.picked) {
      const picked = this.picked;
      const rows = this.rows.filter((r) => picked.has(rowKey(r)));
      if (rows.length) return this.startPicked(rows);
      this.picked = null;
    }
    if (this.daily) {
      // Daily lesson: reviews start right away; with nothing to review, go on to new words.
      this.daily = false;
      const plan = await loadDailyPlan(this.ctx);
      if (!this.root.isConnected) return;
      this.steps = stepCount(plan);
      if (due.length + fresh.length + topics.length > 0) this.start(false, true);
      else {
        const next = nextStep(plan, 1, this.ctx.i18n);
        this.ctx.open(next?.page ?? "home", next?.intent);
      }
      return;
    }
    const inReview = Object.values(this.ctx.data.grammar).filter((p) => p.review && p.card).length;
    const header = h("header", { cls: "ew-header" }, [
      h("div", {}, [
        h("h2", { cls: "ew-title", text: this.ctx.i18n.t("training") }),
        h("p", { cls: "ew-subtitle", text: this.ctx.i18n.t("trainingDescription") }),
      ]),
    ]);

    if (this.rows.length === 0 && topics.length === 0) {
      this.setContent(
        header,
        h("section", { cls: "ew-card ew-empty" }, [
          h("div", { cls: "ew-done-emoji", text: "📭" }),
          h("p", { text: inReview ? this.ctx.i18n.t("trainingEmptyReviewed") : this.ctx.i18n.t("wordTableEmpty") }),
          h("div", { cls: "ew-actions ew-actions-center" }, [
            button(this.ctx.i18n.t("findNewWords"), () => this.ctx.open("learn"), { cls: "ew-btn-primary", icon: "sparkles" }),
            button(this.ctx.i18n.t("grammar"), () => this.ctx.open("grammar"), { cls: "ew-btn-ghost", icon: "book-open" }),
          ]),
        ]),
      );
      return;
    }

    const focus = this.focusShown(topics.length, inReview) ? this.ctx.data.settings.trainFocus ?? "all" : "all";
    const wordCount = focus === "grammar" ? 0 : due.length + fresh.length;
    const topicCount = focus === "words" ? 0 : topics.length;
    const total = wordCount + topicCount;
    const toggle = this.focusShown(topics.length, inReview) ? this.focusToggle(focus, due.length + fresh.length, topics.length) : null;
    const stats = h("div", { cls: "ew-tiles" }, [
      this.tile(this.ctx.i18n.number(due.length), this.ctx.i18n.t("dueLower"), "rotate-ccw"),
      this.tile(this.ctx.i18n.number(fresh.length), this.ctx.i18n.t("newToday"), "sparkles"),
      inReview ? this.tile(this.ctx.i18n.number(topics.length), this.ctx.i18n.plural("grammarUnit", topics.length), "book-open") : null,
      this.tile(this.ctx.i18n.number(this.rows.length), this.ctx.i18n.t("totalInList"), "list"),
    ]);

    if (total === 0 && focus === "grammar") {
      const studied = this.studiedTopics();
      const next = Object.values(this.ctx.data.grammar)
        .filter((p) => p.review && p.card)
        .map((p) => p.card!)
        .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
      this.setContent(
        header,
        stats,
        h("section", { cls: "ew-card ew-empty" }, [
          toggle,
          h("div", { cls: "ew-done-emoji", text: "✅" }),
          h("p", { cls: "ew-strong", text: this.ctx.i18n.t("grammarReviewsDone") }),
          next ? h("p", { cls: "ew-muted", text: this.ctx.i18n.t("nextReview", { when: dueLabel(next, undefined, this.ctx.i18n) }) }) : null,
          h("div", { cls: "ew-actions ew-actions-center" }, [
            studied.length ? button(this.ctx.i18n.t("practiceStudiedTopics"), () => this.startGrammarPractice(), { cls: "ew-btn-secondary", icon: "dumbbell" }) : null,
            button(this.ctx.i18n.t("grammar"), () => this.ctx.open("grammar"), { cls: "ew-btn-ghost", icon: "book-open" }),
          ]),
          studied.length ? h("p", { cls: "ew-hint", text: this.ctx.i18n.t("extraPracticeDescription") }) : null,
        ]),
        this.contrastCard(),
      );
      return;
    }

    if (total === 0) {
      const next = this.rows
        .map((r) => this.card(r))
        .filter((c): c is StoredCard => !!c)
        .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())[0];
      this.setContent(
        header,
        stats,
        h("section", { cls: "ew-card ew-empty" }, [
          toggle,
          h("div", { cls: "ew-done-emoji", text: "✅" }),
          h("p", { cls: "ew-strong", text: this.ctx.i18n.t("reviewsDoneToday") }),
          next ? h("p", { cls: "ew-muted", text: this.ctx.i18n.t("nextReview", { when: dueLabel(next, undefined, this.ctx.i18n) }) }) : null,
          h("div", { cls: "ew-actions ew-actions-center" }, [
            this.rows.length ? button(this.ctx.i18n.t("extraPractice"), () => this.start(true), { cls: "ew-btn-secondary", icon: "dumbbell" }) : null,
            button(this.ctx.i18n.t("newWords"), () => this.ctx.open("learn"), { cls: "ew-btn-ghost", icon: "sparkles" }),
          ]),
          h("p", { cls: "ew-hint", text: this.ctx.i18n.t("extraPracticeDescription") }),
        ]),
        this.contrastCard(),
      );
      return;
    }

    this.setContent(
      header,
      stats,
      h("section", { cls: "ew-card ew-start" }, [
        toggle,
        h("p", { cls: "ew-strong", text: this.todayText(wordCount, topicCount) }),
        topicCount ? h("p", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("trainingGrammarTopics", { topics: topics.map((t) => t.title).join(", ") }) }) : null,
        h("p", { cls: "ew-muted", text: this.ctx.i18n.t("trainingTime", { minutes: Math.max(1, Math.round(wordCount * 0.2 + topicCount * 1.5)) }) }),
        button(this.ctx.i18n.t("startTraining"), () => this.start(false, false, focus), { cls: "ew-btn-primary ew-btn-lg", icon: "play" }),
      ]),
      this.contrastCard(),
    );
    this.focus();
  }

  private todayText(cards: number, topics: number): string {
    const parts = [];
    if (cards) parts.push(this.ctx.i18n.plural("cardCount", cards));
    if (topics) parts.push(this.ctx.i18n.plural("grammarCount", topics));
    return this.ctx.i18n.t("trainingToday", { items: this.ctx.i18n.list(parts) });
  }

  /** The Words / Grammar switch matters only when the user trains both. */
  private focusShown(topicsDue: number, inReview: number): boolean {
    return this.rows.length > 0 && (topicsDue > 0 || inReview > 0);
  }

  /** "Всё / Слова / Грамматика" with what is due in each; the choice is remembered. */
  private focusToggle(current: TrainFocus, words: number, topics: number): HTMLElement {
    const option = (value: TrainFocus, label: string, count: number) => {
      const on = current === value;
      const b = h("button", { cls: `ew-seg-btn ${on ? "is-on" : ""}`, attr: { type: "button", "aria-pressed": String(on) } }, [
        h("span", { text: label }),
        h("span", { cls: "ew-seg-count", text: this.ctx.i18n.number(count) }),
      ]);
      b.addEventListener("click", () => {
        if (on) return;
        this.ctx.setTrainFocus(value);
        void this.renderStart();
      });
      return b;
    };
    return h("div", { cls: "ew-seg-ctl ew-train-focus", attr: { role: "group", "aria-label": this.ctx.i18n.t("trainFocusLabel") } }, [
      option("all", this.ctx.i18n.t("trainFocusAll"), words + topics),
      option("words", this.ctx.i18n.t("trainFocusWords"), words),
      option("grammar", this.ctx.i18n.t("grammar"), topics),
    ]);
  }

  /** Topics the user has practised, with exercises that can be shown. */
  private studiedTopics(): GrammarTopic[] {
    return this.ctx.grammar.filter((t) => this.ctx.data.grammar[t.id]?.practicedAt && t.exercises.some((ex) => !ex.unavailable));
  }

  /** Extra grammar practice: a few studied topics, recall first; the review schedule stays as it is. */
  private startGrammarPractice(): void {
    const grammar = new Map<string, TopicTally>();
    const exercises: GrammarItem[][] = [];
    for (const topic of shuffle(this.studiedTopics()).slice(0, REVIEW_TOPICS_PER_SESSION)) {
      const shown = pickReview(topic, this.ctx.data.grammar[topic.id]);
      if (!shown.length) continue;
      grammar.set(topic.id, { correct: 0, total: 0, expected: shown.length, shown, missed: [], ruleRevealed: false });
      exercises.push(shown.map((index) => ({ kind: "grammar", topic, index, card: null })));
    }
    this.session = { queue: withRecall(roundRobin(exercises)), pos: 0, practice: true, correct: 0, wrong: 0, scheduled: new Set(), startedAt: Date.now(), grammar, topicsDone: 0, daily: false, picked: false };
    this.renderItem();
  }

  /** Questions about similar rules, mixed and without the topic names; the review schedule stays as it is. */
  private startContrasts(contrasts: Contrast[]): void {
    const { i18n } = this.ctx;
    const grammar = new Map<string, TopicTally>();
    const queue = roundRobin(pickContrasts(contrasts).map(({ contrast, indexes }) => {
      const topic = contrastTopic(contrast, i18n.language, i18n.t("similarTopics"));
      grammar.set(topic.id, { correct: 0, total: 0, expected: indexes.length, shown: indexes, missed: [], ruleRevealed: false });
      return indexes.map((index): GrammarItem => ({ kind: "grammar", topic, index, card: null }));
    }));
    this.session = { queue, pos: 0, practice: true, correct: 0, wrong: 0, scheduled: new Set(), startedAt: Date.now(), grammar, topicsDone: 0, daily: false, picked: false };
    this.renderItem();
  }

  /** The way into "Similar topics" on the start screen, once both sides of some pair are studied. */
  private contrastCard(): HTMLElement | null {
    const { i18n } = this.ctx;
    const studied = studiedContrasts(this.ctx.data.grammar);
    if (!studied.length) return null;
    return h("section", { cls: "ew-card ew-contrast-card" }, [
      h("div", {}, [
        h("h3", { cls: "ew-card-title" }, [icon("git-compare"), h("span", { text: i18n.t("similarTopics") })]),
        h("p", { cls: "ew-muted ew-small", text: i18n.t("similarTopicsDescription") }),
      ]),
      button(i18n.t("startTraining"), () => this.startContrasts(studied), { cls: "ew-btn-secondary", icon: "shuffle" }),
    ]);
  }

  private tile(value: string, label: string, iconName: string): HTMLElement {
    return h("div", { cls: "ew-tile" }, [icon(iconName), h("div", { cls: "ew-tile-value", text: value }), h("div", { cls: "ew-tile-label", text: label })]);
  }

  private start(practice: boolean, daily = false, focus: TrainFocus = "all"): void {
    let rows: StudyRow[];
    if (practice) {
      rows = shuffle(this.rows).slice(0, PRACTICE_SIZE);
    } else if (focus === "grammar") {
      rows = [];
    } else {
      const { due, fresh } = this.plan();
      rows = [...due, ...shuffle(fresh)];
    }
    const words: QueueItem[] = rows.map((r) => this.makeItem(r, !practice));
    const grammar = new Map<string, TopicTally>();
    const exercises: GrammarItem[][] = [];
    if (!practice && focus !== "words") {
      for (const topic of this.grammarDue()) {
        const shown = pickReview(topic, this.ctx.data.grammar[topic.id]);
        if (!shown.length) continue;
        grammar.set(topic.id, { correct: 0, total: 0, expected: shown.length, shown, missed: [], ruleRevealed: false });
        exercises.push(shown.map((index) => ({ kind: "grammar", topic, index, card: null })));
      }
    }
    const queue = withRecall(interleave(words, roundRobin(exercises)));
    this.session = { queue, pos: 0, practice, correct: 0, wrong: 0, scheduled: new Set(), startedAt: Date.now(), grammar, topicsDone: 0, daily, picked: false };
    this.renderItem();
  }

  /**
   * Words picked in the word table, in random order. Words due for review and new words are
   * scheduled as in normal training; the rest are practice and keep their schedule.
   */
  private startPicked(rows: StudyRow[]): void {
    const now = new Date();
    const queue = shuffle(rows).map((r) => {
      const card = this.card(r);
      return this.makeItem(r, !card || card.reps === 0 || isDue(card, now));
    });
    this.session = { queue, pos: 0, practice: false, correct: 0, wrong: 0, scheduled: new Set(), startedAt: Date.now(), grammar: new Map(), topicsDone: 0, daily: false, picked: true };
    this.renderItem();
  }

  // ---------- items ----------

  private canListen(): boolean {
    return this.ctx.data.settings.tts && !!window.speechSynthesis;
  }

  private pickMode(row: StudyRow, practice: boolean): Mode {
    const card = this.card(row);
    const hasCloze = row.examples.some((e) => findWordParts(e.en, row.word));
    const canListen = this.canListen();
    if (!row.translations.length) return hasCloze ? "cloze" : "listen";
    const r = Math.random();
    if (practice) {
      const modes: Mode[] = ["en-ru", "ru-en", "type", ...(hasCloze ? (["cloze"] as Mode[]) : []), ...(canListen ? (["listen"] as Mode[]) : [])];
      return modes[Math.floor(r * modes.length)];
    }
    if (!card || card.reps === 0) return "en-ru";
    if (card.stability < 3) return r < 0.5 ? "en-ru" : "ru-en";
    // Dictation trains listening and spelling once the word is somewhat familiar.
    if (canListen && Math.random() < (card.stability < WELL_KNOWN ? 0.2 : 0.25)) return "listen";
    // Recalling a word is harder than recognising it, so part of the answers are typed early, with a letter hint.
    if (card.stability < WELL_KNOWN) return r < 0.4 ? "type" : hasCloze && r < 0.7 ? "cloze" : "ru-en";
    return r < 0.6 ? "type" : hasCloze ? "cloze" : "ru-en";
  }

  private makeItem(row: StudyRow, schedule: boolean, forced?: Mode): Item {
    const mode = forced ?? this.pickMode(row, !schedule);
    const key = rowKey(row);
    const others = this.rows.filter((r) => rowKey(r) !== key);
    const dictOthers = [...this.dict.values()].filter((w) => normalizeWord(w.word) !== key);
    const base: Item = {
      kind: "word",
      row,
      mode,
      prompt: row.word,
      options: [],
      correctIndex: -1,
      chosen: null,
      typed: "",
      result: null,
      isNew: (this.card(row)?.reps ?? 0) === 0,
      schedule,
      retry: false,
      nextLabel: null,
    };
    const language = row.glossLanguage ?? "ru";
    const localized = language !== "ru" && language !== "en";
    const prompt = row.translations.slice(0, language === "en" ? 1 : 3).join(", ") || row.explanation[0] || row.word;

    if (mode === "en-ru") {
      const level = levelOf(row.word);
      const basic = localized && (level === "A1" || level === "A2");
      const correct = basic ? plainTranslation(row.translations[0] ?? "") : row.translations[Math.floor(Math.random() * row.translations.length)] ?? row.word;
      const options = (entries: (StudyRow | WordEntry)[]) => entries
        .filter((entry) => (entry.glossLanguage ?? "ru") === language)
        .flatMap((entry) => basic
          ? [translationOption(entry, plainTranslation(entry.translations[0] ?? ""))]
          : entry.translations.map((value) => translationOption(entry, value)));
      const choice = buildChoice(
        correct, options(others), options(dictOthers),
        localized ? entryExclude(row) : row.translations, 4, Math.random, language,
      );
      if (choice.options.length < 2) return this.makeItem(row, schedule, "type");
      return { ...base, ...choice };
    }
    if (mode === "ru-en" || mode === "cloze") {
      // A phrasal verb is asked among other phrasal verbs, so the answer can't be told by its shape.
      const phrasal = row.word.trim().includes(" ");
      const like = ({ word }: StudyRow | WordEntry) => word.trim().includes(" ") === phrasal;
      // A word with the same translation would be a second right answer.
      const shared = this.shared.of(row);
      const unlike = ({ word }: StudyRow | WordEntry) => !shared.has(normalizeWord(word));
      const [mine, dict] = [others.filter(unlike), dictOthers.filter(unlike)];
      const option = (candidate: StudyRow | WordEntry) => localized && candidate.glossLanguage === language
        ? translationOption(candidate, candidate.word) : candidate.word;
      const choice = buildChoice(
        row.word,
        mine.filter(like).map(option),
        [...dict.filter(like), ...mine, ...dict].map(option),
        localized ? entryExclude(row) : [], 4, Math.random, localized ? language : this.ctx.i18n.language === "ru" ? "ru" : "en",
      );
      if (mode === "cloze") {
        const ex = row.examples.find((e) => findWordParts(e.en, row.word));
        const parts = ex ? findWordParts(ex.en, row.word) : null;
        if (ex && parts) {
          const segments: (string | { gap: string })[] = [];
          let at = 0;
          for (const p of parts) {
            segments.push(ex.en.slice(at, p.start), { gap: ex.en.slice(p.start, p.end) });
            at = p.end;
          }
          segments.push(ex.en.slice(at));
          return { ...base, ...choice, prompt: "", cloze: { segments, hint: ex.ru } };
        }
        return { ...base, ...choice, mode: "ru-en", prompt };
      }
      return { ...base, ...choice, prompt };
    }
    if (mode === "listen") {
      // A sentence with one gap: hear it and write the missing form. Otherwise hear the word alone.
      for (const ex of row.examples) {
        const parts = findWordParts(ex.en, row.word);
        if (parts?.length !== 1) continue;
        const [p] = parts;
        const segments = [ex.en.slice(0, p.start), { gap: ex.en.slice(p.start, p.end) }, ex.en.slice(p.end)];
        return { ...base, prompt: "", answer: ex.en.slice(p.start, p.end), listen: { speak: ex.en, segments, ru: ex.ru, played: false } };
      }
      return { ...base, prompt: "", listen: { speak: row.word, segments: null, ru: row.translations.length ? prompt : "", played: false } };
    }
    const stability = this.card(row)?.stability ?? 0;
    return { ...base, prompt, ...(stability < WELL_KNOWN ? { letters: letterHint(row.word) } : {}) };
  }

  private get current(): QueueItem | null {
    const s = this.session;
    return s ? s.queue[s.pos] ?? null : null;
  }

  private get item(): Item | null {
    const it = this.current;
    return it?.kind === "word" ? it : null;
  }

  private grammarAnswered(it: GrammarItem, right: boolean): void {
    const s = this.session;
    if (!s) return;
    if (right) s.correct++;
    else s.wrong++;
    const tally = s.grammar.get(it.topic.id);
    if (tally) {
      tally.total++;
      if (right) tally.correct++;
      else tally.missed.push(it.index);
      if (tally.total === tally.expected) {
        if (!s.practice) this.ctx.recordGrammar(it.topic.id, { correct: tally.correct, total: tally.total, shown: tally.shown, missed: tally.missed, practice: false });
        s.topicsDone++;
      }
    }
    this.renderItem();
  }

  private advanceRecall(tally: TopicTally): void {
    if (tally.ruleRevealed) this.next();
    else {
      tally.ruleRevealed = true;
      this.renderItem();
    }
  }

  private renderRecallItem(s: Session, it: RecallItem): void {
    const { i18n } = this.ctx;
    const tally = s.grammar.get(it.topic.id)!;
    const revealed = tally.ruleRevealed;
    const advance = () => this.advanceRecall(tally);
    this.setContent(
      this.topBar(s, revealed),
      h("section", { cls: "ew-card ew-word-card ew-gr-key" }, [
        h("div", { cls: "ew-card-title" }, [icon("book-open"), h("span", { text: i18n.t("recallRule") })]),
        h("h2", { cls: "ew-title", text: it.topic.title }),
        it.topic.titleEn && it.topic.titleEn !== it.topic.title ? h("div", { cls: "ew-gr-en ew-gr-hero-en", text: it.topic.titleEn, attr: { lang: "en" } }) : null,
        revealed ? grammarKeyPoints(it.topic, i18n.language) : h("p", { cls: "ew-muted", text: i18n.t("recallRulePrompt") }),
        revealed && hasContrast(it.topic) ? pictureGrid(it.topic.pictures ?? []) : null,
      ]),
      h("footer", { cls: "ew-actions" }, [
        h("span", { cls: "ew-spacer" }),
        button(i18n.t(revealed ? "next" : "showRule"), advance, { cls: "ew-btn-primary ew-next", iconAfter: "arrow-right" }),
      ]),
      keyHint(i18n, [revealed ? "keyNext" : "keyCheck"]),
    );
    this.focus();
  }

  private renderGrammarItem(s: Session, it: GrammarItem): void {
    it.card ??= new ExerciseCard(this.ctx.i18n, it.topic.exercises[it.index], (right) => this.grammarAnswered(it, right), () => this.focus());
    const ex = it.topic.exercises[it.index];
    const done = it.card.done;
    const p = this.ctx.data.grammar[it.topic.id];
    const tally = s.grammar.get(it.topic.id);
    const finished = done && tally && tally.total === tally.expected;
    const wrong = it.card.result === false;
    const isContrast = it.topic.id.startsWith("contrast:");
    this.setContent(
      this.topBar(s, done),
      h("section", { cls: "ew-card ew-word-card ew-ex-card" }, [
        h("div", { cls: "ew-card-top" }, [
          h("span", { cls: "ew-chip ew-chip-accent" }, [icon("book-open"), h("span", { text: this.ctx.i18n.t("grammar") })]),
          h("span", { cls: "ew-chip", text: this.ctx.i18n.t(exerciseLabel(ex)) }),
          isContrast ? null : levelChip(this.ctx.i18n, it.topic.level),
        ]),
        h("div", { cls: "ew-gr-topic-line ew-muted ew-small", text: it.topic.title }),
        it.card.el,
        wrong && it.topic.keyPoints.length ? h("details", { cls: "ew-gr-key ew-gr-rule", attr: tally?.ruleRevealed ? {} : { open: "" } }, [
          h("summary", { cls: "ew-more-summary" }, [
            icon("list-checks"), h("span", { text: this.ctx.i18n.t("keyPoints") }), icon("chevron-down", "ew-icon ew-more-chevron"),
          ]),
          grammarKeyPoints(it.topic, this.ctx.i18n.language),
          exercisePictures(it.topic, ex),
        ]) : null,
      ]),
      finished && p?.card ? h("div", { cls: "ew-hint", text: this.ctx.i18n.t("grammarReviewResult", { topic: it.topic.title, correct: tally.correct, total: tally.total, when: dueLabel(p.card, undefined, this.ctx.i18n) }) }) : null,
      done
        ? h("footer", { cls: "ew-actions" }, [
            wrong && !isContrast ? button(this.ctx.i18n.t("openGrammarTopic"), () => this.ctx.open("grammar", { topic: it.topic.id, fromTraining: true }), { cls: "ew-btn-ghost ew-gr-open-topic", icon: "book-open" }) : null,
            h("span", { cls: "ew-spacer" }),
            nextButton(this.ctx.i18n.t("next"), () => this.next()),
          ])
        : null,
      keyHint(this.ctx.i18n, done ? ["keyNext"] : ex.type === "choice" || ex.type === "picture" ? ["keyChoose"] : ex.type === "input" ? ["keyCheck"] : [],
        done || ex.type === "choice" || ex.type === "picture" || ex.type === "input" ? undefined : ex.type === "order" ? "tapWordsInOrder" : "tapMistake"),
    );
    if (!done && ex.type === "input") it.card.focusInput();
    else this.focus();
  }

  private topBar(s: Session, done: boolean): HTMLElement {
    const position = Math.min(s.pos + 1, s.queue.length);
    const frag = h("div", { cls: "ew-train-top" }, [
      h("header", { cls: "ew-quiz-top" }, [
        button("", () => this.stop(), { cls: "ew-btn-icon", icon: "arrow-left", title: this.ctx.i18n.t("endTraining") }),
        h("div", { cls: "ew-quiz-meta" }, [
          h("span", { cls: "ew-quiz-topic", text: s.daily ? this.ctx.i18n.t("trainingDailyStep", { steps: this.steps }) : s.practice ? this.ctx.i18n.t("extraPractice") : s.picked ? this.ctx.i18n.t("tableTraining") : this.ctx.i18n.t("training") }),
          h("span", { cls: "ew-muted ew-small", text: `${position} / ${s.queue.length}` }),
        ]),
        h("span", { cls: "ew-btn-spacer" }),
      ]),
      progressBar(s.pos + (done ? 1 : 0), s.queue.length, "ew-bar-thin"),
    ]);
    return frag;
  }

  private async finish(it: Item, result: TypedResult): Promise<void> {
    const s = this.session;
    if (!s || it.result) return;
    it.result = result;
    if (result === "wrong") s.wrong++;
    else s.correct++;
    const key = rowKey(it.row);
    if (it.schedule && !it.retry && !s.scheduled.has(key)) {
      s.scheduled.add(key);
      const grade: Grade = result === "wrong" ? "again" : result === "typo" || it.hinted || it.shared ? "hard" : "good";
      const card = await this.ctx.review(it.row.word, grade);
      if (!this.root.isConnected) return;
      it.nextLabel = dueLabel(card, undefined, this.ctx.i18n);
    }
    if (result === "wrong") {
      // Show the word once more at the end of the session, as a recognition question.
      const again = this.makeItem(it.row, false, "en-ru");
      again.retry = true;
      s.queue.push(again);
    }
    this.renderItem();
  }

  private choose(i: number): void {
    const it = this.item;
    if (!it || it.result || TYPED.includes(it.mode)) return;
    it.chosen = i;
    void this.finish(it, i === it.correctIndex ? "correct" : "wrong");
  }

  private submitTyped(): void {
    const it = this.item;
    if (!it || it.result || !TYPED.includes(it.mode)) return;
    it.typed = this.input?.value ?? "";
    if (!it.typed.trim()) return;
    const result = checkTyped(it.typed, it.answer ?? it.row.word);
    if (result === "wrong" && it.mode === "type" && !it.hinted && isSynonym(it.typed, it.row.word)) {
      it.hinted = true;
      this.renderItem();
      this.input?.select();
      return;
    }
    // Dictation asks for the very word that was spoken, so only a translation prompt accepts another one.
    const other = it.mode === "type" && result !== "correct" ? typedShared(it.typed, this.shared.of(it.row)) : null;
    if (other && (result === "wrong" || other.result === "correct")) {
      it.shared = other.word;
      void this.finish(it, other.result);
      return;
    }
    void this.finish(it, result);
  }

  private forget(): void {
    const it = this.item;
    if (!it || it.result || !TYPED.includes(it.mode)) return;
    it.forgot = true;
    it.typed = "";
    void this.finish(it, "wrong");
  }

  private next(): void {
    const s = this.session;
    if (!s) return;
    s.pos++;
    if (s.pos >= s.queue.length) this.renderSummary();
    else this.renderItem();
  }

  private renderItem(): void {
    const s = this.session;
    const cur = this.current;
    if (s && cur?.kind === "recall") {
      this.renderRecallItem(s, cur);
      return;
    }
    if (s && cur?.kind === "grammar") {
      this.renderGrammarItem(s, cur);
      return;
    }
    const it = this.item;
    if (!s || !it) return;
    const done = it.result !== null;
    const entry = this.dict.get(rowKey(it.row));
    this.input = null;

    // Prompt
    let prompt: HTMLElement;
    let letters: HTMLElement | null = null;
    if (it.mode === "en-ru") {
      prompt = h("div", { cls: "ew-word", text: it.row.word, attr: { lang: "en" } });
    } else if (it.mode === "cloze" && it.cloze) {
      prompt = h("div", { cls: "ew-cloze" }, [
        h(
          "div",
          { cls: "ew-cloze-text", attr: { lang: "en" } },
          it.cloze.segments.map((seg) =>
            typeof seg === "string" ? seg : h("span", { cls: `ew-blank ${done ? (it.result === "wrong" ? "is-wrong" : "is-correct") : ""}`, text: done ? seg.gap : "   " }),
          ),
        ),
        it.cloze.hint ? h("div", { cls: "ew-muted ew-small", text: it.cloze.hint, attr: { lang: it.row.glossLanguage ?? "ru" } }) : null,
      ]);
    } else if (it.mode === "listen" && it.listen) {
      prompt = this.listenPrompt(it.listen, done, it.result);
    } else {
      prompt = h("div", { cls: "ew-word ew-word-ru", text: it.prompt, attr: { lang: it.row.glossLanguage ?? "ru" } });
      if (it.letters && !done) letters = h("div", { cls: "ew-letters", text: it.letters, attr: { lang: "en" } });
    }

    // Answer area
    let reveal: HTMLElement | null = null;
    let answer: HTMLElement | null;
    if (it.forgot) {
      answer = null;
    } else if (TYPED.includes(it.mode)) {
      const input = h("input", {
        cls: `ew-input ${done ? (it.result === "wrong" ? "is-wrong" : "is-correct") : ""}`,
        attr: { type: "text", placeholder: it.mode === "listen" ? this.ctx.i18n.t("whatDidYouHear") : this.ctx.i18n.t("typeWordPlaceholder"), autocomplete: "off", autocapitalize: "off", spellcheck: "false", lang: "en", "aria-label": this.ctx.i18n.t("englishWord") },
      });
      input.value = it.typed;
      if (done) input.readOnly = true;
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          if (done) this.next();
          else this.submitTyped();
        }
      });
      this.input = input;
      answer = h("div", { cls: "ew-type-row" }, [
        input,
        done ? null : button(this.ctx.i18n.t("check"), () => this.submitTyped(), { cls: "ew-btn-primary" }),
      ]);
      if (it.hinted && !done) {
        reveal = h("section", { cls: "ew-feedback", attr: { role: "status" } }, [
          h("div", { cls: "ew-feedback-title", text: this.ctx.i18n.t("synonymFits") }),
          h("div", {}, [`${this.ctx.i18n.t("synonymRetry")} `, h("strong", { text: letterHint(it.row.word), attr: { lang: "en" } })]),
        ]);
      }
    } else {
      answer = h(
        "div",
        { cls: "ew-options", attr: { role: "group", "aria-label": this.ctx.i18n.t("answerOptions") } },
        it.options.map((text, i) => {
          let state = "";
          if (done) state = i === it.correctIndex ? "is-correct" : i === it.chosen ? "is-wrong" : "is-dim";
          const b = h("button", { cls: `ew-option ${state}`, attr: { type: "button" } }, [
            h("span", { cls: "ew-option-key", text: String(i + 1) }),
            h("span", { cls: "ew-option-text", text, attr: { lang: it.mode === "en-ru" ? it.row.glossLanguage ?? "ru" : "en" } }),
            state === "is-correct" ? icon("check", "ew-icon ew-option-mark") : null,
            state === "is-wrong" ? icon("x", "ew-icon ew-option-mark") : null,
          ]);
          if (done) b.setAttribute("aria-disabled", "true");
          b.addEventListener("click", () => this.choose(i));
          return b;
        }),
      );
    }

    const glossLanguage = it.row.glossLanguage ?? "ru";

    // Reveal: the English word with its definition from the table.
    if (done) {
      const verdict = it.forgot ? this.ctx.i18n.t("forgotVerdict") : it.result === "correct" ? this.ctx.i18n.t("correct") : it.result === "typo" ? this.ctx.i18n.t("typo") : this.ctx.i18n.t("incorrect");
      reveal = h("section", { cls: `ew-card ew-reveal is-${it.forgot ? "forgot" : it.result}`, attr: { role: "status" } }, [
        h("div", { cls: "ew-reveal-head" }, [
          h("span", { cls: "ew-verdict" }, [icon(it.forgot ? "rotate-ccw" : it.result === "wrong" ? "x-circle" : "check-circle-2"), h("span", { text: verdict })]),
          it.nextLabel ? h("span", { cls: "ew-chip", attr: { title: this.ctx.i18n.t("nextReviewLabel") } }, [icon("calendar-clock"), h("span", { text: it.nextLabel })]) : null,
        ]),
        it.shared ? h("div", { text: this.ctx.i18n.t("sharedTranslation", { typed: it.shared, word: it.row.word }) }) : null,
        h("div", { cls: "ew-reveal-word" }, [
          h("span", { cls: "ew-word-sm", text: it.row.word, attr: { lang: "en" } }),
          entry?.ipa ? h("span", { cls: "ew-ipa", text: `/${entry.ipa}/` }) : null,
          speakButton(this.ctx, it.row.word),
        ]),
        h("div", { cls: "ew-reveal-tr", text: it.row.translations.join(" · "), attr: { lang: glossLanguage } }),
        h("div", { cls: "ew-def" }, rowDetails(this.ctx.i18n, it.row, "", "div")),
      ]);
    }

    this.setContent(
      this.topBar(s, done),
      h("section", { cls: "ew-card ew-word-card" }, [
        h("div", { cls: "ew-card-top" }, [
          h("span", { cls: "ew-chip", text: this.ctx.i18n.t(it.mode === "en-ru" && glossLanguage === "en" ? "chooseDefinition" : MODE_LABEL[it.mode]) }),
          levelChip(this.ctx.i18n, entry?.level ?? levelOf(it.row.word)),
          it.isNew && !it.retry ? h("span", { cls: "ew-chip ew-chip-accent", text: this.ctx.i18n.t("freshLower") }) : null,
          it.retry ? h("span", { cls: "ew-chip", text: this.ctx.i18n.t("reviewLower") }) : null,
          posLabel(this.ctx.i18n, entry?.pos) && it.mode === "en-ru" ? h("span", { cls: "ew-chip", text: posLabel(this.ctx.i18n, entry?.pos) }) : null,
        ]),
        prompt,
        letters,
        it.mode === "en-ru" && !done ? h("div", { cls: "ew-ipa-row" }, [entry?.ipa ? h("span", { cls: "ew-ipa", text: `/${entry.ipa}/` }) : null, speakButton(this.ctx, it.row.word)]) : null,
      ]),
      answer,
      reveal,
      done
        ? h("footer", { cls: "ew-actions" }, [h("span", { cls: "ew-spacer" }), nextButton(this.ctx.i18n.t("next"), () => this.next())])
        : TYPED.includes(it.mode)
          ? h("footer", { cls: "ew-actions" }, [button(this.ctx.i18n.t("forgotWord"), () => this.forget(), { cls: "ew-btn-secondary" })])
          : null,
      keyHint(this.ctx.i18n, TYPED.includes(it.mode) ? ["keyCheck"] : ["keyChoose", "keyNext"]),
    );
    if (this.input && !done) this.input.focus({ preventScroll: true });
    else this.focus();
    if (it.listen && !done && !it.listen.played) {
      it.listen.played = true;
      this.ctx.speak(it.listen.speak);
    }
  }

  /** Dictation: a big play button, a slow replay, and the sentence with a gap (translation after the answer). */
  private listenPrompt(l: NonNullable<Item["listen"]>, done: boolean, result: TypedResult | null): HTMLElement {
    const play = h("button", { cls: "ew-listen-play", attr: { type: "button", "aria-label": this.ctx.i18n.t("playAgain"), title: this.ctx.i18n.t("playAgain") } }, [icon("volume-2")]);
    play.addEventListener("click", () => {
      play.classList.remove("is-playing");
      void play.offsetWidth;
      play.classList.add("is-playing");
      this.ctx.speak(l.speak);
    });
    const slow = button(this.ctx.i18n.t("playSlowly"), () => this.ctx.speak(l.speak, true), { cls: "ew-btn-ghost ew-btn-sm", icon: "turtle" });
    return h("div", { cls: "ew-listen" }, [
      h("div", { cls: "ew-listen-controls" }, [play, slow]),
      l.segments
        ? h(
            "div",
            { cls: "ew-cloze-text", attr: { lang: "en" } },
            l.segments.map((seg) =>
              typeof seg === "string" ? seg : h("span", { cls: `ew-blank ${done ? (result === "wrong" ? "is-wrong" : "is-correct") : ""}`, text: done ? seg.gap : "\u2003\u2003\u2003" }),
            ),
          )
        : h("div", { cls: "ew-muted ew-small", text: done ? "" : this.ctx.i18n.t("typeHeardWord") }),
      done && l.ru ? h("div", { cls: "ew-muted ew-small", text: l.ru }) : null,
    ]);
  }

  private stop(): void {
    const s = this.session;
    if (s && (s.correct || s.wrong)) this.renderSummary();
    else if (s?.picked) {
      // Nothing answered yet: back to the word table the words came from.
      this.session = null;
      this.ctx.open("words");
    } else {
      this.session = null;
      void this.renderStart();
    }
  }

  private renderSummary(): void {
    const s = this.session;
    if (!s) return;
    const answered = s.correct + s.wrong;
    const pct = answered ? Math.round((s.correct / answered) * 100) : 0;
    const minutes = Math.max(1, Math.round((Date.now() - s.startedAt) / 60000));
    this.session = null;
    this.setContent(
      h("section", { cls: "ew-card ew-done" }, [
        h("div", { cls: "ew-done-emoji", text: pct >= 80 ? "🏆" : pct >= 50 ? "💪" : "📚" }),
        h("h2", { cls: "ew-title", text: s.daily ? this.ctx.i18n.t("reviewDone") : this.ctx.i18n.t("trainingDone") }),
        h("div", { cls: "ew-tiles" }, [
          this.tile(`${pct}%`, this.ctx.i18n.t("accuracy"), "target"),
          s.scheduled.size || s.practice || !s.topicsDone
            ? this.tile(String(s.scheduled.size || answered), s.practice ? this.ctx.i18n.plural("answerCountUnit", answered) : this.ctx.i18n.plural("wordUnit", s.scheduled.size), "layers")
            : this.tile(String(s.topicsDone), this.ctx.i18n.plural("topicUnit", s.topicsDone), "book-open"),
          this.tile(`${minutes}`, this.ctx.i18n.t("minutesAbbr"), "timer"),
        ]),
        s.topicsDone ? h("p", { cls: "ew-muted", text: this.ctx.i18n.plural("grammarReviewed", s.topicsDone) }) : null,
        s.practice ? h("p", { cls: "ew-hint", text: this.ctx.i18n.t("practiceDoneDescription") }) : null,
        s.picked && s.queue.some((q) => q.kind === "word" && !q.schedule && !q.retry)
          ? h("p", { cls: "ew-hint", text: this.ctx.i18n.t("trainingEarlyDescription") })
          : null,
        s.daily
          ? this.dailyActions()
          : h("div", { cls: "ew-actions ew-actions-center" }, [
              s.picked
                ? button(this.ctx.i18n.t("backWordTable"), () => this.ctx.open("words"), { cls: "ew-btn-secondary", icon: "table" })
                : button(this.ctx.i18n.t("backHome"), () => this.ctx.open("home"), { cls: "ew-btn-secondary", icon: "home" }),
              button(this.ctx.i18n.t("again"), () => void this.renderStart(), { cls: "ew-btn-ghost", icon: "rotate-ccw" }),
            ]),
      ]),
    );
  }

  /** After the reviews of the daily lesson: the next step, or home when nothing is left. */
  private dailyActions(): HTMLElement {
    const box = h("div", { cls: "ew-actions ew-actions-center" });
    void loadDailyPlan(this.ctx).then((plan) => {
      const next = nextStep(plan, 1, this.ctx.i18n);
      box.replaceChildren(
        next
          ? button(this.ctx.i18n.t("nextStep", { step: next.step, label: next.label }), () => openStep(this.ctx, this.root, plan, next.step), { cls: "ew-btn-primary", iconAfter: "arrow-right" })
          : button(this.ctx.i18n.t("lessonDone"), () => this.ctx.open("home"), { cls: "ew-btn-primary", icon: "home" }),
        next ? button(this.ctx.i18n.t("backHome"), () => this.ctx.open("home"), { cls: "ew-btn-ghost", icon: "home" }) : "",
      );
    });
    return box;
  }

  protected onKey(e: KeyboardEvent): void {
    const cur = this.current;
    const s = this.session;
    if (!s || e.metaKey || e.ctrlKey || e.altKey) return;
    const activate = e.key === "Enter" || e.key === " ";
    if (cur?.kind === "recall") {
      if (activate) {
        if (e.target instanceof Element && e.target.closest("button, summary, a")) return;
        e.preventDefault();
        if (!e.repeat) this.advanceRecall(s.grammar.get(cur.topic.id)!);
      }
      return;
    }
    if (cur?.kind === "grammar" && cur.card) {
      if (cur.card.handleKey(e)) {
        e.preventDefault();
      } else if (cur.card.done && (activate || e.key === "ArrowRight")) {
        if (activate && e.target instanceof Element && e.target.closest("button, summary, a")) return;
        e.preventDefault();
        if (!e.repeat) this.next();
      }
      return;
    }
    const it = this.item;
    if (!it) return;
    if (e.target instanceof HTMLInputElement) return;
    if (/^[1-4]$/.test(e.key) && !it.result && !TYPED.includes(it.mode)) {
      e.preventDefault();
      this.choose(Number(e.key) - 1);
    } else if ((e.key === "Enter" || e.key === " " || e.key === "ArrowRight") && it.result) {
      e.preventDefault();
      this.next();
    }
  }
}

