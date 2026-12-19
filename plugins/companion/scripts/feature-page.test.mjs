// A feature that waits on the person, on its page: what is at stake, every choice with what it gets and costs at once,
// the person's own words as an answer by themselves, and Discuss beside it, which answers nothing. Drawn from the
// sample workspace and, in the inline view, against a real MCP server on disposable sample projects.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { h, textOf, toHtml } from "../web/dom.js";
import { discussionBodyOf, discussionDraftKey } from "../web/discussion-drafts.js";
import { createDiscussing } from "../web/discussing.js";
import { blankDraft, sendBodyOf, withWords } from "../web/drafts.js";
import { findPlan } from "../web/model.js";
import { answerSection } from "../web/views/answer.js";
import { discussedSections } from "../web/plan-discussion.js";
import { discussControl } from "../web/views/discuss.js";
import { aboutView, planView } from "../web/views/plan.js";
import { PLAN_SECTIONS } from "./lib/discussions.mjs";
import { memoryStorage, textUnder } from "./fixtures/fake-document.mjs";
import { isShown, openInlineView, until } from "./fixtures/inline-view.mjs";
import { lookAlikeProjects } from "./fixtures/look-alike-projects.mjs";
import { startMcpServer } from "./fixtures/mcp-client.mjs";
import { twoCheckoutProject } from "./fixtures/two-checkouts.mjs";

const workspace = JSON.parse(readFileSync(new URL("./fixtures/workspace.json", import.meta.url), "utf8"));
const [garden] = workspace.projects;
const seasonPlan = findPlan(garden, "GP-S4");
const noActions = { pick() {}, write() {}, writeNote() {}, sayYes() {}, send() {}, withdraw() {}, rebase() {} };

/** The answer form with what the page keeps for one discussion: its draft and how its last press went. */
function drawn(plan, { kept = {}, ...state } = {}) {
  const actions = { ...noActions, discussionOf: (_plan, target) => kept[target.index ?? target.section] ?? {} };
  return answerSection({ project: garden, plan, actions, ...state });
}

const discussionDraft = (words) => ({ planId: "GP-S4", round: seasonPlan.round, revision: seasonPlan.revision, sendId: "discuss-0001", words });

const queuedDiscussion = (change = {}) => ({
  kind: "discussion", sendId: "discuss-0001", pickupCode: "M4XR8T", planId: "GP-S4", round: seasonPlan.round, revision: seasonPlan.revision,
  intendedOwner: { known: false, basis: "unknown" }, about: { index: 1, question: "Who can open a link: Should a shared season open..." },
  words: "Could a link expire after a week?", createdAt: "2026-12-19T09:00:00.000Z", state: "queued", file: ".claude/companion/handoffs/M4XR8T.json", ...change,
});

describe("a feature with an open question", () => {
  it("says why it is asked, from the plan's own words: what waits on the answer", () => {
    const shown = textOf(drawn(seasonPlan));
    assert.ok(shown.includes("Why you are asked"), shown);
    assert.ok(shown.includes("Answering lets these start: Copy a season into a frozen snapshot."), shown);
  });

  it("shows every choice with what it gets and costs at once, none folded away, and no picture the plan does not have", () => {
    const markup = toHtml(drawn(seasonPlan));
    const shown = textOf(drawn(seasonPlan));
    for (const words of ["Anyone with the link", "Signed-in people only", "Control over who reads it", "Every reader needs an account"]) assert.ok(shown.includes(words), words);
    assert.equal(/<details class="option-more"/.test(markup), false, "a recommended answer's parts are listed, not folded");
    assert.equal(/role="img"|choice-picture|sketch/.test(markup), false, "a plan with no presentation shows only its own words");
  });

  it("selects nothing on arrival and takes words alone as an answer, shown before Send", () => {
    assert.equal(toHtml(drawn(seasonPlan)).includes(" checked"), false);
    const words = withWords(blankDraft(seasonPlan, "s1"), seasonPlan.questions[0], "Only people I invite", "s2");
    const atSend = drawn(seasonPlan, { draft: words, step: seasonPlan.questions.length });
    assert.match(toHtml(atSend), /<button type="button" class="send">Submit answer<\/button>/);
    const shown = textOf(atSend);
    assert.ok(shown.includes('What Submit answer sendsFor Season sharing in garden-planner:1. "Only people I invite"2. not answered: the question stays open'), shown);
    assert.equal(textOf(drawn(seasonPlan, { step: seasonPlan.questions.length })).includes("What Submit answer sends"), false, "nothing to send, nothing listed");
    assert.deepEqual(sendBodyOf("p1", words).answers, [{ index: 1, letter: undefined, words: "Only people I invite" }]);
  });

  it("offers its own words as a field that is always there, not behind a press", () => {
    assert.match(toHtml(drawn(seasonPlan)), /<div class="words"><label for="GP-S4-words-1" class="words-label">Your own words, with or without a choice/);
  });

  it("carries the owner it showed, so a plan that changed owner since is refused", () => {
    const words = withWords(blankDraft(seasonPlan, "s1"), seasonPlan.questions[0], "Only people I invite", "s2");
    assert.equal(sendBodyOf("p1", words, "garden-key", "claude/season-sharing-a1|season-sharing-a1").ownerShown, "claude/season-sharing-a1|season-sharing-a1");
  });
});

