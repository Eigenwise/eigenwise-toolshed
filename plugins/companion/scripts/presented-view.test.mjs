// A decision asked in plain words and a task page that reads at a glance, drawn as markup from the sample workspace.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { textOf, toHtml } from "../web/dom.js";
import { findPlan, findTicket } from "../web/model.js";
import { parentName, parentSummaries } from "../web/parents.js";
import { answerSection } from "../web/views/answer.js";
import { aboutView, planView } from "../web/views/plan.js";
import { ticketDetail } from "../web/views/ticket-detail.js";
import { workspaceText } from "./lib/text-route.mjs";

const workspace = JSON.parse(readFileSync(new URL("./fixtures/workspace.json", import.meta.url), "utf8"));
const [garden] = workspace.projects;
const journal = findPlan(garden, "GP-S1");

function recordingActions() {
  const picked = [];
  return { picked, pick: (_plan, question, letter) => picked.push([question.index, letter]), write() {}, writeNote() {}, sayYes() {}, send() {}, withdraw() {}, rebase() {} };
}

const drawn = (plan, state = {}) => answerSection({ project: garden, plan, actions: recordingActions(), ...state });

/** Every element of a tree, depth first. */
function elements(tree) {
  return typeof tree === "string" ? [] : [tree, ...tree.children.flatMap(elements)];
}

const firstQuestion = (tree) => elements(tree).find((element) => element.attributes.class === "question presented" && !element.attributes.hidden);

describe("a question its presentation covers", () => {
  it("asks the plain question with its choices side by side, each with a sketch, a label and one consequence", () => {
    const question = firstQuestion(drawn(journal));
    const text = textOf(question);
    assert.ok(text.includes("What should you see when you open the journal?"));
    assert.deepEqual(elements(question).filter((element) => element.attributes["data-letter"]).map((element) => element.attributes["data-letter"]), ["A", "B", "C"]);
    assert.equal(elements(question).filter((element) => element.attributes.role === "img").length, 3);
    assert.ok(elements(question).filter((element) => element.attributes.role === "img").every((sketch) => String(sketch.attributes["aria-label"]).startsWith("A sketch of the screen: ")));
    assert.ok(text.includes("The latest entry fills the page. Older ones collapse to a line each."));
  });

  it("marks the recommended choice in words and chooses nothing for the person", () => {
    const html = toHtml(firstQuestion(drawn(journal)));
    assert.equal(html.match(/>Recommended</g)?.length, 1);
    assert.equal(html.includes('aria-checked="true"'), false);
  });

  it("keeps the plan's own wording one press away and sends the plan's letters", () => {
    const tree = drawn(journal);
    const original = elements(firstQuestion(tree)).find((element) => element.attributes.class === "original");
    assert.ok(textOf(original).includes("Layout: What does the journal show first?"));
    assert.ok(textOf(original).includes("C. Photos only, as a wall"));
    const actions = recordingActions();
    const press = elements(firstQuestion(answerSection({ project: garden, plan: journal, actions }))).filter((element) => element.attributes.type === "radio")[2];
    assert.deepEqual([press.attributes.name, press.attributes.value], ["GP-S1-question-1", "C"]);
    press.attributes.onchange();
    assert.deepEqual(actions.picked, [[1, "C"]]);
  });

  it("offers the choices as one radio group with none chosen, and in a read-only companion lets them be read, not picked", () => {
    const radios = (readOnly) => elements(firstQuestion(answerSection({ project: garden, plan: journal, actions: recordingActions(), readOnly }))).filter((element) => element.attributes.type === "radio");
    assert.deepEqual(radios(false).map((radio) => [radio.attributes.value, radio.attributes.checked, radio.attributes.disabled]), [["A", false, false], ["B", false, false], ["C", false, false]]);
    assert.ok(radios(true).every((radio) => radio.attributes.disabled === true));
  });

  it("draws a comparison for a tradeoff and labels alone where a sentence says it", () => {
    const tree = drawn(journal, { step: 1 });
    assert.ok(textOf(firstQuestion(tree)).includes("Picture quality"));
    assert.equal(elements(firstQuestion(tree)).filter((element) => element.attributes.role === "img").length, 0);
  });

  it("never turns presented text into markup", () => {
    const hostile = structuredClone(journal);
    hostile.presentation.questions[0].choices[0].label = "<img src=x onerror=alert(1)>";
    const html = toHtml(firstQuestion(drawn(hostile)));
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
    assert.equal(html.includes("<img"), false);
  });

  it("shows one quiet line and the plan's own wording when the presentation is out of date", () => {
    const sharing = findPlan(garden, "GP-S4");
    const text = textOf(drawn(sharing));
    assert.ok(text.includes("The plain-language version of this plan is out of date, so its own wording shows."));
    assert.ok(text.includes("Should a shared season open for anyone with the link, or only for people signed in?"));
  });
});

