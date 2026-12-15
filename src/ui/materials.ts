import type { I18n } from "../i18n/index.ts";
import { isBundledCourse } from "../i18n/course-overlay.ts";
import type { Ctx, PageIntent } from "../controller.ts";
import { withoutAccents } from "../search.ts";
import {
  allUnits,
  answerMatches,
  askedCount,
  GAP,
  recordExercise,
  unitScore,
  type CourseExercise,
  type CourseInfo,
  type CourseItem,
  type CourseUnit,
  type CourseUnitRef,
  type RuleBlock,
} from "../course.ts";
import { button, h, icon, inline, progressBar, View } from "./dom.ts";
import { addHints } from "./hints.ts";
import { contentDownload } from "./language.ts";
import { listenControls } from "./listen.ts";
import { attachWordLookup, wrapLookupWords } from "./word-lookup.ts";

type Screen =
  | { kind: "list" }
  | { kind: "course"; course: CourseInfo }
  | { kind: "unit"; course: CourseInfo; ref: CourseUnitRef; tab: "rules" | "exercises" };

/** State of one item after "Проверить": right, wrong, or accepted by the user as right. */
type Mark = "right" | "wrong" | "own";

/**
 * Extra materials: textbooks as courses. A list of courses, the units of a course with
 * progress, and a unit with its text and exercises.
 */
export class MaterialsView extends View {
  private ctx: Ctx;
  private courses: CourseInfo[] = [];
  private intent: PageIntent;
  private query = "";
  private mdCleanups: (() => void)[] = [];
  private downloadCard?: HTMLElement;
  /** Bumped on every screen change, so a unit that finishes loading late doesn't draw over a newer screen. */
  private seq = 0;

  constructor(ctx: Ctx, intent: PageIntent = {}) {
    super("ew-materials");
    this.ctx = ctx;
    this.intent = intent;
    this.cleanups.push(() => this.clearMarkdown());
  }

  render(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    const seq = this.seq;
    const courses = await this.ctx.listCourses();
    if (seq !== this.seq) return;
    this.courses = courses;
    const { course: cid, unit: uid, exercises } = this.intent;
    this.intent = {};
    // The page always opens on the list of materials; a course opens only when asked for by id.
    const course = cid ? this.courses.find((c) => c.id === cid) : undefined;
    const ref = course && uid ? allUnits(course).find((u) => u.id === uid) : undefined;
    this.go(ref && course ? { kind: "unit", course, ref, tab: exercises ? "exercises" : "rules" } : course ? { kind: "course", course } : { kind: "list" });
  }

  private go(screen: Screen): void {
    this.clearMarkdown();
    if (screen.kind === "list") this.renderList();
    else if (screen.kind === "course") this.renderCourse(screen.course);
    else void this.renderUnit(screen.course, screen.ref, screen.tab);
    // The first screen keeps the page where it is; later ones start from the top.
    if (this.seq > 1) {
      // To the very top, so the tabs and the screen's header with its back button are in view.
      this.root.closest(".view-content")?.scrollTo?.({ top: 0 });
      if (!this.root.closest(".view-content")) window.scrollTo({ top: 0 });
    }
  }

  private clearMarkdown(): void {
    this.seq++;
    this.mdCleanups.forEach((fn) => fn());
    this.mdCleanups = [];
  }

  private progress(courseId: string) {
    return (this.ctx.data.materials[courseId] ??= {});
  }

  // ---------- courses ----------

  private freeCoursesCard(): HTMLElement {
    if (this.downloadCard) return this.downloadCard;
    const { i18n } = this.ctx;
    const trigger = button(i18n.t("materialsDownloadFreeCourses"), () => {
      void download.start((signal, progress) => this.ctx.downloadFreeCourses(signal, progress));
    }, { cls: "ew-btn-primary", icon: "download" });
    const download = contentDownload(i18n, (pending) => { trigger.disabled = pending; }, async (result) => {
      if (result !== "success") return;
      const courses = await this.ctx.listCourses();
      if (this.downloadCard !== card) return;
      this.courses = courses;
      if (this.root.contains(card)) {
        this.focus();
        this.renderList();
      }
    }, { checking: "materialsCheckingFreeCourses", failed: "materialsFreeCoursesFailed" });
    const card = h("section", { cls: "ew-card ew-mat-download" }, [trigger, download.el]);
    this.downloadCard = card;
    this.cleanups.push(() => {
      download.stop();
      this.downloadCard = undefined;
    });
    return card;
  }

