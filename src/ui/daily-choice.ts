import type { Ctx } from "../controller.ts";
import { dailyTopic, remainingWords, type DailyPlan } from "../daily.ts";
import { CATEGORY_LABEL, type GrammarTopic } from "../grammar.ts";
import { LEVEL_INFO, LEVELS } from "../levels.ts";
import { normalizeWord } from "../table.ts";
import type { Level, Pack } from "../types.ts";
import { h, levelChip, openSheet, sheetOption } from "./dom.ts";

/**
 * Steps of "Занятие на сегодня" that need a choice open a small window with a short list;
 * picking an item switches to the tab and starts the step right away.
 */

const group = (text: string) => h("div", { cls: "ew-sheet-group", text });

/** Step 2: which dictionary to take new words from (the last one first, then own tables, then the rest). */
export async function chooseWords(ctx: Ctx, host: HTMLElement, plan: DailyPlan): Promise<void> {
  const i18n = ctx.i18n;
  const [rows, own] = await Promise.all([ctx.readStudyRows(), ctx.readOwnPacks()]);
  if (!host.isConnected || ctx.i18n !== i18n) return;
  const studyKeys = new Set(rows.map((r) => normalizeWord(r.word)));
  const current = plan.pack;
  const left = (p: Pack) => remainingWords(p, ctx.data, studyKeys);
  let close = () => {};
  const option = (p: Pack) => {
    const n = left(p);
    return sheetOption({
      lead: p.emoji,
      title: p.title,
      sub: ctx.i18n.plural("wordsRemaining", n),
      active: p.id === current?.id,
      onPick: () => {
        close();
        ctx.data.settings.dailyPack = p.id;
        ctx.persist();
        ctx.open("learn", { daily: true, pack: p.id });
      },
    });
  };
  const usable = (p: Pack) => p.id !== current?.id && left(p) > 0;
  const mine = own.filter(usable);
  const open = ctx.packs.filter(usable);
  close = openSheet(ctx.i18n, host, {
    title: ctx.i18n.t("newWords"),
    subtitle: ctx.i18n.plural("dailyFindPrompt", plan.toFind),
    body: [
      current ? group(ctx.i18n.t("continue")) : null,
      current ? option(current) : null,
      mine.length ? group(ctx.i18n.t("myTables")) : null,
      ...mine.map(option),
      open.length ? group(ctx.i18n.t("dictionaries")) : null,
      ...open.map(option),
    ],
  });
}

/** Step 3: which new grammar topic to learn: the next one in order, or any new topic of any level. */
export function chooseTopic(ctx: Ctx, host: HTMLElement): void {
  const suggested = dailyTopic(ctx.grammar, ctx.data);
  const fresh = ctx.grammar.filter((t) => !ctx.data.grammar[t.id]?.practicedAt && t.id !== suggested?.id);
  const levels = LEVELS.filter((l) => fresh.some((t) => t.level === l));
  let close = () => {};
  const option = (t: GrammarTopic) => {
    return sheetOption({
      lead: levelChip(ctx.i18n, t.level),
      title: t.title,
      sub: ctx.i18n.t(CATEGORY_LABEL[t.category]),
      active: t.id === suggested?.id,
      onPick: () => {
        close();
        ctx.data.settings.dailyTopic = t.id;
        ctx.persist();
        ctx.open("grammar", { daily: true, topic: t.id });
      },
    });
  };
  // Other topics by level: chips A1…C1+ with the number of new topics, the list below.
  const list = h("div", { cls: "ew-sheet-list" });
  const chips = h("div", { cls: "ew-chip-row ew-sheet-levels", attr: { role: "tablist", "aria-label": ctx.i18n.t("topicLevel") } });
  const show = (level: Level) => {
    chips.querySelectorAll("button").forEach((b) => b.classList.toggle("is-on", b.dataset.level === level));
    list.replaceChildren(...fresh.filter((t) => t.level === level).map(option));
  };
  for (const level of levels) {
    const n = fresh.filter((t) => t.level === level).length;
    const b = h("button", { cls: "ew-filter-chip", attr: { type: "button", role: "tab", "data-level": level } }, [
      h("span", { text: LEVEL_INFO[level].label }),
      h("span", { cls: "ew-sheet-count", text: String(n) }),
    ]);
    b.addEventListener("click", () => show(level));
    chips.append(b);
  }
  close = openSheet(ctx.i18n, host, {
    title: ctx.i18n.t("grammar"),
    subtitle: ctx.i18n.t("chooseTopicDescription"),
    body: [
      suggested ? group(ctx.i18n.t("topicInOrder")) : null,
      suggested ? option(suggested) : null,
      levels.length ? group(ctx.i18n.t("chooseAnyTopic")) : null,
      levels.length ? chips : null,
      list,
    ],
  });
  if (levels.length) show(suggested && levels.includes(suggested.level) ? suggested.level : levels[0]);
}

/** Opens a step of the lesson: reviews start at once, new words and grammar ask what to take. */
export function openStep(ctx: Ctx, host: HTMLElement, plan: DailyPlan, step: number): void {
  if (step === 1) ctx.open("train", { daily: true });
  else if (step === 2) void chooseWords(ctx, host, plan);
  else chooseTopic(ctx, host);
}
