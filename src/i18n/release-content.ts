import type { DataAdapter, RequestUrlParam, RequestUrlResponse } from "obsidian";
import type { Language } from "./language.ts";

export const LANGUAGE_FILES = ["words.json", "grammar.json", "courses.json"] as const;
export type LanguageFile = typeof LANGUAGE_FILES[number];
export type DownloadLanguage = Exclude<Language, "ru">;

interface Checksum {
  size: number;
  sha256: string;
}

interface Asset extends Checksum {
  name: string;
}

export interface ReleaseContent {
  version: string;
  languages: Record<DownloadLanguage, Asset & { files: Record<LanguageFile, Checksum> }>;
  shared: Asset;
}

export type ContentFiles = Record<string, string>;
export type LanguageProgress = "checking" | "language" | "shared" | "verifying";
export type LanguageResult = "success" | "cancelled" | "network" | "integrity" | "failed";
export type LanguageProgressCallback = (phase: LanguageProgress) => void;

export class ContentDownloadError extends Error {
  readonly kind: "network" | "integrity";

  constructor(kind: "network" | "integrity") {
    super(kind);
    this.kind = kind;
  }
}

const RELEASE_ROOT = "https://github.com/Denlev/obsidian-english-trainer/releases/download";

async function matches(bytes: ArrayBuffer, expected: Checksum): Promise<boolean> {
  if (bytes.byteLength !== expected.size) return false;
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return sha256 === expected.sha256;
}

export function checkCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("Content download cancelled");
}

type ContentAdapter = Pick<DataAdapter, "exists" | "readBinary" | "mkdir" | "writeBinary" | "rename" | "remove">;
type RequestAsset = (options: RequestUrlParam) => Promise<RequestUrlResponse>;

export class ReleaseContentStore {
  private readonly root: string;
  private readonly adapter: ContentAdapter;
  private readonly release: ReleaseContent;
  private readonly requestUrl: RequestAsset;
  private writes: Promise<void> = Promise.resolve();

  constructor(root: string, adapter: ContentAdapter, release: ReleaseContent, requestUrl: RequestAsset) {
    this.root = root;
    this.adapter = adapter;
    this.release = release;
    this.requestUrl = requestUrl;
  }

  private async readVerified(path: string, expected: Checksum): Promise<string | undefined> {
    let bytes: ArrayBuffer;
    try {
      bytes = await this.adapter.readBinary(path);
    } catch {
      return;
    }
    if (await matches(bytes, expected)) return new TextDecoder().decode(bytes);
  }

  private path(folder: string, asset: Asset): string {
    return `${this.root}/${folder}/${asset.sha256}.json`;
  }

  private async cached(folder: string, asset: Asset): Promise<ContentFiles | undefined> {
    const text = await this.readVerified(this.path(folder, asset), asset);
    return text === undefined ? undefined : JSON.parse(text) as ContentFiles;
  }

  async readLanguage(language: Language): Promise<{ files: ContentFiles; complete: boolean }> {
    if (language === "ru") return { files: {}, complete: true };
    const asset = this.release.languages[language];
    const cached = await this.cached(language, asset);
    if (cached) return { files: cached, complete: true };

    // Source builds and manual installs can provide the three files directly.
    const entries = await Promise.all(LANGUAGE_FILES.map(async (name) => {
      const text = await this.readVerified(`${this.root}/${language}/${name}`, asset.files[name]);
      return text === undefined ? [] : [[name, text]];
    }));
    const files = Object.fromEntries(entries.flat());
    return { files, complete: Object.keys(files).length === LANGUAGE_FILES.length };
  }

  readShared(): Promise<ContentFiles | undefined> {
    return this.cached("shared", this.release.shared);
  }

  async prepareShared(signal: AbortSignal, progress: LanguageProgressCallback): Promise<ContentFiles> {
    const shared = await this.readShared();
    return shared ?? await this.download("shared", this.release.shared, "shared", signal, progress);
  }

  async prepare(language: DownloadLanguage, signal: AbortSignal, progress: LanguageProgressCallback): Promise<{
    files: ContentFiles;
    shared: ContentFiles;
  }> {
    progress("checking");
    const local = await this.readLanguage(language);
    const files = local.complete ? local.files : await this.download(language, this.release.languages[language], "language", signal, progress);
    return { files, shared: await this.prepareShared(signal, progress) };
  }

  private async download(
    folder: string, asset: Asset, stage: "language" | "shared", signal: AbortSignal, progress: LanguageProgressCallback,
  ): Promise<ContentFiles> {
    checkCancelled(signal);
    progress(stage);
    let response: RequestUrlResponse;
    try {
      response = await this.requestUrl({ url: `${RELEASE_ROOT}/${encodeURIComponent(this.release.version)}/${asset.name}`, throw: false });
    } catch {
      throw new ContentDownloadError("network");
    }
    checkCancelled(signal);
    if (response.status !== 200) throw new ContentDownloadError("network");
    progress("verifying");
    const bytes = response.arrayBuffer;
    if (!await matches(bytes, asset)) throw new ContentDownloadError("integrity");
    const files = JSON.parse(new TextDecoder().decode(bytes)) as ContentFiles;

    const write = this.writes.then(() => this.install(folder, asset, bytes, signal));
    this.writes = write.catch(() => {});
    await write;
    return files;
  }

  private async install(folder: string, asset: Asset, bytes: ArrayBuffer, signal: AbortSignal): Promise<void> {
    const path = this.path(folder, asset);
    const temp = `${path}.${Array.from(crypto.getRandomValues(new Uint32Array(2))).join("-")}.tmp`;
    checkCancelled(signal);
    await this.mkdir(this.root);
    await this.mkdir(`${this.root}/${folder}`);
    checkCancelled(signal);
    try {
      await this.adapter.writeBinary(temp, bytes);
      checkCancelled(signal);
      if (await this.adapter.exists(path)) {
        if (await this.readVerified(path, asset) !== undefined) return;
        checkCancelled(signal);
        await this.adapter.remove(path);
      }
      checkCancelled(signal);
      await this.adapter.rename(temp, path);
    } finally {
      if (await this.adapter.exists(temp)) await this.adapter.remove(temp);
    }
  }

  private async mkdir(path: string): Promise<void> {
    if (await this.adapter.exists(path)) return;
    try {
      await this.adapter.mkdir(path);
    } catch (error) {
      if (!await this.adapter.exists(path)) throw error;
    }
  }
}