  private renderList(): void {
    const header = h("header", { cls: "ew-header" }, [
      h("div", {}, [
        h("h2", { cls: "ew-title", text: this.ctx.i18n.t("materials") }),
        h("p", { cls: "ew-subtitle", text: this.ctx.i18n.t("materialsDescription") }),
      ]),
    ]);
    const download = this.ctx.freeCoursesAvailable ? null : this.freeCoursesCard();
    if (!this.courses.length && !download) {
      this.setContent(
        header,
        h("section", { cls: "ew-card ew-empty" }, [
          h("div", { cls: "ew-done-emoji", text: "📚" }),
          h("p", { text: this.ctx.i18n.t("materialsEmpty") }),
          h("p", { cls: "ew-muted ew-small", text: this.ctx.i18n.t("materialsFolderDescription") }),
        ]),
      );
      return;
    }
    this.setContent(
      header,
      download,
      h("div", { cls: "ew-mat-courses" }, this.courses.map((c) => {
        const units = allUnits(c);
        const ready = units.filter((u) => u.ready).length;
        const done = units.filter((u) => Object.keys(this.progress(c.id)[u.id]?.ex ?? {}).length).length;
        const card = h("button", { cls: "ew-card ew-mat-course", attr: { type: "button" } }, [
          h("span", { cls: "ew-mat-poster" }, [
            c.cover ? h("img", { cls: "ew-mat-cover", attr: { src: this.ctx.courseFileUrl(c.id, c.cover), alt: "" } }) : h("span", { cls: "ew-mat-cover ew-mat-cover-icon" }, [icon("book")]),
            courseLevelChip(this.ctx.i18n, c.level),
          ]),
          h("span", { cls: "ew-mat-course-text" }, [
            h("span", { cls: "ew-mat-course-title", text: c.title }),
            c.subtitle ? h("span", { cls: "ew-muted ew-small", text: c.subtitle }) : null,
            c.description ? h("span", { cls: "ew-small", text: c.description }) : null,
            progressBar(done, units.length),
            h("span", { cls: "ew-muted ew-small", text: this.ctx.i18n.plural("startedUnits", units.length, { done: done, suffix: ready < units.length ? this.ctx.i18n.t("readyUnits", { count: ready }) : "" }) }),
          ]),
          icon("chevron-right", "ew-icon ew-nav-chevron"),
        ]);
        card.addEventListener("click", () => this.go({ kind: "course", course: c }));
        return card;
      })),
    );
  }

  // ---------- one course ----------

  private renderCourse(course: CourseInfo): void {
    const search = h("input", { cls: "ew-input ew-search", attr: { type: "search", placeholder: this.ctx.i18n.t("findUnit"), "aria-label": this.ctx.i18n.t("unitSearch") } });
    search.value = this.query;
    const list = h("div", { cls: "ew-mat-sections" });
    const draw = () => {
      const fold = (text: string) => this.ctx.i18n.language === "ru" ? text.toLowerCase() : withoutAccents(text.toLowerCase());
      const q = fold(this.query.trim());
      const match = (u: CourseUnitRef) => !q || fold(u.number) === q || fold(u.title).includes(q) || fold(u.ru ?? "").includes(q);
      const sections = course.sections
        .map((s) => ({ s, units: s.units.filter(match) }))
        .filter((x) => x.units.length);
      list.replaceChildren(
        ...(sections.length
          ? sections.map(({ s, units }) =>
              h("section", { cls: "ew-mat-section" }, [
                h("h3", { cls: "ew-section-title" }, [h("span", { text: s.title }), s.ru ? h("span", { cls: "ew-muted ew-mat-section-ru", text: ` · ${s.ru}` }) : null]),
                h("div", { cls: "ew-gr-list" }, units.map((u) => this.unitRow(course, u))),
              ]),
            )
          : [h("p", { cls: "ew-muted ew-mat-none", text: this.ctx.i18n.t("nothingFound") })]),
      );
    };
    search.addEventListener("input", () => {
      this.query = search.value;
      draw();
    });
    const units = allUnits(course);
    const started = units.filter((u) => Object.keys(this.progress(course.id)[u.id]?.ex ?? {}).length).length;
    this.setContent(
      h("header", { cls: "ew-header" }, [
        h("div", { cls: "ew-mat-head" }, [
          button("", () => this.go({ kind: "list" }), { cls: "ew-btn-icon", icon: "arrow-left", title: this.ctx.i18n.t("allMaterials") }),
          h("div", {}, [
            h("h2", { cls: "ew-title", text: course.title }),
            h("p", { cls: "ew-subtitle ew-mat-course-sub" }, [courseLevelChip(this.ctx.i18n, course.level), this.ctx.i18n.t("courseStarted", { subtitle: course.subtitle ? `${course.subtitle} · ` : "", started: started, total: units.length })]),
          ]),
        ]),
      ]),
      this.continueCard(course),
      search,
      list,
    );
    draw();
  }