describe("Discuss beside answering", () => {
  it("sits under each question, sends nothing while empty, and shows what it sends before the press", () => {
    const empty = toHtml(drawn(seasonPlan));
    assert.equal(empty.match(/>Discuss, no decision</g)?.length, 2);
    assert.ok(textOf(drawn(seasonPlan)).includes("Discussing never answers or approves anything."));
    assert.match(empty, /<button type="button" class="discuss-button" disabled>Discuss<\/button>/);
    const written = drawn(seasonPlan, { kept: { 1: { draft: discussionDraft("Could a link expire after a week?") } } });
    assert.match(toHtml(written), /<button type="button" class="discuss-button">Discuss<\/button>/);
    assert.ok(textOf(written).includes('Discuss sends "Could a link expire after a week?" about question 1 to the plan\'s session. It answers nothing.'));
  });

  it("presses once: the press passes what was on screen, and the press is held while it is on its way", () => {
    const pressed = [];
    const control = discussControl({ project: garden, plan: seasonPlan, target: { index: 1 }, actions: { discussionOf: () => ({ draft: discussionDraft("Why?"), status: { phase: "sending" } }), discuss: (...args) => pressed.push(args) } });
    assert.match(toHtml(control), /class="discuss-button" disabled>Discuss/);
    const ready = discussControl({ project: garden, plan: seasonPlan, target: { index: 1 }, actions: { discussionOf: () => ({ draft: discussionDraft("Why?") }), discuss: (...args) => pressed.push(args) } });
    const button = (tree) => (tree.tag === "button" && tree.attributes.class === "discuss-button" ? tree : tree.children?.map((child) => (typeof child === "object" ? button(child) : undefined)).find(Boolean));
    button(ready).attributes.onclick();
    assert.deepEqual(pressed[0][2], { projectKey: "garden-planner", planId: "GP-S4", ownerKey: "claude/season-sharing-a1|season-sharing-a1" });
  });

  it("shows a discussion on file as queued and not yet picked up, never as sent, with its words, the code and the line, and leaves the question open", () => {
    const plan = { ...seasonPlan, handoffs: [queuedDiscussion()] };
    const shown = textOf(drawn(plan));
    assert.ok(shown.includes("Discussion queued, not yet picked up M4XR8T"), shown);
    assert.ok(shown.includes("Could a link expire after a week?"));
    assert.ok(shown.includes("Take the companion answer M4XR8T."));
    assert.equal(/\bSent\b/.test(shown), false, "no session took it, so it is not called sent");
    assert.equal(toHtml(drawn(plan)).includes("Answers sent from this page"), false, "never drawn as an answer");
    assert.equal(shown.includes("withdraw it first"), false, "the form stays: the question is still open");
    assert.ok(shown.includes("picked up M4XR8T") && textOf(drawn({ ...seasonPlan, handoffs: [queuedDiscussion({ state: "taken" })] })).includes("Discussion picked up M4XR8T"));
  });

  it("says a discussion was not delivered, keeps the words, and gives the code and the line to say", () => {
    const status = { phase: "queued", delivered: false, why: "the host did not take the message.", handoff: queuedDiscussion() };
    const shown = textOf(drawn(seasonPlan, { kept: { 1: { draft: discussionDraft("Could a link expire?"), status } } }));
    assert.ok(shown.includes("Not delivered: the host did not take the message. Your words stay here, and it waits under code M4XR8T."), shown);
    assert.ok(shown.includes("In the session that should take it, say: Take the companion answer M4XR8T."));
    const sent = textOf(drawn(seasonPlan, { kept: { 1: { status: { ...status, delivered: true } } } }));
    assert.ok(sent.includes('Passed to this conversation as "Take the companion answer M4XR8T.". It shows as picked up once a session takes it.'), sent);
  });

  it("keeps words written while the press was on its way, and drops only the draft that was sent", async () => {
    const storage = memoryStorage();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let sendIds = 0;
    const project = { id: "p1", key: "k1", name: "garden-planner" };
    const discussing = createDiscussing({
      storage, projectNow: () => project, planIdOnScreen: () => seasonPlan.id, newSendId: () => `send-${++sendIds}`, render() {}, refreshSoon() {},
      sendDiscussion: async () => { await gate; return { reply: { outcome: "created", handoff: queuedDiscussion(), place: { offerHere: true } } }; },
      conversation: { askConversation: async () => ({}) },
    });
    const target = { index: 1 };
    discussing.writeDiscussion(seasonPlan, target, "first words");
    const pressed = discussing.discuss(seasonPlan, target, { projectKey: "k1", planId: seasonPlan.id, ownerKey: "not-recorded" });
    discussing.writeDiscussion(seasonPlan, target, "first words, and a second thought");
    release();
    await pressed;
    assert.equal(discussing.discussionOf(seasonPlan, target).draft?.words, "first words, and a second thought");
    discussing.writeDiscussion(seasonPlan, target, "alone");
    await discussing.discuss(seasonPlan, target, { projectKey: "k1", planId: seasonPlan.id, ownerKey: "not-recorded" });
    assert.equal(discussing.discussionOf(seasonPlan, target).draft, undefined, "nothing typed since, so the draft that was passed on goes");
  });

  it("is sent about a question by its index or a part of the plan by its id, never by a heading the page wrote", () => {
    const shown = { projectKey: "garden-planner", ownerKey: "not-recorded" };
    assert.deepEqual(discussionBodyOf("p1", discussionDraft("Why?"), { section: "approach", heading: "Anything" }, shown).about, { section: "approach" });
    assert.deepEqual(discussionBodyOf("p1", discussionDraft("Why?"), { index: 2 }, shown).about, { index: 2 });
  });

  it("keeps its words under the project's key, the feature and the question, so a look-alike never shows them", () => {
    const keys = new Set([discussionDraftKey("a", "HD-S2", { index: 1 }), discussionDraftKey("b", "HD-S2", { index: 1 }), discussionDraftKey("a", "HD-S1", { index: 1 }), discussionDraftKey("a", "HD-S2", { index: 2 }), discussionDraftKey("a", "HD-S2", { section: "approach", heading: "" })]);
    assert.equal(keys.size, 5);
  });
});

