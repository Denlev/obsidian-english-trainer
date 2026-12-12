import { russian, type I18n } from "./i18n/index.ts";
import { DefaultScheduler, Rating } from "ts-fsrs";
import type { Grade } from "./types.ts";

const makeScheduler = () => DefaultScheduler({ version: "FSRS-7", enableFuzz: true, desiredRetention: 0.9 });
type Scheduler = Awaited<ReturnType<typeof makeScheduler>>;
type FsrsCard = Parameters<Scheduler["review"]>[0]["card"];

/** FSRS card as stored in data.json: dates become ISO strings. */
export interface StoredCard {
  stability: number;
  difficulty: number;
  state: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewAt: string | null;
  [key: string]: unknown;
}

export type WordStatus = "new" | "learning" | "learned";

/** A word counts as learned once FSRS expects to remember it for three weeks. */
export const LEARNED_STABILITY_DAYS = 21;

const GRADES: Record<Grade, typeof Rating.Again | typeof Rating.Hard | typeof Rating.Good> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
};

function toStored(card: FsrsCard): StoredCard {
  return JSON.parse(JSON.stringify(card)) as StoredCard;
}

function fromStored(card: StoredCard): FsrsCard {
  return {
    ...card,
    dueAt: new Date(card.dueAt),
    lastReviewAt: card.lastReviewAt ? new Date(card.lastReviewAt) : null,
  } as unknown as FsrsCard;
}

export class Srs {
  private scheduler: Scheduler;

  constructor(scheduler: Scheduler) {
    this.scheduler = scheduler;
  }

  static async create(): Promise<Srs> {
    return new Srs(await makeScheduler());
  }

  review(card: StoredCard | undefined, grade: Grade, now = new Date()): StoredCard {
    const current = card ? fromStored(card) : this.scheduler.newCard({ now });
    // A review stamped later than "now" (clocks differ between synced devices) would make FSRS
    // refuse the answer; treat such a review as just now instead.
    const last = (current as { lastReviewAt?: Date | null }).lastReviewAt?.getTime() ?? 0;
    const at = now.getTime() < last ? new Date(last) : now;
    return toStored(this.scheduler.review({ card: current, grade: GRADES[grade], now: at }).card);
  }
}

export function isDue(card: StoredCard | undefined, now = new Date()): boolean {
  return !!card && new Date(card.dueAt).getTime() <= now.getTime();
}

export function wordStatus(card: StoredCard | undefined): WordStatus {
  if (!card || card.reps === 0) return "new";
  return card.stability >= LEARNED_STABILITY_DAYS ? "learned" : "learning";
}

/** "через 3 дн." style label for the next review. */
export function dueLabel(card: StoredCard, now = new Date(), i18n: I18n = russian): string {
  const ms = new Date(card.dueAt).getTime() - now.getTime();
  const min = Math.round(ms / 60000);
  if (min < 1) return i18n.t("now");
  if (min < 60) return i18n.t("dueMinutes", { count: min });
  const hours = Math.round(min / 60);
  if (hours < 24) return i18n.t("dueHours", { count: hours });
  const days = Math.round(hours / 24);
  if (days < 31) return i18n.t("dueDays", { count: days });
  const months = Math.round(days / 30);
  if (months < 12) return i18n.t("dueMonths", { count: months });
  return i18n.t("dueYears", { count: Math.round(months / 12) });
}
