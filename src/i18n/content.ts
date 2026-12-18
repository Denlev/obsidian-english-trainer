import { groupExamples } from "../word-examples.ts";
import type { CourseExercise, CourseInfo, CourseUnit, RulePart } from "../course.ts";
import type { Exercise, GrammarTopic } from "../grammar.ts";
import { sensesFrom } from "../own.ts";
import { formatSenses, lines, normalizeWord, stripMd } from "../table.ts";
import type { Pack, StudyRow, WordEntry } from "../types.ts";
import type { I18n } from "./index.ts";
import type { Language } from "./language.ts";
import { applyCourseFields, courseOverlayKey, isBundledCourse, isCourseOverlay, needsLearnerLanguage } from "./course-overlay.ts";
import { withPictureExercises } from "../grammar-pictures.ts";
import { isGrammarOverlay } from "./grammar-overlay.ts";
import { isWordOverlay } from "./word-overlay.ts";

const CYRILLIC = /\p{Script=Cyrillic}/u;
const english = (value: string) => !CYRILLIC.test(value);

const TOPIC_NAMES: Record<string, string> = {
  animals: "Animals and pets",
  art: "Art and creativity",
  business: "Business and finance",
  city: "Cities and transport",
  clothes: "Clothes and appearance",
  crime: "Crime and law",
  documents: "Documents and public services",
  education: "Education and exams",
  emergency: "Emergencies and safety",
  family: "Family and relationships",
  feelings: "Feelings and personality",
  food: "Food and cooking",
  health: "Health and the body",
  home: "Home and everyday life",
  leisure: "Film, music and hobbies",
  nature: "Nature and weather",
  science: "Science and space",
  shopping: "Shopping and money",
  society: "News and society",
  sport: "Sport and fitness",
  talk: "Conversation",
  tech: "Devices and the internet",
  time: "Time and plans",
  work: "Work and the office",
};

function packTitle(pack: Pack): string {
  if (english(pack.title)) return pack.title;
  const [, kind, name] = /^(core|more|phrasal|topic)-(.+)$/.exec(pack.id) ?? [];
  const n = Number(name);
  if (kind === "core") return `Top ${(n - 1) * 500 + 1}–${n * 500}`;
  if (kind === "phrasal") return `Phrasal verbs ${(n - 1) * 50 + 1}–${n * 50}`;
  if (kind === "more") return pack.title.replace(/^\p{Script=Cyrillic}+(?: \p{Script=Cyrillic}+)+/u, "More words");
  if (kind === "topic") return TOPIC_NAMES[name] ?? name;
  if (pack.id === "travel") return "Travel";
  if (pack.id === "programming") return "Programming";
  return "B1–B2 selection";
}

function englishSenses(entry: WordEntry): string[] {
  return entry.senses.map((sense) => stripMd(sense.en)).filter((text) => text && english(text));
}

export function learnerPacks(packs: Pack[], i18n: I18n, overlays?: unknown): Pack[] {
  const { language } = i18n;
  if (language === "ru") return packs;
  return packs.map((pack) => {
    const overlay = overlays && typeof overlays === "object" && Object.hasOwn(overlays, pack.id)
      ? (overlays as Record<string, unknown>)[pack.id] : null;
    if (isWordOverlay(overlay, pack, language)) {
      return {
        ...pack,
        title: overlay.title,
        description: overlay.description,
        words: pack.words.map((entry, i) => {
          const [translations, senses, examples] = overlay.words[i];
          return {
            ...entry,
            glossLanguage: language,
            translations,
            senses: entry.senses.map(({ en }, j) => ({ en, ru: senses[j] })),
            examples: entry.examples.map((example, j) => ({ ...example, ru: examples[j] ?? "" })),
          };
        }),
      };
    }
    return {
      ...pack,
      title: packTitle(pack),
      description: english(pack.description) ? pack.description : "",
      words: pack.words.map((entry) => ({
        ...entry,
        glossLanguage: "en",
        translations: englishSenses(entry),
        senses: entry.senses.map(({ en }) => ({ en, ru: "" })),
        examples: entry.examples.map((example) => ({ ...example, ru: "" })),
      })),
    };
  });
}

export async function readLearnerPacks(packs: Pack[], i18n: I18n, read: (path: string) => Promise<string>): Promise<Pack[]> {
  let overlays: unknown;
  if (i18n.language !== "ru") {
    try {
      overlays = JSON.parse(await read(`content/${i18n.language}/words.json`));
    } catch {
      // A missing or unreadable asset uses the same definitions as an omitted pack.
    }
  }
  return learnerPacks(packs, i18n, overlays);
}