describe("Discuss from the plan's reading", () => {
  const settledPlan = { ...seasonPlan, state: "building", questions: [] };
  const sectionControl = (plan, key) => h("button", { type: "button" }, `Discuss ${key}`);

  it("names every part by an id and heading the companion accepts for a plan", () => {
    for (const [, part] of discussedSections()) assert.equal(PLAN_SECTIONS.get(part.section), part.heading, part.section);
    assert.ok(discussedSections().some(([key]) => key === "whole"));
  });

  it("has one press for the plan as a whole under what is read first", () => {
    const markup = toHtml(aboutView(garden, settledPlan, { ...noActions, sectionControl }));
    assert.match(markup, /<div class="plan-whole"><div class="plan-section-control"><button type="button">Discuss whole<\/button>/);
  });

  it("keeps a plan that asks nothing on its reading when only a discussion is on file, since nothing was answered", () => {
    const discussed = { ...settledPlan, handoffs: [queuedDiscussion({ about: { section: "approach", heading: "The approach and why" } })] };
    assert.match(toHtml(planView(garden, discussed, {}, noActions)), /class="plan opened about plan-reading"/);
    const answered = { ...settledPlan, handoffs: [{ ...queuedDiscussion(), kind: undefined }] };
    assert.equal(/plan-reading/.test(toHtml(planView(garden, answered, {}, noActions))), false);
  });
});

