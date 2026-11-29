import { App, MarkdownRenderChild, MarkdownView, Modal, normalizePath, Notice, Plugin, PluginSettingTab, Setting, TFile, TFolder } from "obsidian";
import type { Ctx, Page } from "./controller.ts";
import { dayKey, defaultData, mergeData, today, type PluginData } from "./data.ts";
import { activateLicense, deactivateLicense, LICENSE_CONFIG, purchaseConfigured, REVALIDATE_MS, validateLicense } from "./license.ts";
import { PACKS } from "./packs/index.ts";
import { Srs, type StoredCard } from "./srs.ts";
import { appendEntry, normalizeWord, parseStudyTable, TABLE_HEADER } from "./table.ts";
import type { Grade, Level, Pack, StudyRow, WordEntry } from "./types.ts";
import type { View } from "./ui/dom.ts";
import { HomeView } from "./ui/home.ts";
import { LearnView } from "./ui/learn.ts";
import { TrainView } from "./ui/train.ts";

const BLOCK = "english-words";

const PAGE_FILES: Record<Exclude<Page, "study">, string> = {
  home: "Home.md",
  learn: "Learn New Words.md",
  train: "Train.md",
};

const block = (kind: string) => `\`\`\`${BLOCK}\n${kind}\n\`\`\`\n`;

class ViewChild extends MarkdownRenderChild {
  private view: View;
  constructor(el: HTMLElement, view: View) {
    super(el);
    this.view = view;
  }
  onload(): void {
    this.view.mount(this.containerEl);
  }
  onunload(): void {
    this.view.destroy();
  }
}

export default class EnglishWordsPlugin extends Plugin implements Ctx {
  data: PluginData = defaultData();
  readonly packs: Pack[] = PACKS;
  private srs!: Srs;
  private listeners = new Set<() => void>();
  private saveTimer: number | null = null;

