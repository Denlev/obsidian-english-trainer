/** Past and past participle of common irregular verbs (the ones used in phrasal verbs and frequent words). */
export const IRREGULAR: Record<string, [string, string]> = {
  awake: ["awoke", "awoken"],
  be: ["was", "been"],
  bear: ["bore", "born"],
  beat: ["beat", "beaten"],
  become: ["became", "become"],
  begin: ["began", "begun"],
  bend: ["bent", "bent"],
  bite: ["bit", "bitten"],
  bleed: ["bled", "bled"],
  blow: ["blew", "blown"],
  break: ["broke", "broken"],
  bring: ["brought", "brought"],
  build: ["built", "built"],
  burn: ["burnt", "burnt"],
  buy: ["bought", "bought"],
  catch: ["caught", "caught"],
  choose: ["chose", "chosen"],
  cling: ["clung", "clung"],
  come: ["came", "come"],
  creep: ["crept", "crept"],
  cut: ["cut", "cut"],
  deal: ["dealt", "dealt"],
  dig: ["dug", "dug"],
  do: ["did", "done"],
  draw: ["drew", "drawn"],
  drink: ["drank", "drunk"],
  drive: ["drove", "driven"],
  eat: ["ate", "eaten"],
  fall: ["fell", "fallen"],
  feed: ["fed", "fed"],
  feel: ["felt", "felt"],
  fight: ["fought", "fought"],
  find: ["found", "found"],
  flee: ["fled", "fled"],
  fly: ["flew", "flown"],
  forbid: ["forbade", "forbidden"],
  forget: ["forgot", "forgotten"],
  freeze: ["froze", "frozen"],
  get: ["got", "gotten"],
  give: ["gave", "given"],
  go: ["went", "gone"],
  grind: ["ground", "ground"],
  grow: ["grew", "grown"],
  hang: ["hung", "hung"],
  have: ["had", "had"],
  hear: ["heard", "heard"],
  hide: ["hid", "hidden"],
  hit: ["hit", "hit"],
  hold: ["held", "held"],
  keep: ["kept", "kept"],
  know: ["knew", "known"],
  lay: ["laid", "laid"],
  lead: ["led", "led"],
  leave: ["left", "left"],
  lend: ["lent", "lent"],
  let: ["let", "let"],
  lie: ["lay", "lain"],
  light: ["lit", "lit"],
  lose: ["lost", "lost"],
  make: ["made", "made"],
  mean: ["meant", "meant"],
  meet: ["met", "met"],
  mislead: ["misled", "misled"],
  overcome: ["overcame", "overcome"],
  oversee: ["oversaw", "overseen"],
  pay: ["paid", "paid"],
  put: ["put", "put"],
  read: ["read", "read"],
  rebuild: ["rebuilt", "rebuilt"],
  ride: ["rode", "ridden"],
  ring: ["rang", "rung"],
  rise: ["rose", "risen"],
  run: ["ran", "run"],
  say: ["said", "said"],
  see: ["saw", "seen"],
  sell: ["sold", "sold"],
  send: ["sent", "sent"],
  set: ["set", "set"],
  shake: ["shook", "shaken"],
  shine: ["shone", "shone"],
  shoot: ["shot", "shot"],
  show: ["showed", "shown"],
  shrink: ["shrank", "shrunk"],
  shut: ["shut", "shut"],
  sing: ["sang", "sung"],
  sink: ["sank", "sunk"],
  sit: ["sat", "sat"],
  sleep: ["slept", "slept"],
  slide: ["slid", "slid"],
  speak: ["spoke", "spoken"],
  speed: ["sped", "sped"],
  spend: ["spent", "spent"],
  spill: ["spilt", "spilt"],
  split: ["split", "split"],
  spoil: ["spoilt", "spoilt"],
  spread: ["spread", "spread"],
  stand: ["stood", "stood"],
  stick: ["stuck", "stuck"],
  strike: ["struck", "struck"],
  swear: ["swore", "sworn"],
  sweep: ["swept", "swept"],
  swim: ["swam", "swum"],
  swing: ["swung", "swung"],
  take: ["took", "taken"],
  teach: ["taught", "taught"],
  tear: ["tore", "torn"],
  tell: ["told", "told"],
  think: ["thought", "thought"],
  throw: ["threw", "thrown"],
  undergo: ["underwent", "undergone"],
  understand: ["understood", "understood"],
  uphold: ["upheld", "upheld"],
  wake: ["woke", "woken"],
  wear: ["wore", "worn"],
  weave: ["wove", "woven"],
  win: ["won", "won"],
  wind: ["wound", "wound"],
  withdraw: ["withdrew", "withdrawn"],
  write: ["wrote", "written"],
};

/** All forms a verb can take in a sentence: base, -s, past, participle, -ing (regular and irregular). */
/** Irregular noun plurals that the -s/-es rules miss. */
export const IRREGULAR_PLURAL: Record<string, string> = {
  child: "children",
  foot: "feet",
  goose: "geese",
  man: "men",
  mouse: "mice",
  person: "people",
  tooth: "teeth",
  woman: "women",
};

export function verbForms(base: string): string[] {
  const b = base.toLowerCase();
  const out = new Set<string>([b]);
  const irr = IRREGULAR[b];
  if (irr) irr.forEach((f) => out.add(f));
  // -s
  if (/(s|x|z|ch|sh|o)$/.test(b)) out.add(`${b}es`);
  else if (/[^aeiou]y$/.test(b)) out.add(`${b.slice(0, -1)}ies`);
  else out.add(`${b}s`);
  if (b === "have") out.add("has");
  if (b === "be") ["am", "is", "are", "were", "being"].forEach((f) => out.add(f));
  // -ed and -ing
  const doubled = /^[^aeiou]*[aeiou][bdgklmnprt]$/.test(b) ? b + b.slice(-1) : null;
  if (!irr) {
    if (b.endsWith("e")) out.add(`${b}d`);
    else if (/[^aeiou]y$/.test(b)) out.add(`${b.slice(0, -1)}ied`);
    else out.add(`${b}ed`);
    if (doubled) out.add(`${doubled}ed`);
  }
  if (b.endsWith("ie")) out.add(`${b.slice(0, -2)}ying`);
  else if (b.endsWith("e") && !b.endsWith("ee") && b.length > 2) out.add(`${b.slice(0, -1)}ing`);
  else out.add(`${b}ing`);
  if (doubled) out.add(`${doubled}ing`);
  return [...out];
}
