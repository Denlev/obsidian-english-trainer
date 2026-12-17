import type { Ctx, Page, PageIntent } from "../src/controller.ts";
import { marked } from "marked";
import { isLanguage, loadI18n } from "../src/i18n/index.ts";
import { learnerCourse, learnerCourseUnit, learnerRows, readCourseOverlays, readLearnerGrammar, readLearnerPacks } from "../src/i18n/content.ts";
import { checkCancelled } from "../src/i18n/release-content.ts";
import { isBundledCourse } from "../src/i18n/course-overlay.ts";
import { renderSettings, type SettingsContext } from "../src/ui/settings.ts";
import type { CourseInfo, CourseUnit } from "../src/course.ts";
import { recordExercise } from "../src/course.ts";
import { dayKey, defaultData, today } from "../src/data.ts";
import { recordGrammar } from "../src/grammar.ts";
import { GRAMMAR } from "../src/grammar-data.ts";
import { PACKS } from "../src/packs/index.ts";
import { rowsToPack } from "../src/own.ts";
import { Srs, type StoredCard } from "../src/srs.ts";
import { appendEntry, normalizeWord, parseStudyTable, tableHeader, TABLE_HEADER } from "../src/table.ts";
import type { Grade, WordEntry } from "../src/types.ts";
import { isShellPage, Shell } from "../src/ui/shell.ts";

const USER_ROWS = `| **copper** | 1) медь | A reddish-brown metal used especially for electrical wires and pipes.<br>(Красновато-коричневый металл, часто используемый для проводов и труб.) | 1) The wires are made of copper.<br>(Провода сделаны из меди.)<br>2) Copper conducts electricity very well.<br>(Медь очень хорошо проводит электричество.) | 502 |
| **retain** | 1) сохранять <br>2) удерживать <br>3) запоминать | To keep something, continue having it, or remember information. <br>(Сохранять что-то, продолжать владеть этим или удерживать информацию в памяти.) | 1) The company wants to **retain** its best employees. <br>(Компания хочет удержать своих лучших сотрудников.) <br>2) The system **retains** user data for 30 days. <br>(Система хранит данные пользователей в течение 30 дней.) | 597 |`;

const params = new URLSearchParams(location.search);

