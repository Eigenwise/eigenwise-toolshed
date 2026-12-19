// The one view model every face of the companion draws: the page, the MCP App and the text answer. Pure: it takes what
// was read and the time, and returns a value. A field with nothing known is left out, never guessed.
import { createHash } from "node:crypto";
import { handoffFileShown } from "./handoff-files.mjs";
import { handoffStateOf } from "./handoffs.mjs";
import { logEntryOf, newestLogEntryOf, ownerOfPlan, ownerOfTicket } from "./ownership.mjs";
import { revisionOf, roundOf } from "./plan-revision.mjs";
import { presentationOf } from "./presentation.mjs";
import { isStopped } from "./stopped-work.mjs";
import { REVIEW_NOTE, doneWhenItemsOf, evidenceOf, historyOf, lastReviewNoteOf, stagesOf, whatOf } from "./task-facts.mjs";
import { hasPassedReviewInTheCheckout } from "./where-builds-ran.mjs";

/** @typedef {import("./ownership.mjs").Owner} Owner */
/** @typedef {import("./plugin-availability.mjs").Availability} Availability */
/** @typedef {{ kind: "plan" | "ticket", id: string, title: string, why: string, owner: Owner, since?: string }} Item */
/** @typedef {{ at: string, id: string, text: string }} Change */
/** @typedef {{ kind: "answer-plan" | "answer-ticket" | "open" | "none", id?: string, label: string }} Action */
/**
 * @typedef {{
 *   id: string, title: string, status: string, kind: string, mode: string, category: string, story?: string,
 *   branch?: string, pullRequest?: string, blockedBy: { id: string, status: string }[], waitsOn?: { id: string, status: string }[], owner: Owner,
 *   lastLog?: { at: string, text: string }, doneWhen?: string, issue?: string, reviewedWithStory?: true, reviewEnded?: "passed" | "found-problems" | "skipped",
 *   delivery?: import("./delivery-facts.mjs").DeliveryFacts, what?: import("./task-facts.mjs").Span[], doneWhenItems?: import("./task-facts.mjs").Span[][],
 *   evidence: import("./task-facts.mjs").Evidence[], stages: import("./task-facts.mjs").Stage[], history?: { at?: string, text: string }[],
 *   whatFiled?: string, presented?: import("./presentation.mjs").PresentedTask, stopped?: true
 * }} TicketLine
 */
/**
 * @typedef {{
 *   id: string, title: string, name: string, reference?: string, purpose?: string,
 *   state: "questions" | "awaits-yes" | "in-flight" | "done", owner: Owner, round: string,
 *   revision: string, answerSentFromBoard?: true, inShort: string, questions: import("./story-parts.mjs").Question[],
 *   decided: { question: string, answer: string, decidedBy: string }[], tickets: TicketLine[], path: string[],
 *   excerpts: import("./story-parts.mjs").Excerpt[], analysis: string, destination?: string, outOfScope?: string,
 *   handoffs: (import("./handoffs.mjs").HandoffView & { file: string })[],
 *   presentation?: import("./presentation.mjs").Presentation, presentationNote?: import("./presentation.mjs").PresentationNote
 * }} Plan
 */
/**
 * @typedef {{
 *   id: string, key: string, name: string, boardFound: boolean, boardUnreadable?: string, boardUnreadFiles?: string[], prefix?: string,
 *   plugins: { sidequest: Availability, quartermaster: Availability, observability: Availability, liveRules: Availability },
 *   focus: { objective: string | null, plan?: string, nextAction: Action | null },
 *   needsYou: Item[], running: Item[], ready: Item[], blocked: Item[], recent: Change[], plans: Plan[], tickets: TicketLine[],
 *   quartermaster?: import("./quartermaster-files.mjs").QuartermasterEvidence, usage?: import("./observability-files.mjs").UsageEvidence,
 *   rules?: import("./rules-files.mjs").RulesEvidence
 * }} Project
 */
/** @typedef {{ version: 1, generatedAt: string, projects: Project[] }} Workspace */

