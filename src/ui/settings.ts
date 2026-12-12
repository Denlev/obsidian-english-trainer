import { Setting } from "obsidian";
import type { Ctx } from "../controller.ts";
import { dayKey, DEFAULT_STUDY_FILE } from "../data.ts";
import { LANGUAGES, isLanguage } from "../i18n/index.ts";
import { englishVoices, voiceLabel } from "../voices.ts";
import { h } from "./dom.ts";

export interface SettingsContext extends Pick<Ctx, "data" | "i18n" | "setLanguage" | "commandsNeedReload" | "speak" | "notice"> {
  save(): void;
  saveNow(): Promise<void>;
  countRows(path: string): Promise<number | null>;
  pickTable(onPick: (path: string) => void): void;
}

/** System voices for English; their gender comes from known voice names. */
function voiceSetting(containerEl: HTMLElement, ctx: SettingsContext, redraw: () => void): void {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const s = ctx.data.settings;
  const voices = englishVoices(synth.getVoices(), ctx.i18n);
  const setting = new Setting(containerEl)
    .setName(ctx.i18n.t("voice"))
    .setDesc(ctx.i18n.t("voiceDescription"));
  if (!voices.length) {
    // Voices load asynchronously the first time; show the list once they arrive.
    synth.addEventListener("voiceschanged", () => redraw(), { once: true });
    setting.setDesc(ctx.i18n.t("voiceLoading"));
    return;
  }
  setting
    .addDropdown((d) => {
      d.addOption("", ctx.i18n.t("automatic"));
      for (const v of voices) d.addOption(v.voiceURI, voiceLabel(v, ctx.i18n));
      d.setValue(voices.some((v) => v.voiceURI === s.ttsVoice) ? (s.ttsVoice ?? "") : "");
      d.onChange((v) => {
        s.ttsVoice = v || undefined;
        ctx.save();
        ctx.speak("Hello! This is my voice.");
      });
    })
    .addExtraButton((b) => b.setIcon("volume-2").setTooltip(ctx.i18n.t("previewAudio")).onClick(() => ctx.speak("Hello! This is my voice.")));
}

