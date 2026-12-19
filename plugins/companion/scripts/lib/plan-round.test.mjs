// The hooks module hashes a plan's questions with the web's hashing and the page with Node's. They must agree, or the
// note would hand over a round the page refuses.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ORCHARD } from "../fixtures/fixture-boards.mjs";
import { readStory } from "./board-records.mjs";
import { roundOfQuestions } from "./plan-round.mjs";
import { roundOf } from "./plan-revision.mjs";

const STORIES = join(ORCHARD, ".sidequest", "stories");

describe("a plan's round", () => {
  it("is the same from the hooks module and from the page, for every sample plan and for none asked", async () => {
    const plans = readdirSync(STORIES).map((name) => readStory(readFileSync(join(STORIES, name), "utf8")));
    const questionLists = [...plans.map((plan) => plan.questions), [], [{ index: 1, question: "Wörter mit Umlaut, im Café?", recommended: ["Ja"], options: [{ label: "Nein" }] }]];

    assert.ok(plans.some((plan) => plan.questions.length > 0));
    for (const questions of questionLists) assert.equal(await roundOfQuestions(questions), roundOf(questions));
  });
});
