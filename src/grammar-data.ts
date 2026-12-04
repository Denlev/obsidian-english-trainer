import type { GrammarTopic } from "./grammar.ts";
import topics from "../data/grammar.json" with { type: "json" };

/** Grammar course: data/grammar/topics.json plus data/grammar/topics/*.json, merged by scripts/validate-grammar.mjs. */
export const GRAMMAR = topics as unknown as GrammarTopic[];