describe("a read-only companion", () => {
  it("shows the question, the choices and the kept draft, and no control that sends", () => {
    const draft = withWords(blankDraft(seasonPlan, "s1"), seasonPlan.questions[0], "Only people I invite", "s2");
    const tree = drawn(seasonPlan, { readOnly: true, draft, kept: { 1: { draft: discussionDraft("Could a link expire?") } } });
    const shown = textOf(tree);
    for (const words of ["Should a shared season open for anyone with the link", "Signed-in people only", "Your kept words: Only people I invite", "Your kept words: Could a link expire?"]) assert.ok(shown.includes(words), words);
    assert.equal(/<textarea|class="send"|class="discuss-button"/.test(toHtml(tree)), false);
    const last = textOf(drawn(seasonPlan, { readOnly: true, draft, step: seasonPlan.questions.length }));
    assert.ok(last.includes('Your kept draftFor Season sharing in garden-planner:1. "Only people I invite"'), last);
  });
  it("offers no Withdraw on an answer that waits, where a companion that takes answers does", () => {
    const waiting = { ...seasonPlan, handoffs: [{ ...queuedDiscussion(), kind: undefined, about: undefined, answers: [{ index: 1, letter: "A" }] }] };
    assert.ok(toHtml(drawn(waiting)).includes('class="withdraw"'));
    const readOnly = toHtml(drawn(waiting, { readOnly: true }));
    assert.equal(readOnly.includes('class="withdraw"'), false);
    assert.equal(readOnly.includes("withdraw it first"), false);
  });
});

/** Writes a discussion under a plan's first question in the inline view and presses Discuss. */
async function discussFirstQuestion(view, planId, words) {
  const field = view.find("TEXTAREA", (element) => element.getAttribute("id") === `${planId}-discuss-question-1`);
  assert.ok(field && isShown(field), `the discussion field of ${planId} is shown`);
  field.value = words;
  field.oninput({ target: field });
  view.shownButton("Discuss").onclick({});
  await until(() => /Passed to this conversation|Not delivered/.test(view.text()), "the discussion to be queued");
}

const toolCalls = (view, action) => view.posted.filter((message) => message.method === "tools/call" && message.params.arguments?.action === action);

describe("Discuss in the inline view", () => {
  let project;
  let server;

  before(async () => {
    project = twoCheckoutProject();
    server = await startMcpServer([project.north], { ui: true, cwd: project.north });
  });

  after(async () => {
    await server.stop();
    project.remove();
  });

  it("in the checkout the plan is addressed to, hands the discussion to this conversation by its code, once, and answers nothing", async () => {
    const view = await openInlineView(server, { toolArguments: { id: "SH-S1" } });
    await until(() => view.text().includes("Plain text or HTML?"), "the plan's question");
    await discussFirstQuestion(view, "SH-S1", "Could the email carry both?");
    const code = /Take the companion answer ([A-Z2-9]{6})\./.exec(view.text())[1];
    assert.deepEqual(view.posted.filter((message) => message.method === "ui/message").map((message) => message.params.content[0].text), [`Take the companion answer ${code}.`]);
    assert.equal(toolCalls(view, "send").length, 0, "no answer was sent");
    view.shownButton("Discuss")?.onclick({});
    assert.equal(toolCalls(view, "discuss").length, 1, "a second press sends nothing: the words went with the first");
    await until(() => view.text().includes("Discussion queued, not yet picked up"), "the discussion read back from file");
    assert.ok(view.text().includes("Submit answer"), "the question is still open");
  });

  it("when the host refuses the message, keeps the words and says it was not delivered, with the code and the line", async () => {
    const view = await openInlineView(server, { toolArguments: { id: "SH-S3" }, refusesMessages: true });
    await until(() => view.text().includes("Do gift cards expire?"), "the plan's question");
    await discussFirstQuestion(view, "SH-S3", "What do other shops do?");
    assert.ok(view.text().includes("Not delivered: the host did not take the message."), view.text());
    const code = /waits under code ([A-Z2-9]{6})\./.exec(view.text())[1];
    assert.ok(view.text().includes(`In the session that should take it, say: Take the companion answer ${code}.`));
    assert.equal(view.find("TEXTAREA", (element) => element.getAttribute("id") === "SH-S3-discuss-question-1").value, "What do other shops do?");
  });

  it("when the host answers with a result that says it failed, says it was not passed on and keeps the words", async () => {
    const view = await openInlineView(server, { toolArguments: { id: "SH-S3" }, refusesMessages: "error-result" });
    await until(() => view.text().includes("Do gift cards expire?"), "the plan's question");
    await discussFirstQuestion(view, "SH-S3", "Could a card last a year?");
    assert.ok(view.text().includes("Not delivered: the host did not take the message."), view.text());
    assert.equal(view.text().includes("Passed to this conversation"), false);
    assert.equal(view.find("TEXTAREA", (element) => element.getAttribute("id") === "SH-S3-discuss-question-1").value, "Could a card last a year?");
  });

  it("for another checkout's plan, says nothing to this conversation and names where to say the line", async () => {
    const view = await openInlineView(server, { toolArguments: { id: "SH-S2" } });
    await until(() => view.text().includes("Which storefront first?"), "the plan's question");
    await discussFirstQuestion(view, "SH-S2", "Why not both?");
    assert.deepEqual(view.posted.filter((message) => message.method === "ui/message"), []);
    assert.ok(view.text().includes("Not delivered: It is addressed to"), view.text());
    assert.ok(view.text().includes("worktree shop-south"));
  });
});