async function readContent(path: string): Promise<string> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Cannot read ${path}`);
  return response.text();
}

async function boot() {
  // ?mobile: lay out like Obsidian on a phone.
  if (params.has("mobile")) document.body.classList.add("is-mobile");
  const srs = await Srs.create();
  const data = defaultData();
  const preferred = params.get("lang") ?? localStorage.getItem("ew-harness-language");
  if (isLanguage(preferred)) data.settings.language = preferred;
  let i18n = await loadI18n(data.settings.language);
  let [packs, grammar, courseOverlays] = await Promise.all([
    readLearnerPacks(PACKS, i18n, readContent),
    readLearnerGrammar(GRAMMAR, i18n.language, readContent),
    readCourseOverlays(i18n.language, readContent),
  ]);
  let languageRequest = 0;
  // ?courses=missing shows the Materials download card. Add &download=failure to try Retry.
  let freeCoursesAvailable = params.get("courses") !== "missing";
  let failCourseDownload = params.get("download") === "failure";
  document.documentElement.lang = i18n.language;
  const seeded = params.get("empty") !== "1";
  let md = seeded ? `${TABLE_HEADER}\n${USER_ROWS}\n` : `${tableHeader(i18n)}\n`;
  // A sample of the user's own table, in their format.
  let ownMd = `${TABLE_HEADER}\n${USER_ROWS}\n`;
  for (const w of PACKS.find((p) => p.id === "travel")?.words.slice(0, 14) ?? []) ownMd = appendEntry(ownMd, w) ?? ownMd;
  if (seeded) {
    for (const w of PACKS[0].words.slice(0, 14)) md = appendEntry(md, w) ?? md;
    // History: a few reviewed words and two weeks of activity.
    const now = new Date();
    const date = (offset: number) => {
      const at = new Date(now);
      at.setDate(at.getDate() + offset);
      return at;
    };
    const rows = parseStudyTable(md);
    rows.slice(0, 9).forEach((r, i) => {
      let card: StoredCard | undefined;
      let t = new Date(now.getTime() - (60 - i * 4) * 86400000);
      for (let k = 0; k < (i % 4) + 1; k++) {
        card = srs.review(card, "good", t);
        t = new Date(new Date(card.dueAt).getTime() + 1000);
      }
      if (i % 3 === 0 && card) card = { ...card, dueAt: new Date(now.getTime() - 3600000).toISOString() };
      data.cards[normalizeWord(r.word)] = card!;
    });
    rows.slice(0, 12).forEach((row, i) => {
      data.added[normalizeWord(row.word)] = date(-Math.ceil(i / 4)).toISOString();
    });
    for (let i = 13; i >= 1; i--) {
      if (i === 5 || i === 9) continue;
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const reviewed = Math.round(6 + 14 * Math.abs(Math.sin(i)));
      data.days[dayKey(d)] = { reviewed, correct: Math.round(reviewed * 0.8), newWords: 3, added: 2 };
    }
    GRAMMAR.slice(0, 3).forEach((topic, i) => {
      const progress = recordGrammar(data, srs, topic, { correct: 9 - i, total: 10, shown: [0, 1, 2], practice: true }, date(-i));
      if (progress.card) progress.card.dueAt = i === 0 ? now.toISOString() : date(i + 1).toISOString();
      if (i === 2) progress.review = false;
    });
    data.materials.sample = { u1: { readAt: date(-4).toISOString() } };
    recordExercise(data.materials, "sample", "u1", "1.1", 3, 4, date(-1));
    // Learn New Words answers: more of the frequent packs, fewer of the later ones.
    PACKS.forEach((p, i) => {
      data.seen[p.id] = p.words.slice(0, Math.max(0, 70 - i * 15)).map((w) => normalizeWord(w.word));
    });
    data.known.push(...PACKS.flatMap((p) => p.words.filter((w) => w.level === "B2" || w.level === "C1").slice(0, 3)).map((w) => normalizeWord(w.word)));
    // A month of known-word counts growing over time.
    for (let i = 30; i >= 1; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      data.knownHistory[dayKey(d)] = Math.max(0, Math.round((30 - i) * 2.2 + Math.sin(i) * 2));
    }
  }

  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const host = document.getElementById("page")!;

  const ctx: Ctx = {
    data,
    get i18n() { return i18n; },
    get packs() { return packs; },
    get grammar() { return grammar; },
    commandsNeedReload: false,
    languageContentMissing: false,
    setLanguage: async (language, signal, progress) => {
      const request = ++languageRequest;
      if (i18n.language === language) return "success";
      try {
        const simulated = params.get("download");
        if (language !== "ru" && (simulated === "success" || simulated === "failure")) {
          progress("language");
          await new Promise<void>((resolve) => window.setTimeout(resolve, 1000));
          checkCancelled(signal);
          if (simulated === "failure") return "network";
          progress("verifying");
        }
        const next = await loadI18n(language);
        const [nextPacks, nextGrammar, nextCourseOverlays] = await Promise.all([
          readLearnerPacks(PACKS, next, readContent),
          readLearnerGrammar(GRAMMAR, next.language, readContent),
          readCourseOverlays(next.language, readContent),
        ]);
        if (signal.aborted || request !== languageRequest) return "cancelled";
        localStorage.setItem("ew-harness-language", language);
        data.settings.language = language;
        i18n = next;
        packs = nextPacks;
        grammar = nextGrammar;
        courseOverlays = nextCourseOverlays;
        if (language !== "ru") freeCoursesAvailable = true;
      } catch {
        return signal.aborted ? "cancelled" : "failed";
      }
      document.documentElement.lang = language;
      window.speechSynthesis?.cancel();
      shell.refreshLanguage();
      if (settingsDialog.open) drawSettings();
      return "success";
    },
    renderMarkdown: async (markdown, el) => {
      el.innerHTML = await marked.parse(markdown);
      return () => {};
    },
    markGrammarRead: (id) => {
      (data.grammar[id] ??= { review: true }).readAt ??= new Date().toISOString();
    },
    recordGrammar: (id, result) => {
      const p = recordGrammar(data, srs, GRAMMAR.find((t) => t.id === id)!, result);
      emit();
      return p;
    },
    setGrammarReview: (id, on) => {
      (data.grammar[id] ??= { review: on }).review = on;
      emit();
    },
    get freeCoursesAvailable() { return freeCoursesAvailable; },
    downloadFreeCourses: async (signal, progress) => {
      progress("shared");
      await new Promise<void>((resolve) => window.setTimeout(resolve, 1000));
      if (signal.aborted) return "cancelled";
      if (failCourseDownload) {
        failCourseDownload = false;
        return "network";
      }
      progress("verifying");
      freeCoursesAvailable = true;
      return "success";
    },
    // Courses are served from dist/materials (build.mjs writes index.json with the folder names).
    listCourses: async () => {
      const ids: string[] = await fetch("materials/index.json").then((r) => (r.ok ? r.json() : []), () => []);
      const visible = ids.filter((id) => isBundledCourse(id) ? freeCoursesAvailable : !params.has("bundled"));
      const courses = await Promise.all(visible.map((folder) => fetch(`materials/${folder}/course.json`)
        .then((r) => (r.ok ? r.json() as Promise<CourseInfo> : null), () => null)
        .then((course) => ({ folder, course }))));
      return courses.flatMap(({ folder, course }) => course ? [learnerCourse(course, i18n, courseOverlays, folder)] : [])
        .sort((a, b) => i18n.language === "ru" ? a.title.localeCompare(b.title) : i18n.collator.compare(a.title, b.title));
    },
    readCourseUnit: async (courseId, unitId) => {
      const unit = await fetch(`materials/${courseId}/units/${unitId}.json`).then((r) => (r.ok ? r.json() as Promise<CourseUnit> : null), () => null);
      return unit ? learnerCourseUnit(courseId, unit, i18n, courseOverlays, unitId) : null;
    },
    courseFileUrl: (courseId, path) => `materials/${courseId}/${path}`,
    readStudyRows: async () => learnerRows(parseStudyTable(md), packs, i18n.language),
    readTrainRows: async () => {
      const rows = learnerRows(parseStudyTable(md), packs, i18n.language);
      const have = new Set(rows.map((row) => normalizeWord(row.word)));
      return [...rows, ...parseStudyTable(ownMd).filter((row) => {
        const key = normalizeWord(row.word);
        return !have.has(key) && data.trainOwn.includes(key);
      })];
    },
    addToTraining: async (word: string) => {
      const key = normalizeWord(word);
      if (data.trainOwn.includes(key)) return;
      data.trainOwn.push(key);
      const now = new Date();
      if (!Object.hasOwn(data.added, key)) data.added[key] = now.toISOString();
      today(data, now).added++;
      emit();
    },
    readOwnPacks: async () => [rowsToPack("Home/English/Words 💬.md", parseStudyTable(ownMd), i18n)],
    addToStudy: async (entry: WordEntry) => {
      const next = appendEntry(md, entry, i18n);
      if (next === null) return "exists";
      md = next;
      const key = normalizeWord(entry.word);
      const now = new Date();
      if (!Object.hasOwn(data.added, key)) data.added[key] = now.toISOString();
      today(data, now).added++;
      emit();
      return "added";
    },
    review: async (word: string, grade: Grade) => {
      const key = normalizeWord(word);
      const prev = data.cards[key];
      const card = srs.review(prev, grade);
      data.cards[key] = card;
      const d = today(data);
      d.reviewed++;
      if (grade !== "again") d.correct++;
      if (!prev || prev.reps === 0) d.newWords++;
      emit();
      return card;
    },
    markSeen: async (packId: string, word: string) => {
      (data.seen[packId] ??= []).push(normalizeWord(word));
      const d = today(data);
      d.quizzed = (d.quizzed ?? 0) + 1;
    },
    markKnown: async (word: string) => {
      data.known.push(normalizeWord(word));
    },
    persist: () => {},
    setOwnOrder: (order) => {
      data.settings.ownOrder = order;
    },
    setTrainFocus: (focus) => {
      data.settings.trainFocus = focus;
    },
    setLevels: (levels) => {
      data.settings.levels = levels;
    },
    resetPack: async (packId: string) => {
      delete data.seen[packId];
    },
    speak: (text: string, slow?: boolean) => {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = slow ? 0.6 : 0.9;
      speechSynthesis.speak(u);
    },
    open: (page: Page, intent?: PageIntent) => show(page, intent),
    openSettings: () => {
      drawSettings();
      settingsDialog.showModal();
    },
    notice: (m: string) => console.log("notice", m),
    onChange: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };

  // The word table opens "in a new tab": here, a dialog with the Markdown.
  const dialog = document.createElement("dialog");
  dialog.className = "study-dialog";
  document.body.append(dialog);
  function showStudy() {
    dialog.replaceChildren();
    const close = document.createElement("button");
    close.textContent = i18n.t("close");
    close.onclick = () => dialog.close();
    const pre = document.createElement("pre");
    pre.className = "study-md";
    pre.textContent = md;
    dialog.append(close, pre);
    dialog.showModal();
  }

  const settingsDialog = document.createElement("dialog");
  settingsDialog.className = "study-dialog ew-harness-settings";
  const settingsClose = document.createElement("button");
  settingsClose.onclick = () => settingsDialog.close();
  const settingsTitle = document.createElement("h2");
  const settingsBody = document.createElement("div");
  settingsDialog.append(settingsClose, settingsTitle, settingsBody);
  document.body.append(settingsDialog);
  const settingsCtx: SettingsContext = {
    ...ctx,
    get i18n() { return i18n; },
    save: emit,
    saveNow: async () => emit(),
    countRows: async () => parseStudyTable(ownMd).length,
    pickTable: (pick) => pick("Home/English/Words 💬.md"),
  };
  function drawSettings() {
    settingsClose.textContent = i18n.t("close");
    settingsTitle.textContent = i18n.t("settings");
    settingsDialog.lang = i18n.language;
    renderSettings(settingsBody, settingsCtx);
  }

  const shell: Shell = new Shell(ctx);
  function show(page: Page, intent: PageIntent = {}) {
    if (page === "study") showStudy();
    else shell.navigate(page, true, intent);
  }
  const start = params.get("page");
  shell.page = isShellPage(start) ? start : "home";
  shell.mount(host);
  Object.assign(window, { ewShow: show, ewSettings: ctx.openSettings });
  if (params.has("settings")) ctx.openSettings();
}

void boot();
