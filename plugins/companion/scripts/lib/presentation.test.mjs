// An authored presentation is used whole or not at all: checked strictly against the plan as it is now.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { FIXTURES_FOLDER, ORCHARD, readingOptionsFor, snapshotOf } from "../fixtures/fixture-boards.mjs";
import { DRAWN_ROW_KINDS, SKETCH_ROW_KINDS, presentationOf } from "./presentation.mjs";
import { readProject } from "./project-reading.mjs";
import { buildWorkspace } from "./view-model.mjs";

const fixturesBefore = snapshotOf(FIXTURES_FOLDER);
after(() => assert.deepEqual(snapshotOf(FIXTURES_FOLDER), fixturesBefore, "reading a presentation changed a sample file"));

const plan = {
  id: "X-S1",
  round: "round-now",
  questions: [
    { index: 1, topic: "Layout", question: "what is open?", recommended: ["Folded"], options: [{ label: "Open", gets: "g", costs: "c" }, { label: "Tabs" }] },
    { index: 2, question: "which unit?", recommended: ["Local"], options: [{ label: "Grams" }] },
  ],
  tickets: [{ id: "X-1", title: "Weigh the harvest" }],
};

const sketch = [{ kind: "title", label: "Plan" }, { kind: "folded", label: "Path" }, { kind: "buttons", labels: ["Approve", "Back"] }];

function file(change = {}) {
  return {
    version: 1,
    plan: "X-S1",
    round: "round-now",
    name: "Harvest log",
    summary: "Weights per bed.",
    questions: [
      { index: 1, ask: "What should you see first?", choices: [
        { letter: "A", label: "Summary first", consequence: "Short.", sketch },
        { letter: "B", label: "Full page", consequence: "Long.", sketch },
        { letter: "C", label: "Tabs", consequence: "Switching.", sketch },
      ] },
      { index: 2, ask: "Which unit?", choices: [{ letter: "A", label: "Local", consequence: "Yours." }, { letter: "B", label: "Grams", consequence: "One unit." }],
        compare: [{ aspect: "Comparable", cells: { A: "Per locale", B: "Always" } }, { aspect: "Familiar", cells: { A: "Yes", B: "Not everywhere" } }] },
    ],
    tasks: { "X-1": { title: "Weigh the harvest", name: "Harvest weights", outcome: "Weigh each harvest." } },
    ...change,
  };
}

const refusal = (value) => presentationOf({ value }, plan).presentationNote;

describe("an authored presentation", () => {
  it("is used when it matches the plan's round, questions and letters", () => {
    const { presentation, presentationNote } = presentationOf({ value: file() }, plan);
    assert.equal(presentationNote, undefined);
    assert.equal(presentation.name, "Harvest log");
    assert.deepEqual(presentation.questions[0].choices.map((choice) => choice.letter), ["A", "B", "C"]);
    assert.deepEqual(presentation.tasks, { "X-1": { name: "Harvest weights", outcome: "Weigh each harvest." } });
  });

  it("is out of date once the questions changed, whatever else it holds", () => {
    assert.deepEqual(refusal(file({ round: "round-before", name: 3 })), { kind: "stale", reason: "the plan's questions changed since it was written" });
  });

  it("is refused whole for a letter, a question or a key the plan does not have", () => {
    const withLetter = file();
    withLetter.questions[1].choices.push({ letter: "C", label: "Pounds", consequence: "x" });
    assert.match(refusal(withLetter).reason, /letter "C"|holds 3/);
    assert.match(refusal(file({ questions: [{ index: 9, ask: "?", choices: [] }] })).reason, /question 9 is not a question the plan asks/);
    assert.match(refusal(file({ colour: "red" })).reason, /unknown key "colour"/);
  });

  it("is refused when a covered question leaves a choice out, or a sketch row is not of the fixed kinds", () => {
    const missing = file();
    missing.questions[0].choices.pop();
    assert.match(refusal(missing).reason, /leaves out choice C/);
    const markup = file();
    markup.questions[0].choices[0].sketch = [{ kind: "html", label: "<b>x</b>" }];
    assert.match(refusal(markup).reason, /not one of the sketch row kinds/);
  });

  it("is refused for text over its length, and for sketches beside a compare", () => {
    assert.match(refusal(file({ name: "x".repeat(61) })).reason, /name is over 60 characters/);
    const both = file();
    both.questions[1].choices = both.questions[1].choices.map((choice) => ({ ...choice, sketch }));
    assert.match(refusal(both).reason, /both sketches and a compare/);
  });

  it("drops a task entry written for another title, and holds no questions for a plan that asks none", () => {
    const { presentation } = presentationOf({ value: file({ tasks: { "X-1": { title: "Old title", name: "n", outcome: "o" } } }) }, plan);
    assert.deepEqual(presentation.tasks, {});
    const quiet = { ...plan, questions: [], round: "empty" };
    const named = presentationOf({ value: { version: 1, plan: "X-S1", round: "empty", name: "Harvest log" } }, quiet).presentation;
    assert.deepEqual(named, { name: "Harvest log", questions: [], tasks: {} });
  });

  it("keeps a reason for a file that is not JSON", () => {
    assert.deepEqual(presentationOf({ unreadable: "the file is not valid JSON" }, plan).presentationNote, { kind: "refused", reason: "the file is not valid JSON" });
  });
});

