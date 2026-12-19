// Answering a plan on the page, drawn as markup from the sample workspace and read back as a person would.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { textOf, toHtml } from "../web/dom.js";
import { blankDraft, draftFromHandoff, movementOf, readDraft, rebased, saveDraft, sendBodyOf, withPick, withWords, wordsShown } from "../web/drafts.js";
import { findPlan } from "../web/model.js";
import { answerSection, groupedQuestions } from "../web/views/answer.js";

const workspace = JSON.parse(readFileSync(new URL("./fixtures/workspace.json", import.meta.url), "utf8"));
const [garden] = workspace.projects;
const seasonPlan = findPlan(garden, "GP-S4");
const actions = { pick() {}, write() {}, writeNote() {}, sayYes() {}, send() {}, withdraw() {}, rebase() {} };

const drawn = (plan, state = {}) => answerSection({ project: garden, plan, actions, ...state });
const html = (tree) => (tree ? toHtml(tree) : "");
const text = (tree) => (tree ? textOf(tree) : "");

function memoryStorage() {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) };
}

/** A queued handoff of the sample plan, as the workspace carries it. */
function queuedHandoff(change = {}) {
  return {
    sendId: "send-0001",
    pickupCode: "K7Q4MP",
    planId: "GP-S4",
    round: seasonPlan.round,
    revision: seasonPlan.revision,
    intendedOwner: { known: false, basis: "unknown" },
    answers: [{ index: 1, question: "Who can open a link: Should a shared season open for anyone with the link, or only for people signed in?", pick: { letter: "A", label: "Anyone with the link" } }],
    createdAt: "2026-12-17T10:00:00.000Z",
    state: "queued",
    file: ".claude/companion/handoffs/K7Q4MP.json",
    ...change,
  };
}

const withHandoffs = (...handoffs) => ({ ...seasonPlan, handoffs });

describe("the answer form", () => {
  it("marks the recommended answer but never selects it until the person picks it", () => {
    const untouched = html(drawn(seasonPlan));
    assert.equal(untouched.includes(" checked"), false);
    assert.equal(untouched.match(/>recommended</g)?.length, 2);
    const picked = withPick(blankDraft(seasonPlan, "send-0001"), seasonPlan.questions[1], "B", "send-0002");
    const afterPick = html(drawn(seasonPlan, { draft: picked }));
    assert.equal(afterPick.match(/ checked/g)?.length, 1);
    assert.match(afterPick, /name="GP-S4-question-2" value="B" checked/);
  });

  it("asks the questions in their written order, one at a time, with a field for the person's own words per question", () => {
    const shown = text(drawn(seasonPlan));
    assert.ok(shown.indexOf("Who can open a link") < shown.indexOf("What a copy holds"));
    assert.equal(html(drawn(seasonPlan)).match(/<textarea id="GP-S4-words-\d+"/g)?.length, 2);
    assert.match(html(drawn(seasonPlan)), /<div class="question"[^>]*role="group"[^>]*><div class="ask-side">.*<div class="answer-side"><fieldset class="presses"><legend class="answer-label">Your answer<\/legend>/);
    assert.equal((html(drawn(seasonPlan)).match(/<div class="question" hidden/g) ?? []).length, 1, "the second waits its turn");
  });

  it("shows each choice's gets and costs side by side, the recommended one marked in words, and the choices as presses with none chosen", () => {
    const markup = html(drawn(seasonPlan));
    assert.match(markup, /<table class="compare">/);
    assert.match(markup, /<th scope="row">Gets<\/th>/);
    assert.match(markup, /<th scope="row">Costs<\/th>/);
    assert.match(markup, /<label class="press"><input type="radio" name="GP-S4-question-1" value="A">/);
  });

  it("puts a later question beside the first one on the same topic", () => {
    const questions = [{ index: 1, topic: "Links" }, { index: 2, topic: "Copies" }, { index: 3, topic: "links" }, { index: 4 }];
    assert.deepEqual(groupedQuestions(questions).map((group) => group.map((question) => question.index)), [[1, 3], [2], [4]]);
  });

  it("says what answering starts and that, with no owner on file, any session may take it", () => {
    const unowned = { ...seasonPlan, owner: { known: false, startedBy: "unknown", basis: "unknown" } };
    const shown = text(drawn(unowned));
    assert.ok(shown.includes("Answering lets these start: Copy a season into a frozen snapshot."), shown);
    assert.ok(shown.includes("The owner of this plan is not recorded, so the answer is queued for any session in this project to take by its code."));
  });

  it("names a known owner only as a checkout", () => {
    const shown = text(drawn(seasonPlan));
    assert.ok(shown.includes("queued for the checkout on branch claude/season-sharing-a1, worktree season-sharing-a1 (observed). Which chat in that checkout is not recorded."));
  });

  it("offers Send only once something is chosen or written", () => {
    assert.match(html(drawn(seasonPlan)), /<button type="button" class="send" disabled>/);
    const written = withWords(blankDraft(seasonPlan, "send-0001"), seasonPlan.questions[0], "Only neighbours", "send-0002");
    assert.match(html(drawn(seasonPlan, { draft: written })), /<button type="button" class="send">/);
    assert.ok(text(drawn(seasonPlan, { draft: written })).includes("Draft saved in this browser."));
  });

  it("shows a failed send as a problem, with the draft still drawn", () => {
    const draft = withPick(blankDraft(seasonPlan, "send-0001"), seasonPlan.questions[0], "B", "send-0002");
    const failed = drawn(seasonPlan, { draft, sending: { phase: "failed", message: "The companion could not be reached, so nothing was sent." } });
    assert.match(html(failed), /class="send-status is-problem" role="alert">The companion could not be reached/);
    assert.match(html(failed), /value="B" checked/);
  });
});

