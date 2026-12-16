import { en } from "./en.ts";
import { de } from "./de.ts";
import { es } from "./es.ts";
import { fr } from "./fr.ts";
import { pt } from "./pt.ts";
import { ru } from "./ru.ts";
import type { Language } from "./language.ts";
import type { Catalog, MessageArgs, MessageKey, PluralKey, PluralMessage } from "./types.ts";

export { LANGUAGES, isLanguage, type Language } from "./language.ts";
export type { LabelKey, MessageKey } from "./types.ts";

const bundled: Record<Language, Catalog> = { ru, es, fr, de, pt };
export type CatalogLoader = (language: Language) => Catalog | Promise<Catalog>;
const loadBundled: CatalogLoader = (language) => bundled[language];

export async function loadI18n(language: Language, load: CatalogLoader = loadBundled): Promise<I18n> {
  const catalog = await load(language);
  for (const [key, message] of Object.entries(catalog)) {
    if (!Object.hasOwn(en, key)) throw new Error(`Unknown message: ${key}`);
    const base = en[key as keyof typeof en];
    const expected = parameters(typeof base === "string" ? base : base.other);
    const variants = typeof base === "string"
      ? (typeof message === "string" ? [message] : [])
      : (typeof message === "object" && message.other ? Object.values(message) : []);
    if (!variants.length || variants.some((variant) => typeof variant !== "string" || !variant.trim() || parameters(variant) !== expected)) {
      throw new Error(`Invalid message: ${key}`);
    }
  }
  return new I18n(language, catalog);
}

function parameters(message: string): string {
  return [...new Set(Array.from(message.matchAll(/\{(\w+)\}/g), (match) => match[1]))].sort().join(",");
}

export class I18n {
  readonly language: Language;
  private readonly locale: string;
  private readonly catalog: Catalog;
  private readonly pluralRules: Intl.PluralRules;
  private readonly englishPluralRules = new Intl.PluralRules("en");
  private readonly numbers = new Map<string, Intl.NumberFormat>();
  private readonly dates = new Map<string, Intl.DateTimeFormat>();
  private readonly listFormatter: Intl.ListFormat;
  readonly collator: Intl.Collator;

  constructor(language: Language = "ru", catalog: Catalog = bundled[language]) {
    this.language = language;
    this.locale = language === "pt" ? "pt-BR" : language;
    this.catalog = catalog;
    this.pluralRules = new Intl.PluralRules(this.locale);
    this.listFormatter = new Intl.ListFormat(this.locale, { type: "conjunction" });
    this.collator = new Intl.Collator(this.locale);
  }

  t<K extends MessageKey>(key: K, ...args: MessageArgs<K>): string {
    const template = this.catalog[key] ?? en[key];
    return this.interpolate(template, args[0] ?? {});
  }

  plural<K extends PluralKey>(key: K, count: number, ...args: MessageArgs<K>): string {
    const local = this.catalog[key];
    const variants: PluralMessage = local ?? en[key];
    const rules = local ? this.pluralRules : this.englishPluralRules;
    const category = rules.select(count);
    return this.interpolate(variants[category] ?? variants.other, { ...args[0], count });
  }

  private interpolate(template: string, params: Record<string, string | number>): string {
    return template.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = params[name];
      return typeof value === "number" ? this.number(value) : value;
    });
  }

  number(value: number, options: Intl.NumberFormatOptions = {}): string {
    const key = JSON.stringify(options);
    let formatter = this.numbers.get(key);
    if (!formatter) {
      formatter = new Intl.NumberFormat(this.locale, options);
      this.numbers.set(key, formatter);
    }
    return formatter.format(value);
  }

  date(value: Date, options: Intl.DateTimeFormatOptions): string {
    const key = JSON.stringify(options);
    let formatter = this.dates.get(key);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(this.locale, options);
      this.dates.set(key, formatter);
    }
    return formatter.format(value);
  }

  list(values: string[]): string {
    return this.listFormatter.format(values);
  }
}

/** Default for callers that do not own a view context, including legacy logic tests. */
export const russian = new I18n("ru");
