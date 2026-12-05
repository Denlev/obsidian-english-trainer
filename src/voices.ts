/**
 * English voices of the system speech synthesizer for the settings list.
 * The Web Speech API does not tell a voice's gender, so it comes from the names of
 * well-known system voices (Apple, Microsoft, Google); unknown voices show no gender.
 */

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

const REGION: Record<string, string> = {
  US: "США", GB: "Великобритания", AU: "Австралия", IE: "Ирландия", ZA: "ЮАР",
  IN: "Индия", CA: "Канада", NZ: "Новая Зеландия", SG: "Сингапур",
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
export function englishVoices<T extends VoiceInfo>(voices: T[]): T[] {
  const novelty = (v: T) => NOVELTY.has(v.name.toLowerCase().replace(/\s*\(.*\)$/, ""));
  const region = (v: T) => (v.lang.replace("_", "-").split("-")[1] ?? "").toUpperCase();
  return voices
    .filter((v) => /^en([-_]|$)/i.test(v.lang) && !novelty(v))
    .sort((a, b) => Number(region(b) === "US") - Number(region(a) === "US") || region(a).localeCompare(region(b)) || a.name.localeCompare(b.name));
}

/** "Eddy (английский (США))" → "Eddy": the language is shown separately. */
function shortName(name: string): string {
  return name.replace(/\s*\((english|английский)[\s(].*\)\s*$/i, "").trim() || name;
}

/** "Samantha · женский · США". */
export function voiceLabel(voice: VoiceInfo): string {
  const gender = genderOf(voice);
  const region = REGION[(voice.lang.replace("_", "-").split("-")[1] ?? "").toUpperCase()];
  return [shortName(voice.name), gender === "f" ? "женский" : gender === "m" ? "мужской" : null, region].filter(Boolean).join(" · ");
}