describe("the questions in a read-only companion", () => {
  const questionCount = seasonPlan.questions.length;

  it("never offers a step to check and send, on any question", () => {
    for (let step = 0; step < questionCount; step += 1) {
      const shown = textOf(drawn(seasonPlan, { readOnly: true, step }));
      assert.equal(shown.includes("check and send"), false, `step ${step}`);
      assert.equal(shown.includes("Check and send"), false, `step ${step}`);
    }
  });

  it("ends on the last question, says why nothing can be sent there, and offers no Next", () => {
    const beyond = drawn(seasonPlan, { readOnly: true, step: questionCount });
    const shown = textOf(beyond);
    assert.ok(shown.includes(`Question ${questionCount} of ${questionCount}`), shown);
    assert.ok(shown.includes("started read-only"), shown);
    assert.equal(/class="step-next"/.test(html(beyond)), false);
  });

  it("where answers can be sent, steps on with Next question and ends with Submit answer", () => {
    assert.match(html(drawn(seasonPlan, { step: 0 })), /class="step-next">Next question</);
    assert.match(html(drawn(seasonPlan, { step: questionCount - 1 })), /class="send" disabled>Submit answer</);
  });
});

describe("an answer once it is queued", () => {
  it("says what is queued, in which folder, under which code, and that any session may pick it up when no owner is on file", () => {
    const shown = text(drawn(withHandoffs(queuedHandoff())));
    assert.ok(shown.includes("Queued, not yet picked up K7Q4MP"));
    assert.ok(shown.includes("1. A. Anyone with the link"));
    assert.ok(shown.includes("Under code K7Q4MP in garden-planner/.claude/companion/handoffs/K7Q4MP.json."));
    assert.ok(shown.includes("any session in this project may pick it up by that code"));
    assert.ok(shown.includes("Take the companion answer K7Q4MP."));
    assert.equal(/\bSent\b/.test(shown), false);
  });

  it("hides the form while an answer to these questions waits, and offers to withdraw it", () => {
    const tree = drawn(withHandoffs(queuedHandoff()));
    assert.equal(html(tree).includes('class="send"'), false);
    assert.ok(text(tree).includes("To change it, withdraw it first."));
    assert.ok(html(tree).includes(">Withdraw</button>"));
  });

  it("reads recorded once the board shows it, and shows both answers when the board records another", () => {
    assert.ok(text(drawn(withHandoffs(queuedHandoff({ state: "recorded" })))).includes("Recorded on the board"));
    const different = queuedHandoff({ state: "answered-differently", recorded: [{ question: "Who can open a link: Should a shared season open...", answer: "Signed-in people only" }] });
    const shown = text(drawn(withHandoffs(different)));
    assert.ok(shown.includes("Answered differently elsewhere"));
    assert.ok(shown.includes("You sent: 1. A. Anyone with the link"));
    assert.ok(shown.includes("The board records: Who can open a link: Should a shared season open... Signed-in people only"));
  });
});