  /** The unit to go on with: the last one opened that is not finished, or the first new one. */
  private continueCard(course: CourseInfo): HTMLElement | null {
    const p = this.progress(course.id);
    const ready = allUnits(course).filter((u) => u.ready);
    const next = ready.find((u) => p[u.id]?.readAt && !this.finished(course, u)) ?? ready.find((u) => !p[u.id]?.readAt);
    if (!next) return null;
    const b = h("button", { cls: "ew-card ew-gr-next", attr: { type: "button" } }, [
      h("span", { cls: "ew-nav-icon" }, [icon("play")]),
      h("span", { cls: "ew-nav-text" }, [
        h("span", { cls: "ew-nav-desc", text: p[next.id]?.readAt ? this.ctx.i18n.t("continue") : this.ctx.i18n.t("nextUnit") }),
        h("span", { cls: "ew-nav-title", text: `${next.number}. ${next.title}` }),
      ]),
      icon("chevron-right", "ew-icon ew-nav-chevron"),
    ]);
    b.addEventListener("click", () => this.go({ kind: "unit", course, ref: next, tab: "rules" }));
    return b;
  }

  /** Finished when every exercise of the unit has a result. */
  private finished(course: CourseInfo, u: CourseUnitRef): boolean {
    const p = this.progress(course.id)[u.id];
    return !!p?.exCount && Object.keys(p.ex ?? {}).length >= p.exCount;
  }

  private unitRow(course: CourseInfo, u: CourseUnitRef): HTMLElement {
    const p = this.progress(course.id)[u.id];
    const results = Object.values(p?.ex ?? {});
    const correct = results.reduce((n, r) => n + r.correct, 0);
    const total = results.reduce((n, r) => n + r.total, 0);
    const st = !u.ready ? "soon" : this.finished(course, u) ? "done" : results.length ? "practiced" : p?.readAt ? "read" : "new";
    const side = !u.ready ? this.ctx.i18n.t("soon") : results.length ? this.ctx.i18n.t("unitProgress", { percent: Math.round((100 * correct) / Math.max(1, total)), done: results.length, total: p?.exCount ? `/${p.exCount}` : "" }) : p?.readAt ? this.ctx.i18n.t("readLower") : "";
    const b = h("button", { cls: `ew-gr-row ew-mat-unit is-${st}`, attr: { type: "button" } }, [
      h("span", { cls: "ew-mat-num", text: u.number }),
      h("span", { cls: "ew-gr-text" }, [
        h("span", { cls: "ew-gr-title", text: u.title, attr: { lang: "en" } }),
        u.ru ? h("span", { cls: "ew-gr-summary", text: u.ru }) : null,
      ]),
      h("span", { cls: "ew-gr-side ew-small", text: side }),
    ]);
    if (!u.ready) b.disabled = true;
    b.addEventListener("click", () => this.go({ kind: "unit", course, ref: u, tab: "rules" }));
    return b;
  }

  // ---------- one unit ----------

