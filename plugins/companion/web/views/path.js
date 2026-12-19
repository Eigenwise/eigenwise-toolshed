// A plan's agent tasks as one compact path: one line per task by its name with its state as a word, the tasks of a step
// side by side, and above each step what it waits on, by name.
import { h } from "../dom.js";
import { pathSteps, stepLinks } from "../active-work.js";
import { effectiveStateWord } from "../board.js";
import { findTicket } from "../model.js";
import { ticketName } from "../parents.js";
import { routeHref } from "./parts.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("../model.js").TicketLine} TicketLine
 * @typedef {import("../model.js").Blocker} Blocker
 * @typedef {import("../active-work.js").StepLink} StepLink
 * @typedef {import("../dom.js").Child} Child
 */

/** @param {Child[]} parts @param {string} between */
function joined(parts, between) {
  return parts.flatMap((part, index) => (index === 0 ? [part] : [between, part]));
}

/** @param {Project} project @param {Blocker} blocker */
function blockerLink(project, blocker) {
  const ticket = findTicket(project, blocker.id);
  if (!ticket) return h("span", { class: "missing" }, "a task not on this board");
  return h("a", { href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket));
}

/** @param {Project} project @param {TicketLine[]} step @param {TicketLine[]} tickets */
function stepLinkLine(project, step, tickets) {
  const links = stepLinks(step, tickets);
  if (links.length === 0) return null;
  const after = [...new Map(links.flatMap((link) => link.after).map((blocker) => [blocker.id, blocker])).values()];
  return h("p", { class: "step-after" }, "after ", joined(after.map((blocker) => blockerLink(project, blocker)), "; "));
}

/**
 * @param {Project} project @param {TicketLine} ticket @param {Set<string>} freed
 */
function ticketLine(project, ticket, freed) {
  const isFreed = freed.has(ticket.id);
  return h(
    "li",
    { class: isFreed ? "ticket-row is-freed" : "ticket-row", key: ticket.id },
    h("a", { class: "ticket-link", href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket)),
    h("span", { class: "ticket-state" }, isFreed ? "can start once answered" : effectiveStateWord(project, ticket)),
  );
}

/**
 * @param {Project} project
 * @param {Plan} plan
 * @param {{ freed?: Set<string> }} [options] tasks to mark as ones answering lets start
 */
export function ticketPath(project, plan, options = {}) {
  const freed = options.freed ?? new Set();
  const steps = pathSteps(plan.tickets);
  return h(
    "ol",
    { class: "path", "aria-label": `${plan.tickets.length} tasks in ${steps.length} steps` },
    steps.map((step, index) => h(
      "li",
      { class: "step", key: `step-${index}` },
      h("span", { class: "step-number", "aria-hidden": "true" }, String(index + 1)),
      h("div", { class: "step-body" },
        stepLinkLine(project, step, plan.tickets),
        h("ul", { class: "step-tickets" }, step.map((ticket) => ticketLine(project, ticket, freed)))),
    )),
  );
}
