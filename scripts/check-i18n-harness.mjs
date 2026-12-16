// Run after building and serving the harness on port 5190. Uses an isolated Chromium profile.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { en } from "../src/i18n/en.ts";
import { ru } from "../src/i18n/ru.ts";
import { es } from "../src/i18n/es.ts";
import { fr } from "../src/i18n/fr.ts";
import { de } from "../src/i18n/de.ts";
import { pt } from "../src/i18n/pt.ts";

const chrome = process.env.EW_CHROMIUM || (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  : "chromium");
const base = process.env.EW_HARNESS_URL || "http://127.0.0.1:5190";
const screenshots = process.env.EW_HARNESS_SCREENSHOTS;
const profile = await mkdtemp(join(tmpdir(), "ew-harness-"));
const browser = spawn(chrome, [
  "--headless=new", "--disable-gpu", "--disable-background-networking", "--no-first-run",
  "--no-default-browser-check", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pending = new Map();
const errors = [];
let nextId = 0;
let sessionId;
let buffer = "";
browser.stdio[4].setEncoding("utf8");
browser.stdio[4].on("data", (chunk) => {
  buffer += chunk;
  const frames = buffer.split("\0");
  buffer = frames.pop();
  for (const frame of frames) {
    const response = JSON.parse(frame);
    if (response.method === "Runtime.exceptionThrown") {
      const details = response.params.exceptionDetails;
      errors.push(details.exception?.description ?? details.text);
    }
    const callback = pending.get(response.id);
    if (callback) {
      pending.delete(response.id);
      callback(response);
    }
  }
});
const rejectPending = (error) => {
  for (const [id, callback] of pending) {
    pending.delete(id);
    callback({ error: { message: String(error) } });
  }
};
browser.once("error", rejectPending);
browser.once("exit", (code) => rejectPending(`Chromium exited with code ${code}`));

function send(method, params = {}, target = sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out: ${method}`));
    }, 10000);
    pending.set(id, ({ error, result }) => {
      clearTimeout(timeout);
      if (error) reject(new Error(error.message));
      else resolve(result);
    });
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId: target }) + "\0");
  });
}

async function evaluate(expression) {
  const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  assert.ok(!exceptionDetails, exceptionDetails?.exception?.description ?? exceptionDetails?.text);
  return result.value;
}

async function waitFor(expression) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(expression)) return;
    await delay(80);
  }
  throw new Error(`Condition timed out: ${expression}`);
}

async function inspect(label, root, language, width, page) {
  const result = await evaluate(`(() => {
    const root = document.querySelector(${JSON.stringify(root)});
    const violations = [];
    if (${JSON.stringify(language)} !== "ru") {
      const cyrillic = /\\p{Script=Cyrillic}/u;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; node = walker.nextNode();) {
        const element = node.parentElement;
        if (!element.getClientRects().length || element.closest('option[lang="ru"]')) continue;
        if (cyrillic.test(node.textContent)) violations.push(node.textContent);
      }
      for (const element of root.querySelectorAll("[title],[aria-label],[placeholder],[alt]")) {
        for (const attr of ["title", "aria-label", "placeholder", "alt"]) {
          const value = element.getAttribute(attr);
          if (value && cyrillic.test(value)) violations.push(value);
        }
      }
    }
    return {
      heading: root.querySelector("h2")?.textContent,
      lang: root.lang || root.closest("[lang]")?.lang,
      overflow: Math.max(0, root.scrollWidth - root.clientWidth),
      overflowing: Array.from(root.querySelectorAll("*"))
        .filter(element => element.getBoundingClientRect().right > root.getBoundingClientRect().right + 1)
        .slice(0, 8).map(element => [element.tagName, element.className, element.getBoundingClientRect().width]),
      violations,
    };
  })()`);
  const id = `${language} ${width}px ${page}`;
  assert.equal(result.heading, label, id);
  assert.equal(result.lang, language, id);
  assert.deepEqual(result.violations, [], id);

  if (screenshots) {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(screenshots, `${language}-${width}-${page}.png`), Buffer.from(data, "base64"));
  }
  assert.ok(result.overflow <= 1, `${id} has ${result.overflow}px horizontal overflow: ${JSON.stringify(result.overflowing)}`);
  console.log(id);
}

const pages = {
  home: "appName", learn: "newWords", train: "training", grammar: "grammar",
  history: "history", words: "wordTable", materials: "materials",
};
const catalogs = { ru, es, fr, de, pt };

try {
  if (screenshots) await mkdir(screenshots, { recursive: true });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });

  for (const width of [1280, 375]) {
    const mobile = width === 375;
    await send("Emulation.setDeviceMetricsOverride", { width, height: mobile ? 812 : 900, deviceScaleFactor: 1, mobile });
    for (const [language, catalog] of Object.entries(catalogs)) {
      await send("Page.navigate", { url: `${base}/?bundled&lang=${language}${mobile ? "&mobile" : ""}` });
      await waitFor(`document.documentElement.lang === "${language}" && !!document.querySelector(".ew-language-button")`);
      for (const [page, key] of Object.entries(pages)) {
        if (page !== "home") await evaluate(`ewShow("${page}")`);
        await waitFor(`document.querySelector(".ew-page h2")?.textContent === ${JSON.stringify(catalog[key])}`);
        if (page === "materials") await waitFor(`!!document.querySelector(".ew-mat-course")`);
        if (page === "words") await waitFor(`!!document.querySelector(".ew-words-tr")`);
        if (page === "history") await waitFor(`!!document.querySelector(".ew-history-row")`);
        await inspect(catalog[key], ".ew-page", language, width, page);
      }
      await evaluate("ewSettings()");
      await inspect(catalog.settings, ".ew-harness-settings", language, width, "settings");
      await evaluate('document.querySelector(".ew-harness-settings").close()');
    }
  }

  await evaluate('ewShow("home")');
  await waitFor('!!document.querySelector(".ew-language-button")');
  await evaluate('document.querySelector(".ew-language-button").focus(); document.querySelector(".ew-language-button").click()');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".ew-language-options button")).map(b => [b.lang, b.textContent])'),
    [["ru", "Русский"], ["es", "Español"], ["fr", "Français"], ["de", "Deutsch"], ["pt", "Português (Brasil)"]]);
  assert.equal(await evaluate('document.querySelector(".ew-language-options [aria-pressed=true]").lang'), "pt");
  assert.ok(await evaluate('document.querySelector(".ew-language-button").getBoundingClientRect().height >= 44'));
  if (screenshots) {
    await delay(200);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(screenshots, "pt-375-switch.png"), Buffer.from(data, "base64"));
  }
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  assert.ok(await evaluate('document.activeElement.classList.contains("ew-language-button") && !document.querySelector(".ew-language-options")'));
  await evaluate('document.querySelector(".ew-language-button").click(); document.querySelector(".ew-language-options [lang=es]").click()');
  await waitFor('document.documentElement.lang === "es" && document.activeElement.classList.contains("ew-language-button")');
  await evaluate('ewSettings(); const choice = document.querySelector(".ew-harness-settings select"); choice.value = "fr"; choice.dispatchEvent(new Event("change"));');
  await waitFor(`document.querySelector(".ew-harness-settings h2")?.textContent === ${JSON.stringify(fr.settings)}`);
  await waitFor('document.activeElement === document.querySelector(".ew-harness-settings select")');
  await send("Page.navigate", { url: `${base}/?bundled&mobile&empty=1` });
  await waitFor('document.documentElement.lang === "fr" && !!document.querySelector(".ew-language-button")');
  await inspect(en.appName, ".ew-page", "fr", 375, "empty-home");
  assert.deepEqual(errors, []);
  console.log(`${2 * Object.keys(catalogs).length * (Object.keys(pages).length + 1)} screen checks passed, plus the language switch, Settings, reload and empty-state checks.`);
} finally {
  browser.kill();
  await new Promise((resolve) => {
    if (browser.exitCode !== null || browser.signalCode !== null || !browser.pid) resolve();
    else browser.once("exit", resolve);
  });
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