  private async renderUnit(course: CourseInfo, ref: CourseUnitRef, tab: "rules" | "exercises"): Promise<void> {
    const seq = this.seq;
    const unit = await this.ctx.readCourseUnit(course.id, ref.id);
    if (seq !== this.seq) return;
    if (!unit) {
      this.setContent(this.unitHeader(course, ref), h("section", { cls: "ew-card ew-empty" }, [h("p", { text: this.ctx.i18n.t("unitMissing") })]));
      return;
    }
    const p = (this.progress(course.id)[unit.id] ??= {});
    const scored = unitScore(unit, p).total;
    if (!p.readAt || p.exCount !== scored) {
      p.readAt ??= new Date().toISOString();
      p.exCount = scored;
      this.ctx.persist();
    }
    const hasEx = unit.exercises.length > 0;
    if (!hasEx) tab = "rules";
    const tabs = !hasEx ? null : h("div", { cls: "ew-seg-ctl ew-mat-tabs", attr: { role: "tablist" } }, [
      this.tabButton(unit.kind === "story" ? this.ctx.i18n.t("text") : this.ctx.i18n.t("rules"), "book-open", tab === "rules", () => this.go({ kind: "unit", course, ref, tab: "rules" })),
      this.tabButton(this.ctx.i18n.t("exercisesTab", { count: unit.exercises.length }), "pencil", tab === "exercises", () => this.go({ kind: "unit", course, ref, tab: "exercises" })),
    ]);
    const body = h("div", { cls: "ew-mat-body" });
    const summary = unit.ru ? h("p", { cls: "ew-mat-unit-ru", text: unit.ru }) : null;
    if (summary && this.localizedCourse(course)) addHints(summary, this.ctx.i18n.language);
    this.setContent(this.unitHeader(course, ref, unit), summary, tabs, body, this.unitFoot(course, ref, unit, tab));
    if (tab === "rules") {
      this.mdCleanups.push(attachWordLookup(body, this.ctx, unit.glossary));
      await this.drawRules(course, unit, body, seq);
    } else this.drawExercises(course, unit, body);
  }

  private unitHeader(course: CourseInfo, ref: CourseUnitRef, unit?: CourseUnit): HTMLElement {
    const score = unit ? unitScore(unit, this.progress(course.id)[unit.id]) : null;
    return h("header", { cls: "ew-header" }, [
      h("div", { cls: "ew-mat-head" }, [
        button("", () => this.go({ kind: "course", course }), { cls: "ew-btn-icon", icon: "arrow-left", title: course.title }),
        h("div", {}, [
          h("p", { cls: "ew-subtitle", text: this.ctx.i18n.t("courseUnitSubtitle", { course: course.title, number: ref.number }) }),
          h("h2", { cls: "ew-title", text: unit?.title ?? ref.title, attr: { lang: "en" } }),
        ]),
      ]),
      score && score.done ? h("span", { cls: "ew-chip", text: this.ctx.i18n.t("unitScore", { done: score.done, total: score.total, percent: Math.round((100 * score.correct) / Math.max(1, score.asked)) }) }) : null,
    ]);
  }

  private tabButton(label: string, iconName: string, on: boolean, onClick: () => void): HTMLButtonElement {
    const b = h("button", { cls: `ew-seg-btn ${on ? "is-on" : ""}`, attr: { type: "button", role: "tab", "aria-selected": String(on) } }, [icon(iconName), h("span", { text: label })]);
    b.addEventListener("click", () => !on && onClick());
    return b;
  }

  /** "К упражнениям" after the rules; previous / next unit. */
  private unitFoot(course: CourseInfo, ref: CourseUnitRef, unit: CourseUnit, tab: "rules" | "exercises"): HTMLElement {
    const ready = allUnits(course).filter((u) => u.ready);
    const i = ready.findIndex((u) => u.id === ref.id);
    const prev = i > 0 ? ready[i - 1] : null;
    const next = i >= 0 && i < ready.length - 1 ? ready[i + 1] : null;
    return h("div", { cls: "ew-mat-foot" }, [
      tab === "rules" && unit.exercises.length ? button(unit.kind === "story" ? this.ctx.i18n.t("goToTasks") : this.ctx.i18n.t("goToExercises", { count: unit.exercises.length }), () => this.go({ kind: "unit", course, ref, tab: "exercises" }), { cls: "ew-btn-primary", icon: "pencil" }) : null,
      h("div", { cls: "ew-mat-pager" }, [
        prev ? button(`${prev.number}. ${prev.title}`, () => this.go({ kind: "unit", course, ref: prev, tab: "rules" }), { cls: "ew-btn-ghost", icon: "arrow-left" }) : h("span"),
        next ? button(`${next.number}. ${next.title}`, () => this.go({ kind: "unit", course, ref: next, tab: "rules" }), { cls: "ew-btn-ghost", iconAfter: "arrow-right" }) : h("span"),
      ]),
    ]);
  }

