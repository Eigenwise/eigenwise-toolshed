// One agent task, read like one application, under its feature's header. First the task's short name, one sentence
// of what it delivers and where it stands, said only from recorded facts. Then two columns: on the left the latest
// review and check with what done means one click away; on the right what it waits on and unlocks, by name, and its
// delivery as stages marked only from recorded facts. The filed title and text, the board's ids, the checkout, the raw
// status and the whole log are grouped once under Details, each id with a copy press.
import { columnOf, effectiveStateWord, everyTicket, stateWord, waitsOnOf } from "../board.js";
import { h } from "../dom.js";
import { blocksOf, spansOf } from "../filed-text.js";
import { checkoutWords, findTicket, unlocksByTicket } from "../model.js";
import { firstSentence } from "../prose.js";
import { ticketName } from "../parents.js";
import { filedText, spansDrawn } from "./filed.js";
import { capitalised } from "./presented.js";
import { routeHref, timeTag } from "./parts.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").TicketLine} TicketLine
 * @typedef {import("../model.js").Blocker} Blocker
 * @typedef {import("../model.js").Stage} Stage
 * @typedef {import("../model.js").Evidence} Evidence
 * @typedef {import("../dom.js").Nested} Nested
 * @typedef {{ back: () => void, copy?: (text: string) => void }} TicketActions
 * @typedef {{ isNarrow?: boolean }} TicketView
 */

/** A value to look up and copy, with its press. @param {string} value @param {TicketActions} actions */
export function copyable(value, actions) {
  return [h("code", { class: "copyable" }, value), actions.copy ? [" ", h("button", { type: "button", class: "copy", "aria-label": `Copy ${value}`, onclick: () => actions.copy?.(value) }, "Copy")] : null];
}

/** @param {string} term @param {Nested} value */
function fact(term, value) {
  return value ? [h("dt", { key: `t-${term}` }, term), h("dd", { key: `d-${term}` }, value)] : [];
}

/** A task named by its title, as a link; one not on this board says so. @param {Project} project @param {Blocker} blocker */
function taskLink(project, blocker) {
  const ticket = findTicket(project, blocker.id);
  if (!ticket) return h("span", { class: "missing" }, `${blocker.id}, not on this board`);
  return [h("a", { href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket)), ` (${effectiveStateWord(project, ticket)})`];
}

/** @param {Project} project @param {Blocker[]} blockers */
function taskLinks(project, blockers) {
  return blockers.flatMap((blocker, index) => (index === 0 ? [taskLink(project, blocker)] : ["; ", taskLink(project, blocker)]));
}

/** @type {Record<string, string>} */
const startedByWords = { person: "a person", session: "a session", unknown: "not recorded" };

/** @param {string | undefined} value @param {TicketActions} actions */
function copyableIfAny(value, actions) {
  return value ? copyable(value, actions) : null;
}

/** @param {TicketLine} ticket @param {TicketActions} actions */
function identityFacts(ticket, actions) {
  return [
    fact("Filed title", ticket.title),
    fact("What, as filed", ticket.whatFiled ? filedText(ticket.whatFiled) : null),
    fact("Task id", copyable(ticket.id, actions)),
    fact("Feature id", copyableIfAny(ticket.story, actions)),
    fact("Tracker key", copyableIfAny(ticket.issue, actions)),
    fact("Branch", copyableIfAny(ticket.owner.branch ?? ticket.branch, actions)),
    fact("Worktree", copyableIfAny(ticket.owner.worktree, actions)),
  ];
}

/** @param {TicketLine} ticket */
function progressFacts(ticket) {
  return [
    fact("Checkout", checkoutWords(ticket.owner)),
    fact("Pull request", ticket.pullRequest),
    fact("Started by", startedByWords[ticket.owner.startedBy] ?? ticket.owner.startedBy),
    fact("Raw status", h("code", null, ticket.status)),
  ];
}

