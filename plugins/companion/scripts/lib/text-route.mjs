// The workspace as plain text, for a terminal and for a host that draws nothing: what you are working on, the next
// action, what waits on you and for which checkout, what runs, what is blocked and why, and the answers queued by code.
// Under a screen for the overview. What waits for the person is counted by the page's own rule, so the count is the
// one the overview's heading gives. Pure: the view model in, lines out.
import { UNASSIGNED } from "../../web/board.js";
import { SIGNAL_WORDS, boardWords, observationWords, projectAttention, unavailableWords, unreadFilesWords, waitingWords, workspaceAttention } from "../../web/attention.js";

const LIST_LIMIT = 5;
const OPEN_HANDOFF_STATES = new Set(["queued", "taken", "stale"]);

/** @typedef {import("./view-model.mjs").Workspace} Workspace @typedef {import("./view-model.mjs").Project} Project */

/** An owner in words: the checkout on file, never a chat. */
export function ownerWords(owner) {
  if (owner === undefined || !owner.known) return "owner not recorded";
  const parts = [owner.branch && `branch ${owner.branch}`, owner.worktree && `worktree ${owner.worktree}`].filter(Boolean);
  return `${parts.join(", ")} (${owner.basis})`;
}

export const pickupLine = (pickupCode) => `Take the companion answer ${pickupCode}.`;

function limited(lines) {
  if (lines.length <= LIST_LIMIT) return lines;
  return [...lines.slice(0, LIST_LIMIT), `  and ${lines.length - LIST_LIMIT} more`];
}

function section(heading, items, lineOf) {
  if (items.length === 0) return [];
  return [`${heading} (${items.length}):`, ...limited(items.map(lineOf))];
}

const itemLine = (item) => `  ${item.title} (${item.id}): ${item.why} · ${ownerWords(item.owner)}`;

const blockedLine = (item) => `  ${item.title} (${item.id}): ${item.why}`;

/** A handoff as it is on file, in the page's words: queued is never called sent, since no session has it yet. */
const HANDOFF_STATE_WORDS = { queued: "queued, not yet picked up", taken: "picked up", stale: "not picked up, and the plan changed since" };

function handoffLine(plan, handoff) {
  const address = handoff.intendedOwner.known ? `for ${ownerWords(handoff.intendedOwner)}` : "owner not recorded, any checkout may take it";
  const state = HANDOFF_STATE_WORDS[handoff.state] ?? handoff.state;
  const what = handoff.kind === "discussion" ? `discusses ${plan.title} (${plan.id}, ${state}) and answers nothing` : `answers ${plan.title} (${plan.id}, ${state})`;
  return `  ${handoff.pickupCode} ${what}, ${address}. Say: ${pickupLine(handoff.pickupCode)}`;
}

const NO_FEATURE = "no plan";

const REVIEW_ENDED_WORDS = { passed: "built, review passed", "found-problems": "built, the review found something to fix", skipped: "built, review skipped" };

/** What a built ticket waits on or how its review ended, in the person's words; nothing while it is still under way. */
const builtWordsOf = (ticket) => (ticket.reviewedWithStory ? "built, awaiting one combined review" : REVIEW_ENDED_WORDS[ticket.reviewEnded]);

function featureWordsOf(project, story) {
  if (story === "") return NO_FEATURE;
  const plan = project.plans.find((candidate) => candidate.id === story);
  return plan === undefined ? story : `${plan.title} (${story})`;
}

