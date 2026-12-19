import type { Ctx } from "../controller.ts";
import type { Found } from "../search.ts";
import { normalizeWord } from "../table.ts";
import { h, icon, levelChip, posLabel, speakButton } from "./dom.ts";
import { entryDetails } from "./word-details.ts";

export function isInStudy(ctx: Ctx, { entry, pack }: Found, studyKeys: ReadonlySet<string>): boolean {
  const key = normalizeWord(entry.word);
  return pack.own ? ctx.data.trainOwn.includes(key) : studyKeys.has(key);
}

export async function addFoundToStudy(ctx: Ctx, { entry, pack }: Found): Promise<void> {
  if (pack.own) await ctx.addToTraining(entry.word);
  else await ctx.addToStudy(entry);
  await ctx.markSeen(pack.id, entry.word);
}

export function wordStateChip(label: string): HTMLElement {
  return h("span", { cls: "ew-chip ew-chip-ok" }, [icon("check"), h("span", { text: label })]);
}

/** Search result used on the Learn page and, initially collapsed, in Materials. */
export function foundCard(
  ctx: Ctx,
  { entry }: Found,
  foot: HTMLElement,
  { compact = false }: { compact?: boolean } = {},
) {
  const level = levelChip(ctx.i18n, entry.level);
  const pos = posLabel(ctx.i18n, entry.pos);
  const posChip = pos ? h("span", { cls: "ew-chip", text: pos }) : null;
  const language = entry.glossLanguage ?? "ru";
  const details = h("div", { cls: "ew-word-details" }, entryDetails(ctx.i18n, entry, "ew-muted ew-small"));
  const el = h("section", { cls: compact ? "ew-find-card" : "ew-card ew-find-card" }, [
    h("div", { cls: "ew-find-head" }, [
      h("span", { cls: "ew-find-word", text: entry.word, attr: { lang: "en" } }),
      entry.ipa ? h("span", { cls: "ew-ipa", text: `/${entry.ipa}/` }) : null,
      speakButton(ctx, entry.word),
      h("span", { cls: "ew-spacer" }),
      level,
      posChip,
    ]),
    h("div", { cls: "ew-find-tr", text: entry.translations.join(", "), attr: { lang: language } }),
    details,
    foot,
  ]);
  const showDetails = (show: boolean) => {
    for (const detail of [level, posChip, details]) {
      if (detail) detail.hidden = !show;
    }
  };
  if (compact) showDetails(false);
  return { el, showDetails };
}
