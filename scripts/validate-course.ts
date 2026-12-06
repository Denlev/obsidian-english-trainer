/**
 * Checks a course folder: course.json and every unit in units/.
 *   node --experimental-strip-types scripts/validate-course.ts <course-folder> [unit-id …]
 * Exit code 1 when something is wrong.
 */
import fs from "node:fs";
import path from "node:path";
import { validateCourse, validateUnit } from "../src/course.ts";

const [dir, ...only] = process.argv.slice(2);
if (!dir) {
  console.error("usage: validate-course.ts <course-folder> [unit-id …]");
  process.exit(2);
}
const has = (p: string) => fs.existsSync(path.join(dir, p));
const readJson = (p: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, p), "utf8"));
  } catch (e) {
    return { __error: String((e as Error).message) };
  }
};

let problems = 0;
const report = (where: string, errs: string[]) => {
  for (const e of errs) console.log(`ERROR ${where} ${e}`);
  problems += errs.length;
};

const unitIds = fs.existsSync(path.join(dir, "units")) ? fs.readdirSync(path.join(dir, "units")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [];
if (!only.length) {
  const course = readJson("course.json");
  if ((course as { __error?: string }).__error) report("course.json", [(course as { __error: string }).__error]);
  else report("course.json", validateCourse(course, (id) => unitIds.includes(id), has));
}
for (const id of only.length ? only : unitIds) {
  const unit = readJson(`units/${id}.json`);
  if ((unit as { __error?: string }).__error) report(`units/${id}.json`, [(unit as { __error: string }).__error]);
  else {
    const errs = validateUnit(unit, has);
    if ((unit as { id?: string }).id !== id) errs.push(`id must equal the file name (${id})`);
    report(`units/${id}.json`, errs);
  }
}
console.log(problems ? `${problems} problem(s)` : "OK");
process.exit(problems ? 1 : 0);