  private async drawRules(course: CourseInfo, unit: CourseUnit, host: HTMLElement, seq: number): Promise<void> {
    if (!unit.rules.length && this.ctx.i18n.language !== "ru") host.append(h("p", { cls: "ew-muted", text: this.ctx.i18n.t("courseTextUnavailable") }));
    const localized = this.localizedCourse(course);
    for (const block of unit.rules) {
      const story = unit.kind === "story";
      const el = await this.ruleBlock(course, block, seq, localized && !story);
      if (seq !== this.seq) return;
      if (story) this.addListen(el, localized);
      if (localized) addHints(el, this.ctx.i18n.language);
      el.querySelectorAll<HTMLElement>(".ew-mat-md").forEach(wrapLookupWords);
      host.append(el);
    }
  }

  private localizedCourse(course: CourseInfo): boolean {
    return this.ctx.i18n.language !== "ru" && isBundledCourse(course.id);
  }

  /** «Слушать» on a story block: the built-in voice reads its English text; a second tap stops it. */
  private addListen(block: HTMLElement, localized: boolean): void {
    const text = [...block.querySelectorAll<HTMLElement>(".ew-mat-md")]
      .flatMap((md) => {
        // The free stories put credits in an italic paragraph and the original audio in a link.
        const passage = localized ? md.cloneNode(true) as HTMLElement : md;
        if (localized) {
          for (const el of passage.querySelectorAll("p > em:only-child, p > a:only-child")) {
            if (el.parentElement?.textContent === el.textContent && (el.matches("a") || el.querySelector("a"))) el.parentElement?.remove();
          }
        }
        return passage.innerText.split(/\n+/).filter((line) => line.trim() && !/[а-яё]/i.test(line));
      })
      .join("\n");
    if (!text) return;
    const b = button(this.ctx.i18n.t("listen"), () => {
      const synth = window.speechSynthesis;
      if (synth?.speaking) this.ctx.speak("");
      else this.ctx.speak(text);
    }, { cls: "ew-btn-ghost ew-mat-read", icon: "volume-2", title: this.ctx.i18n.t("listenToPassage") });
    block.prepend(b);
  }

  private async ruleBlock(course: CourseInfo, block: RuleBlock, seq: number, localizedMarkdown: boolean): Promise<HTMLElement> {
    const el = h("section", { cls: "ew-card ew-mat-rule" }, [
      block.label || block.title
        ? h("h3", { cls: "ew-mat-rule-head" }, [block.label ? h("span", { cls: "ew-mat-label", text: block.label }) : null, block.title ? h("span", { text: block.title }) : null])
        : null,
      block.ru ? h("p", { cls: "ew-mat-ru", text: block.ru }) : null,
    ]);
    for (const part of block.parts) {
      if ("img" in part) {
        el.append(this.picture(course, part.img, part.alt, part.width));
      } else {
        const md = h("div", { cls: "ew-mat-md ew-article markdown-rendered", attr: { lang: localizedMarkdown ? this.ctx.i18n.language : "en" } });
        el.append(md);
        const cleanup = await this.ctx.renderMarkdown(part.md, md);
        if (seq !== this.seq) {
          cleanup();
          break;
        }
        this.mdCleanups.push(cleanup);
        breakAfterSlash(md);
      }
    }
    return el;
  }

  private picture(course: CourseInfo, path: string, alt = "", width?: number): HTMLElement {
    return h("figure", { cls: "ew-mat-figure" }, [
      h("img", { attr: { src: this.ctx.courseFileUrl(course.id, path), alt, loading: "lazy" }, style: width ? { "max-width": `min(${width}px, 100%)` } : {} }),
    ]);
  }

  // ---------- exercises ----------

  private drawExercises(course: CourseInfo, unit: CourseUnit, host: HTMLElement): void {
    const exercises = unit.exercises.filter((ex) => !ex.unavailable);
    if (exercises.length < unit.exercises.length) {
      host.append(h("p", { cls: "ew-muted", text: this.ctx.i18n.t("courseExercisesUnavailable") }));
    }
    host.append(...exercises.map((ex) => new ExerciseBlock(this.ctx, course, unit, ex, (path) => this.picture(course, path)).el));
  }
}

