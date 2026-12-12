import type { Ctx } from "../controller.ts";
import { LANGUAGES, type Language } from "../i18n/index.ts";
import { button, h, openSheet, sheetOption } from "./dom.ts";

export function languageButton(ctx: Ctx, host: HTMLElement): HTMLButtonElement {
  const { i18n } = ctx;
  const trigger = button(LANGUAGES[i18n.language], () => {
    trigger.focus({ preventScroll: true });
    const status = h("p", { cls: "ew-muted ew-small", attr: { role: "status" } });
    let pending = false;
    const options = (Object.entries(LANGUAGES) as [Language, string][]).map(([language, title]) => {
      const option = sheetOption({
        lead: null,
        title,
        active: language === i18n.language,
        onPick: async () => {
          if (pending) return;
          if (language === i18n.language) {
            close();
            return;
          }
          pending = true;
          status.textContent = i18n.t("languageLoading");
          if (await ctx.setLanguage(language)) close();
          else {
            pending = false;
            status.textContent = i18n.t("languageFailed");
          }
        },
      });
      option.lang = language;
      option.setAttribute("aria-pressed", String(language === i18n.language));
      return option;
    });
    const close = openSheet(i18n, host, {
      title: i18n.t("language"),
      subtitle: ctx.commandsNeedReload ? i18n.t("languageCommandsReload") : undefined,
      body: [h("div", { cls: "ew-language-options" }, options), status],
    });
  }, { icon: "globe", cls: "ew-btn-secondary ew-language-button" });
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-label", `${i18n.t("language")} · ${LANGUAGES[i18n.language]}`);
  return trigger;
}