describe("a ranked preview on each choice", () => {
  const withRanked = (rowsOf) => {
    const value = file();
    value.questions[0].choices = value.questions[0].choices.map((choice, at) => ({ ...choice, sketch: [{ kind: "ranked", rows: rowsOf(at) }] }));
    return value;
  };
  const items = (count) => Array.from({ length: count }, (_, at) => ({ label: `Bed ${at + 1}`, ...(at === 0 ? { note: "Most weighed this season" } : {}) }));

  it("is one of the sketch row kinds, and one the page draws", () => {
    assert.ok(SKETCH_ROW_KINDS.includes("ranked"));
    assert.ok(DRAWN_ROW_KINDS.includes("ranked"));
  });

  it("is used with two to five rows, each a label and an optional note, kept as written", () => {
    for (const count of [2, 5]) {
      const { presentation, presentationNote } = presentationOf({ value: withRanked(() => items(count)) }, plan);
      assert.equal(presentationNote, undefined, `${count} rows`);
      assert.deepEqual(presentation.questions[0].choices[0].sketch, [{ kind: "ranked", rows: items(count) }]);
    }
  });

  it("is refused whole, with the reason, for one row, six rows, an empty label, a long label or note, or an unknown key", () => {
    assert.match(refusal(withRanked((at) => items(at === 1 ? 1 : 3))).reason, /choice 2 sketch row 1 \(ranked\) rows holds 1, not 2 to 5/);
    assert.match(refusal(withRanked(() => items(6))).reason, /rows holds 6, not 2 to 5/);
    assert.match(refusal(withRanked(() => [{ label: "Bed 1" }, { label: " " }])).reason, /\(ranked\) row 2 label is missing or not text/);
    assert.match(refusal(withRanked(() => [{ label: "x".repeat(41) }, { label: "Bed 2" }])).reason, /row 1 label is over 40 characters/);
    assert.match(refusal(withRanked(() => [{ label: "Bed 1", note: "x".repeat(61) }, { label: "Bed 2" }])).reason, /row 1 note is over 60 characters/);
    assert.match(refusal(withRanked(() => [{ label: "Bed 1", score: 3 }, { label: "Bed 2" }])).reason, /row 1 has an unknown key "score"/);
    const unknownOnRow = withRanked(() => items(3));
    unknownOnRow.questions[0].choices[0].sketch[0].winner = 0;
    assert.match(refusal(unknownOnRow).reason, /unknown key "winner"/);
    assert.equal(presentationOf({ value: unknownOnRow }, plan).presentation, undefined);
  });
});