/** One textbook exercise: all its items on one card, checked together. */
class ExerciseBlock {
  readonly el: HTMLElement;
  private ctx: Ctx;
  private course: CourseInfo;
  private unit: CourseUnit;
  private ex: CourseExercise;
  private picture: (path: string) => HTMLElement;
  /** Typed or chosen answers per item: gaps → strings, choice → index, write/open → string, match → indexes. */
  private answers: unknown[] = [];
  private marks: Mark[][] | null = null;
  private list = h("ol", { cls: "ew-mat-items" });
  private foot = h("div", { cls: "ew-mat-ex-foot" });

  constructor(ctx: Ctx, course: CourseInfo, unit: CourseUnit, ex: CourseExercise, picture: (path: string) => HTMLElement) {
    this.ctx = ctx;
    this.course = course;
    this.unit = unit;
    this.ex = ex;
    this.picture = picture;
    this.reset();
    const best = this.ctx.data.materials[course.id]?.[unit.id]?.ex?.[ex.id];
    this.el = h("section", { cls: "ew-card ew-mat-ex" }, [
      h("div", { cls: "ew-mat-ex-head" }, [
        h("span", { cls: "ew-mat-label", text: ex.id }),
        h("div", { cls: "ew-mat-ex-title" }, [
          h("div", { cls: "ew-mat-instruction", text: ex.instruction, attr: { lang: "en" } }),
          ex.ru ? h("div", { cls: "ew-muted ew-small", text: ex.ru }) : null,
        ]),
        best ? h("span", { cls: "ew-chip ew-mat-best", attr: { title: this.ctx.i18n.t("bestResult") }, text: `${best.correct}/${best.total}` }) : null,
      ]),
      ex.box?.length ? h("div", { cls: "ew-mat-box", attr: { lang: "en" } }, ex.box.map((w) => h("span", { cls: "ew-chip", text: w }))) : null,
      ex.image ? this.picture(ex.image) : null,
      ex.text ? withLang(inline(ex.text, "ew-mat-text", "div")) : null,
      this.list,
      askedCount(ex) > 0 ? this.foot : null,
    ]);
    this.draw();
  }

  private reset(): void {
    this.answers = this.ex.items.map((it) => (it.type === "gap" ? it.answers.map(() => "") : it.type === "match" ? it.left.map(() => -1) : it.type === "choice" ? -1 : ""));
    this.marks = null;
  }

  private draw(): void {
    this.list.replaceChildren(...this.ex.items.map((it, i) => this.itemEl(it, i)));
    this.drawFoot();
  }

  private drawFoot(): void {
    if (!this.foot.parentElement) return;
    if (!this.marks) {
      this.foot.replaceChildren(button(this.ctx.i18n.t("check"), () => this.check(), { cls: "ew-btn-primary", icon: "check" }));
      return;
    }
    const { correct, total } = this.score();
    this.foot.replaceChildren(
      h("span", { cls: `ew-mat-score ${correct === total ? "is-correct" : ""}`, text: this.ctx.i18n.t("outOf", { done: correct, total: total }) }),
      button(this.ctx.i18n.t("again"), () => {
        this.reset();
        this.draw();
      }, { cls: "ew-btn-ghost", icon: "rotate-ccw" }),
    );
  }

  private itemEl(it: CourseItem, i: number): HTMLElement {
    const marks = this.marks?.[i];
    const example = "example" in it && it.type !== "match" && !!it.example;
    const li = h("li", { cls: `ew-mat-item ${example ? "is-example" : ""}` });
    if ("image" in it && it.image) li.append(this.picture(it.image));
    if (it.type === "gap") li.append(this.gapEl(it, i, marks));
    else if (it.type === "choice") li.append(this.choiceEl(it, i, marks));
    else if (it.type === "write") li.append(this.writeEl(it, i, marks));
    else if (it.type === "open") li.append(this.openEl(it, i));
    else li.append(this.matchEl(it, i, marks));
    return li;
  }