/** Every line of the log, newest last as the board writes it, or the newest line when the whole log is not carried. @param {TicketLine} ticket @param {string} now */
function historyList(ticket, now) {
  const lines = ticket.history ?? (ticket.lastLog ? [ticket.lastLog] : []);
  if (lines.length === 0) return null;
  return h("ol", { class: "history" }, lines.map((line, index) => h("li", { key: `h-${index}` }, timeTag(line.at, now), line.at ? " " : null, spansDrawn(spansOf(line.text)))));
}

/** @param {TicketLine} ticket @param {string} now @param {TicketActions} actions */
function details(ticket, now, actions) {
  return h("details", { class: "details", key: "details" },
    h("summary", null, "Details: filed text, ids, checkout, status and history"),
    h("dl", { class: "facts" }, identityFacts(ticket, actions), progressFacts(ticket), fact("History", historyList(ticket, now))));
}

/** @param {TicketLine} ticket */
function doingWords(ticket) {
  return ticket.lastLog ? ["Being built. Last: ", firstSentence(ticket.lastLog.text)] : ["Being built."];
}

/** @type {Record<string, string>} */
const plainStateWords = {
  built: "Built. It waits for one combined review of the whole feature, not a review of its own.",
  "to-fix": "Built. The review found something to fix.",
  passed: "Built, and its review passed.",
  unreviewed: "Built. The board skipped a review of its own for it.",
  review: "Being reviewed on its own.",
  stopped: "Stopped: its last run ended without finishing, and nothing has started it again.",
  done: "Done.",
  proposed: "Proposed: not started yet.",
};

/**
 * The one thing that matters now for this task, in a line or two, in the person's words.
 * @param {Project} project @param {TicketLine} ticket
 */
export function ticketNextWords(project, ticket) {
  const column = columnOf(project, ticket);
  if (column === "yours") return ["Needs you: ", project.needsYou.find((item) => item.id === ticket.id)?.why ?? "an answer only you can give."];
  const blockers = waitsOnOf(ticket);
  if (column === "waiting" && blockers.length > 0) return ["Waits on ", ...taskLinks(project, blockers), "."];
  return restingWords(column, ticket);
}

/** @param {ReturnType<typeof columnOf>} column @param {TicketLine} ticket */
function restingWords(column, ticket) {
  if (column === "ready") return ["Ready to start: nothing in its way."];
  if (column === "doing") return doingWords(ticket);
  const words = column ? plainStateWords[column] : undefined;
  return [words ?? `${stateWord(ticket.status)[0].toUpperCase()}${stateWord(ticket.status).slice(1)}.`];
}

/** Where a task stands, said shortly, from its lane: its status and how its latest review ended since the last build. @type {Record<string, string>} */
const SHORT_STATE_WORDS = {
  proposed: "Proposed, not started yet.",
  ready: "Ready to start.",
  doing: "Being built.",
  built: "Built, waiting for one review of the whole feature.",
  "to-fix": "The review found something to fix.",
  passed: "Review passed.",
  unreviewed: "Built. Its own review was skipped.",
  review: "Being reviewed.",
  stopped: "Stopped: its last run ended without finishing.",
  done: "Done.",
};

/** Lanes of a task whose own work is finished, so the rest of the feature can be what it waits for. */
const OWN_WORK_FINISHED = new Set(["built", "passed", "unreviewed"]);
/** Lanes of a task not yet built, or built and not yet through a review. */
const NOT_THROUGH = new Set(["proposed", "waiting", "ready", "doing", "yours", "built", "to-fix", "review"]);

/** @param {Project} project @param {TicketLine} ticket */
function firstClause(project, ticket) {
  const column = columnOf(project, ticket);
  if (column === "yours" || column === "waiting") return ticketNextWords(project, ticket);
  return [SHORT_STATE_WORDS[column ?? ""] ?? `${capitalised(stateWord(ticket.status))}.`];
}