describe("a step strip saved on each choice", () => {
  const withFlows = (stepsOf) => {
    const value = file();
    value.questions[0].choices = value.questions[0].choices.map((choice, at) => ({ ...choice, sketch: [{ kind: "flow", steps: stepsOf(at) }] }));
    return value;
  };
  const steps = (count) => Array.from({ length: count }, (_, at) => `Step ${at + 1}`);

  it("is still a sketch row kind a file may hold, but not one the page draws", () => {
    assert.deepEqual(SKETCH_ROW_KINDS, ["title", "text", "list", "folded", "open", "tabs", "buttons", "divider", "ranked", "flow"]);
    assert.deepEqual(DRAWN_ROW_KINDS, ["title", "text", "list", "folded", "open", "tabs", "buttons", "divider", "ranked"]);
  });

  it("is used with two to five step labels", () => {
    for (const count of [2, 5]) {
      const { presentation, presentationNote } = presentationOf({ value: withFlows(() => steps(count)) }, plan);
      assert.equal(presentationNote, undefined, `${count} steps`);
      assert.deepEqual(presentation.questions[0].choices[0].sketch, [{ kind: "flow", steps: steps(count) }]);
    }
  });

  it("is refused whole, with the reason, for one step, six steps, an empty step or an unknown key", () => {
    assert.match(refusal(withFlows((at) => steps(at === 1 ? 1 : 3))).reason, /choice 2 sketch row 1 \(flow\) step holds 1, not 2 to 5/);
    assert.match(refusal(withFlows(() => steps(6))).reason, /step holds 6, not 2 to 5/);
    assert.match(refusal(withFlows(() => ["Till", " "])).reason, /step 2 is missing or not text/);
    assert.match(refusal(withFlows(() => ["Till", "x".repeat(33)])).reason, /step 2 is over 32 characters/);
    const unknown = withFlows(() => steps(3));
    unknown.questions[0].choices[0].sketch[0].arrows = "both";
    assert.match(refusal(unknown).reason, /unknown key "arrows"/);
    assert.equal(presentationOf({ value: unknown }, plan).presentation, undefined);
  });
});

describe("presentations on a sample board", () => {
  const workspace = buildWorkspace([readProject(ORCHARD, readingOptionsFor(ORCHARD))], Date.parse("2026-12-07T12:00:00Z"));
  const [orchard] = workspace.projects;
  const planNamed = (id) => orchard.plans.find((each) => each.id === id);

  it("carries a valid one on its plan and names its tasks where the title still matches", () => {
    assert.equal(planNamed("OR-S2").presentation.name, "Email receipts");
    assert.equal(planNamed("OR-S2").presentation.tasks, undefined);
    assert.deepEqual(orchard.tickets.find((ticket) => ticket.id === "OR-2").presented, { name: "Tax on receipts", outcome: "Each receipt shows the tax it charged." });
    assert.equal(orchard.tickets.find((ticket) => ticket.id === "OR-3").presented, undefined);
  });

  it("still accepts a file saved with a step strip on each choice, as written", () => {
    assert.equal(planNamed("OR-S5").presentationNote, undefined);
    const [question] = planNamed("OR-S5").presentation.questions;
    assert.deepEqual(question.choices.map((choice) => choice.sketch), [
      [{ kind: "flow", steps: ["Till", "Payment service", "Card reader"] }],
      [{ kind: "flow", steps: ["Till", "Cable driver", "Card reader"] }],
    ]);
  });

  it("carries a ranked preview of the same items under each rule, the winner first", () => {
    assert.equal(planNamed("OR-S6").presentationNote, undefined);
    const [question] = planNamed("OR-S6").presentation.questions;
    const [fastest, fewest] = question.choices.map((choice) => choice.sketch[0].rows);
    assert.deepEqual([fastest[0], fewest[0]], [{ label: "Apples", note: "Sells 40 a day, the fastest" }, { label: "Cherries", note: "Only 3 left, the fewest" }]);
    assert.deepEqual(fastest.map((row) => row.label).sort(), fewest.map((row) => row.label).sort());
  });

  it("sets a stale one aside with a quiet note and no presentation", () => {
    assert.equal(planNamed("OR-S1").presentation, undefined);
    assert.equal(planNamed("OR-S1").presentationNote.kind, "stale");
  });
});

describe("a presentation file whose fields are not text", () => {
  const plan = { id: "S-1", round: "r1", questions: [{ index: 1, topic: "", question: "which?", recommended: ["One"], options: [{ label: "Two" }] }], tickets: [] };
  const hostile = { toString: 1 };
  const files = [
    { version: 1, plan: hostile, round: "r1" },
    { version: 1, plan: "S-1", round: "r1", questions: [{ index: hostile, ask: "Which?", choices: [] }] },
    { version: 1, plan: "S-1", round: "r1", questions: [{ index: 1, ask: "Which?", choices: [{ letter: hostile, label: "One", consequence: "It does one." }, { letter: "B", label: "Two", consequence: "It does two." }] }] },
  ];

  it("is refused with a reason and never throws, so the rest of the board still reads", () => {
    for (const value of files) {
      const shown = presentationOf({ value }, plan);
      assert.equal(shown.presentation, undefined);
      assert.equal(shown.presentationNote?.kind, "refused");
      assert.equal(typeof shown.presentationNote?.reason, "string");
    }
  });
});
