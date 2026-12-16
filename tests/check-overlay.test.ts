import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/check-overlay.mjs", import.meta.url));

test("the overlay checker accepts Portuguese for words, grammar and courses", () => {
  for (const [args, label] of [[[], "pack"], [["grammar"], "grammar"], [["courses"], "course"]] as const) {
    const output = execFileSync(process.execPath, ["--experimental-strip-types", script, "pt", ...args], { encoding: "utf8" });
    assert.match(output, new RegExp(`^pt: \\d+ ${label} files checked, 0 problems`, "m"));
  }
});
