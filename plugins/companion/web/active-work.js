// The work being built now, and the shape of a plan's tickets as steps. Pure: values in, values out.
import { findPlan, openHandoffOf } from "./model.js";

/**
 * @typedef {import("./model.js").Project} Project
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {import("./model.js").TicketLine} TicketLine
 * @typedef {import("./model.js").Blocker} Blocker
 * @typedef {import("./model.js").Item} Item
 * @typedef {{ ticketIds: string[], after: Blocker[] }} StepLink
 */

const BEING_WORKED = new Set(["doing", "review"]);

/** The newest time anything on this plan was seen to happen, as written on file. @param {Plan} plan */
export function newestActivityOf(plan) {
  const times = plan.tickets.flatMap((ticket) => [ticket.lastLog?.at, ticket.owner.lastActivity]);
  return [...times, plan.owner.lastActivity].filter((time) => typeof time === "string").sort().at(-1) ?? "";
}

/** @param {Plan} plan */
function isBeingBuilt(plan) {
  return plan.state !== "done" && plan.tickets.some((ticket) => BEING_WORKED.has(ticket.status));
}

/**
 * The plans with a ticket running or in review, the one with the newest activity first.
 * @param {Project} project
 */
export function plansBeingBuilt(project) {
  return project.plans.filter(isBeingBuilt).sort((left, right) => newestActivityOf(right).localeCompare(newestActivityOf(left)));
}

/**
 * Each ticket's step: 0 when nothing in the plan comes before it, else one past the latest ticket it waits for.
 * @param {TicketLine[]} tickets
 * @returns {Map<string, number>}
 */
function stepNumbers(tickets) {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  /** @type {Map<string, number>} */
  const steps = new Map();
  /** @param {TicketLine} ticket @param {Set<string>} seen @returns {number} */
  const stepOf = (ticket, seen) => {
    const known = steps.get(ticket.id);
    if (known !== undefined) return known;
    const before = ticket.blockedBy.flatMap((blocker) => byId.get(blocker.id) ?? []).filter((other) => !seen.has(other.id));
    const step = Math.max(-1, ...before.map((other) => stepOf(other, new Set([...seen, ticket.id])))) + 1;
    steps.set(ticket.id, step);
    return step;
  };
  tickets.forEach((ticket) => stepOf(ticket, new Set([ticket.id])));
  return steps;
}

/**
 * The plan's tickets as steps: the tickets of one step can run side by side, each step waits on an earlier one.
 * @param {TicketLine[]} tickets
 * @returns {TicketLine[][]}
 */
export function pathSteps(tickets) {
  const steps = stepNumbers(tickets);
  /** @type {TicketLine[][]} */
  const grouped = [];
  for (const ticket of tickets) {
    const step = steps.get(ticket.id) ?? 0;
    grouped[step] = [...(grouped[step] ?? []), ticket];
  }
  return grouped.filter(Boolean);
}

/**
 * What a ticket waits on that is worth a word: a ticket in this plan, or one outside it that is not done.
 * @param {TicketLine} ticket @param {Set<string>} inPlan
 */
function blockersShown(ticket, inPlan) {
  return ticket.blockedBy.filter((blocker) => inPlan.has(blocker.id) || blocker.status !== "done");
}

/**
 * What the tickets of one step wait on, tickets that wait on the same ones together.
 * @param {TicketLine[]} step @param {TicketLine[]} tickets
 * @returns {StepLink[]}
 */
export function stepLinks(step, tickets) {
  const inPlan = new Set(tickets.map((ticket) => ticket.id));
  /** @type {Map<string, StepLink>} */
  const links = new Map();
  for (const ticket of step) {
    const after = blockersShown(ticket, inPlan);
    const key = after.map((blocker) => blocker.id).join(",");
    const link = links.get(key) ?? { ticketIds: [], after };
    link.ticketIds.push(ticket.id);
    links.set(key, link);
  }
  return [...links.values()].filter((link) => link.after.length > 0);
}

/**
 * The state a ticket is drawn with: waiting when the server lists it as held up by another ticket, else its status.
 * @param {Project} project @param {TicketLine} ticket
 */
export function pathState(project, ticket) {
  const isHeld = ticket.status === "blocked" || project.blocked.some((item) => item.id === ticket.id);
  return isHeld ? "waiting" : ticket.status;
}

/** @param {number} count @param {string} noun */
function counted(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** @param {Plan} plan */
function planWaitWords(plan) {
  if (openHandoffOf(plan)) return "answer queued";
  if (plan.state === "awaits-yes") return "waits for your yes";
  return counted(plan.questions.length, "question");
}

/**
 * What waits, in a few words: the count of questions, a yes, or that an answer is already queued.
 * @param {Project} project @param {Item} item
 */
export function waitWords(project, item) {
  if (item.kind === "ticket") return "1 question";
  const plan = findPlan(project, item.id);
  return plan ? planWaitWords(plan) : item.why;
}

/** @param {Plan} plan */
function planActionWords(plan) {
  const queued = openHandoffOf(plan);
  if (queued) return `See the answer queued under ${queued.pickupCode}`;
  if (plan.state === "awaits-yes") return "Say yes or change it";
  return `Answer ${counted(plan.questions.length, "question")}`;
}

/**
 * The act and its count, never the title again: the title stands once beside it.
 * @param {Project} project @param {Item} item
 */
export function actionWords(project, item) {
  if (item.kind === "ticket") return "Answer the question";
  const plan = findPlan(project, item.id);
  return plan ? planActionWords(plan) : `Open ${item.id}`;
}

/**
 * The items waiting on the person, those still asking first and those with an answer already queued after.
 * @param {Project} project
 */
export function waitingInOrder(project) {
  const isQueued = (/** @type {Item} */ item) => {
    const plan = item.kind === "plan" ? findPlan(project, item.id) : undefined;
    return Boolean(plan && openHandoffOf(plan));
  };
  return [...project.needsYou.filter((item) => !isQueued(item)), ...project.needsYou.filter(isQueued)];
}