function unambiguous(entries: WordEntry[]): WordEntry | undefined {
  const first = entries[0];
  return first && entries.every((entry) => entry.pos === first.pos && entry.translations.length === first.translations.length
    && entry.translations.every((value, i) => value === first.translations[i])) ? first : undefined;
}

/** Some sense of the row has no example: rows saved before the dictionaries had one example per sense. */
function lacksSenseExample(row: StudyRow): boolean {
  const senses = sensesFrom(row.explanation, row.glossLanguage);
  return senses.length > 1 && row.examples.length > 0
    && groupExamples(senses.length, row.examples).bySense.some((examples) => !examples.length);
}

/**
 * Localizes the plugin's word table in memory. Matching rows keep the text stored in the note,
 * except that unedited dictionary examples are completed with the entry's newer ones.
 */
export function learnerRows(rows: StudyRow[], packs: Pack[], language: Language): StudyRow[] {
  const needsGloss = (row: StudyRow) => (row.glossLanguage ?? "ru") !== language
    && (language !== "ru" || row.glossLanguage !== "en");
  const requested = new Set(rows.filter((row) => needsGloss(row) || lacksSenseExample(row)).map((row) => normalizeWord(row.word)));
  if (!requested.size) return rows;
  const entries = new Map<string, WordEntry[]>();
  for (const pack of packs) {
    for (const entry of pack.words) {
      const key = normalizeWord(entry.word);
      if (!requested.has(key)) continue;
      const matches = entries.get(key);
      if (matches) matches.push(entry);
      else entries.set(key, [entry]);
    }
  }
  return rows.map((row) => {
    const translate = needsGloss(row);
    if (!translate && !lacksSenseExample(row)) return row;
    const candidates = entries.get(normalizeWord(row.word)) ?? [];
    const ownDefinitions = sensesFrom(row.explanation, row.glossLanguage).map(({ en }) => stripMd(en)).filter((text) => text && english(text));
    const sameSenses = ownDefinitions.length ? candidates.filter(({ senses }) => senses.length === ownDefinitions.length
      && senses.every(({ en }, i) => stripMd(en) === ownDefinitions[i])) : [];
    if (!translate) {
      const entry = sameSenses.find((entry) => (entry.glossLanguage ?? "ru") === language
        && row.examples.every(({ en }) => entry.examples.some((example) => stripMd(example.en) === stripMd(en))));
      return entry ? { ...row, examples: entry.examples } : row;
    }
    const matches = sameSenses.length ? sameSenses : candidates;
    const localized = unambiguous(matches.filter((entry) => (entry.glossLanguage ?? "ru") === language));
    if (localized) return {
      ...row,
      glossLanguage: localized.glossLanguage,
      translations: localized.translations,
      explanation: lines(formatSenses(localized.senses, language)),
      examples: localized.examples,
    };
    if (language === "ru" || row.glossLanguage === "en") return row;
    const entry = unambiguous(matches.filter((entry) => entry.glossLanguage === "en"));
    const definitions = ownDefinitions.length ? ownDefinitions : entry?.translations ?? [];
    const examples = row.examples.length ? row.examples.map((example) => ({ ...example, ru: "" })) : entry?.examples ?? [];
    return { ...row, glossLanguage: "en", translations: definitions, explanation: definitions, examples };
  });
}

function englishExercise(exercise: Exercise): Exercise {
  const base = { ...exercise, explain: "", ru: undefined };
  if (base.type === "input" && base.hint && !english(base.hint)) {
    // Some hints prescribe a tense, register or meaning. Dropping them would change the question.
    return { ...base, hint: undefined, unavailable: true };
  }
  return base;
}

export function learnerGrammar(topics: GrammarTopic[], language: Language, overlays?: unknown): GrammarTopic[] {
  if (language === "ru") return topics.some((topic) => topic.pictures) ? topics.map(withPictureExercises) : topics;
  return topics.map((topic) => withPictureExercises(learnerTopic(topic, language, overlays)));
}

