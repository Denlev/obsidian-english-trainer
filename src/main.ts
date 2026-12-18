import { App, Component, FuzzySuggestModal, ItemView, MarkdownRenderer, normalizePath, Notice, Plugin, requestUrl, PluginSettingTab, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type { Ctx, Page, PageIntent } from "./controller.ts";
import { loadI18n, russian, type LabelKey, type Language } from "./i18n/index.ts";
import { learnerCourse, learnerCourseUnit, learnerGrammar, learnerRows, readCourseOverlays, readLearnerGrammar, readLearnerPacks, type CourseOverlays } from "./i18n/content.ts";
import { checkCancelled, ContentDownloadError, ReleaseContentStore, type ContentFiles, type LanguageResult, type LanguageProgressCallback } from "./i18n/release-content.ts";
import { FREE_COURSE_IDS } from "./i18n/course-overlay.ts";
import { renderSettings } from "./ui/settings.ts";
import type { CourseInfo, CourseUnit } from "./course.ts";
import { dayKey, defaultData, mergeData, today, type PluginData, type TrainFocus } from "./data.ts";
import { recordGrammar, type GrammarProgress, type GrammarTopic } from "./grammar.ts";
import { GRAMMAR } from "./grammar-data.ts";
import { trainingDueCounts } from "./history.ts";
import { rowsToPack } from "./own.ts";
import { PACKS } from "./packs/index.ts";
import { Srs, type StoredCard } from "./srs.ts";
import { appendEntry, normalizeWord, parseStudyTable, tableHeader } from "./table.ts";
import type { Grade, Level, Pack, StudyRow, WordEntry } from "./types.ts";
import { isShellPage, Shell, type ShellPage } from "./ui/shell.ts";

export const VIEW_TYPE = "english-words-view";

const COMMANDS: readonly [id: string, label: LabelKey, page: Page][] = [
  ["open-home", "openTrainer", "home"],
  ["open-learn", "newWords", "learn"],
  ["open-grammar", "grammar", "grammar"],
  ["open-train", "training", "train"],
  ["open-study", "wordTable", "words"],
  ["open-materials", "materials", "materials"],
  ["open-study-file", "openWordTableNote", "study"],
];

/** The plugin's single window: Home, Learn New Words and Train behind a tab bar. */
class EnglishWordsView extends ItemView {
  private plugin: EnglishWordsPlugin;
  private shell: Shell | null = null;
  private page: ShellPage = "home";

  constructor(leaf: WorkspaceLeaf, plugin: EnglishWordsPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.plugin.i18n.t("appName");
  }

  getIcon(): string {
    return "languages";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("ew-view");
    this.shell = new Shell(this.plugin, (page) => {
      this.page = page;
      this.app.workspace.requestSaveLayout();
    });
    this.shell.page = this.page;
    this.shell.mount(this.contentEl);
  }

  refreshLanguage(): void {
    this.shell?.refreshLanguage();
  }

  async onClose(): Promise<void> {
    this.shell?.destroy();
    this.shell = null;
  }

  navigate(page: ShellPage, intent: PageIntent = {}): void {
    this.page = page;
    this.shell?.navigate(page, true, intent);
  }

  getState(): Record<string, unknown> {
    return { ...super.getState(), page: this.page };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    const page = (state as { page?: unknown } | null)?.page;
    if (isShellPage(page)) this.navigate(page);
    await super.setState(state, result);
  }
}

export default class EnglishWordsPlugin extends Plugin implements Ctx {
  data: PluginData = defaultData();
  i18n = russian;
  packs: Pack[] = PACKS;
  grammar: GrammarTopic[] = learnerGrammar(GRAMMAR, "ru");
  private courseOverlays: CourseOverlays = {};
  private sharedCourses?: ContentFiles;
  private localCourseIds = new Set<string>();
  private contentStore!: ReleaseContentStore;
  private languageFilesComplete = true;
  private settingsTab?: SettingsTab;
  private writes: Promise<void> = Promise.resolve();
  private languageRequest?: AbortController;
  private speechRequest = 0;
  private commandRefreshFailed = false;

  get languageContentMissing(): boolean {
    return this.i18n.language !== "ru" && (!this.languageFilesComplete || !this.sharedCourses);
  }

  get commandsNeedReload(): boolean {
    return this.commandRefreshFailed || typeof this.removeCommand !== "function";
  }
  private srs!: Srs;
  private listeners = new Set<() => void>();
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    this.data = mergeData(await this.loadData());
    const i18n = await loadI18n(this.data.settings.language);
    this.contentStore = new ReleaseContentStore(`${this.pluginDir()}/content`, this.app.vault.adapter, __RELEASE_CONTENT__, requestUrl);
    const [local, shared] = await Promise.all([
      this.contentStore.readLanguage(i18n.language),
      this.contentStore.readShared(),
    ]);
    this.sharedCourses = shared;
    this.languageFilesComplete = local.complete;
    this.applyLocale(i18n, ...await this.readContent(i18n, local.files));
    this.srs = await Srs.create();
    this.loadVoices();

    this.registerView(VIEW_TYPE, (leaf) => new EnglishWordsView(leaf, this));
    this.addRibbonIcon("languages", this.i18n.t("appName"), () => this.open("home"));
    this.registerCommands();
    this.settingsTab = new SettingsTab(this.app, this);
    this.addSettingTab(this.settingsTab);

    // Tables are read straight from the notes: when one changes, open pages refresh.
    let refresh: number | null = null;
    const changed = (path: string) => {
      if (!this.sourcePaths().includes(path)) return;
      if (refresh !== null) window.clearTimeout(refresh);
      refresh = window.setTimeout(() => {
        refresh = null;
        this.emit();
      }, 500);
    };
    this.registerEvent(this.app.vault.on("modify", (f) => changed(f.path)));
    this.registerEvent(this.app.vault.on("delete", (f) => changed(f.path)));
    this.registerEvent(
      this.app.vault.on("rename", (f, oldPath) => {
        const s = this.data.settings;
        if (s.studyFile === oldPath) s.studyFile = f.path;
        s.tables = s.tables.map((p) => (p === oldPath ? f.path : p));
        if (s.studyFile === f.path || s.tables.includes(f.path)) {
          this.save();
          changed(f.path);
        }
      }),
    );

    this.app.workspace.onLayoutReady(async () => {
      if (!this.data.initialized) {
        await this.ensureStudyFile();
        this.data.initialized = true;
        await this.saveNow();
        await this.activateView("home");
      }
      await this.remindTraining();
    });
  }

  private registerCommands(refresh = false): void {
    for (const [id, key, page] of COMMANDS) {
      if (refresh) this.removeCommand(id);
      this.addCommand({ id, name: this.i18n.t(key), callback: () => this.open(page) });
    }
  }

  private readContent(i18n: typeof russian, files: ContentFiles): Promise<[Pack[], GrammarTopic[], CourseOverlays]> {
    const read = async (path: string) => {
      const file = path.split("/").at(-1) ?? "";
      if (!Object.hasOwn(files, file)) throw new Error(`Missing local content: ${path}`);
      return files[file];
    };
    return Promise.all([
      readLearnerPacks(PACKS, i18n, read),
      readLearnerGrammar(GRAMMAR, i18n.language, read),
      readCourseOverlays(i18n.language, read),
    ]);
  }

  private applyLocale(i18n: typeof russian, packs: Pack[], grammar: GrammarTopic[], courseOverlays: CourseOverlays): void {
    this.i18n = i18n;
    this.packs = packs;
    this.grammar = grammar;
    this.courseOverlays = courseOverlays;
  }

  async setLanguage(language: Language, cancel: AbortSignal, progress: LanguageProgressCallback): Promise<LanguageResult> {
    if (cancel.aborted) return "cancelled";
    this.languageRequest?.abort();
    const request = new AbortController();
    this.languageRequest = request;
    const abort = () => request.abort();
    cancel.addEventListener("abort", abort, { once: true });
    try {
      if (language === this.i18n.language && !this.languageContentMissing) return "success";
      const i18n = await loadI18n(language);
      const prepared = language === "ru" ? undefined : await this.contentStore.prepare(language, request.signal, progress);
      checkCancelled(request.signal);
      const content = await this.readContent(i18n, prepared?.files ?? {});
      return await this.enqueueWrite(async () => {
        checkCancelled(request.signal);
        const changed = this.i18n.language !== language;
        if (changed) {
          // Keep the current language live until the preference has been saved.
          await this.saveData({ ...this.data, settings: { ...this.data.settings, language } });
          if (request.signal.aborted) {
            await this.saveData(this.data);
            return "cancelled";
          }
          this.data.settings.language = language;
          this.speechRequest++;
          window.speechSynthesis?.cancel();
        }
        if (prepared) this.sharedCourses = prepared.shared;
        this.languageFilesComplete = true;
        this.applyLocale(i18n, ...content);
        if (changed && !this.commandsNeedReload) {
          try {
            this.registerCommands(true);
          } catch {
            this.commandRefreshFailed = true;
          }
        }
        for (const { view } of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
          (view as EnglishWordsView).refreshLanguage();
        }
        this.settingsTab?.refreshLanguage();
        return "success";
      });
    } catch (error) {
      if (request.signal.aborted) return "cancelled";
      return error instanceof ContentDownloadError ? error.kind : "failed";
    } finally {
      cancel.removeEventListener("abort", abort);
      if (this.languageRequest === request) this.languageRequest = undefined;
    }
  }

  private async remindTraining(): Promise<void> {
    const now = new Date();
    const day = dayKey(now);
    if (!this.data.settings.trainingReminder || this.data.lastTrainingReminder === day) return;
    const rows = await this.readTrainRows();
    const { words, grammar } = trainingDueCounts(this.data, rows, this.grammar, now);
    if (words + grammar === 0) return;
    this.data.lastTrainingReminder = day;
    const parts = [
      words ? this.i18n.plural("wordCount", words) : "",
      grammar ? this.i18n.plural("grammarReminderCount", grammar) : "",
    ].filter(Boolean);
    this.notice(this.i18n.t("reminder", { items: this.i18n.list(parts) }));
    await this.saveNow();
  }

  onunload(): void {
    this.languageRequest?.abort();
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.persist();
    }
  }

  // ---------- window & files ----------

  /** Shows the plugin window (reusing an open one) on the given page. */
  async activateView(page: ShellPage, intent: PageIntent = {}): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE, active: true, state: { page } });
      if (Object.keys(intent).length) (leaf.view as EnglishWordsView).navigate(page, intent);
    } else {
      (leaf.view as EnglishWordsView).navigate(page, intent);
    }
    await workspace.revealLeaf(leaf);
  }

  private studyPath(): string {
    return normalizePath(this.data.settings.studyFile);
  }

  async ensureStudyFile(i18n = this.i18n): Promise<TFile> {
    const path = this.studyPath();
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) return existing;
    const parent = path.split("/").slice(0, -1).join("/");
    if (parent && !this.app.vault.getAbstractFileByPath(parent)) await this.app.vault.createFolder(parent).catch(() => undefined);
    return this.app.vault.create(path, `${tableHeader(i18n)}\n`);
  }

  /** Opens the word table in a new tab, or switches to the tab where it is already open. */
  private async openStudy(): Promise<void> {
    const file = await this.ensureStudyFile();
    const { workspace } = this.app;
    let found: WorkspaceLeaf | null = null;
    workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view as { file?: TFile | null };
      if (!found && view.file?.path === file.path) found = leaf;
    });
    if (found) {
      await workspace.revealLeaf(found);
      workspace.setActiveLeaf(found, { focus: true });
      return;
    }
    await workspace.getLeaf("tab").openFile(file, { active: true });
  }

  // ---------- Ctx ----------

  async renderMarkdown(markdown: string, el: HTMLElement): Promise<() => void> {
    const component = new Component();
    component.load();
    await MarkdownRenderer.render(this.app, markdown, el, "", component);
    return () => component.unload();
  }

  markGrammarRead(id: string): void {
    const p = (this.data.grammar[id] ??= { review: true });
    if (p.readAt) return;
    p.readAt = new Date().toISOString();
    this.save();
  }

  recordGrammar(id: string, result: { correct: number; total: number; shown: number[]; practice: boolean }): GrammarProgress {
    const topic = this.grammar.find((t) => t.id === id);
    if (!topic) throw new Error(`unknown grammar topic ${id}`);
    const p = recordGrammar(this.data, this.srs, topic, result);
    this.save();
    return p;
  }

  setGrammarReview(id: string, on: boolean): void {
    (this.data.grammar[id] ??= { review: on }).review = on;
    this.save();
  }

  /** The word table plus the user's own tables; a word listed twice is kept once (first wins). */
  // ---------- materials ----------

  private pluginDir(): string {
    return normalizePath(this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`);
  }

  private materialsDir(): string {
    return `${this.pluginDir()}/materials`;
  }

  get freeCoursesAvailable(): boolean {
    return !!this.sharedCourses || FREE_COURSE_IDS.every((id) => this.localCourseIds.has(id));
  }

  async downloadFreeCourses(cancel: AbortSignal, progress: LanguageProgressCallback): Promise<LanguageResult> {
    try {
      checkCancelled(cancel);
      if (this.freeCoursesAvailable) return "success";
      progress("checking");
      const shared = await this.contentStore.prepareShared(cancel, progress);
      checkCancelled(cancel);
      this.sharedCourses = shared;
      return "success";
    } catch (error) {
      if (cancel.aborted) return "cancelled";
      return error instanceof ContentDownloadError ? error.kind : "failed";
    }
  }

  async listCourses(): Promise<CourseInfo[]> {
    const adapter = this.app.vault.adapter;
    const root = this.materialsDir();
    const folders = await adapter.exists(root) ? (await adapter.list(root)).folders : [];
    const courses: { course: CourseInfo; folder: string }[] = [];
    for (const folder of folders) {
      try {
        const course = JSON.parse(await adapter.read(`${folder}/course.json`)) as CourseInfo;
        if (course?.id && Array.isArray(course.sections)) courses.push({ course, folder: folder.split("/").at(-1)! });
      } catch {
        // Skip folders without a readable course.
      }
    }
    this.localCourseIds = new Set(courses.map(({ course }) => course.id));
    for (const folder of FREE_COURSE_IDS) {
      const text = this.sharedCourses?.[`${folder}/course.json`];
      if (text && !this.localCourseIds.has(folder)) courses.push({ course: JSON.parse(text) as CourseInfo, folder });
    }
    return courses.map(({ course, folder }) => learnerCourse(course, this.i18n, this.courseOverlays, folder))
      .sort((x, y) => this.i18n.language === "ru" ? x.title.localeCompare(y.title) : this.i18n.collator.compare(x.title, y.title));
  }

  async readCourseUnit(courseId: string, unitId: string): Promise<CourseUnit | null> {
    try {
      const path = `${courseId}/units/${unitId}.json`;
      const shared = !this.localCourseIds.has(courseId) ? this.sharedCourses?.[path] : undefined;
      const unit = JSON.parse(shared ?? await this.app.vault.adapter.read(`${this.materialsDir()}/${path}`)) as CourseUnit;
      return learnerCourseUnit(courseId, unit, this.i18n, this.courseOverlays, unitId);
    } catch {
      return null;
    }
  }

  courseFileUrl(courseId: string, path: string): string {
    const image = this.sharedCourses?.[`${courseId}/${path}`];
    if (!this.localCourseIds.has(courseId) && path.endsWith(".svg") && image) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image)}`;
    }
    return this.app.vault.adapter.getResourcePath(normalizePath(`${this.materialsDir()}/${courseId}/${path}`));
  }

  async readStudyRows(): Promise<StudyRow[]> {
    const rows: StudyRow[] = [];
    const seen = new Set<string>();
    for (const path of this.sourcePaths()) {
      for (const row of await this.readTable(path)) {
        const key = normalizeWord(row.word);
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
      }
    }
    return rows;
  }

  /** The plugin's own word table follows the interface language. The user's tables are always shown as written. */
  private async readTable(path: string): Promise<StudyRow[]> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return [];
    const rows = parseStudyTable(await this.app.vault.cachedRead(file));
    const own = this.data.settings.tables.some((table) => normalizePath(table) === path);
    return !own && path === this.studyPath() ? learnerRows(rows, this.packs, this.i18n.language) : rows;
  }

  async readTrainRows(): Promise<StudyRow[]> {
    const rows = await this.readTable(this.studyPath());
    const have = new Set(rows.map((r) => normalizeWord(r.word)));
    const sent = new Set(this.data.trainOwn);
    const answeredWrong = new Set(Object.values(this.data.seen).flat());
    for (const path of this.data.settings.tables.map((p) => normalizePath(p))) {
      for (const row of await this.readTable(path)) {
        const key = normalizeWord(row.word);
        // Sent to training; or, from before this rule, trained after a wrong test answer.
        // Words that training picked up on its own from the user's tables are left out.
        const trainedAfterTest = (this.data.cards[key]?.reps ?? 0) > 0 && answeredWrong.has(key) && !this.data.known.includes(key);
        if (have.has(key) || !(sent.has(key) || trainedAfterTest)) continue;
        have.add(key);
        rows.push(row);
      }
    }
    return rows;
  }

  async addToTraining(word: string): Promise<void> {
    const key = normalizeWord(word);
    if (this.data.trainOwn.includes(key)) return;
    this.data.trainOwn.push(key);
    const now = new Date();
    if (!Object.hasOwn(this.data.added, key)) this.data.added[key] = now.toISOString();
    today(this.data, now).added++;
    this.save();
  }

  async readOwnPacks(): Promise<Pack[]> {
    const packs: Pack[] = [];
    for (const path of this.data.settings.tables.map((p) => normalizePath(p))) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) packs.push(rowsToPack(path, parseStudyTable(await this.app.vault.cachedRead(file)), this.i18n));
    }
    return packs.filter((p) => p.words.length > 0);
  }

  pickTable(onPick: (path: string) => void): void {
    new TablePicker(this.app, this.i18n, this.sourcePaths(), (file) => onPick(file.path)).open();
  }

  /** All tables the plugin reads: the word table first, then the user's own. */
  sourcePaths(): string[] {
    return [...new Set([this.studyPath(), ...this.data.settings.tables.map((p) => normalizePath(p))])];
  }

  /** Words in one table (for the settings list). */
  async countRows(path: string): Promise<number | null> {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? parseStudyTable(await this.app.vault.cachedRead(file)).length : null;
  }

  async addToStudy(entry: WordEntry): Promise<"added" | "exists"> {
    const i18n = this.i18n;
    const file = await this.ensureStudyFile(i18n);
    let status = "exists" as "added" | "exists";
    await this.app.vault.process(file, (md) => {
      const next = appendEntry(md, entry, i18n);
      if (next === null) return md;
      status = "added";
      return next;
    });
    if (status === "added") {
      const key = normalizeWord(entry.word);
      const now = new Date();
      if (!Object.hasOwn(this.data.added, key)) this.data.added[key] = now.toISOString();
      today(this.data, now).added++;
      this.save();
    }
    return status;
  }

  async review(word: string, grade: Grade): Promise<StoredCard> {
    const key = normalizeWord(word);
    const prev = this.data.cards[key];
    const card = this.srs.review(prev, grade);
    this.data.cards[key] = card;
    const day = today(this.data);
    day.reviewed++;
    if (grade !== "again") day.correct++;
    if (!prev || prev.reps === 0) day.newWords++;
    this.save();
    return card;
  }

  async markSeen(packId: string, word: string): Promise<void> {
    const list = (this.data.seen[packId] ??= []);
    const key = normalizeWord(word);
    if (!list.includes(key)) list.push(key);
    const day = today(this.data);
    day.quizzed = (day.quizzed ?? 0) + 1;
    this.save();
  }

  async markKnown(word: string): Promise<void> {
    const key = normalizeWord(word);
    if (!this.data.known.includes(key)) this.data.known.push(key);
    this.save();
  }

  async resetPack(packId: string): Promise<void> {
    const pack = this.packs.find((p) => p.id === packId);
    delete this.data.seen[packId];
    if (pack) {
      const words = new Set(pack.words.map((w) => normalizeWord(w.word)));
      this.data.known = this.data.known.filter((k) => !words.has(k));
    }
    this.save();
  }

  setOwnOrder(order: "sequential" | "random"): void {
    this.data.settings.ownOrder = order;
    this.save();
  }

  setTrainFocus(focus: TrainFocus): void {
    this.data.settings.trainFocus = focus;
    this.save();
  }

  setLevels(levels: Level[]): void {
    this.data.settings.levels = levels;
    this.save();
  }

  /**
   * The system loads its voice list lazily: right after start getVoices() is often empty, and the
   * first phrase would go out in the default voice. Ask for the list as soon as the plugin loads.
   */
  private loadVoices(): void {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.getVoices();
    const onChange = () => synth.getVoices();
    synth.addEventListener("voiceschanged", onChange);
    this.register(() => synth.removeEventListener("voiceschanged", onChange));
  }

  speak(text: string, slow = false): void {
    const synth = window.speechSynthesis;
    if (!synth) {
      new Notice(this.i18n.t("speechUnavailable"));
      return;
    }
    const request = ++this.speechRequest;
    synth.cancel();
    const voices = synth.getVoices();
    // A voice is chosen but the list isn't loaded yet: wait for it (briefly) instead of the default voice.
    if (!voices.length && this.data.settings.ttsVoice) {
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        synth.removeEventListener("voiceschanged", go);
        if (request === this.speechRequest) this.say(synth, text, slow, synth.getVoices());
      };
      synth.addEventListener("voiceschanged", go);
      window.setTimeout(go, 1000);
      return;
    }
    this.say(synth, text, slow, voices);
  }

  private say(synth: SpeechSynthesis, text: string, slow: boolean, voices: SpeechSynthesisVoice[]): void {
    const u = new SpeechSynthesisUtterance(text);
    const chosen = this.data.settings.ttsVoice;
    u.voice =
      (chosen ? voices.find((v) => v.voiceURI === chosen) : undefined) ??
      voices.find((v) => v.lang === "en-US" && v.localService) ??
      voices.find((v) => v.lang.startsWith("en")) ??
      null;
    u.lang = u.voice?.lang ?? "en-US";
    u.rate = slow ? Math.min(0.7, this.data.settings.ttsRate) : this.data.settings.ttsRate;
    synth.speak(u);
  }

  open(page: Page, intent: PageIntent = {}): void {
    void (page === "study" ? this.openStudy() : this.activateView(page, intent));
  }

  openSettings(): void {
    const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    if (!setting) return;
    setting.open();
    setting.openTabById(this.manifest.id);
  }

  notice(message: string): void {
    new Notice(message);
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit(): void {
    this.listeners.forEach((cb) => cb());
  }

  private enqueueWrite<T>(write: () => Promise<T>): Promise<T> {
    const pending = this.writes.then(write);
    this.writes = pending.then(() => undefined, () => undefined);
    return pending;
  }

  persist(): void {
    void this.enqueueWrite(() => this.saveData(this.data));
  }

  /** Debounced save; also notifies open pages (e.g. Home) to refresh. */
  save(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      this.persist();
      this.emit();
    }, 400);
  }

  async saveNow(): Promise<void> {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await this.enqueueWrite(() => this.saveData(this.data));
    this.emit();
  }


}

