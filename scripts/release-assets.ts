import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readCourseSources } from "./build-content.ts";
import { LANGUAGES } from "../src/i18n/language.ts";
import { LANGUAGE_FILES, type DownloadLanguage, type ReleaseContent } from "../src/i18n/release-content.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file: string) => readFileSync(resolve(root, file), "utf8");

function checksum(bytes: Buffer) {
  return { size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function makeAsset(name: string, files: Record<string, string>) {
  const bytes = Buffer.from(JSON.stringify(files));
  return { bytes, descriptor: { name, ...checksum(bytes) } };
}

export function sharedCoursesAsset() {
  const files: Record<string, string> = {};
  // Only the public course allowlist and its ready units are read.
  for (const { course, unit, source } of readCourseSources(root)) {
    const path = unit ? `${course}/units/${unit}.json` : `${course}/course.json`;
    files[path] = JSON.stringify(source);
    if (!unit && "sections" in source) {
      files[`${course}/SOURCES.md`] = read(`courses/${course}/SOURCES.md`);
      if (source.cover && /^img\/[a-z0-9-]+\.svg$/.test(source.cover)) {
        files[`${course}/${source.cover}`] = read(`courses/${course}/${source.cover}`);
      }
    }
  }
  return makeAsset("free-courses.json", files);
}

export function buildReleaseAssets() {
  const { version } = JSON.parse(read("manifest.json")) as { version: string };
  const languages = {} as ReleaseContent["languages"];
  const assets = [];
  for (const language of Object.keys(LANGUAGES).filter((lang): lang is DownloadLanguage => lang !== "ru")) {
    const files = Object.fromEntries(LANGUAGE_FILES.map((name) => [name, read(`content/${language}/${name}`)]));
    const asset = makeAsset(`content-${language}.json`, files);
    languages[language] = {
      ...asset.descriptor,
      files: Object.fromEntries(LANGUAGE_FILES.map((name) => [name, checksum(Buffer.from(files[name]))])) as typeof languages[typeof language]["files"],
    };
    assets.push(asset);
  }
  const shared = sharedCoursesAsset();
  assets.push(shared);
  const release: ReleaseContent = { version, languages, shared: shared.descriptor };
  return { release, assets };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { release, assets } = buildReleaseAssets();
  const output = resolve(root, "release-assets");
  mkdirSync(output, { recursive: true });
  console.log(`Assets to attach to GitHub release ${release.version}:`);
  for (const { descriptor: { name, size }, bytes } of assets) {
    writeFileSync(resolve(output, name), bytes);
    console.log(`  release-assets/${name} (${size} bytes)`);
  }
}
