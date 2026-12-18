// Usage: node --experimental-strip-types scripts/missing-examples.mjs
import { PACKS } from "../src/packs/index.ts";
import { groupExamples } from "../src/word-examples.ts";

let total = 0;
for (const pack of PACKS) {
  const missing = [];
  for (const word of pack.words) {
    const { bySense } = groupExamples(word.senses.length, word.examples);
    for (const [index, sense] of word.senses.entries()) {
      if (!bySense[index].length) missing.push(`${word.word}\t${index}\t${sense.en}`);
    }
  }
  console.log(`${pack.id} (${missing.length} missing)`);
  for (const line of missing) console.log(line);
  total += missing.length;
}
console.log(`Total missing: ${total}`);
