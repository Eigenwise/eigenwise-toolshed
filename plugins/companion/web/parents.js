// The three levels in names: a project, its parents (the board's plans, plus the tasks filed under none), and each
// parent's agent tasks. Names come from the titles on file, never an id unless there is no title. Pure.
import { newestActivityOf, plansBeingBuilt } from "./active-work.js";
import { UNASSIGNED, boardColumns, everyTicket, parentIdOf } from "./board.js";
import { findPlan } from "./model.js";

/**
 * @typedef {import("./model.js").Project} Project
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {import("./model.js").TicketLine} TicketLine
 * @typedef {import("./model.js").Item} Item
 * @typedef {import("./board.js").Column} Column
 * @typedef {{
 *   id: string, name: string, reference?: string, purpose?: string, plan?: Plan, columns: Column[],
 *   decisions: Item[], runningNow: TicketLine[], waitingOnTask: number, total: number
 * }} ParentSummary
 */

export const UNASSIGNED_NAME = "Tasks with no feature";

/** A name longer than this is cut at a word, to sit on one or two lines. */
const LONGEST_NAME = 80;
/** The part before a colon is a name only when it says something on its own. */
const SHORTEST_HEAD = 12;

/** @param {string} text */
function cutAtWord(text) {
  if (text.length <= LONGEST_NAME) return text;
  const cut = text.slice(0, LONGEST_NAME + 1).replace(/\s+\S*$/, "");
  return `${cut}…`;
}

/**
 * A title as a short name and the rest of it, by cutting only: a title with a clear subtitle after a colon is named by
 * the part before it; one without is cut at a word to fit. The words are never rewritten.
 * @param {string} title @returns {{ name: string, subtitle?: string }}
 */
export function splitTitle(title) {
  const at = title.indexOf(": ");
  const head = at > 0 ? title.slice(0, at).trim() : "";
  const rest = at > 0 ? title.slice(at + 2).trim() : "";
  if (head.length >= SHORTEST_HEAD && rest !== "") return { name: cutAtWord(head), subtitle: rest };
  return { name: cutAtWord(title) };
}

/** A plan's full title on file, without a tracker key, or its id only when it has no title. @param {Plan} plan */
export function planTitle(plan) {
  return plan.name || plan.title || plan.id;
}

/** A plan's short name: the one its authored presentation gives, else cut from its title. @param {Plan} plan */
export function planName(plan) {
  return plan.presentation?.name ?? splitTitle(planTitle(plan)).name;
}

/** What a plan is for, in a sentence or two: its authored summary, else the goal on file. @param {Plan} plan */
export function planPurpose(plan) {
  return plan.presentation?.summary ?? plan.purpose;
}

/** A task's short name: the one its feature's presentation gives, else cut from its title, else its id. @param {TicketLine | Item} ticket */
export function ticketName(ticket) {
  if (ticket.presented?.name) return ticket.presented.name;
  return ticket.title ? splitTitle(ticket.title).name : ticket.id;
}

/**
 * A parent's name in its project: the short name, unless cutting would give it the name of another parent there, and
 * then its whole title, so look-alike features never read as one.
 * @param {Project} project @param {string} parentId
 */
export function parentName(project, parentId) {
  if (parentId === UNASSIGNED) return UNASSIGNED_NAME;
  const plan = findPlan(project, parentId);
  if (!plan) return parentId;
  const short = planName(plan);
  const isShared = project.plans.some((other) => other !== plan && planName(other) === short && planTitle(other) !== planTitle(plan));
  return isShared ? planTitle(plan) : short;
}

/** The parent an item waiting on the person belongs to: a plan is its own parent. @param {Project} project @param {Item} item */
export function parentOfItem(project, item) {
  if (item.kind === "plan") return item.id;
  const ticket = everyTicket(project).find((each) => each.id === item.id);
  return ticket ? parentIdOf(project, ticket) : UNASSIGNED;
}

/** @param {Project} project @param {string} parentId */
export function decisionsOf(project, parentId) {
  return project.needsYou.filter((item) => parentOfItem(project, item) === parentId);
}

/** @param {Plan | undefined} plan @returns {{ purpose?: string }} */
function purposePart(plan) {
  const purpose = plan ? planPurpose(plan) : undefined;
  return purpose ? { purpose } : {};
}

/** @param {Project} project @param {string} parentId @returns {ParentSummary} */
function summaryOf(project, parentId) {
  const plan = parentId === UNASSIGNED ? undefined : findPlan(project, parentId);
  const columns = boardColumns(project, parentId);
  const lane = (/** @type {string} */ key) => columns.find((column) => column.key === key)?.tickets ?? [];
  return {
    id: parentId,
    name: parentName(project, parentId),
    ...(plan?.reference ? { reference: plan.reference } : {}),
    ...purposePart(plan),
    ...(plan ? { plan } : {}),
    columns,
    decisions: decisionsOf(project, parentId),
    runningNow: lane("doing"),
    waitingOnTask: lane("waiting").length,
    total: columns.reduce((sum, column) => sum + column.tickets.length, 0),
  };
}

/** @param {Plan} plan */
const isOpenPlan = (plan) => plan.state !== "done";

/**
 * Every parent of a project in the order a person looks for them: the ones being built, then the ones waiting on the
 * person, then the other open ones by their newest activity, and the tasks with no feature last. Finished ones apart.
 * @param {Project} project
 * @returns {{ open: ParentSummary[], finished: ParentSummary[] }}
 */
export function parentSummaries(project) {
  const building = plansBeingBuilt(project);
  const asking = project.plans.filter((plan) => !building.includes(plan) && isOpenPlan(plan) && decisionsOf(project, plan.id).length > 0);
  const rest = project.plans.filter((plan) => isOpenPlan(plan) && !building.includes(plan) && !asking.includes(plan)).sort((left, right) => newestActivityOf(right).localeCompare(newestActivityOf(left)));
  const unassigned = summaryOf(project, UNASSIGNED);
  const open = [...building, ...asking, ...rest].map((plan) => summaryOf(project, plan.id));
  return {
    open: unassigned.total > 0 ? [...open, unassigned] : open,
    finished: project.plans.filter((plan) => !isOpenPlan(plan)).map((plan) => summaryOf(project, plan.id)),
  };
}

/**
 * A parent's tasks counted by lane in words, empty lanes left out: "2 being built · 7 built, awaiting one combined review".
 * @param {Column[]} columns
 */
export function countsInWords(columns) {
  const parts = columns.filter((column) => column.tickets.length > 0).map((column) => `${column.tickets.length} ${column.word}`);
  return parts.length > 0 ? parts.join(" · ") : "No tasks yet";
}

/** @param {number} count @param {string} noun */
export function counted(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
