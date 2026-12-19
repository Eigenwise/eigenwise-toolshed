import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PICKUP_CODE, choicesOf, decideWithdrawal, handoffStateOf, isHandoff, pickupCodeFrom } from "./handoffs.mjs";

const plan = {
  id: "OR-S1",
  state: "questions",
  round: "round-1",
  revision: "revision-1",
  owner: { known: false, startedBy: "unknown", basis: "unknown" },
  questions: [{ index: 1, topic: "Saved card", question: "is it used without asking?", recommended: ["Yes, with a line"], options: [{ label: "Ask every time" }] }],
  decided: [],
};

const handoff = {
  version: 1,
  sendId: "send-0001",
  pickupCode: "K7Q4MP",
  projectId: "p1",
  planId: "OR-S1",
  round: "round-1",
  revision: "revision-1",
  intendedOwner: { known: false, basis: "unknown" },
  answers: [{ index: 1, question: "Saved card: is it used without asking?", pick: { letter: "A", label: "Yes, with a line" } }],
  createdAt: "2026-12-17T10:00:00.000Z",
};

const decided = (question, answer) => ({ ...plan, decided: [{ question, answer }] });

describe("a handoff's state", () => {
  it("is queued while the plan asks the same, and stale once it asks something else", () => {
    assert.equal(handoffStateOf(handoff, plan).state, "queued");
    assert.equal(handoffStateOf(handoff, { ...plan, revision: "revision-2" }).state, "stale");
  });

  it("is taken only from a receipt on the handoff itself", () => {
    assert.equal(handoffStateOf({ ...handoff, receipt: { takenAt: "2026-12-17T10:05:00.000Z" } }, plan).state, "taken");
  });

  it("is recorded when the board records the same pick for that question, with or without its topic", () => {
    assert.equal(handoffStateOf(handoff, decided("Saved card: is it used without asking?", "Yes, with a line.")).state, "recorded");
    assert.equal(handoffStateOf(handoff, decided("Is it used without asking?", "Yes, with a line")).state, "recorded");
  });

  it("is answered differently when the board records another answer to that question, carrying what it records", () => {
    assert.deepEqual(handoffStateOf(handoff, decided("Saved card: is it used without asking?", "Ask every time")), {
      state: "answered-differently",
      recorded: [{ question: "Saved card: is it used without asking?", answer: "Ask every time" }],
    });
  });

  it("does not read a recorded Not now as the pick No, but still reads No inside a longer answer", () => {
    const picked = { ...handoff, answers: [{ index: 1, question: "Saved card: is it used without asking?", pick: { letter: "B", label: "No" } }] };
    const asked = "Saved card: is it used without asking?";
    assert.equal(handoffStateOf(picked, decided(asked, "Not now")).state, "answered-differently");
    assert.equal(handoffStateOf(picked, decided(asked, "No")).state, "recorded");
    assert.equal(handoffStateOf(picked, decided(asked, "No, with a note.")).state, "recorded");
  });

  it("matches words of the person's own", () => {
    const inWords = { ...handoff, answers: [{ index: 1, question: "Saved card: is it used without asking?", words: "only for repeat buyers" }] };
    assert.equal(handoffStateOf(inWords, decided("Saved card: is it used without asking?", "Only for repeat buyers, said the person.")).state, "recorded");
  });

  it("reads a yes as recorded once the plan is being built, and a not-yet as answered differently", () => {
    const yesPlan = { ...plan, state: "in-flight", questions: [] };
    assert.equal(handoffStateOf({ ...handoff, answers: [], yes: true }, yesPlan).state, "recorded");
    assert.equal(handoffStateOf({ ...handoff, answers: [], yes: false }, yesPlan).state, "answered-differently");
    assert.equal(handoffStateOf({ ...handoff, answers: [], yes: true }, { ...plan, state: "awaits-yes" }).state, "queued");
  });
});

describe("withdrawing", () => {
  it("takes back only an answer no session took", () => {
    assert.equal(decideWithdrawal([{ ...handoff, state: "queued" }], "K7Q4MP").outcome, "withdrawn");
    assert.equal(decideWithdrawal([{ ...handoff, state: "taken" }], "K7Q4MP").status, 409);
    assert.equal(decideWithdrawal([], "K7Q4MP").status, 404);
  });
});

describe("the parts of a handoff", () => {
  it("letters the recommended answer A and the others from B", () => {
    assert.deepEqual(choicesOf(plan.questions[0]), [{ letter: "A", label: "Yes, with a line" }, { letter: "B", label: "Ask every time" }]);
  });

  it("makes a pickup code of six characters that read the same aloud", () => {
    const code = pickupCodeFrom(Uint8Array.from([0, 8, 14, 24, 30, 31, 99]));
    assert.match(code, PICKUP_CODE);
    assert.equal(code.length, 6);
  });

  it("reads a file as a handoff only when it holds every part", () => {
    assert.equal(isHandoff(handoff), true);
    assert.equal(isHandoff({ ...handoff, pickupCode: "../x" }), false);
    assert.equal(isHandoff({ ...handoff, version: 2 }), false);
  });
});