  private gapEl(it: Extract<CourseItem, { type: "gap" }>, i: number, marks?: Mark[]): HTMLElement {
    const parts = it.text.split(GAP);
    const typed = this.answers[i] as string[];
    const row = h("div", { cls: "ew-mat-sentence", attr: { lang: "en" } });
    parts.forEach((p, k) => {
      row.append(p);
      if (k === parts.length - 1) return;
      const key = it.answers[k];
      if (it.example) {
        row.append(h("span", { cls: "ew-mat-filled", text: key[0] }));
        return;
      }
      const width = Math.max(6, ...key.map((a) => a.length)) + 2;
      const input = h("input", { cls: `ew-mat-gap ${marks ? `is-${marks[k]}` : ""}`, attr: { type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", "aria-label": this.ctx.i18n.t("gapNumber", { number: k + 1 }) }, style: { width: `${Math.min(width, 40)}ch` } });
      input.value = typed[k];
      input.readOnly = !!marks;
      input.addEventListener("input", () => (typed[k] = input.value));
      input.addEventListener("keydown", (e) => this.enterToNext(e, input));
      row.append(input);
      if (marks && marks[k] === "wrong") row.append(this.keyNote(key, () => this.accept(i, k)));
    });
    if (it.hint) row.append(h("span", { cls: "ew-muted ew-mat-hint", text: ` (${it.hint})` }));
    return row;
  }

  private choiceEl(it: Extract<CourseItem, { type: "choice" }>, i: number, marks?: Mark[]): HTMLElement {
    const picked = this.answers[i] as number;
    const chosen = it.example ? it.answer : picked;
    const options = h("div", { cls: "ew-mat-options" }, it.options.map((o, k) => {
      const state = marks || it.example ? (k === it.answer ? (chosen === k ? "is-correct" : "is-key") : chosen === k ? "is-wrong" : "") : chosen === k ? "is-picked" : "";
      const b = h("button", { cls: `ew-mat-option ${state}`, attr: { type: "button", lang: "en", "aria-pressed": String(chosen === k) }, text: o });
      b.disabled = !!marks || !!it.example;
      b.addEventListener("click", () => {
        this.answers[i] = k;
        this.draw();
      });
      return b;
    }));
    return h("div", { cls: "ew-mat-choice" }, [withLang(inline(it.text, "ew-mat-sentence", "div")), options]);
  }

  private writeEl(it: Extract<CourseItem, { type: "write" }>, i: number, marks?: Mark[]): HTMLElement {
    const box = h("div", { cls: "ew-mat-write" }, [withLang(inline(it.prompt, "ew-mat-sentence", "div"))]);
    if (it.listen) box.append(listenControls(this.ctx, it.listen));
    if (it.example) {
      box.append(h("div", { cls: "ew-mat-filled ew-mat-filled-line", text: it.answers[0], attr: { lang: "en" } }));
      return box;
    }
    const input = h("input", { cls: `ew-input ew-mat-line ${marks ? `is-${marks[0]}` : ""}`, attr: { type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", lang: "en", "aria-label": this.ctx.i18n.t("yourAnswer") } });
    input.value = this.answers[i] as string;
    input.readOnly = !!marks;
    input.addEventListener("input", () => (this.answers[i] = input.value));
    input.addEventListener("keydown", (e) => this.enterToNext(e, input));
    box.append(input);
    if (marks && marks[0] === "wrong") box.append(this.keyNote(it.answers, () => this.accept(i, 0)));
    return box;
  }

  private openEl(it: Extract<CourseItem, { type: "open" }>, i: number): HTMLElement {
    const input = h("textarea", { cls: "ew-input ew-mat-line ew-mat-open-answer", attr: { rows: "3", lang: "en", "aria-label": this.ctx.i18n.t("yourAnswer") } });
    input.value = this.answers[i] as string;
    input.addEventListener("input", () => (this.answers[i] = input.value));
    return h("div", { cls: "ew-mat-write" }, [
      withLang(inline(it.prompt, "ew-mat-sentence", "div")),
      input,
      it.sample ? h("details", { cls: "ew-mat-sample" }, [
        h("summary", { text: this.ctx.i18n.t("sampleAnswer") }),
        withLang(inline(it.sample, "ew-mat-sentence", "div")),
      ]) : null,
    ]);
  }

  private matchEl(it: Extract<CourseItem, { type: "match" }>, i: number, marks?: Mark[]): HTMLElement {
    const picked = this.answers[i] as number[];
    const letters = it.right.map((_, k) => String.fromCharCode(97 + k));
    const left = h("ol", { cls: "ew-mat-match-left" }, it.left.map((l, k) => {
      const shown = it.example?.includes(k);
      const sel = h("select", { cls: `ew-mat-select ${marks ? `is-${marks[k]}` : ""}`, attr: { "aria-label": this.ctx.i18n.t("pairNumber", { number: k + 1 }) } }, [
        h("option", { text: "—", attr: { value: "-1" } }),
        ...letters.map((ltr, m) => h("option", { text: ltr, attr: { value: String(m) } })),
      ]);
      sel.value = String(shown ? it.answer[k] : picked[k]);
      sel.disabled = !!marks || !!shown;
      sel.addEventListener("change", () => (picked[k] = Number(sel.value)));
      return h("li", { cls: `ew-mat-match-row ${shown ? "is-example" : ""}` }, [
        h("span", { cls: "ew-mat-letter", text: `${k + 1}` }),
        h("span", { cls: "ew-mat-match-text", text: l, attr: { lang: "en" } }),
        sel,
        marks && marks[k] === "wrong" ? h("span", { cls: "ew-mat-key", text: `→ ${letters[it.answer[k]]}` }) : null,
      ]);
    }));
    const right = h("ul", { cls: "ew-mat-match-right" }, it.right.map((r, k) => h("li", {}, [h("span", { cls: "ew-mat-letter", text: letters[k] }), h("span", { text: r, attr: { lang: "en" } })])));
    return h("div", { cls: "ew-mat-match" }, [left, right]);
  }

  /** "Ответ по ключу: …" and a button to count one's own answer as right. */
  private keyNote(variants: string[], accept: () => void): HTMLElement {
    return h("span", { cls: "ew-mat-key" }, [
      h("span", { text: this.ctx.i18n.t("answerKey", { answers: variants.join(" / ") }), attr: { lang: "en" } }),
      button(this.ctx.i18n.t("acceptMyAnswer"), accept, { cls: "ew-btn-ghost ew-btn-sm" }),
    ]);
  }

  private enterToNext(e: KeyboardEvent, input: HTMLInputElement): void {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const fields = [...this.el.querySelectorAll<HTMLInputElement>("input:not([readonly])")];
    const next = fields[fields.indexOf(input) + 1];
    if (next) next.focus();
    else this.check();
  }

  private check(): void {
    if (this.marks) return;
    this.marks = this.ex.items.map((it, i) => {
      const a = this.answers[i];
      if (it.type === "gap") return it.example ? [] : it.answers.map((variants, k) => (answerMatches((a as string[])[k], variants) ? "right" : "wrong"));
      if (it.type === "choice") return it.example ? [] : [(a as number) === it.answer ? "right" : "wrong"];
      if (it.type === "write") return it.example ? [] : [answerMatches(a as string, it.answers) ? "right" : "wrong"];
      if (it.type === "open") return [];
      return it.left.map((_, k) => (it.example?.includes(k) ? "right" : (a as number[])[k] === it.answer[k] ? "right" : "wrong"));
    });
    this.save();
    this.draw();
  }

  private accept(i: number, k: number): void {
    if (!this.marks) return;
    this.marks[i][k] = "own";
    this.save();
    this.draw();
  }

  private score(): { correct: number; total: number } {
    const total = askedCount(this.ex);
    let correct = 0;
    this.ex.items.forEach((it, i) => {
      const m = this.marks?.[i] ?? [];
      m.forEach((x, k) => {
        if (it.type === "match" && it.example?.includes(k)) return;
        if (x !== "wrong") correct++;
      });
    });
    return { correct, total };
  }

  private save(): void {
    const { correct, total } = this.score();
    recordExercise(this.ctx.data.materials, this.course.id, this.unit.id, this.ex.id, correct, total);
    this.ctx.persist();
  }
}

/**
 * Book tables pair forms with a slash ("secretary/secretaries"). Lets such a cell wrap after
 * the slash on a narrow screen, so the table fits instead of scrolling sideways.
 */
function breakAfterSlash(root: HTMLElement): void {
  for (const cell of Array.from(root.querySelectorAll("td, th"))) {
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode as Text;
      if (t.data.includes("/")) t.data = t.data.replace(/\/(?!\u200b)/g, "/\u200b");
    }
  }
}

/** Marks a book sentence as English text, as the plain h() elements here are. */
function withLang(el: HTMLElement): HTMLElement {
  el.setAttribute("lang", "en");
  return el;
}

/** The book's CEFR level ("B1" or "B1–B2"), coloured like word levels by its first level. */
function courseLevelChip(i18n: I18n, level?: string): HTMLElement | null {
  if (!level) return null;
  return h("span", { cls: `ew-chip ew-lv ew-lv-${level.slice(0, 2).toLowerCase()} ew-mat-level`, text: level, attr: { title: i18n.t("courseLevel") } });
}