export const WORKSPACE_VERSION = 1;
const RECENT_LIMIT = 20;
const NOT_ON_BOARD = "not-on-board";
const CLOSED = new Set(["done", "dropped"]);
const BUILT = new Set(["done", "review"]);
const NOT_YET_OR_SET_ASIDE = new Set(["inbox", "done", "parked", "dropped"]);
const RUNNING = new Set(["doing", "review"]);
const QUESTION_LINE = /^Question:[ \t]*(\S.*)$/m;
const GOAL_LINE = /^Goal:\s*(.*?)(?:\s+Done\b.*)?$/m;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TICKET_ID = /^([A-Za-z]+)-\d+$/;
// A key another tracker gave, at the start of a title: ABC-123, then a colon, a dash or a space.
const TRACKER_KEY = /^([A-Z][A-Z0-9]*)-(\d+)(?:\s*[:\u2013\u2014-]\s*|\s+)(\S.*)$/;
const REVIEWED_WITH_STORY = /review skipped: reviewed with its story/;
const KEY_LENGTH = 12;

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const idNumber = (id) => Number(/(\d+)$/.exec(id)?.[1]) || 0;

const inIdOrder = (records) => [...records].sort((left, right) => idNumber(left.id) - idNumber(right.id));

const countWords = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

const isOpen = (ticket) => !CLOSED.has(ticket.status);

function boardContextOf(read) {
  const tickets = inIdOrder(read.board.tickets);
  const stories = inIdOrder(read.board.stories);
  return {
    config: read.board.config,
    settings: isPlainObject(read.board.config.settings) ? read.board.config.settings : {},
    tickets,
    stories,
    byId: new Map(tickets.map((ticket) => [ticket.id, ticket])),
    storiesAwaitingYes: new Set(stories.filter((story) => story.awaitsYes).map((story) => story.id)),
    worktrees: read.worktrees,
    delivery: read.delivery ?? {},
    handoffs: read.handoffs ?? [],
    presentations: read.presentations ?? {},
  };
}

const ticketsOfStory = (context, storyId) => context.tickets.filter((ticket) => ticket.story === storyId);

// A ticket filed under a plan that still waits for the person's yes is only proposed: it starts nothing yet.
const isProposed = (ticket, context) => ticket.story !== undefined && context.storiesAwaitingYes.has(ticket.story);

// The board's own word that this ticket's review was skipped because the whole story is reviewed once.
const isReviewedWithStory = (ticket) => ticket.status === "review" && REVIEWED_WITH_STORY.test(lastReviewNoteOf(ticket));

const REVIEW_ENDINGS = { pass: "passed", fail: "found-problems", failed: "found-problems", failure: "found-problems", skipped: "skipped" };

const hasOwnReview = (ticket) => ticket.status === "review" && !isReviewedWithStory(ticket);

// A review that ended, or that the board skipped, is no longer running; the log's last word on it since the build says which.
const reviewEndedOf = (ticket) => (hasOwnReview(ticket) ? REVIEW_ENDINGS[REVIEW_NOTE.exec(lastReviewNoteOf(ticket))?.[1]] : undefined);

const reviewEndedPartOf = (ticket) => (reviewEndedOf(ticket) === undefined ? {} : { reviewEnded: reviewEndedOf(ticket) });

const stoppedPartOf = (ticket) => (isStopped(ticket) ? { stopped: true } : {});

const reviewedWithStoryOf = (ticket) => (isReviewedWithStory(ticket) ? { reviewedWithStory: true } : {});

const isBlockerMet = (blocker, settings) =>
  blocker?.status === "done" || (blocker !== undefined && hasPassedReviewInTheCheckout(blocker, settings.worktrees));

const unmetBlockersOf = (ticket, context) => ticket.blockedBy.filter((id) => !isBlockerMet(context.byId.get(id), context.settings));

// A step of the person's own is theirs once it is past the inbox, not set aside, filed for real and every blocker is built.
const isPersonsTurn = (ticket, context) =>
  ticket.mode === "hitl" &&
  !NOT_YET_OR_SET_ASIDE.has(ticket.status) &&
  !isProposed(ticket, context) &&
  ticket.blockedBy.every((id) => BUILT.has(context.byId.get(id)?.status));

// An answer already sent from the board is with the session, so the ticket no longer waits on the person.
const waitsOnPerson = (ticket, context) => ticket.answerSent === undefined && (ticket.status === "needs-you" || isPersonsTurn(ticket, context));