export function renderSettings(containerEl: HTMLElement, ctx: SettingsContext): void {
  const s = ctx.data.settings;
  const { i18n } = ctx;
  const redraw = () => { if (containerEl.isConnected) renderSettings(containerEl, ctx); };
  containerEl.replaceChildren();
  containerEl.lang = i18n.language;

  const preference = new Setting(containerEl)
    .setName(i18n.t("language"))
    .setDesc(i18n.t("languageDescription") + (ctx.commandsNeedReload ? " " + i18n.t("languageCommandsReload") : ""));
  const status = h("div", { cls: "setting-item-description", attr: { role: "status" } });
  preference.settingEl.append(status);
  preference.addDropdown((dropdown) => {
    for (const [language, name] of Object.entries(LANGUAGES)) dropdown.addOption(language, name);
    for (const option of dropdown.selectEl.options) option.lang = option.value;
    dropdown.selectEl.setAttribute("aria-label", i18n.t("language"));
    dropdown.setValue(s.language).onChange(async (language) => {
      if (!isLanguage(language) || language === s.language) return;
      dropdown.selectEl.disabled = true;
      status.textContent = i18n.t("languageLoading");
      if (await ctx.setLanguage(language)) {
        if (dropdown.selectEl.isConnected) redraw();
        containerEl.querySelector("select")?.focus();
      } else {
        status.textContent = i18n.t("languageFailed");
        dropdown.selectEl.disabled = false;
        dropdown.setValue(s.language);
        dropdown.selectEl.focus();
      }
    });
  });

  new Setting(containerEl).setName(ctx.i18n.t("wordTable")).setHeading();
  new Setting(containerEl)
    .setName(ctx.i18n.t("tableFile"))
    .setDesc(ctx.i18n.t("tableFileDescription"))
    .addText((t) => t.setValue(s.studyFile).onChange((v) => {
      s.studyFile = v.trim() || DEFAULT_STUDY_FILE;
      ctx.save();
    }));

  new Setting(containerEl)
    .setName(ctx.i18n.t("myTables"))
    .setDesc(ctx.i18n.t("ownTablesDescription"))
    .addButton((b) => b.setButtonText(ctx.i18n.t("addFile")).onClick(() => {
      ctx.pickTable((path) => {
        s.tables = [...s.tables, path];
        ctx.save();
        redraw();
      });
    }));
  for (const path of s.tables) {
    const row = new Setting(containerEl)
      .setName(path.split("/").pop()?.replace(/\.md$/, "") ?? path)
      .setDesc(path)
      .addExtraButton((b) => b.setIcon("x").setTooltip(ctx.i18n.t("removeTable")).onClick(() => {
        s.tables = s.tables.filter((p) => p !== path);
        ctx.save();
        redraw();
      }));
    row.settingEl.classList.add("ew-table-setting");
    // Braces matter: Obsidian's Setting has a then() method, so returning it from a promise
    // callback makes the promise try to "await" it forever and freezes the app.
    void ctx.countRows(path).then((n) => {
      row.setDesc(n === null ? ctx.i18n.t("tableFileMissing", { path: path }) : ctx.i18n.plural("tableFileWordCount", n, { path: path }));
    });
  }

  new Setting(containerEl).setName(ctx.i18n.t("learningSettings")).setHeading();
  new Setting(containerEl)
    .setName(ctx.i18n.t("dailyNewLimit"))
    .setDesc(ctx.i18n.t("dailyNewLimitDescription"))
    .addSlider((sl) => sl.setLimits(5, 50, 5).setValue(s.dailyNewLimit).setDynamicTooltip().onChange((v) => {
      s.dailyNewLimit = v;
      ctx.save();
    }));
  new Setting(containerEl)
    .setName(ctx.i18n.t("dailyFindLimit"))
    .setDesc(ctx.i18n.t("dailyFindLimitDescription"))
    .addDropdown((d) => {
      for (const n of [5, 10, 15, 20]) d.addOption(String(n), ctx.i18n.number(n));
      d.setValue(String(s.dailyFind)).onChange((v) => {
        s.dailyFind = Number(v);
        ctx.save();
      });
    });
  new Setting(containerEl)
    .setName(ctx.i18n.t("dailyGrammarSetting"))
    .setDesc(ctx.i18n.t("dailyGrammarDescription"))
    .addDropdown((d) =>
      d
        .addOption("every2", ctx.i18n.t("everyOtherDay"))
        .addOption("daily", ctx.i18n.t("everyDay"))
        .addOption("off", ctx.i18n.t("skipDailyGrammar"))
        .setValue(s.dailyGrammar)
        .onChange((v) => {
          s.dailyGrammar = v as typeof s.dailyGrammar;
          ctx.save();
        }),
    );
  new Setting(containerEl)
    .setName(ctx.i18n.t("trainingReminder"))
    .setDesc(ctx.i18n.t("trainingReminderDescription"))
    .addToggle((t) => t.setValue(s.trainingReminder).onChange((v) => {
      s.trainingReminder = v;
      ctx.save();
    }));
  new Setting(containerEl)
    .setName(ctx.i18n.t("correctAnswerPause"))
    .setDesc(ctx.i18n.t("correctAnswerPauseDescription"))
    .addSlider((sl) => sl.setLimits(400, 10000, 100).setValue(s.autoAdvanceMs).setDynamicTooltip().onChange((v) => {
      s.autoAdvanceMs = v;
      ctx.save();
    }));
  new Setting(containerEl)
    .setName(ctx.i18n.t("pronunciationSetting"))
    .setDesc(ctx.i18n.t("pronunciationDescription"))
    .addToggle((t) => t.setValue(s.tts).onChange((v) => {
      s.tts = v;
      ctx.save();
    }));
  voiceSetting(containerEl, ctx, redraw);
  new Setting(containerEl)
    .setName(ctx.i18n.t("speechRate"))
    .addSlider((sl) => sl.setLimits(0.5, 1.3, 0.1).setValue(s.ttsRate).setDynamicTooltip().onChange((v) => {
      s.ttsRate = v;
      ctx.save();
    }));

  new Setting(containerEl).setName(ctx.i18n.t("data")).setHeading();
  new Setting(containerEl)
    .setName(ctx.i18n.t("resetProgress"))
    .setDesc(ctx.i18n.t("resetProgressDescription"))
    .addButton((b) => b.setWarning().setButtonText(ctx.i18n.t("reset")).onClick(async () => {
      if (!window.confirm(ctx.i18n.t("resetProgressConfirm"))) return;
      const d = ctx.data;
      d.cards = {};
      d.seen = {};
      d.known = [];
      d.days = {};
      await ctx.saveNow();
      ctx.notice(ctx.i18n.t("progressReset"));
    }));
  containerEl.append(h("p", { cls: "setting-item-description", text: ctx.i18n.t("settingsDate", {
    date: ctx.i18n.language === "ru" ? dayKey() : ctx.i18n.date(new Date(), { dateStyle: "long" }),
  }) }));
}
