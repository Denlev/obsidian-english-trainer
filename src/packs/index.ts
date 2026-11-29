import levels from "../../data/levels.json" with { type: "json" };
import { isLevel } from "../levels.ts";
import type { Pack } from "../types.ts";
import core1 from "../../data/packs/core-1.json" with { type: "json" };
import core2 from "../../data/packs/core-2.json" with { type: "json" };
import core3 from "../../data/packs/core-3.json" with { type: "json" };
import core4 from "../../data/packs/core-4.json" with { type: "json" };
import core5 from "../../data/packs/core-5.json" with { type: "json" };
import { programmingPack } from "./programming.ts";
import { topPack } from "./top.ts";
import { travelPack } from "./travel.ts";

/** Frequency packs (data/packs/*.json, generated and checked by scripts/validate-packs.mjs). */
export const CORE_PACKS = [core1, core2, core3, core4, core5] as Pack[];

const LEVEL_OF = levels as Record<string, string>;

/** Packs with CEFR levels from data/levels.json (scripts/assign-levels.mjs). Packs without words yet are hidden. */
export const PACKS: Pack[] = [...CORE_PACKS, topPack, programmingPack, travelPack]
  .filter((p) => p.words.length > 0)
  .map((p) => ({
    ...p,
    words: p.words.map((w) => {
      const level = LEVEL_OF[w.word.toLowerCase()];
      return { ...w, level: isLevel(level) ? level : "C1" };
    }),
  }));