/** Built tickets summed one line per feature and state, so a finished review never reads as several running ones. */
function builtLinesOf(project) {
  const counts = new Map();
  for (const ticket of project.tickets.filter((candidate) => builtWordsOf(candidate) !== undefined)) {
    const key = JSON.stringify([ticket.story ?? "", builtWordsOf(ticket)]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const lineOf = ([key, count]) => `  ${count} ${JSON.parse(key)[1]}: ${featureWordsOf(project, JSON.parse(key)[0])}`;
  return counts.size === 0 ? [] : ["Built:", ...[...counts].map(lineOf)];
}

function openHandoffsOf(project) {
  return project.plans.flatMap((plan) => plan.handoffs.filter((handoff) => OPEN_HANDOFF_STATES.has(handoff.state)).map((handoff) => ({ plan, handoff })));
}

/** A read-only companion takes no answers, so its next step leads to reading a decision, never to answering it. */
function nextWords(project, readOnly) {
  const label = project.focus.nextAction?.label ?? "nothing";
  return readOnly ? label.replace(/^Answer\b/, "View").replace(/^Say yes to the plan or change it/, "View the plan that waits for a yes") : label;
}

const planOfNextAction = (project) => {
  const action = project.focus.nextAction;
  return action?.kind === "answer-plan" ? action.id : project.tickets.find((ticket) => ticket.id === action?.id)?.story;
};

// A next step that belongs to another feature is said as the project's, apart from the feature being worked on.
function nextLines(project, readOnly) {
  const elsewhere = project.focus.plan !== undefined && planOfNextAction(project) !== undefined && planOfNextAction(project) !== project.focus.plan;
  if (!elsewhere) return [`Next: ${nextWords(project, readOnly)}`];
  return ["Next in this feature: nothing needs you", `Elsewhere in ${project.name}: ${nextWords(project, readOnly)}`];
}

/** A task listed as running whose run stopped, with nothing started since, is said as stopped, never as running. */
const isStoppedItem = (project, item) => project.tickets.some((ticket) => ticket.id === item.id && ticket.stopped === true);

function boardLines(project, readOnly) {
  return [
    `Working on: ${project.focus.objective ?? "nothing on file"}`,
    ...nextLines(project, readOnly),
    ...section("Waits on you", project.needsYou, itemLine),
    ...section("Running", project.running.filter((item) => !isStoppedItem(project, item)), itemLine),
    ...section("Stopped, nothing asked", project.running.filter((item) => isStoppedItem(project, item)), blockedLine),
    ...builtLinesOf(project),
    ...section("Blocked", project.blocked, blockedLine),
    ...section("Queued from the workspace", openHandoffsOf(project), ({ plan, handoff }) => handoffLine(plan, handoff)),
  ];
}

// Two features can carry the same title, so the text names each plan by its id too, as every other line here does.
const featureWords = (feature) => (feature.id === UNASSIGNED ? feature.name : `${feature.name} (${feature.id})`);

const namesWith = (attention, signal) => attention.features.filter((feature) => feature.signal === signal).map(featureWords);

/** The features that wait for you and those that stopped, as the overview marks them, and Quartermaster's line apart. */
function attentionLines(attention) {
  const waiting = namesWith(attention, "waits");
  const stopped = namesWith(attention, "stopped");
  return [
    waiting.length === 0 ? "No feature waits for you" : `${SIGNAL_WORDS.waits}: ${waiting.join(", ")}`,
    ...(stopped.length === 0 ? [] : [`${SIGNAL_WORDS.stopped}, nothing asked: ${stopped.join(", ")}`]),
    ...[unreadFilesWords(attention.project)].filter(Boolean),
    ...(attention.observations === 0 ? [] : [observationWords(attention.observations)]),
  ];
}

/** A project with no board to list: none there, or one that could not be read. */
function withoutBoardText(heading, attention) {
  const { project } = attention;
  const why = attention.board === "unavailable" ? boardWords(attention) : `${project.name} has no board yet.`;
  return [heading, why, ...(attention.observations === 0 ? [] : [observationWords(attention.observations)])].join("\n");
}

/** One project's overview. @param {Project} project @param {boolean} [readOnly] */
export function projectText(project, readOnly = false) {
  const heading = `${project.name} (${project.id})${readOnly ? ", read-only" : ""}`;
  const attention = projectAttention(project);
  if (!project.boardFound) return withoutBoardText(heading, attention);
  return [heading, ...attentionLines(attention), ...boardLines(project, readOnly)].join("\n");
}

/** The overview's first line: the same count the page's heading gives, and the boards that went unread. */
function countLine(workspace) {
  const attention = workspaceAttention(workspace);
  return [`${waitingWords(attention.waiting)}.`, unavailableWords(attention.unavailable)].filter(Boolean).join(" ");
}

const choiceLines = (question) => [
  ...(question.recommended.length === 0 ? [] : [`   A. ${question.recommended.join("; ")} (recommended)`]),
  ...question.options.map((option, position) => `   ${String.fromCharCode(66 + position)}. ${option.label}`),
];

const filedQuestionLines = (question) => [`${question.index}. ${question.topic ? `${question.topic}: ` : ""}${question.question}`, ...choiceLines(question)];

/** A question its authored presentation covers, asked in its plain words, each choice by the plan's own letter. */
const presentedLines = (question, presented) => [
  `${question.index}. ${presented.ask}`,
  ...presented.choices.map((choice) => `   ${choice.letter}. ${choice.label}${choice.letter === "A" && question.recommended.length > 0 ? " (recommended)" : ""}: ${choice.consequence}`),
];

function questionLinesOf(plan) {
  return (question) => {
    const presented = plan.presentation?.questions.find((candidate) => candidate.index === question.index);
    return presented === undefined ? filedQuestionLines(question) : presentedLines(question, presented);
  };
}

const STATUS_WORDS = { review: "being reviewed" };

const statusWords = (ticket) => builtWordsOf(ticket) ?? STATUS_WORDS[ticket.status] ?? ticket.status;

const ticketLine = (ticket) => `  ${ticket.title} (${ticket.id}, ${statusWords(ticket)}) · ${ownerWords(ticket.owner)}`;

/**
 * What an author of a presentation needs: the round of the questions it is tied to, and whether a file is in use or
 * why it was set aside.
 */
function presentationLines(plan) {
  const state = plan.presentation === undefined ? plan.presentationNote && `set aside: ${plan.presentationNote.reason}` : "in use";
  return [
    ...(plan.presentation?.summary ? [plan.presentation.summary] : []),
    `Round of its questions, for a presentation file: ${plan.round}${state ? ` (presentation ${state})` : ""}`,
  ];
}

/** One plan: its state and owner, its open questions lettered as the page letters them, its tickets and answers. */
function planText(project, plan) {
  return [
    `${plan.title} (${plan.id}) in ${project.name} (${project.id}): ${plan.state}`,
    plan.owner.known ? `Owner: the checkout on ${ownerWords(plan.owner)}. Which chat in that checkout is not recorded.` : "Owner: not recorded.",
    ...presentationLines(plan),
    ...(plan.inShort ? [plan.inShort] : []),
    ...plan.questions.flatMap(questionLinesOf(plan)),
    ...section("Decided", plan.decided, (decision) => `  ${decision.question} ${decision.answer}`),
    ...section("Tickets", plan.tickets, ticketLine),
    ...section("Answers from the workspace", plan.handoffs, (handoff) => handoffLine(plan, handoff)),
  ].join("\n");
}

function ticketText(project, ticket) {
  const blockers = ticket.blockedBy.map((blocker) => `${blocker.id} (${blocker.status})`).join(", ");
  return [
    `${ticket.title} (${ticket.id}) in ${project.name} (${project.id}): ${statusWords(ticket)}`,
    `Owner: ${ownerWords(ticket.owner)}`,
    `Waits for: ${blockers || "nothing"}`,
    ...(ticket.lastLog ? [`Last: ${ticket.lastLog.at} ${ticket.lastLog.text}`] : []),
    ...(ticket.doneWhen ? [`Done when: ${ticket.doneWhen}`] : []),
  ].join("\n");
}

function foundIn(project, id) {
  const plan = project.plans.find((candidate) => candidate.id === id);
  if (plan !== undefined) return planText(project, plan);
  const ticket = project.tickets.find((candidate) => candidate.id === id);
  return ticket === undefined ? undefined : ticketText(project, ticket);
}

const projectsOf = (workspace, projectId) => workspace.projects.filter((project) => projectId === undefined || project.id === projectId);

/**
 * The text answer: the overview of every project, or one plan or ticket by its id.
 * @param {Workspace} workspace @param {{ id?: string, projectId?: string }} [selection] @param {{ readOnly?: boolean }} [mode]
 */
export function workspaceText(workspace, selection = {}, mode = {}) {
  const projects = projectsOf(workspace, selection.projectId);
  if (projects.length === 0) return selection.projectId === undefined ? "No project folder was given." : `No project ${selection.projectId} in this workspace.`;
  if (selection.id === undefined) return [countLine({ ...workspace, projects }), ...projects.map((project) => projectText(project, mode.readOnly))].join("\n\n");
  const found = projects.map((project) => foundIn(project, selection.id)).filter((text) => text !== undefined);
  return found.length === 0 ? `No plan or ticket ${selection.id} on these boards.` : found.join("\n\n");
}