const isReadyToStart = (ticket, context) =>
  ticket.status === "ready" && ticket.mode === "afk" && !isProposed(ticket, context) && unmetBlockersOf(ticket, context).length === 0;

const isBlocked = (ticket, context) => ticket.status === "ready" && !isProposed(ticket, context) && unmetBlockersOf(ticket, context).length > 0;

const isUnderWay = (ticket) => RUNNING.has(ticket.status) && !isReviewedWithStory(ticket) && reviewEndedOf(ticket) === undefined;

const isRunning = (ticket, context) => isUnderWay(ticket) && !waitsOnPerson(ticket, context);

const blockerOf = (id, context) => ({ id, status: context.byId.get(id)?.status ?? NOT_ON_BOARD });

const blockerWords = (blocker) => (blocker.status === NOT_ON_BOARD ? `${blocker.id}, which is not on the board` : `${blocker.id} (${blocker.status})`);

const onlyPresent = (record, keys) => Object.fromEntries(keys.filter((key) => record[key] !== undefined).map((key) => [key, record[key]]));

// The blockers the frontier still counts as in the way of an open ticket, so no page has to work that out again.
function waitsOnOf(ticket, context) {
  const unmet = isOpen(ticket) ? unmetBlockersOf(ticket, context) : [];
  return unmet.length === 0 ? {} : { waitsOn: unmet.map((id) => blockerOf(id, context)) };
}

/** @returns {TicketLine} */
function ticketLineOf(ticket, context) {
  const newest = newestLogEntryOf(ticket);
  const delivery = ticket.branch === undefined ? undefined : context.delivery[ticket.branch];
  return {
    ...onlyPresent(ticket, ["id", "title", "status", "kind", "mode", "category", "story", "branch", "issue", "pullRequest"]),
    ...reviewedWithStoryOf(ticket),
    ...reviewEndedPartOf(ticket),
    ...stoppedPartOf(ticket),
    blockedBy: ticket.blockedBy.map((id) => blockerOf(id, context)),
    ...waitsOnOf(ticket, context),
    owner: ownerOfTicket(ticket, context.worktrees),
    ...(newest === undefined ? {} : { lastLog: newest }),
    ...(ticket.doneWhen === "" ? {} : { doneWhen: ticket.doneWhen }),
    ...(delivery === undefined ? {} : { delivery }),
    ...whatOf(ticket),
    ...doneWhenItemsOf(ticket),
    evidence: evidenceOf(ticket),
    stages: stagesOf(ticket, delivery),
  };
}

/** @returns {Item} */
function ticketItemOf(ticket, context, why) {
  const newest = newestLogEntryOf(ticket);
  const owner = ownerOfTicket(ticket, context.worktrees);
  return { kind: "ticket", id: ticket.id, title: ticket.title, why, owner, ...(newest === undefined ? {} : { since: newest.at }) };
}

function whyTicketWaits(ticket) {
  const question = QUESTION_LINE.exec(ticket.forYou)?.[1];
  if (question !== undefined) return question.trim();
  return ticket.status === "needs-you" ? "waits on your answer" : "a step of yours, and its turn has come";
}

const whyRunning = (ticket) => (ticket.status === "review" ? "being reviewed" : "being built");

const whyBlocked = (ticket, context) => `waits on ${unmetBlockersOf(ticket, context).map((id) => blockerWords(blockerOf(id, context))).join(", ")}`;

function planStateOf(story, tickets) {
  if (story.questions.length > 0) return "questions";
  if (story.awaitsYes) return "awaits-yes";
  return tickets.length > 0 && !tickets.some(isOpen) ? "done" : "in-flight";
}

const isAnsweredFromTheBoard = (story) => story.decisionPicksSent !== undefined || story.playbackAnswerSent !== undefined;

const newestHandoffFirst = (left, right) => right.createdAt.localeCompare(left.createdAt);

/** Each answer queued from the workspace for this plan, with the state read from the board as it is now. */
function handoffsOf(plan, context) {
  return context.handoffs
    .filter((handoff) => handoff.planId === plan.id)
    .sort(newestHandoffFirst)
    .map((handoff) => ({ ...handoff, ...handoffStateOf(handoff, plan), file: handoffFileShown(handoff.pickupCode) }));
}

