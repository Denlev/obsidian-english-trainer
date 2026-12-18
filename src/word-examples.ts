import type { Example } from "./types.ts";

export function groupExamples(senseCount: number, examples: readonly Example[]): { bySense: Example[][]; unlinked: Example[] } {
  const bySense: Example[][] = Array.from({ length: senseCount }, () => []);
  const unlinked: Example[] = [];
  // Appending tagged examples leaves both the count and order of legacy examples intact.
  const positional = examples.filter(({ sense }) => sense === undefined).length === senseCount;
  let legacyIndex = 0;
  for (const example of examples) {
    const index = example.sense === undefined ? (senseCount === 1 ? 0 : positional ? legacyIndex++ : -1) : example.sense;
    const group = Number.isInteger(index) ? bySense[index] : undefined;
    (group ?? unlinked).push(example);
  }
  return { bySense, unlinked };
}