/** "Not merged yet." only once it is built and git says its branch is not in the default branch. @param {TicketLine} ticket */
function mergeClause(ticket) {
  const stage = (/** @type {Stage['stage']} */ name) => (ticket.stages ?? []).find((each) => each.stage === name)?.state;
  return stage("built") === "reached" && stage("merged") === "not-reached" ? " Not merged yet." : null;
}

/** "Waiting for the rest of the feature." only when its own work is finished and another task of it is recorded as not through. @param {Project} project @param {TicketLine} ticket */
function featureClause(project, ticket) {
  if (!ticket.story || !OWN_WORK_FINISHED.has(columnOf(project, ticket) ?? "")) return null;
  const others = everyTicket(project).filter((other) => other.story === ticket.story && other.id !== ticket.id);
  return others.some((other) => NOT_THROUGH.has(columnOf(project, other) ?? "")) ? " Waiting for the rest of the feature." : null;
}

/** Where it stands in plain words, each clause said only when the fact behind it is recorded. @param {Project} project @param {TicketLine} ticket */
function stateSentence(project, ticket) {
  return h("p", { class: "state-line", key: "state" }, firstClause(project, ticket), mergeClause(ticket), featureClause(project, ticket));
}

/** @param {Project} project @param {TicketLine} ticket @returns {Blocker[]} */
function unlockedBy(project, ticket) {
  return (unlocksByTicket(everyTicket(project)).get(ticket.id) ?? []).map((id) => ({ id, status: findTicket(project, id)?.status ?? "not-on-board" }));
}

/** One task per line: its name as a link, its state after it. @param {Project} project @param {Blocker} blocker */
function relatedLine(project, blocker) {
  const ticket = findTicket(project, blocker.id);
  if (!ticket) return h("li", { key: blocker.id }, h("span", { class: "missing" }, `${blocker.id}, not on this board`));
  return h("li", { key: blocker.id }, h("a", { href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket)), h("span", { class: "related-state" }, effectiveStateWord(project, ticket)));
}

/** @param {Project} project @param {string} label @param {Blocker[]} blockers */
function relatedList(project, label, blockers) {
  if (blockers.length === 0) return null;
  return h("div", { class: "related", key: label }, h("h3", { class: "related-label" }, label), h("ul", { class: "related-list" }, blockers.map((blocker) => relatedLine(project, blocker))));
}

/** What it waits on, what it came after, and what it unlocks: short lists by name, none when empty. @param {Project} project @param {TicketLine} ticket */
function relations(project, ticket) {
  const waiting = waitsOnOf(ticket);
  const waitingIds = new Set(waiting.map((blocker) => blocker.id));
  const lists = [relatedList(project, "Waits on", waiting), relatedList(project, "Comes after", ticket.blockedBy.filter((blocker) => !waitingIds.has(blocker.id))), relatedList(project, "Unlocks", unlockedBy(project, ticket))];
  return lists.some(Boolean) ? h("div", { class: "relations", key: "relations" }, lists) : null;
}

/** @type {Record<Stage['stage'], string>} */
// A tag holding the work may belong to another plugin or to a test, so the row says what git shows and claims no release.
const STAGE_NAMES = { built: "Built", reviewed: "Reviewed", committed: "Committed", merged: "Merged", released: "Tagged" };
/** @type {Record<Stage['state'], string>} */
const STAGE_STATE_WORDS = { reached: "yes", "not-reached": "not yet", unknown: "not known" };

/** @param {Stage} stage */
function stageStep(stage) {
  return h("li", { class: "stage", "data-state": stage.state, key: stage.stage },
    h("span", { class: "stage-mark", "aria-hidden": "true" }),
    h("span", { class: "stage-name" }, STAGE_NAMES[stage.stage]),
    h("span", { class: "stage-state" }, STAGE_STATE_WORDS[stage.state]));
}

