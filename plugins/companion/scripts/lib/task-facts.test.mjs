// What a task's page shows is only what is recorded: its outcome, Done when as a list, checks as evidence, and delivery
// stages each resting on a fact.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blocksOf, firstSentenceOf, spansOf } from "../../web/filed-text.js";
import { doneWhenItemsOf, evidenceOf, stagesOf, whatOf } from "./task-facts.mjs";

const ticket = (change = {}) => ({
  id: "X-1",
  title: "Weigh the harvest",
  status: "review",
  branch: "feature/weights",
  what: "Each harvest is weighed in `grams`. More follows.\n\nApproach: a scale.",
  doneWhen: "- `node weigh.mjs` prints a weight\n- The page shows it\n  on one line",
  log: [
    "2026-12-01T10:00Z started worker",
    "2026-12-01T11:00Z checked `node --test`: exit 0",
    "2026-12-01T11:05Z finished done branch feature/weights",
    "2026-12-01T12:00Z note review pass: read twice. All good.",
  ],
  ...change,
});

const stateOf = (stages, name) => stages.find((stage) => stage.stage === name);

describe("filed text", () => {
  it("reads inline code as code and nothing else as markup", () => {
    assert.deepEqual(spansOf("run `a<b>` now"), [{ text: "run " }, { code: "a<b>" }, { text: " now" }]);
    assert.deepEqual(blocksOf("one\ntwo\n\n- item\n  more\n- next").map((block) => block.kind), ["paragraph", "item", "item"]);
    assert.deepEqual(firstSentenceOf(spansOf("Use `a.b` here. Then more.")), [{ text: "Use " }, { code: "a.b" }, { text: " here." }]);
  });
});

describe("a task's facts", () => {
  it("gives the first sentence of its What and its Done when as items of text and code", () => {
    assert.deepEqual(whatOf(ticket()).what, [{ text: "Each harvest is weighed in " }, { code: "grams" }, { text: "." }]);
    assert.deepEqual(doneWhenItemsOf(ticket()).doneWhenItems, [[{ code: "node weigh.mjs" }, { text: " prints a weight" }], [{ text: "The page shows it on one line" }]]);
  });

  it("keeps the log lines that record a check or a review's end, newest first", () => {
    assert.deepEqual(evidenceOf(ticket()).map((entry) => [entry.kind, entry.text]), [["review-passed", "read twice. All good."], ["check", "`node --test`: exit 0"]]);
  });

  it("marks a stage reached only with the fact it rests on", () => {
    const stages = stagesOf(ticket(), { committed: "yes", merged: "no", released: "unknown" });
    assert.deepEqual(stages.map((stage) => stage.state), ["reached", "reached", "reached", "not-reached", "unknown"]);
    assert.ok(stages.every((stage) => stage.fact.text.length > 0));
    assert.match(stateOf(stages, "built").fact.text, /^finished done/);
    assert.match(stateOf(stages, "reviewed").fact.text, /^note review pass/);
  });

  it("says not known where nothing is recorded, never reached", () => {
    const quiet = stagesOf(ticket({ status: "done", branch: undefined, log: [] }), undefined);
    assert.equal(stateOf(quiet, "reviewed").state, "unknown");
    assert.deepEqual(quiet.slice(2).map((stage) => stage.state), ["unknown", "unknown", "unknown"]);
    assert.equal(stateOf(stagesOf(ticket({ status: "doing" }), undefined), "built").state, "not-reached");
  });
});

describe("the delivery stages of a task whose branch is level with the default branch", () => {
  const fresh = { id: "T-1", status: "doing", branch: "fresh-task", log: [] };
  const level = { committed: "unknown", merged: "unknown", released: "unknown", level: true };
  const stages = stagesOf(fresh, level);
  const stageNamed = (name) => stages.find((stage) => stage.stage === name);

  it("claims neither merged nor released for work that has only just started", () => {
    assert.equal(stageNamed("merged").state, "unknown");
    assert.equal(stageNamed("released").state, "unknown");
    assert.equal(stageNamed("committed").state, "unknown");
  });

  it("says why git cannot tell, and not that a branch is missing", () => {
    assert.match(stageNamed("merged").fact.text, /new work and merged work look the same/);
    assert.doesNotMatch(stageNamed("committed").fact.text, /not in this checkout/);
  });
});
