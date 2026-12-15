import type { Ctx } from "../controller.ts";
import { LANGUAGES, type I18n, type LabelKey, type Language } from "../i18n/index.ts";
import type { LanguageProgressCallback, LanguageResult } from "../i18n/release-content.ts";
import { button, h, openSheet, sheetOption } from "./dom.ts";

const resultMessages = {
  cancelled: "languageCancelled",
  network: "languageNetworkFailed",
  integrity: "languageIntegrityFailed",
} satisfies Record<Exclude<LanguageResult, "success" | "failed">, LabelKey>;

type Download = (signal: AbortSignal, progress: LanguageProgressCallback) => Promise<LanguageResult>;

export function contentDownload(
  i18n: I18n,
  onPending: (pending: boolean) => void,
  onDone: (result: LanguageResult) => void,
  messages: { checking: LabelKey; failed: LabelKey } = { checking: "languageChecking", failed: "languageFailed" },
) {
  const status = h("p", { cls: "ew-muted ew-small", attr: { role: "status" } });
  let attempt: AbortController | undefined;
  let restart: (() => void) | undefined;
  const cancelButton = button(i18n.t("languageCancel"), () => {
    stop();
    showResult("cancelled");
  });
  const retry = button(i18n.t("languageRetry"), () => restart?.());
  cancelButton.hidden = retry.hidden = true;
  const el = h("div", { cls: "ew-language-download" }, [status, cancelButton, retry]);

  function stop(): void {
    attempt?.abort();
    attempt = undefined;
  }

  function showResult(result: LanguageResult): void {
    cancelButton.hidden = true;
    retry.hidden = result === "success";
    status.textContent = result === "success" ? "" : i18n.t(result === "failed" ? messages.failed : resultMessages[result]);
    onPending(false);
    onDone(result);
    if (!retry.hidden) retry.focus({ preventScroll: true });
  }

  async function start(download: Download, languageAsset = i18n.t("languageFreeCourses")): Promise<void> {
    if (attempt) return;
    restart = () => void start(download, languageAsset);
    const controller = new AbortController();
    attempt = controller;
    onPending(true);
    status.textContent = i18n.t(messages.checking);
    retry.hidden = true;
    cancelButton.hidden = false;
    cancelButton.focus({ preventScroll: true });
    const result = await download(controller.signal, (phase) => {
      if (attempt !== controller) return;
      status.textContent = phase === "checking" ? i18n.t(messages.checking)
        : phase === "verifying" ? i18n.t("languageVerifying")
        : i18n.t("languageDownloading", { asset: phase === "shared" ? i18n.t("languageFreeCourses") : languageAsset });
    });
    if (attempt !== controller) return;
    attempt = undefined;
    showResult(result);
  }

  return { el, start, stop };
}

export function languageDownload(
  ctx: Pick<Ctx, "i18n" | "setLanguage">,
  onPending: (pending: boolean) => void,
  onDone: (result: LanguageResult) => void,
) {
  const download = contentDownload(ctx.i18n, onPending, onDone);
  return {
    ...download,
    start: (language: Language) => download.start((signal, progress) => ctx.setLanguage(language, signal, progress), LANGUAGES[language]),
  };
}

export function languageButton(ctx: Ctx, host: HTMLElement): HTMLButtonElement {
  const { i18n } = ctx;
  const trigger = button(LANGUAGES[i18n.language], () => {
    trigger.focus({ preventScroll: true });
    const options = (Object.entries(LANGUAGES) as [Language, string][]).map(([language, title]) => {
      const active = language === i18n.language;
      const option = sheetOption({
        lead: null,
        title,
        sub: active && ctx.languageContentMissing ? i18n.t("languageDownload") : undefined,
        active,
        onPick: () => {
          if (active && !ctx.languageContentMissing) close();
          else void download.start(language);
        },
      });
      option.lang = language;
      option.setAttribute("aria-pressed", String(active));
      return option;
    });
    const download = languageDownload(ctx, (pending) => {
      for (const option of options) option.disabled = pending;
    }, (result) => { if (result === "success") close(); });
    const close = openSheet(i18n, host, {
      title: i18n.t("language"),
      subtitle: ctx.commandsNeedReload ? i18n.t("languageCommandsReload") : undefined,
      body: [h("div", { cls: "ew-language-options" }, options), download.el],
      onClose: download.stop,
    });
  }, { icon: "globe", cls: "ew-btn-secondary ew-language-button" });
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-label", `${i18n.t("language")} · ${LANGUAGES[i18n.language]}`);
  return trigger;
}