function learnerTopic(topic: GrammarTopic, language: Language, overlays: unknown): GrammarTopic {
  const overlay = overlays && typeof overlays === "object" && Object.hasOwn(overlays, topic.id)
    ? (overlays as Record<string, unknown>)[topic.id] : null;
  if (isGrammarOverlay(overlay, topic, language)) {
    const { title, summary, article, keyPoints } = overlay;
    return {
      ...topic,
      title,
      summary,
      article,
      keyPoints,
      ...(topic.pictures ? { pictures: topic.pictures.map((p) => ({ ...p, ...overlay.pictures?.[p.word] })) } : {}),
      exercises: topic.exercises.map((exercise, i) => {
        const { explain, translation, hint } = overlay.exercises[i];
        const localized = { ...exercise, explain, ru: translation };
        return localized.type === "input" && hint !== undefined ? { ...localized, hint } : localized;
      }),
    };
  }
  return {
    ...topic,
    title: topic.titleEn,
    summary: "",
    article: "",
    keyPoints: [],
    ...(topic.pictures ? { pictures: topic.pictures.map((p) => ({ ...p, text: "", explain: "" })) } : {}),
    exercises: topic.exercises.map(englishExercise),
  };
}

export async function readLearnerGrammar(topics: GrammarTopic[], language: Language, read: (path: string) => Promise<string>): Promise<GrammarTopic[]> {
  let overlays: unknown;
  if (language !== "ru") {
    try {
      overlays = JSON.parse(await read(`content/${language}/grammar.json`));
    } catch {
      // A missing or unreadable asset uses English practice for every topic.
    }
  }
  return learnerGrammar(topics, language, overlays);
}

export type CourseOverlays = Record<string, unknown>;

export async function readCourseOverlays(language: Language, read: (path: string) => Promise<string>): Promise<CourseOverlays> {
  if (language !== "ru") {
    try {
      const overlays: unknown = JSON.parse(await read(`content/${language}/courses.json`));
      if (overlays !== null && typeof overlays === "object" && !Array.isArray(overlays)) return overlays as CourseOverlays;
    } catch {
      // A missing or unreadable asset uses the existing fallback for every course.
    }
  }
  return {};
}

export function learnerCourse(course: CourseInfo, i18n: I18n, overlays?: CourseOverlays, folder = course.id): CourseInfo {
  if (i18n.language === "ru" || course.id !== folder || !isBundledCourse(folder)) return course;
  const overlay = overlays?.[course.id];
  if (isCourseOverlay(overlay, course, course.id, i18n.language)) return applyCourseFields(course, overlay.fields);
  return {
    ...course,
    title: course.id === "phrases" ? "Phrases for every day" : course.id === "voa-news" ? "VOA Learning English" : course.title,
    // The English subtitle of this course became its title above.
    subtitle: course.id === "phrases" ? undefined : course.subtitle,
    description: course.description && english(course.description) ? course.description : undefined,
    sections: course.sections.map((section, index) => ({
      ...section,
      title: english(section.title) ? section.title : i18n.t("courseSection", { number: index + 1 }),
      ru: undefined,
      units: section.units.map((ref) => ({
        ...ref,
        title: english(ref.title) ? ref.title : i18n.t("courseUnit", { number: ref.number }),
        ru: undefined,
      })),
    })),
  };
}

function englishCourseExercise(ex: CourseExercise): CourseExercise {
  const instruction = needsLearnerLanguage(ex.instruction);
  const display = JSON.stringify({ text: ex.text, box: ex.box, items: ex.items });
  // Keep the original item indexes and scores. A partial rewrite could change what is graded.
  return { ...ex, ru: undefined, unavailable: instruction || !english(ex.instruction) || !english(display) };
}

export function learnerCourseUnit(courseId: string, unit: CourseUnit, i18n: I18n, overlays?: CourseOverlays, fileId = unit.id): CourseUnit {
  if (i18n.language === "ru" || !isBundledCourse(courseId)) return unit;
  const overlay = overlays?.[courseOverlayKey(courseId, fileId)];
  if (unit.id === fileId && isCourseOverlay(overlay, unit, courseId, i18n.language)) return applyCourseFields(unit, overlay.fields);
  return {
    ...unit,
    title: english(unit.title) ? unit.title : i18n.t("courseUnit", { number: unit.number }),
    ru: undefined,
    rules: unit.rules.map((rule) => ({
      ...rule,
      title: rule.title && english(rule.title) ? rule.title : undefined,
      ru: undefined,
      parts: rule.parts.flatMap<RulePart>((part) => {
        if ("img" in part) return [{ ...part, alt: part.alt && english(part.alt) ? part.alt : undefined }];
        if (english(part.md)) return [part];
        // Keep whole English paragraphs, code and tables. A mixed table loses its structure if filtered by line.
        const md = part.md.split(/\n\s*\n/).filter(english).join("\n\n");
        return md.trim() ? [{ md }] : [];
      }),
    })).filter((rule) => rule.parts.length > 0),
    glossary: unit.glossary?.map((entry) => ({ ...entry, ru: undefined })),
    exercises: unit.exercises.map(englishCourseExercise),
  };
}
