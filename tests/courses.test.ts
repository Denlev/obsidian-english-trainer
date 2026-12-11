import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { allUnits, type CourseInfo, type CourseUnit } from "../src/course.ts";

// Free courses kept in the repo (courses/README.md): every file must load in the Materials tab.
const ROOT = new URL("../courses/", import.meta.url);
const read = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, ROOT), "utf8")) as T;
const ids = existsSync(ROOT)
  ? readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
  : [];

test("free courses are complete and well formed", () => {
  for (const id of ids) {
    assert.ok(existsSync(new URL(`${id}/course.json`, ROOT)), `${id}: course.json`);
    assert.ok(existsSync(new URL(`${id}/SOURCES.md`, ROOT)), `${id}: SOURCES.md`);
    const course = read<CourseInfo>(`${id}/course.json`);
    assert.equal(course.id, id);
    assert.ok(course.title && course.description && course.level, `${id}: title, description, level`);
    const units = allUnits(course).filter((u) => u.ready);
    assert.ok(units.length > 0, `${id}: no ready units`);
    for (const ref of units) {
      const unit = read<CourseUnit>(`${id}/units/${ref.id}.json`);
      const where = `${id}/${ref.id}`;
      assert.equal(unit.id, ref.id, where);
      assert.ok(unit.rules.length > 0 && unit.rules.every((b) => b.parts.length > 0), `${where}: text`);
      assert.ok(unit.exercises.length > 0, `${where}: exercises`);
      for (const ex of unit.exercises) {
        assert.ok(ex.id && ex.instruction && ex.items.length > 0, `${where}/${ex.id}`);
        for (const it of ex.items) {
          if (it.type === "choice") assert.ok(it.answer >= 0 && it.answer < it.options.length, `${where}/${ex.id}: choice answer`);
          if (it.type === "gap") assert.equal(it.text.split("___").length - 1, it.answers.length, `${where}/${ex.id}: gaps`);
          if (it.type === "match") assert.equal(it.answer.length, it.left.length, `${where}/${ex.id}: match`);
        }
      }
      for (const part of unit.rules.flatMap((b) => b.parts)) {
        if ("img" in part) assert.ok(existsSync(new URL(`${id}/${part.img}`, ROOT)), `${where}: ${part.img}`);
      }
    }
  }
});