/** @param {Stage} stage @param {string} now */
function stageFact(stage, now) {
  return [
    h("dt", { key: `t-${stage.stage}` }, `${STAGE_NAMES[stage.stage]}: ${STAGE_STATE_WORDS[stage.state]}`),
    h("dd", { key: `d-${stage.stage}` }, stage.fact.at ? [timeTag(stage.fact.at, now), " "] : null, spansDrawn(spansOf(stage.fact.text))),
  ];
}

/** Its delivery as stages in a row, each marked only from what is recorded, with what each rests on one press away. @param {TicketLine} ticket @param {string} now */
function deliveryStages(ticket, now) {
  const stages = ticket.stages ?? [];
  if (stages.length === 0) return null;
  return h("section", { class: "delivery-stages", "aria-labelledby": "stages-heading", key: "stages" },
    h("h2", { class: "level-label", id: "stages-heading" }, "Delivery"),
    h("ol", { class: "stages" }, stages.map(stageStep)),
    h("details", { class: "stage-facts" }, h("summary", null, "What each stage rests on"), h("dl", { class: "facts" }, stages.map((stage) => stageFact(stage, now)))));
}

const LONGEST_SHORT_ITEM = 120;
const MOST_SHORT_ITEMS = 3;

/** @param {import("../model.js").Span[][]} items */
function isShortList(items) {
  const lengthOf = (/** @type {import("../model.js").Span[]} */ spans) => spans.reduce((sum, span) => sum + ("code" in span ? span.code : span.text).length, 0);
  return items.length <= MOST_SHORT_ITEMS && items.every((spans) => lengthOf(spans) <= LONGEST_SHORT_ITEM);
}

/** @param {number} count */
const checksWord = (count) => `${count} ${count === 1 ? "check" : "checks"}`;

/** What done means, one click away: open only when it is short and the window is wide. @param {TicketLine} ticket @param {TicketView} view */
function doneWhenPart(ticket, view) {
  const items = ticket.doneWhenItems ?? blocksOf(ticket.doneWhen).map((block) => block.spans);
  if (items.length === 0) return null;
  const isOpen = !view.isNarrow && isShortList(items);
  return h("details", { class: "done-when-list", key: "done-when", ...(isOpen ? { open: true } : {}) },
    h("summary", null, h("span", { class: "disclosure-label" }, "Done when"), h("span", { class: "count" }, ` · ${checksWord(items.length)}`)),
    h("ul", { class: "criteria" }, items.map((spans, index) => h("li", { key: `c-${index}` }, spansDrawn(spans)))));
}

/** @type {Record<Evidence['kind'], string>} */
const EVIDENCE_WORDS = { check: "Checks run", "review-passed": "Review passed", "review-found-problems": "Review found something to fix", "review-skipped": "Review skipped" };

/** The latest of each kind is named plainly; how a review ended is said once, in the state line above it. */
const LATEST_WORDS = { check: "Latest check", review: "Latest review" };

/**
 * A recorded check or review: what it was and when, its first sentence, and the rest opened in place by "more".
 * @param {Evidence} entry @param {string} now @param {string} key @param {string} [label]
 */
function evidenceNote(entry, now, key, label) {
  const first = firstSentence(entry.text);
  const head = h("span", { class: "evidence-head" }, h("span", { class: "evidence-kind" }, label ?? EVIDENCE_WORDS[entry.kind]), " ", timeTag(entry.at, now));
  const firstLine = h("span", { class: "evidence-text" }, spansDrawn(spansOf(capitalised(first))));
  if (entry.text.trim() === first) return h("div", { class: "evidence-note", "data-kind": entry.kind, key }, head, firstLine);
  return h("details", { class: "evidence-note", "data-kind": entry.kind, key },
    h("summary", null, head, firstLine, h("span", { class: "more-word" }, "more")),
    h("p", { class: "evidence-rest" }, spansDrawn(spansOf(entry.text.trim().slice(first.length).trim()))));
}