describe("a discussion draft across projects", () => {
  let sample;
  let server;

  before(async () => {
    sample = lookAlikeProjects();
    server = await startMcpServer([sample.harbor, sample.lantern, sample.meadow, sample.twin], { ui: true });
  });

  after(async () => {
    await server.stop();
    sample.remove();
  });

  it("is kept when the person goes to another project and back, and never shows under the look-alike feature", async () => {
    const view = await openInlineView(server, { storage: memoryStorage(), hash: "#/p1/plan/HD-S2" });
    await until(() => view.text().includes("Your answer"), "harbor-desk's phone app question");
    const fieldOf = () => view.find("TEXTAREA", (element) => element.getAttribute("id") === "HD-S2-discuss-question-1");
    fieldOf().value = "Only in the first harbor-desk";
    fieldOf().oninput({ target: fieldOf() });
    await view.goTo("#/p2/parents", "Tasks with no feature");
    await view.goTo("#/p4/plan/HD-S2", "Your answer");
    assert.equal(fieldOf()?.value ?? "", "", "the other harbor-desk's feature of the same name shows none of it");
    await view.goTo("#/p1/plan/HD-S2", "Your answer");
    assert.equal(fieldOf().value, "Only in the first harbor-desk");
  });

  it("opens the question itself from one press on a waiting row: every choice with what it gets and costs, nothing chosen, Discuss beside", async () => {
    const view = await openInlineView(server, { storage: memoryStorage() });
    await until(() => view.heading() === "4 features wait for you", "the overview, with no place kept");
    const row = view.find("A", (element) => element.getAttribute("class") === "feature-link" && textUnder(element) === "Offline drafts: the phone appWaiting for you");
    await view.goTo(row.getAttribute("href"), "Your answer");
    for (const words of ["Where do drafts wait while offline?", "Keep it as it is", "Change it now", "drafts sync sooner", "one more day of work", "Discuss, no decision"]) assert.ok(view.text().includes(words), words);
    assert.ok(view.choice("HD-S2", 1, "A") && view.choice("HD-S2", 1, "B"));
    assert.equal([view.choice("HD-S2", 1, "A"), view.choice("HD-S2", 1, "B")].some((radio) => radio.checked === true), false, "nothing chosen");
    assert.equal(view.shownButton("Submit answer").getAttribute("disabled"), "", "nothing to send yet");
    const tab = view.find("A", (element) => element.getAttribute("aria-current") === "page" && element.getAttribute("class") === "feature-tab");
    assert.equal(textUnder(tab), "Question · 1");
  });
});
