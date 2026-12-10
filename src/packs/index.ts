import { levelOf } from "../levels.ts";
import type { Pack } from "../types.ts";
import core1 from "../../data/packs/core-1.json" with { type: "json" };
import core2 from "../../data/packs/core-2.json" with { type: "json" };
import core3 from "../../data/packs/core-3.json" with { type: "json" };
import core4 from "../../data/packs/core-4.json" with { type: "json" };
import core5 from "../../data/packs/core-5.json" with { type: "json" };
import core6 from "../../data/packs/core-6.json" with { type: "json" };
import core7 from "../../data/packs/core-7.json" with { type: "json" };
import core8 from "../../data/packs/core-8.json" with { type: "json" };
import core9 from "../../data/packs/core-9.json" with { type: "json" };
import core10 from "../../data/packs/core-10.json" with { type: "json" };
import core11 from "../../data/packs/core-11.json" with { type: "json" };
import core12 from "../../data/packs/core-12.json" with { type: "json" };
import core13 from "../../data/packs/core-13.json" with { type: "json" };
import core14 from "../../data/packs/core-14.json" with { type: "json" };
import core15 from "../../data/packs/core-15.json" with { type: "json" };
import more1 from "../../data/packs/more-1.json" with { type: "json" };
import more2 from "../../data/packs/more-2.json" with { type: "json" };
import more3 from "../../data/packs/more-3.json" with { type: "json" };
import more4 from "../../data/packs/more-4.json" with { type: "json" };
import more5 from "../../data/packs/more-5.json" with { type: "json" };
import more6 from "../../data/packs/more-6.json" with { type: "json" };
import more7 from "../../data/packs/more-7.json" with { type: "json" };
import more8 from "../../data/packs/more-8.json" with { type: "json" };
import more9 from "../../data/packs/more-9.json" with { type: "json" };
import topicFood from "../../data/packs/topic-food.json" with { type: "json" };
import topicWork from "../../data/packs/topic-work.json" with { type: "json" };
import topicHealth from "../../data/packs/topic-health.json" with { type: "json" };
import topicHome from "../../data/packs/topic-home.json" with { type: "json" };
import topicShopping from "../../data/packs/topic-shopping.json" with { type: "json" };
import topicFeelings from "../../data/packs/topic-feelings.json" with { type: "json" };
import topicNature from "../../data/packs/topic-nature.json" with { type: "json" };
import topicSport from "../../data/packs/topic-sport.json" with { type: "json" };
import topicTech from "../../data/packs/topic-tech.json" with { type: "json" };
import topicFamily from "../../data/packs/topic-family.json" with { type: "json" };
import topicLeisure from "../../data/packs/topic-leisure.json" with { type: "json" };
import topicSociety from "../../data/packs/topic-society.json" with { type: "json" };
import topicClothes from "../../data/packs/topic-clothes.json" with { type: "json" };
import topicCity from "../../data/packs/topic-city.json" with { type: "json" };
import topicEducation from "../../data/packs/topic-education.json" with { type: "json" };
import topicAnimals from "../../data/packs/topic-animals.json" with { type: "json" };
import topicCrime from "../../data/packs/topic-crime.json" with { type: "json" };
import topicScience from "../../data/packs/topic-science.json" with { type: "json" };
import topicArt from "../../data/packs/topic-art.json" with { type: "json" };
import topicBusiness from "../../data/packs/topic-business.json" with { type: "json" };
import topicTalk from "../../data/packs/topic-talk.json" with { type: "json" };
import topicEmergency from "../../data/packs/topic-emergency.json" with { type: "json" };
import topicTime from "../../data/packs/topic-time.json" with { type: "json" };
import topicDocuments from "../../data/packs/topic-documents.json" with { type: "json" };
import phrasal1 from "../../data/packs/phrasal-1.json" with { type: "json" };
import phrasal2 from "../../data/packs/phrasal-2.json" with { type: "json" };
import phrasal3 from "../../data/packs/phrasal-3.json" with { type: "json" };
import { programmingPack } from "./programming.ts";
import { topPack } from "./top.ts";
import { travelPack } from "./travel.ts";

/** Frequency packs (data/packs/*.json, generated and checked by scripts/validate-packs.mjs). */
export const CORE_PACKS = [core1, core2, core3, core4, core5, core6, core7, core8, core9, core10, core11, core12, core13, core14, core15] as Pack[];

/** "Ещё слова": Oxford 3000/5000 (more-1…5) and CEFR-J (more-6…9) words that no other pack has (data/wordlist-more.txt). */
export const MORE_PACKS = [more1, more6, more2, more7, more3, more8, more9, more4, more5] as Pack[];

/** Topic packs of 100 words (data/packs/topic-*.json, checked by scripts/validate-packs.mjs). */
export const TOPIC_PACKS = [
  topicFood, topicWork, topicHealth, topicHome, topicShopping, topicFeelings,
  topicNature, topicSport, topicTech, topicFamily, topicLeisure, topicSociety,
  topicClothes, topicCity, topicEducation, topicAnimals, topicCrime, topicScience,
  topicArt, topicBusiness, topicTalk, topicEmergency, topicTime, topicDocuments,
] as Pack[];

/** 150 frequent phrasal verbs, most frequent first (data/phrasal/*.txt, built by scripts/build-phrasal.mjs). */
export const PHRASAL_PACKS = [phrasal1, phrasal2, phrasal3] as Pack[];

/** Packs with CEFR levels from data/levels.json (scripts/assign-levels.mjs). Packs without words yet are hidden. */
export const PACKS: Pack[] = [...CORE_PACKS, ...MORE_PACKS, ...PHRASAL_PACKS, topPack, ...TOPIC_PACKS, travelPack, programmingPack]
  .filter((p) => p.words.length > 0)
  .map((p) => ({
    ...p,
    words: p.words.map((w) => ({ ...w, level: levelOf(w.word) ?? "C1" })),
  }));