/** Picks a Markdown note to use as a word table. */
class TablePicker extends FuzzySuggestModal<TFile> {
  private exclude: string[];
  private onPick: (file: TFile) => void;
  private readonly i18n: typeof russian;

  constructor(app: App, i18n: typeof russian, exclude: string[], onPick: (file: TFile) => void) {
    super(app);
    this.i18n = i18n;
    this.exclude = exclude;
    this.onPick = onPick;
    this.setPlaceholder(this.i18n.t("tablePicker"));
  }

  getItems(): TFile[] {
    return this.app.vault.getMarkdownFiles().filter((f) => !this.exclude.includes(f.path));
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  onChooseItem(file: TFile): void {
    void this.app.vault.cachedRead(file).then((md) => {
      const n = parseStudyTable(md).length;
      if (n === 0) new Notice(this.i18n.t("tablePickerMissing", { file: file.basename }));
      else new Notice(this.i18n.plural("tablePickerAdded", n, { file: file.basename }));
      if (n > 0) this.onPick(file);
    });
  }
}

class SettingsTab extends PluginSettingTab {
  private plugin: EnglishWordsPlugin;
  constructor(app: App, plugin: EnglishWordsPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  refreshLanguage(): void {
    if (this.containerEl.isConnected) this.display();
  }

  display(): void {
    renderSettings(this.containerEl, this.plugin);
  }
}