/** @returns {Plan} */
function planOf(story, context) {
  const plan = askedOf(story, context);
  const presentationRead = Object.hasOwn(context.presentations, plan.id) ? context.presentations[plan.id] : undefined;
  return { ...plan, handoffs: handoffsOf(plan, context), ...presentationOf(presentationRead, plan) };
}

/** The tracker key on file for a story, never one made up: at the start of its title, or the one issue its tickets share. */
function referenceOf(story, tickets, boardPrefix) {
  const key = TRACKER_KEY.exec(story.title);
  if (key !== null && key[1] !== boardPrefix) return { reference: `${key[1]}-${key[2]}`, name: key[3] };
  const issues = [...new Set(tickets.flatMap((ticket) => ticket.issue ?? []))];
  return issues.length === 1 ? { reference: issues[0], name: story.title } : { name: story.title };
}

/** What a plan is for, from the goal written in its short version, when that says more than the title. */
function purposeOf(story) {
  const goal = GOAL_LINE.exec(story.inShort)?.[1]?.trim();
  return goal && goal.toLowerCase() !== story.title.toLowerCase() ? { purpose: goal } : {};
}

function askedOf(story, context) {
  const tickets = ticketsOfStory(context, story.id);
  const named = referenceOf(story, tickets, prefixOf(context).prefix);
  return {
    id: story.id,
    title: story.title,
    ...named,
    name: named.name || story.id,
    ...purposeOf(story),
    state: planStateOf(story, tickets),
    owner: ownerOfPlan(tickets, context.worktrees),
    round: roundOf(story.questions),
    revision: revisionOf(story, tickets),
    ...(isAnsweredFromTheBoard(story) ? { answerSentFromBoard: true } : {}),
    inShort: story.inShort,
    questions: story.questions,
    decided: story.decisions.map(({ question, answer, decidedBy }) => ({ question, answer, decidedBy })),
    tickets: tickets.map((ticket) => ticketLineOf(ticket, context)),
    path: story.path,
    excerpts: story.excerpts,
    analysis: story.analysis,
    ...writtenParts(story),
  };
}

/** What the plan says it ends in and what it leaves out, each only when its file has the section. */
const writtenParts = (story) => Object.fromEntries([["destination", story.destination], ["outOfScope", story.outOfScope]].filter(([, text]) => Boolean(text)));

function whyPlanWaits(story, plan) {
  if (plan.state === "questions" && story.decisionPicksSent === undefined) return countWords(story.questions.length, "open question");
  if (plan.state === "awaits-yes" && story.playbackAnswerSent === undefined) return `waits for your yes on ${countWords(plan.tickets.length, "proposed ticket")}`;
  return undefined;
}

function planItemsOf(context, plans) {
  return context.stories.flatMap((story, index) => {
    const plan = plans[index];
    const why = whyPlanWaits(story, plan);
    const since = DAY.test(story.updated) ? { since: story.updated } : {};
    return why === undefined ? [] : [{ kind: "plan", id: plan.id, title: plan.title, why, owner: plan.owner, ...since }];
  });
}

function blockingCountOf(item, context) {
  if (item.kind === "plan") return Math.max(1, ticketsOfStory(context, item.id).filter(isOpen).length);
  return context.tickets.filter((ticket) => isOpen(ticket) && ticket.blockedBy.includes(item.id)).length;
}

// The item that holds up the most open work comes first; on a tie, the order the board lists them in.
function mostBlockingFirst(items, context) {
  return items
    .map((item) => ({ item, count: blockingCountOf(item, context) }))
    .sort((left, right) => right.count - left.count)
    .map((entry) => entry.item);
}

function needsYouOf(context, plans) {
  const ticketItems = context.tickets.filter((ticket) => waitsOnPerson(ticket, context)).map((ticket) => ticketItemOf(ticket, context, whyTicketWaits(ticket)));
  return mostBlockingFirst([...planItemsOf(context, plans), ...ticketItems], context);
}

const newestFirst = (items) => [...items].sort((left, right) => (right.since ?? "").localeCompare(left.since ?? ""));