/** The latest review and the latest check; the rest behind one closed disclosure. @param {TicketLine} ticket @param {string} now */
function evidencePart(ticket, now) {
  const evidence = ticket.evidence ?? [];
  const latest = [evidence.find((entry) => entry.kind !== "check"), evidence.find((entry) => entry.kind === "check")].filter((entry) => entry !== undefined);
  const earlier = evidence.filter((entry) => !latest.includes(entry));
  return h("section", { class: "evidence-part", "aria-labelledby": "evidence-heading", key: "evidence" },
    h("h2", { class: "level-label", id: "evidence-heading" }, "Latest review and check"),
    latest.length > 0 ? latest.map((entry, index) => evidenceNote(entry, now, `latest-${index}`, entry.kind === "check" ? LATEST_WORDS.check : LATEST_WORDS.review)) : h("p", { class: "quiet" }, "No check or review is recorded on its log yet."),
    earlier.length > 0 ? h("details", { class: "earlier" }, h("summary", null, `Earlier reviews and notes (${earlier.length})`), earlier.map((entry, index) => evidenceNote(entry, now, `earlier-${index}`))) : null);
}

/** What it delivers in one sentence: the authored outcome, else the first sentence of its filed What. @param {TicketLine} ticket */
function outcomeLine(ticket) {
  if (ticket.presented?.outcome) return h("p", { class: "task-what", key: "what" }, ticket.presented.outcome);
  return ticket.what ? h("p", { class: "task-what", key: "what" }, spansDrawn(ticket.what)) : null;
}

/**
 * A task's own question, where the person can read it in full. A task's question has no answer the page can queue,
 * so the page says plainly where it is answered, and offers nothing that would look like sending.
 * @param {Project} project @param {TicketLine} ticket
 */
function taskQuestion(project, ticket) {
  if (columnOf(project, ticket) !== "yours") return null;
  const asked = project.needsYou.find((item) => item.id === ticket.id)?.why;
  return h("section", { class: "task-question", "aria-labelledby": "task-question-heading", key: "question" },
    h("h3", { class: "level-label", id: "task-question-heading" }, "Asked of you"),
    h("p", { class: "ask" }, asked ? capitalised(asked) : "An answer only you can give."),
    h("p", { class: "quiet" }, `This page cannot send an answer to a task's question. Answer it in your own words in the session that has this task, naming it by its id, ${ticket.id}.`));
}

/**
 * @param {Project} project @param {TicketLine} ticket @param {string} now @param {TicketActions} actions @param {TicketView} [view]
 */
export function ticketDetail(project, ticket, now, actions, view = {}) {
  return h(
    "article",
    { class: "ticket opened task-page", "aria-labelledby": "task-title", key: `ticket-${ticket.id}` },
    h("h2", { id: "task-title", class: "task-title", tabindex: "-1", key: "title" }, ticketName(ticket)),
    outcomeLine(ticket),
    stateSentence(project, ticket),
    taskQuestion(project, ticket),
    h("div", { class: "task-columns", key: "columns" },
      h("div", { class: "task-proof" }, evidencePart(ticket, now), doneWhenPart(ticket, view)),
      h("aside", { class: "task-place", "aria-label": "What it depends on and how far it got" }, relations(project, ticket), deliveryStages(ticket, now))),
    details(ticket, now, actions),
  );
}

/** @param {Project} project @param {string} id @param {TicketActions} actions */
export function missingTicket(project, id, actions) {
  return h(
    "article",
    { class: "ticket opened", "aria-labelledby": "work-title" },
    h("h1", { id: "work-title", class: "work-title", tabindex: "-1" }, `That task is not on the board of ${project.name}`),
    h("p", { class: "quiet" }, `It may be on another board, or it was removed since this page last read the board. Its id: ${id}.`),
  );
}
