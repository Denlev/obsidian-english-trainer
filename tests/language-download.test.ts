import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";
import { buildSync } from "esbuild";
import type { RequestUrlParam, RequestUrlResponse } from "obsidian";
import type { PluginData } from "../src/data.ts";
import type EnglishWordsPlugin from "../src/main.ts";
import { LANGUAGE_FILES, type LanguageProgress, type ReleaseContent } from "../src/i18n/release-content.ts";

const root = "test-plugin/content";
const encode = (text: string) => new TextEncoder().encode(text).buffer;
const checksum = (bytes: ArrayBuffer) => ({
  size: bytes.byteLength,
  sha256: createHash("sha256").update(new Uint8Array(bytes)).digest("hex"),
});

function fixture(version: string) {
  const files = Object.fromEntries(LANGUAGE_FILES.map((name) => [name, JSON.stringify({ version })]));
  const bytes = encode(JSON.stringify(files));
  const es = {
    name: "content-es.json",
    ...checksum(bytes),
    files: Object.fromEntries(LANGUAGE_FILES.map((name) => [name, checksum(encode(files[name]))])),
  } as ReleaseContent["languages"]["es"];
  const sharedBytes = encode(JSON.stringify({
    "classics/course.json": JSON.stringify({ id: "classics", title: "Classics", cover: "img/cover.svg", sections: [] }),
    "classics/units/u1.json": JSON.stringify({ id: "u1", title: "First story", rules: [], exercises: [] }),
    "classics/img/cover.svg": "<svg/>",
  }));
  const shared = { name: "free-courses.json", ...checksum(sharedBytes) };
  const release: ReleaseContent = { version, languages: { es, fr: es, de: es }, shared };
  return { release, files, bytes, sharedBytes, es, shared };
}

class MemoryAdapter {
  files = new Map<string, ArrayBuffer>();
  dirs = new Set<string>(["test-plugin"]);
  moves: string[] = [];

  async exists(path: string) { return this.dirs.has(path) || this.files.has(path); }
  async readBinary(path: string) {
    const bytes = this.files.get(path);
    if (!bytes) throw new Error("Missing file");
    return bytes;
  }
  async mkdir(path: string) { this.dirs.add(path); }
  async writeBinary(path: string, bytes: ArrayBuffer) { this.files.set(path, bytes); }
  async remove(path: string) { this.files.delete(path); }
  async rename(from: string, to: string) {
    assert.match(from, /\.tmp$/);
    assert.ok(!this.files.has(to));
    this.files.set(to, await this.readBinary(from));
    this.files.delete(from);
    this.moves.push(to);
  }
}

function response(arrayBuffer: ArrayBuffer): RequestUrlResponse {
  return { status: 200, arrayBuffer, headers: {}, text: "", json: null };
}

const first = fixture("1.0.0");
const updated = fixture("2.0.0");
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const requireDependency = createRequire(import.meta.url);
const compiled = new Map<string, string>();

async function setup(
  content = first,
  startingLanguage: PluginData["settings"]["language"] = "ru",
  adapter = new MemoryAdapter(),
  initialRequest: (options: RequestUrlParam) => Promise<RequestUrlResponse> = async ({ url }) =>
    response(url.endsWith("free-courses.json") ? content.sharedBytes : content.bytes),
) {
  const requests: string[] = [];
  const saves: PluginData[] = [];
  const options = { request: initialRequest };
  const obsidian = {
    Plugin: class {
      manifest = { dir: "test-plugin" };
      app = { vault: { adapter, on() {} }, workspace: { onLayoutReady() {}, getLeavesOfType: () => [] } };
      async loadData() { return { settings: { language: startingLanguage } }; }
      async saveData(data: PluginData) { saves.push(structuredClone(data)); }
      registerView() {}
      addRibbonIcon() {}
      addCommand() {}
      addSettingTab() {}
      registerEvent() {}
    },
    ItemView: class {},
    FuzzySuggestModal: class {},
    PluginSettingTab: class { containerEl = { isConnected: false }; },
    normalizePath: (path: string) => path,
    requestUrl: async (request: RequestUrlParam) => {
      requests.push(request.url);
      return options.request(request);
    },
  };
  let code = compiled.get(content.release.version);
  if (code === undefined) {
    code = buildSync({
      entryPoints: ["src/main.ts"], bundle: true, write: false, platform: "node", external: ["obsidian"],
      define: { __DEV__: "false", __RELEASE_CONTENT__: JSON.stringify(content.release) },
    }).outputFiles[0].text;
    compiled.set(content.release.version, code);
  }
  const module = { exports: {} as { default: new () => EnglishWordsPlugin } };
  new Function("module", "exports", "require", "window", code)(
    module, module.exports, (id: string) => id === "obsidian" ? obsidian : requireDependency(id), {},
  );
  const plugin = new module.exports.default();
  await plugin.onload();
  return { plugin, requests, saves, adapter, options };
}

const select = (plugin: EnglishWordsPlugin, language: "es" | "ru" = "es") =>
  plugin.setLanguage(language, new AbortController().signal, () => {});