function actionFor(item, plans) {
  if (item.kind === "ticket") return { kind: "answer-ticket", id: item.id, label: `Answer: ${item.title} (${item.id})` };
  const isAskingYes = plans.find((plan) => plan.id === item.id)?.state === "awaits-yes";
  const label = isAskingYes ? `Say yes to the plan or change it: ${item.title} (${item.id})` : `Answer ${item.why}: ${item.title} (${item.id})`;
  return { kind: "answer-plan", id: item.id, label };
}

/** @returns {Action} */
function nextActionOf(needsYou, ready, plans) {
  if (needsYou.length > 0) return actionFor(needsYou[0], plans);
  const next = ready[0];
  if (next === undefined) return { kind: "none", label: "Nothing waits on you and nothing is ready to start" };
  return { kind: "open", id: next.id, label: `Ready to start: ${next.title} (${next.id})` };
}

const planIdOfAction = (action, context) => (action.kind === "answer-plan" ? action.id : context.byId.get(action.id)?.story);

const latestActivityOf = (ticket) => newestLogEntryOf(ticket)?.at ?? "";

// The stories of open tickets, the one that moved last first: the work in hand even while nothing is running.
const storiesByLatestActivity = (context) =>
  context.tickets
    .filter((ticket) => isOpen(ticket) && ticket.story !== undefined)
    .sort((left, right) => latestActivityOf(right).localeCompare(latestActivityOf(left)))
    .map((ticket) => ticket.story);

// The plan the person is working on: the plan of the work that runs, else of the open work that moved last, else the
// plan the next action is about. A decision waiting in another plan does not become the work in hand by waiting.
function focusPlanOf(context, plans, running, nextAction) {
  const planIds = [...running.map((item) => context.byId.get(item.id)?.story), ...storiesByLatestActivity(context), planIdOfAction(nextAction, context)];
  return planIds.map((id) => plans.find((candidate) => candidate.id === id)).find((candidate) => candidate !== undefined && candidate.state !== "done");
}

// The plan is named beside its goal, so a reader can tell a next step in it from one elsewhere in the project.
function focusOf(plan, nextAction) {
  if (plan === undefined) return { objective: null, nextAction };
  return { objective: GOAL_LINE.exec(plan.inShort)?.[1] || plan.title, plan: plan.id, nextAction };
}

function recentOf(tickets) {
  const changes = tickets.flatMap((ticket) => ticket.log.flatMap((line) => onlyChange(ticket.id, logEntryOf(line))));
  return changes.reverse().sort((left, right) => right.at.localeCompare(left.at)).slice(0, RECENT_LIMIT);
}

const onlyChange = (id, entry) => (entry === undefined ? [] : [{ at: entry.at, id, text: entry.text }]);

function mostUsedPrefix(tickets) {
  const counts = new Map();
  for (const prefix of tickets.flatMap((ticket) => TICKET_ID.exec(ticket.id)?.[1] ?? [])) counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  return [...counts].sort((left, right) => right[1] - left[1])[0]?.[0];
}

function prefixOf(context) {
  const written = context.config.prefix;
  if (typeof written === "string" && written !== "") return { prefix: written.toUpperCase() };
  const mostUsed = mostUsedPrefix(context.tickets);
  return mostUsed === undefined ? {} : { prefix: mostUsed };
}

/** The authored name and outcome of each task whose plan's presentation covers it, by task id. */
function presentedTasksOf(plans) {
  return new Map(plans.flatMap((plan) => Object.entries(plan.presentation?.tasks ?? {})));
}

function withPresented(presented) {
  return (ticket) => (presented.has(ticket.id) ? { ...ticket, presented: presented.get(ticket.id) } : ticket);
}

// Task names live on the task lines, wherever a task is listed; the plan keeps only its own words.
function plansWithTaskNames(plans, presented) {
  return plans.map(({ presentation, ...plan }) => {
    const { tasks: _tasks, ...ownWords } = presentation ?? {};
    return { ...plan, ...(presentation === undefined ? {} : { presentation: ownWords }), tickets: plan.tickets.map(withPresented(presented)) };
  });
}

const fullWhatOf = (ticket) => (ticket.what === "" ? {} : { whatFiled: ticket.what });

