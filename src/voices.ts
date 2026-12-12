import { russian, type I18n, type LabelKey } from "./i18n/index.ts";
export interface VoiceInfo {
  name: string;
  lang: string;
  voiceURI: string;
}

const FEMALE = new Set([
  "agnes", "allison", "aria", "ava", "catherine", "fiona", "jenny", "joelle", "karen", "kate", "kathy",
  "martha", "moira", "nicky", "noelle", "princess", "samantha", "serena", "stephanie", "susan", "tessa",
  "veena", "vicki", "victoria", "zira", "zoe", "sonia", "libby", "natasha", "clara", "emma", "michelle",
  "flo", "grandma", "sandy", "shelley",
  // Names as macOS and iOS show them with the system in Russian.
  "саманта", "карен", "кэти", "мойра", "тесса", "виктория", "аллисон", "ава", "сьюзан", "зои", "фиона",
  "кейт", "серена", "вина", "никки", "фло", "бабушка", "сэнди", "шелли",
]);
const MALE = new Set([
  "aaron", "albert", "alex", "arthur", "bruce", "daniel", "david", "evan", "fred", "gordon", "guy",
  "junior", "lee", "mark", "nathan", "oliver", "ralph", "rishi", "tom", "ryan", "william", "george", "eric",
  "eddy", "grandpa", "reed", "rocko",
  "альберт", "джуниор", "дэниэл", "дэниел", "ральф", "риши", "фред", "алекс", "том", "оливер", "артур",
  "эдди", "дедушка", "рид", "роко",
]);
/** macOS joke voices: singing, whispering, robots. */
const NOVELTY = new Set([
  "bad news", "bahh", "bells", "boing", "bubbles", "cellos", "good news", "jester", "organ", "superstar",
  "trinoids", "whisper", "wobble", "zarvox", "deranged", "hysterical", "pipe organ",
  "бах", "виолончель", "воббл", "зарвокс", "колокольчик", "орган", "плохие новости", "прыг-скок",
  "пузырьки", "суперзвезда", "триноид", "хорошие новости", "шепот", "шёпот", "шутник",
]);

const REGION: Partial<Record<string, LabelKey>> = {
  US: "voiceUS", GB: "voiceGB", AU: "voiceAU", IE: "voiceIE", ZA: "voiceZA",
  IN: "voiceIN", CA: "voiceCA", NZ: "voiceNZ", SG: "voiceSG",
};

/** "Samantha", "Microsoft Zira - English (United States)" → "samantha", "zira". */
function firstName(name: string): string {
  const words = name.toLowerCase().replace(/^(microsoft|google|apple)\s+/, "").split(/[\s(\-–,]+/);
  return words[0] ?? "";
}

export function genderOf(voice: VoiceInfo): "f" | "m" | null {
  const lower = voice.name.toLowerCase();
  if (/\bfemale\b/.test(lower)) return "f";
  if (/\bmale\b/.test(lower)) return "m";
  const first = firstName(voice.name);
  if (FEMALE.has(first)) return "f";
  if (MALE.has(first)) return "m";
  // Chrome's "Google US English" is a woman's voice.
  if (lower === "google us english") return "f";
  return null;
}

/** English voices without the joke ones: US first, then by region and name. */
export function englishVoices<T extends VoiceInfo>(voices: T[], i18n: I18n = russian): T[] {
  const novelty = (v: T) => NOVELTY.has(v.name.toLowerCase().replace(/\s*\(.*\)$/, ""));
  const region = (v: T) => (v.lang.replace("_", "-").split("-")[1] ?? "").toUpperCase();
  return voices
    .filter((v) => /^en([-_]|$)/i.test(v.lang) && !novelty(v))
    .sort((a, b) => Number(region(b) === "US") - Number(region(a) === "US") || region(a).localeCompare(region(b)) || (i18n.language === "ru" ? a.name.localeCompare(b.name) : i18n.collator.compare(voiceLabel(a, i18n), voiceLabel(b, i18n))));
}

/** "Eddy (английский (США))" → "Eddy": the language is shown separately. */
function shortName(name: string): string {
  return name.replace(/\s*\((english|английский)[\s(].*\)\s*$/i, "").trim() || name;
}

/** "Samantha · женский · США". */
export function voiceLabel(voice: VoiceInfo, i18n: I18n = russian): string {
  const gender = genderOf(voice);
  const region = REGION[(voice.lang.replace("_", "-").split("-")[1] ?? "").toUpperCase()];
  return [shortName(voice.name), gender === "f" ? i18n.t("femaleVoice") : gender === "m" ? i18n.t("maleVoice") : null, region ? i18n.t(region) : null].filter(Boolean).join(" · ");
}
