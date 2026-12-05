import { App, Component, FuzzySuggestModal, ItemView, MarkdownRenderer, Modal, normalizePath, Notice, Platform, Plugin, PluginSettingTab, Setting, TFile, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import type { Ctx, Page, PageIntent } from "./controller.ts";
import { dayKey, DEFAULT_STUDY_FILE, defaultData, mergeData, today, type PluginData } from "./data.ts";
import { recordGrammar, type GrammarProgress, type GrammarTopic } from "./grammar.ts";
import { GRAMMAR } from "./grammar-data.ts";
import { activateLicense, deactivateLicense, LICENSE_CONFIG, purchaseConfigured, REVALIDATE_MS, validateLicense } from "./license.ts";
import { rowsToPack } from "./own.ts";
import { PACKS } from "./packs/index.ts";
import { Srs, type StoredCard } from "./srs.ts";
import { appendEntry, normalizeWord, parseStudyTable, TABLE_HEADER } from "./table.ts";
import type { Grade, Level, Pack, StudyRow, WordEntry } from "./types.ts";
import { isShellPage, Shell, type ShellPage } from "./ui/shell.ts";

export const VIEW_TYPE = "english-words-view";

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
    return "English Words";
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
  readonly packs: Pack[] = PACKS;
  readonly grammar: GrammarTopic[] = GRAMMAR;
  private srs!: Srs;
  private listeners = new Set<() => void>();
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    this.data = mergeData(await this.loadData());
    this.srs = await Srs.create();

    this.registerView(VIEW_TYPE, (leaf) => new EnglishWordsView(leaf, this));
    this.addRibbonIcon("languages", "English Words", () => this.open("home"));
    this.addCommand({ id: "open-home", name: "Открыть English Words", callback: () => this.open("home") });
    this.addCommand({ id: "open-learn", name: "Новые слова", callback: () => this.open("learn") });
    this.addCommand({ id: "open-grammar", name: "Грамматика", callback: () => this.open("grammar") });
    this.addCommand({ id: "open-train", name: "Тренировка", callback: () => this.open("train") });
    this.addCommand({ id: "open-study", name: "Таблица слов", callback: () => this.open("study") });
    this.addSettingTab(new SettingsTab(this.app, this));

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
      void this.revalidateLicense();
    });
  }

  onunload(): void {
    this.silence?.pause();
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      void this.saveData(this.data);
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
      if (intent.daily) (leaf.view as EnglishWordsView).navigate(page, intent);
    } else {
      (leaf.view as EnglishWordsView).navigate(page, intent);
    }
    await workspace.revealLeaf(leaf);
  }

  private studyPath(): string {
    return normalizePath(this.data.settings.studyFile);
  }

  async ensureStudyFile(): Promise<TFile> {
    const existing = this.app.vault.getAbstractFileByPath(this.studyPath());
    if (existing instanceof TFile) return existing;
    const parent = this.studyPath().split("/").slice(0, -1).join("/");
    if (parent && !this.app.vault.getAbstractFileByPath(parent)) await this.app.vault.createFolder(parent).catch(() => undefined);
    return this.app.vault.create(this.studyPath(), `${TABLE_HEADER}\n`);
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

  isUnlocked(pack: Pack): boolean {
    return pack.free || !!this.data.license?.valid;
  }

  isTopicUnlocked(topic: GrammarTopic): boolean {
    return topic.level === "A1" || !!this.data.license?.valid;
  }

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
  async readStudyRows(): Promise<StudyRow[]> {
    const rows: StudyRow[] = [];
    const seen = new Set<string>();
    for (const path of this.sourcePaths()) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      for (const row of parseStudyTable(await this.app.vault.cachedRead(file))) {
        const key = normalizeWord(row.word);
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
      }
    }
    return rows;
  }

  async readTrainRows(): Promise<StudyRow[]> {
    const read = async (path: string) => {
      const file = this.app.vault.getAbstractFileByPath(path);
      return file instanceof TFile ? parseStudyTable(await this.app.vault.cachedRead(file)) : [];
    };
    const rows = await read(this.studyPath());
    const have = new Set(rows.map((r) => normalizeWord(r.word)));
    const sent = new Set(this.data.trainOwn);
    const answeredWrong = new Set(Object.values(this.data.seen).flat());
    for (const path of this.data.settings.tables.map((p) => normalizePath(p))) {
      for (const row of await read(path)) {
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
    if (!this.data.trainOwn.includes(key)) this.data.trainOwn.push(key);
    today(this.data).added++;
    this.save();
  }

  async readOwnPacks(): Promise<Pack[]> {
    const packs: Pack[] = [];
    for (const path of this.data.settings.tables.map((p) => normalizePath(p))) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (file instanceof TFile) packs.push(rowsToPack(path, parseStudyTable(await this.app.vault.cachedRead(file))));
    }
    return packs.filter((p) => p.words.length > 0);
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
    const file = await this.ensureStudyFile();
    let status = "exists" as "added" | "exists";
    await this.app.vault.process(file, (md) => {
      const next = appendEntry(md, entry);
      if (next === null) return md;
      status = "added";
      return next;
    });
    if (status === "added") {
      today(this.data).added++;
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

  setLevels(levels: Level[]): void {
    this.data.settings.levels = levels;
    this.save();
  }

  speak(text: string, slow = false): void {
    const synth = window.speechSynthesis;
    if (!synth) {
      new Notice("Озвучка недоступна на этом устройстве.");
      return;
    }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices();
    u.voice = voices.find((v) => v.lang === "en-US" && v.localService) ?? voices.find((v) => v.lang.startsWith("en")) ?? null;
    u.lang = "en-US";
    u.rate = slow ? Math.min(0.7, this.data.settings.ttsRate) : this.data.settings.ttsRate;
    if (Platform.isIosApp) this.speakUnmuted(synth, u);
    else synth.speak(u);
  }

  private silence: HTMLAudioElement | null = null;
  private utterance: SpeechSynthesisUtterance | null = null;

  /**
   * iOS mutes speech on the phone speaker when the phone is on silent (headphones still play).
   * A silent <audio> playing alongside switches the app to media playback, which silent mode
   * does not mute (the trick of the unmute-ios-audio / unmute.js libraries, which only handle
   * Web Audio). It stops when the speech ends; a playing song is paused, as by a video.
   */
  private speakUnmuted(synth: SpeechSynthesis, u: SpeechSynthesisUtterance): void {
    this.silence ??= Object.assign(new Audio(silentWavUrl()), { loop: true });
    const audio = this.silence;
    this.utterance = u;
    // The cancelled previous phrase reports its end later; only the current one stops the audio.
    const stop = () => {
      if (this.utterance === u) audio.pause();
    };
    u.onend = stop;
    u.onerror = stop;
    const speak = () => synth.speak(u);
    audio.play().then(speak, speak);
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

  showUnlock(): void {
    new UnlockModal(this.app, this).open();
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

  persist(): void {
    void this.saveData(this.data);
  }

  /** Debounced save; also notifies open pages (e.g. Home) to refresh. */
  save(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveData(this.data);
      this.emit();
    }, 400);
  }

  async saveNow(): Promise<void> {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await this.saveData(this.data);
    this.emit();
  }

  // ---------- license ----------

  async activate(key: string): Promise<{ ok: boolean; message: string }> {
    const res = await activateLicense(key, `Obsidian · ${this.app.vault.getName()}`);
    if (res.ok) {
      this.data.license = { key: key.trim(), instanceId: res.instanceId ?? "", valid: true, checkedAt: Date.now() };
      await this.saveNow();
    }
    return res;
  }

  async deactivate(): Promise<void> {
    const lic = this.data.license;
    if (lic) await deactivateLicense(lic.key, lic.instanceId);
    this.data.license = null;
    await this.saveNow();
  }

  private async revalidateLicense(): Promise<void> {
    const lic = this.data.license;
    if (!lic || Date.now() - lic.checkedAt < REVALIDATE_MS) return;
    const valid = await validateLicense(lic.key, lic.instanceId);
    if (valid === null) return; // offline: keep access
    lic.valid = valid;
    lic.checkedAt = Date.now();
    await this.saveNow();
  }
}

class UnlockModal extends Modal {
  private plugin: EnglishWordsPlugin;
  constructor(app: App, plugin: EnglishWordsPlugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("ew-root", "ew-unlock");
    this.titleEl.setText("Все словари English Words");
    const locked = this.plugin.packs.filter((p) => !p.free);
    contentEl.createEl("p", { cls: "ew-muted", text: "Один платёж — все темы навсегда, включая новые в будущих версиях. Без подписки." });
    const list = contentEl.createDiv({ cls: "ew-unlock-list" });
    for (const p of locked) {
      const row = list.createDiv({ cls: "ew-unlock-item" });
      row.createSpan({ cls: "ew-topic-emoji", text: p.emoji });
      row.createSpan({ text: p.title });
      row.createSpan({ cls: "ew-muted ew-small", text: `${p.words.length} слов` });
    }
    if (this.plugin.data.license?.valid) {
      contentEl.createEl("p", { cls: "ew-strong", text: "Полная версия уже активна. Спасибо за поддержку!" });
      return;
    }
    if (purchaseConfigured()) {
      const buy = contentEl.createEl("a", { cls: "ew-btn ew-btn-primary ew-btn-lg", text: "Купить полную версию", href: LICENSE_CONFIG.buyUrl });
      buy.setAttr("target", "_blank");
    } else {
      contentEl.createEl("p", { cls: "ew-hint", text: "Покупка скоро будет доступна." });
    }
    const form = contentEl.createDiv({ cls: "ew-type-row" });
    const input = form.createEl("input", { cls: "ew-input", attr: { type: "text", placeholder: "Лицензионный ключ", "aria-label": "Лицензионный ключ" } });
    const btn = form.createEl("button", { cls: "ew-btn ew-btn-secondary", text: "Активировать" });
    const msg = contentEl.createEl("p", { cls: "ew-small" });
    const submit = async () => {
      btn.disabled = true;
      msg.setText("Проверяем ключ…");
      const res = await this.plugin.activate(input.value);
      btn.disabled = false;
      msg.setText(res.message);
      msg.toggleClass("ew-text-wrong", !res.ok);
      if (res.ok) window.setTimeout(() => this.close(), 900);
    };
    btn.addEventListener("click", () => void submit());
    input.addEventListener("keydown", (e) => e.key === "Enter" && void submit());
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

/** Picks a Markdown note to use as a word table. */
class TablePicker extends FuzzySuggestModal<TFile> {
  private exclude: string[];
  private onPick: (file: TFile) => void;

  constructor(app: App, exclude: string[], onPick: (file: TFile) => void) {
    super(app);
    this.exclude = exclude;
    this.onPick = onPick;
    this.setPlaceholder("Заметка с таблицей «Слово | Перевод | Объяснение | Пример | #»");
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
      if (n === 0) new Notice(`В «${file.basename}» не найдено таблицы слов. Нужна таблица с колонками Слово | Перевод | Объяснение | Пример | #.`);
      else new Notice(`«${file.basename}»: ${n} слов добавлено в English Words.`);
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

  display(): void {
    const { containerEl } = this;
    const s = this.plugin.data.settings;
    containerEl.empty();

    new Setting(containerEl).setName("Таблица слов").setHeading();
    new Setting(containerEl)
      .setName("Файл таблицы слов")
      .setDesc("Путь к таблице слов в хранилище. Можно указать свою таблицу с колонками Слово | Перевод | Объяснение | Пример | #.")
      .addText((t) => t.setValue(s.studyFile).onChange((v) => {
        s.studyFile = v.trim() || DEFAULT_STUDY_FILE;
        this.plugin.save();
      }));

    new Setting(containerEl)
      .setName("Мои таблицы")
      .setDesc("Ваши заметки с таблицей слов в том же формате. Плагин читает их напрямую: новые строки сразу попадают в тренировку и статистику. Новые слова из тестов записываются в таблицу слов.")
      .addButton((b) => b.setButtonText("Добавить файл").onClick(() => {
        new TablePicker(this.app, this.plugin.sourcePaths(), (file) => {
          s.tables = [...s.tables, file.path];
          this.plugin.save();
          this.display();
        }).open();
      }));
    for (const path of s.tables) {
      const row = new Setting(containerEl)
        .setName(path.split("/").pop()?.replace(/\.md$/, "") ?? path)
        .setDesc(path)
        .addExtraButton((b) => b.setIcon("x").setTooltip("Убрать из списка (файл не удаляется)").onClick(() => {
          s.tables = s.tables.filter((p) => p !== path);
          this.plugin.save();
          this.display();
        }));
      row.settingEl.addClass("ew-table-setting");
      // Braces matter: Obsidian's Setting has a then() method, so returning it from a promise
      // callback makes the promise try to "await" it forever and freezes the app.
      void this.plugin.countRows(path).then((n) => {
        row.setDesc(n === null ? `${path} — файл не найден` : `${path} — ${n} слов`);
      });
    }

    new Setting(containerEl).setName("Обучение").setHeading();
    new Setting(containerEl)
      .setName("Новых слов в день")
      .setDesc("Сколько слов из таблицы слов впервые попадает в тренировку за день. 10–20 — оптимально.")
      .addSlider((sl) => sl.setLimits(5, 50, 5).setValue(s.dailyNewLimit).setDynamicTooltip().onChange((v) => {
        s.dailyNewLimit = v;
        this.plugin.save();
      }));
    new Setting(containerEl)
      .setName("Занятие: незнакомых слов")
      .setDesc("Шаг «Новые слова» идёт, пока не найдётся столько слов, которых вы не знаете. Знакомые слова не считаются.")
      .addDropdown((d) => {
        for (const n of [5, 10, 15, 20]) d.addOption(String(n), String(n));
        d.setValue(String(s.dailyFind)).onChange((v) => {
          s.dailyFind = Number(v);
          this.plugin.save();
        });
      });
    new Setting(containerEl)
      .setName("Занятие: новая тема грамматики")
      .setDesc("Статья и практика по следующей теме. Через день — пройденное успевает закрепиться.")
      .addDropdown((d) =>
        d
          .addOption("every2", "Через день")
          .addOption("daily", "Каждый день")
          .addOption("off", "Не добавлять")
          .setValue(s.dailyGrammar)
          .onChange((v) => {
            s.dailyGrammar = v as typeof s.dailyGrammar;
            this.plugin.save();
          }),
      );
    new Setting(containerEl)
      .setName("Пауза после верного ответа")
      .setDesc("В Learn New Words: через сколько миллисекунд показать следующее слово.")
      .addSlider((sl) => sl.setLimits(400, 10000, 100).setValue(s.autoAdvanceMs).setDynamicTooltip().onChange((v) => {
        s.autoAdvanceMs = v;
        this.plugin.save();
      }));
    new Setting(containerEl)
      .setName("Озвучка слов")
      .setDesc("Кнопка произношения через голос системы, работает без интернета.")
      .addToggle((t) => t.setValue(s.tts).onChange((v) => {
        s.tts = v;
        this.plugin.save();
      }));
    new Setting(containerEl)
      .setName("Скорость речи")
      .addSlider((sl) => sl.setLimits(0.5, 1.3, 0.1).setValue(s.ttsRate).setDynamicTooltip().onChange((v) => {
        s.ttsRate = v;
        this.plugin.save();
      }));

    new Setting(containerEl).setName("Полная версия").setHeading();
    const lic = this.plugin.data.license;
    if (lic?.valid) {
      new Setting(containerEl)
        .setName("Активна")
        .setDesc(`Ключ ${lic.key.slice(0, 4)}…${lic.key.slice(-4)}`)
        .addButton((b) => b.setButtonText("Отвязать от этого устройства").onClick(async () => {
          await this.plugin.deactivate();
          this.display();
        }));
    } else {
      new Setting(containerEl)
        .setName("Открыть все словари")
        .setDesc("Один платёж, без подписки. Для проверки ключа нужен интернет.")
        .addButton((b) => b.setCta().setButtonText("Ввести ключ").onClick(() => this.plugin.showUnlock()));
    }

    new Setting(containerEl).setName("Данные").setHeading();
    new Setting(containerEl)
      .setName("Сбросить прогресс")
      .setDesc("Удаляет расписание повторений и статистику. Таблица слов не меняется.")
      .addButton((b) => b.setWarning().setButtonText("Сбросить").onClick(async () => {
        if (!window.confirm("Сбросить весь прогресс? Это нельзя отменить.")) return;
        const d = this.plugin.data;
        d.cards = {};
        d.seen = {};
        d.known = [];
        d.days = {};
        await this.plugin.saveNow();
        new Notice("Прогресс сброшен.");
      }));
    containerEl.createEl("p", { cls: "setting-item-description", text: `Сегодня: ${dayKey()}. Данные хранятся только в этом хранилище.` });
  }
}

let silentUrl: string | null = null;

/** Half a second of silence as a WAV file (8 kHz, 8-bit mono), made once. */
function silentWavUrl(): string {
  if (silentUrl) return silentUrl;
  const samples = 4000;
  const buf = new DataView(new ArrayBuffer(44 + samples));
  const text = (at: number, str: string) => [...str].forEach((c, i) => buf.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  buf.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  buf.setUint32(16, 16, true);
  buf.setUint16(20, 1, true); // PCM
  buf.setUint16(22, 1, true); // mono
  buf.setUint32(24, 8000, true);
  buf.setUint32(28, 8000, true);
  buf.setUint16(32, 1, true);
  buf.setUint16(34, 8, true);
  text(36, "data");
  buf.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) buf.setUint8(44 + i, 128);
  silentUrl = URL.createObjectURL(new Blob([buf.buffer], { type: "audio/wav" }));
  return silentUrl;
}