function boardViewOf(context) {
  const plansRead = context.stories.map((story) => planOf(story, context));
  const presented = presentedTasksOf(plansRead);
  const plans = plansWithTaskNames(plansRead, presented);
  const needsYou = needsYouOf(context, plans);
  const running = newestFirst(context.tickets.filter((ticket) => isRunning(ticket, context)).map((ticket) => ticketItemOf(ticket, context, whyRunning(ticket))));
  const ready = context.tickets.filter((ticket) => isReadyToStart(ticket, context)).map((ticket) => ticketItemOf(ticket, context, "ready to start"));
  const blocked = context.tickets.filter((ticket) => isBlocked(ticket, context)).map((ticket) => ticketItemOf(ticket, context, whyBlocked(ticket, context)));
  const nextAction = nextActionOf(needsYou, ready, plans);
  const named = withPresented(presented);
  return {
    ...prefixOf(context),
    focus: focusOf(focusPlanOf(context, plans, running, nextAction), nextAction),
    needsYou: needsYou.map(named),
    running: running.map(named),
    ready: ready.map(named),
    blocked: blocked.map(named),
    recent: recentOf(context.tickets),
    plans,
    tickets: context.tickets.map((ticket) => ({ ...withPresented(presented)(ticketLineOf(ticket, context)), history: historyOf(ticket), ...fullWhatOf(ticket) })),
  };
}

const NO_BOARD_VIEW = { focus: { objective: null, nextAction: null }, needsYou: [], running: [], ready: [], blocked: [], recent: [], plans: [], tickets: [] };

/**
 * A short name for the project that stays the same whatever order the folders are given in: a hash of its main
 * checkout, so a page can keep what belongs to it without ever holding its path.
 */
export function projectKeyOf(read) {
  return createHash("sha256").update(read.mainCheckout ?? read.name).digest("base64url").slice(0, KEY_LENGTH);
}

const NOT_A_NAME_PART = /[^A-Za-z0-9-]+/;

/** The ticket a proposal's own target or evidence names, and only one that is on this board. */
function ticketNamedBy(proposal, ticketIds) {
  const words = [proposal.target, ...(proposal.evidence ?? [])].flatMap((text) => String(text).split(NOT_A_NAME_PART));
  return words.find((word) => ticketIds.has(word));
}

/** Proposals at summary level, each tied to a ticket only where what is on file names it. */
function quartermasterOf(read, tickets) {
  if (read.quartermaster === undefined) return {};
  const ticketIds = new Set(tickets.map((ticket) => ticket.id));
  const proposals = read.quartermaster.proposals.map((proposal) => {
    const { evidence: _evidence, ...summary } = proposal;
    const ticketId = ticketNamedBy(proposal, ticketIds);
    return ticketId === undefined ? summary : { ...summary, ticketId };
  });
  return { quartermaster: { ...read.quartermaster, proposals } };
}

const isBoardReadable = (board) => board.found && board.unreadable === undefined;

// A board that is there but could not be read shows no board and says why, so it never reads as one with nothing on it.
const unreadablePartOf = (board) => (board.unreadable === undefined ? {} : { boardUnreadable: board.unreadable });

// A file cut off inside its own header is named, so the rest of the board is read and never taken for the whole.
const unreadFilesPartOf = (board) => ((board.damagedFiles ?? []).length === 0 ? {} : { boardUnreadFiles: board.damagedFiles });

/** One project as the workspace shows it, under the id its place in the list gives it. @returns {Project} */
export function projectOf(read, index) {
  const view = isBoardReadable(read.board) ? boardViewOf(boardContextOf(read)) : structuredClone(NO_BOARD_VIEW);
  const evidence = { ...onlyPresent(read, ["usage", "rules"]), ...quartermasterOf(read, view.tickets) };
  const board = { boardFound: isBoardReadable(read.board), ...unreadablePartOf(read.board), ...unreadFilesPartOf(read.board) };
  return { id: `p${index + 1}`, key: projectKeyOf(read), name: read.name, ...board, plugins: read.plugins, ...evidence, ...view };
}

/**
 * Projects are named by an opaque id in the order they were given, never by their path.
 * @param {import("./project-reading.mjs").ProjectRead[]} projectsRead @param {number} now @returns {Workspace}
 */
export function buildWorkspace(projectsRead, now) {
  return { version: WORKSPACE_VERSION, generatedAt: new Date(now).toISOString(), projects: projectsRead.map(projectOf) };
}