test("requestUrl downloads matching release assets and switches only after both are verified", async () => {
  const shared = deferred<RequestUrlResponse>();
  const requestedShared = deferred<void>();
  const { plugin, requests, saves, adapter } = await setup(first, "ru", undefined, async ({ url }) => {
    if (url.endsWith("content-es.json")) return response(first.bytes);
    requestedShared.resolve();
    return shared.promise;
  });
  const phases: LanguageProgress[] = [];
  const changed = plugin.setLanguage("es", new AbortController().signal, (phase) => phases.push(phase));
  await requestedShared.promise;
  assert.equal(plugin.i18n.language, "ru");
  assert.equal(saves.length, 0);
  shared.resolve(response(first.sharedBytes));
  assert.equal(await changed, "success");
  assert.equal(plugin.i18n.language, "es");
  assert.equal(saves[0].settings.language, "es");
  assert.deepEqual(requests, ["content-es.json", "free-courses.json"].map((name) =>
    `https://github.com/Denlev/obsidian-english-trainer/releases/download/1.0.0/${name}`));
  assert.deepEqual(phases, ["checking", "language", "verifying", "shared", "verifying"]);
  assert.deepEqual(adapter.moves, [`${root}/es/${first.es.sha256}.json`, `${root}/shared/${first.shared.sha256}.json`]);
  assert.equal(adapter.files.size, 2);
  assert.deepEqual((await plugin.listCourses()).map(({ id }) => id), ["classics"]);
  assert.equal((await plugin.readCourseUnit("classics", "u1"))?.title, "First story");
  assert.match(plugin.courseFileUrl("classics", "img/cover.svg"), /^data:image\/svg\+xml/);
});

test("same-size hash mismatches, wrong sizes and network errors leave the preference unchanged", async () => {
  const { plugin, adapter, saves, options } = await setup();
  const corrupted = first.bytes.slice(0);
  new Uint8Array(corrupted)[0] ^= 1;
  options.request = async () => response(corrupted);
  assert.equal(await select(plugin), "integrity");
  options.request = async () => response(corrupted.slice(1));
  assert.equal(await select(plugin), "integrity");
  options.request = async () => { throw new Error("offline"); };
  assert.equal(await select(plugin), "network");
  options.request = async () => ({ ...response(corrupted), status: 404 });
  assert.equal(await select(plugin), "network");
  assert.equal(plugin.i18n.language, "ru");
  assert.equal(plugin.data.settings.language, "ru");
  assert.deepEqual(saves, []);
  assert.equal(adapter.files.size, 0);
});

test("valid preinstalled language files and the shared cache avoid any download", async () => {
  const adapter = new MemoryAdapter();
  for (const [name, text] of Object.entries(first.files)) adapter.files.set(`${root}/es/${name}`, encode(text));
  adapter.files.set(`${root}/shared/${first.shared.sha256}.json`, first.sharedBytes);
  const { plugin, requests } = await setup(first, "ru", adapter);
  assert.equal(await select(plugin), "success");
  assert.equal(plugin.i18n.language, "es");
  assert.deepEqual(requests, []);
});

test("updating keeps startup offline and refreshing the active language replaces stale content", async () => {
  const before = await setup();
  assert.equal(await select(before.plugin), "success");
  const after = await setup(updated, "es", before.adapter);
  assert.equal(after.plugin.i18n.language, "es");
  assert.equal(after.plugin.packs[0].words[0].glossLanguage, "en");
  assert.equal(after.plugin.languageContentMissing, true);
  assert.deepEqual(after.requests, []);
  assert.equal(await select(after.plugin), "success");
  assert.equal(after.plugin.languageContentMissing, false);
  assert.deepEqual(after.requests, ["https://github.com/Denlev/obsidian-english-trainer/releases/download/2.0.0/content-es.json"]);
  assert.ok(after.adapter.files.has(`${root}/es/${updated.es.sha256}.json`));
  assert.deepEqual(after.saves, []);
  const reopened = await setup(updated, "es", after.adapter);
  assert.equal(reopened.plugin.languageContentMissing, false);
  assert.deepEqual(reopened.requests, []);
});

test("cancellation drops in-flight bytes and a retry can switch", async () => {
  const pending = deferred<RequestUrlResponse>();
  const requested = deferred<void>();
  const { plugin, adapter, saves, options } = await setup(first, "ru", undefined, async () => {
    requested.resolve();
    return pending.promise;
  });
  const controller = new AbortController();
  const changed = plugin.setLanguage("es", controller.signal, () => {});
  await requested.promise;
  controller.abort();
  pending.resolve(response(first.bytes));
  assert.equal(await changed, "cancelled");
  assert.equal(adapter.files.size, 0);
  assert.deepEqual(saves, []);
  options.request = async ({ url }) => response(url.endsWith("free-courses.json") ? first.sharedBytes : first.bytes);
  assert.equal(await select(plugin), "success");
});

test("Russian stays bundled and can be selected while offline", async () => {
  const { plugin, requests, saves } = await setup(first, "es");
  assert.equal(await select(plugin, "ru"), "success");
  assert.equal(plugin.i18n.language, "ru");
  assert.equal(plugin.languageContentMissing, false);
  assert.notEqual(plugin.packs[0].words[0].glossLanguage, "en");
  assert.equal(saves[0].settings.language, "ru");
  assert.deepEqual(requests, []);
});