  async onload(): Promise<void> {
    this.data = mergeData(await this.loadData());
    this.srs = await Srs.create();

    this.registerMarkdownCodeBlockProcessor(BLOCK, (source, el, mdCtx) => {
      const kind = source.trim().split(/\s+/)[0] || "home";
      const view = kind === "learn" ? new LearnView(this) : kind === "train" ? new TrainView(this) : new HomeView(this);
      mdCtx.addChild(new ViewChild(el, view));
    });

    this.addRibbonIcon("languages", "English Words", () => this.open("home"));
    this.addCommand({ id: "open-home", name: "Открыть главную", callback: () => this.open("home") });
    this.addCommand({ id: "open-learn", name: "Новые слова (Learn New Words)", callback: () => this.open("learn") });
    this.addCommand({ id: "open-train", name: "Тренировка (Train)", callback: () => this.open("train") });
    this.addCommand({ id: "open-study", name: "Таблица слов (Study Words)", callback: () => this.open("study") });
    this.addCommand({ id: "create-files", name: "Создать недостающие файлы", callback: () => void this.ensureFiles(true) });
    this.addSettingTab(new SettingsTab(this.app, this));

    // Plugin pages look best without the editor around them.
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (!file || !this.data.settings.readingMode || !this.isPluginPage(file.path)) return;
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (view && view.file === file && view.getMode() !== "preview") {
          const state = view.leaf.getViewState();
          void view.leaf.setViewState({ ...state, state: { ...state.state, mode: "preview" } });
        }
      }),
    );

    this.app.workspace.onLayoutReady(async () => {
      if (!this.data.initialized) {
        await this.ensureFiles(false);
        this.data.initialized = true;
        await this.saveNow();
      }
      void this.revalidateLicense();
    });
  }

  onunload(): void {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      void this.saveData(this.data);
    }
  }

  // ---------- files ----------

  private pagePath(page: Page): string {
    if (page === "study") return normalizePath(this.data.settings.studyFile);
    return normalizePath(`${this.data.settings.folder}/${PAGE_FILES[page]}`);
  }

  private isPluginPage(path: string): boolean {
    return (["home", "learn", "train"] as Page[]).some((p) => this.pagePath(p) === path);
  }

  async ensureFiles(announce: boolean): Promise<void> {
    const vault = this.app.vault;
    const folder = normalizePath(this.data.settings.folder);
    if (!(vault.getAbstractFileByPath(folder) instanceof TFolder)) await vault.createFolder(folder).catch(() => undefined);
    let created = 0;
    for (const page of ["home", "learn", "train"] as const) {
      const path = this.pagePath(page);
      if (!vault.getAbstractFileByPath(path)) {
        await vault.create(path, block(page));
        created++;
      }
    }
    const study = this.pagePath("study");
    if (!vault.getAbstractFileByPath(study)) {
      await this.ensureParent(study);
      await vault.create(study, `${TABLE_HEADER}\n`);
      created++;
    }
    if (announce) new Notice(created ? `English Words: создано файлов — ${created}.` : "English Words: все файлы уже на месте.");
  }

  private async ensureParent(path: string): Promise<void> {
    const parent = path.split("/").slice(0, -1).join("/");
    if (parent && !this.app.vault.getAbstractFileByPath(parent)) await this.app.vault.createFolder(parent).catch(() => undefined);
  }

  private studyFile(): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(this.pagePath("study"));
    return f instanceof TFile ? f : null;
  }

  // ---------- Ctx ----------

  isUnlocked(pack: Pack): boolean {
    return pack.free || !!this.data.license?.valid;
  }

  async readStudyRows(): Promise<StudyRow[]> {
    const file = this.studyFile();
    if (!file) return [];
    return parseStudyTable(await this.app.vault.cachedRead(file));
  }

  async addToStudy(entry: WordEntry): Promise<"added" | "exists"> {
    let file = this.studyFile();
    if (!file) {
      await this.ensureParent(this.pagePath("study"));
      file = await this.app.vault.create(this.pagePath("study"), `${TABLE_HEADER}\n`);
    }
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

  setLevels(levels: Level[]): void {
    this.data.settings.levels = levels;
    this.save();
  }

  speak(text: string): void {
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
    u.rate = this.data.settings.ttsRate;
    synth.speak(u);
  }

  open(page: Page): void {
    void (async () => {
      let file = this.app.vault.getAbstractFileByPath(this.pagePath(page));
      if (!(file instanceof TFile)) {
        await this.ensureFiles(false);
        file = this.app.vault.getAbstractFileByPath(this.pagePath(page));
      }
      if (file instanceof TFile) await this.app.workspace.getLeaf(false).openFile(file, { active: true });
    })();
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

    new Setting(containerEl).setName("Файлы").setHeading();
    new Setting(containerEl)
      .setName("Папка")
      .setDesc("Где лежат Home, Learn New Words и Train.")
      .addText((t) => t.setValue(s.folder).onChange((v) => {
        s.folder = v.trim() || "EnglishWords";
        this.plugin.save();
      }));
    new Setting(containerEl)
      .setName("Таблица слов")
      .setDesc("Путь к Study Words. Можно указать свою таблицу с колонками Слово | Перевод | Объяснение | Пример | #.")
      .addText((t) => t.setValue(s.studyFile).onChange((v) => {
        s.studyFile = v.trim() || `${s.folder}/Study Words.md`;
        this.plugin.save();
      }));
    new Setting(containerEl)
      .setName("Создать недостающие файлы")
      .addButton((b) => b.setButtonText("Создать").onClick(() => void this.plugin.ensureFiles(true)));
    new Setting(containerEl)
      .setName("Открывать страницы в режиме чтения")
      .setDesc("Home, Learn New Words и Train открываются без редактора вокруг формы.")
      .addToggle((t) => t.setValue(s.readingMode).onChange((v) => {
        s.readingMode = v;
        this.plugin.save();
      }));

    new Setting(containerEl).setName("Обучение").setHeading();
    new Setting(containerEl)
      .setName("Новых слов в день")
      .setDesc("Сколько слов из Study Words впервые попадает в тренировку за день. 10–20 — оптимально.")
      .addSlider((sl) => sl.setLimits(5, 50, 5).setValue(s.dailyNewLimit).setDynamicTooltip().onChange((v) => {
        s.dailyNewLimit = v;
        this.plugin.save();
      }));
    new Setting(containerEl)
      .setName("Пауза после верного ответа")
      .setDesc("В Learn New Words: через сколько миллисекунд показать следующее слово.")
      .addSlider((sl) => sl.setLimits(400, 3000, 100).setValue(s.autoAdvanceMs).setDynamicTooltip().onChange((v) => {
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
      .setDesc("Удаляет расписание повторений и статистику. Таблица Study Words не меняется.")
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