describe("a choice whose saved sketch is only a step strip", () => {
  const stripQuestion = () => firstQuestion(drawn(journal, { step: 4 }));

  it("shows each choice's label and consequence, with no strip and no empty box", () => {
    const question = stripQuestion();
    const text = textOf(question);
    assert.ok(text.includes("By crop name") && text.includes("Quick and small, but a word inside a note is not found."));
    assert.ok(text.includes("Every word") && text.includes("Any note can be found, and an index has to be kept."));
    const html = toHtml(question);
    assert.equal(/class="(sketch|choice-picture|sk-)/.test(html), false);
    assert.equal(elements(question).filter((element) => element.attributes.role === "img").length, 0);
    for (const step of ["Search box", "Word index", "Matching notes"]) assert.equal(text.includes(step), false);
  });

  it("is laid out as a choice with no picture", () => {
    const grid = elements(stripQuestion()).find((element) => element.attributes.class === "choices");
    const plain = elements(firstQuestion(drawn(journal, { step: 2 }))).find((element) => element.attributes.class === "choices");
    assert.equal(grid.attributes.style, plain.attributes.style);
    assert.equal(grid.attributes.style, "--columns: 2; --rows: 2");
  });
});

describe("a choice between rules that order things", () => {
  const rankedQuestion = (plan = journal) => firstQuestion(drawn(plan, { step: 6 }));
  const figures = (tree) => elements(tree).filter((element) => element.attributes.role === "img");
  const withClass = (tree, name) => elements(tree).filter((element) => element.attributes.class === name);

  it("draws each choice's first row apart as the winner with its reason, and the rest as a short numbered list", () => {
    const [heaviest, latest] = figures(rankedQuestion());
    const winner = withClass(heaviest, "sk-winner")[0];
    assert.deepEqual([textOf(withClass(winner, "sk-winner-label")[0]), textOf(withClass(winner, "sk-winner-note")[0])], ["Tomatoes", "14.2 kg this season, the most"]);
    assert.deepEqual(withClass(heaviest, "sk-runner").map((row) => [textOf(withClass(row, "sk-place")[0]), textOf(withClass(row, "sk-runner-label")[0])]), [["2", "Courgettes"], ["3", "Potatoes"], ["4", "Runner beans"]]);
    assert.equal(textOf(withClass(latest, "sk-winner-label")[0]), "Runner beans");
    assert.ok(figures(rankedQuestion()).every((figure) => figure.attributes.class === "sketch is-preview"));
  });

  it("names the winner, its reason and the rest in order in words, as a preview and never as a screen", () => {
    assert.deepEqual(figures(rankedQuestion()).map((figure) => figure.attributes["aria-label"]), [
      "A preview: Tomatoes first, 14.2 kg this season, the most; then Courgettes (9.8 kg), Potatoes (7.5 kg), Runner beans (3.1 kg).",
      "A preview: Runner beans first, Picked yesterday, the latest; then Tomatoes (3 days ago), Courgettes (Last week), Potatoes (In August).",
    ]);
  });

  it("shows a row holding markup as its characters", () => {
    const hostile = structuredClone(journal);
    const rows = hostile.presentation.questions.find((presented) => presented.index === 7).choices[0].sketch[0].rows;
    rows[0].label = "<img src=x onerror=alert(1)>";
    rows[1].note = "<b>bold</b>";
    const html = toHtml(rankedQuestion(hostile));
    assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
    assert.ok(html.includes("&lt;b&gt;bold&lt;/b&gt;"));
    assert.equal(/<img|<b>/.test(html), false);
  });
});

describe("a plan whose picture has Current and Proposed lines", () => {
  const actions = { ...recordingActions(), back() {} };
  const chainMarks = (tree) => /class="lane|Proposed, provisional|\u2192/.test(toHtml(tree));

  it("shows no chain on its decision screen: why it is asked in its summary, then the question", () => {
    const page = planView(garden, journal, {}, actions);
    assert.equal(chainMarks(page), false);
    const text = textOf(page);
    assert.equal(text.includes("Notes app"), false);
    const [summary, ask] = [journal.presentation.summary, "What should you see when you open the journal?"].map((part) => text.indexOf(part));
    assert.ok(summary >= 0 && summary < ask);
  });

  it("shows no chain in the reading of the plan, where its picture's lines stay as text in the analysis", () => {
    const reading = aboutView(garden, journal, actions);
    assert.equal(/class="lane/.test(toHtml(reading)), false);
    assert.ok(textOf(reading).includes("- Current: Notes app -> Photo folder -> Harvest sheet"));
  });
});

describe("the text route", () => {
  it("asks a presented question in its plain words with the plan's letters, and names the round for an author", () => {
    // The sample's plans leave out what the reader always gives; the text route reads it.
    const project = { ...garden, plans: [{ ...journal, handoffs: [] }] };
    const text = workspaceText({ ...workspace, projects: [project] }, { id: "GP-S1" });
    assert.ok(text.includes("1. What should you see when you open the journal?"));
    assert.ok(text.includes("   A. Newest entry first (recommended): The latest entry fills the page."));
    assert.ok(text.includes("   C. Photo wall: The season at a glance"));
    assert.ok(text.includes(`Round of its questions, for a presentation file: ${journal.round} (presentation in use)`));
    assert.ok(text.includes("4. Sharing: Can a journal be shared?"));
  });
});

describe("a feature with a presentation", () => {
  it("is named and summed up in its authored words on its screen and in the list of features", () => {
    assert.equal(parentName(garden, "GP-S1"), "Garden journal");
    const line = parentSummaries(garden).open.find((parent) => parent.id === "GP-S1");
    assert.deepEqual([line.name, line.purpose], ["Garden journal", journal.presentation.summary]);
  });
});

describe("a task's page", () => {
  const ticket = findTicket(garden, "GP-17");
  const page = ticketDetail(garden, ticket, workspace.generatedAt, { back() {} });
  const html = toHtml(page);
  const text = textOf(page);

  it("leads with its name, what it delivers and where it stands", () => {
    assert.ok(text.indexOf("Frost dates come from a cache per region") < text.indexOf("Being built."));
  });

  it("draws Done when as a list with code as code and no checkmarks", () => {
    assert.ok(html.includes('<code class="inline-code">node scripts/frost-cache.mjs --region north</code>'));
    assert.ok(text.includes("Done when · 3 checks"));
    assert.equal(/[\u2713\u2714\u2611\u2705]/.test(text), false);
    assert.equal(html.includes("- `"), false);
  });

  it("marks a delivery stage only from the fact behind it, which can be opened", () => {
    assert.deepEqual([...html.matchAll(/class="stage" data-state="([a-z-]+)"/g)].map((match) => match[1]), ["not-reached", "not-reached", "reached", "not-reached", "unknown"]);
    assert.ok(text.includes("git: the branch claude/frost-dates has commits of its own."));
  });

  it("names its id, branch and log once, under Details", () => {
    assert.equal(text.split("GP-17").length - 1, 1);
    const details = elements(page).find((element) => element.attributes.class === "details");
    assert.ok(textOf(details).includes("GP-17"));
    assert.ok(textOf(details).includes("started worker"));
  });
});
