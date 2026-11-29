// Shows how many words each frequency pack has: npm run progress
import { readFileSync, readdirSync, statSync } from "node:fs";

for (const f of readdirSync("data/packs").filter((f) => /^core-\d+\.json$/.test(f)).sort()) {
  const path = `data/packs/${f}`;
  const changed = statSync(path).mtime.toLocaleTimeString("ru-RU");
  let count = "файл сейчас записывается";
  try {
    count = `${JSON.parse(readFileSync(path, "utf8")).words.length} / 500`;
  } catch {}
  console.log(`${f.padEnd(12)} ${count.padEnd(26)} изменён ${changed}`);
}
