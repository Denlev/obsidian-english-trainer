declare const __DEV__: boolean;

declare module "wink-lexicon/src/*.js" {
  /** An inflected form → its dictionary form. */
  const table: Record<string, string>;
  export default table;
}