describe("a draft", () => {
  it("survives a reload: it is read back from the browser's storage as it was saved", () => {
    const storage = memoryStorage();
    const draft = withPick(blankDraft(seasonPlan, "send-0001"), seasonPlan.questions[0], "A", "send-0002");
    saveDraft(storage, "key", draft);
    assert.deepEqual(readDraft(storage, "key"), draft);
  });

  it("takes a new send id on every change, so a changed answer is a new send", () => {
    const first = withPick(blankDraft(seasonPlan, "send-0001"), seasonPlan.questions[0], "A", "send-0002");
    const second = withPick(first, seasonPlan.questions[0], "B", "send-0003");
    assert.deepEqual([first.sendId, second.sendId], ["send-0002", "send-0003"]);
  });

  it("says whether the questions or the scope moved under it, and keeps answers to questions that read the same", () => {
    const draft = withPick(withPick(blankDraft(seasonPlan, "s1"), seasonPlan.questions[0], "A", "s2"), seasonPlan.questions[1], "B", "s3");
    assert.equal(movementOf(draft, { ...seasonPlan, revision: "r-other" }), "scope");
    const changedQuestion = { ...seasonPlan.questions[1], question: "Should the copy carry anything else?" };
    const moved = { ...seasonPlan, round: "q-other", revision: "r-other", questions: [seasonPlan.questions[0], changedQuestion] };
    assert.equal(movementOf(draft, moved), "questions");
    assert.deepEqual(rebased(draft, moved, "s4").picks, { 1: "A" });
  });

  it("keeps words written for a question that changed in view, and carries them into the own-words field on going on", () => {
    const written = withWords(withPick(blankDraft(seasonPlan, "s1"), seasonPlan.questions[1], "B", "s2"), seasonPlan.questions[1], "Only the plants, not the notes", "s3");
    const changedQuestion = { ...seasonPlan.questions[1], question: "Should the copy carry anything else?" };
    const moved = { ...seasonPlan, round: "q-other", revision: "r-other", questions: [seasonPlan.questions[0], changedQuestion] };
    const shown = text(drawn(moved, { draft: written }));
    assert.ok(shown.includes('Written for the earlier wording of question 2: "Only the plants, not the notes"'), shown);
    const after = rebased(written, moved, "s4");
    assert.deepEqual(after.picks, {}, "the pick is not carried to a question the person did not see");
    assert.equal(wordsShown(after, changedQuestion), "Only the plants, not the notes");
  });

  it("sends letters and words with the round and revision it was written at", () => {
    const draft = withWords(withPick(blankDraft(seasonPlan, "s1"), seasonPlan.questions[0], "A", "s2"), seasonPlan.questions[0], "and neighbours", "s3");
    assert.deepEqual(sendBodyOf("p1", draft), {
      project: "p1", plan: "GP-S4", round: seasonPlan.round, revision: seasonPlan.revision, sendId: "s3",
      answers: [{ index: 1, letter: "A", words: "and neighbours" }], note: "", yes: undefined,
    });
  });

  it("comes back from a withdrawn answer", () => {
    const back = draftFromHandoff(queuedHandoff(), seasonPlan, "s9");
    assert.deepEqual([back.picks, back.sendId], [{ 1: "A" }, "s9"]);
  });
});
