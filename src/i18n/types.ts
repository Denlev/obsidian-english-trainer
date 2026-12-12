import type { en } from "./en.ts";

type Value = string | number;
export type PluralMessage = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;
type Schema = typeof en;
type KeysOfType<T> = { [K in keyof Schema]: Schema[K] extends T ? K : never }[keyof Schema];
export type MessageKey = KeysOfType<string>;
export type PluralKey = KeysOfType<PluralMessage>;
type Placeholder<S> = S extends `${string}{${infer Name}}${infer Rest}` ? Name | Placeholder<Rest> : never;
type Templates<T> = T extends string ? T : T[keyof T];
type Parameters<K extends keyof Schema> = Exclude<Placeholder<Templates<Schema[K]>>, K extends PluralKey ? "count" : never>;
export type MessageArgs<K extends keyof Schema> =
  [Parameters<K>] extends [never] ? [] : [params: Record<Parameters<K>, Value>];

export type CompleteCatalog = {
  [K in keyof Schema]: K extends PluralKey ? PluralMessage : string;
};
export type Catalog = Partial<CompleteCatalog>;

export type LabelKey = { [K in MessageKey]: [Parameters<K>] extends [never] ? K : never }[MessageKey];
