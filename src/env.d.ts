declare const __DEV__: boolean;
declare const __RELEASE_CONTENT__: import("./i18n/release-content.ts").ReleaseContent;

declare module "wink-lexicon/src/*.js" {
  /** An inflected form → its dictionary form. */
  const table: Record<string, string>;
  export default table;
}
