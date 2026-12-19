// What the other plugins left in a project, drawn only where they left something. A plugin with nothing here is one
// sentence in a single list, never an empty panel.
import { h } from "../dom.js";
import { eyebrow, timeTag } from "./parts.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Availability} Availability
 * @typedef {import("../model.js").TicketLine} TicketLine
 * @typedef {import("../model.js").Fact} Fact
 */

/** @type {Record<Availability['loaded'], string>} */
const LOADED_WORDS = { yes: "loaded", no: "not loaded", unknown: "whether a session loaded it cannot be seen from here" };

/** @param {Availability} availability */
function dataWords(availability) {
  if (!availability.enabledHere) return availability.hasData ? "only earlier data is here" : "";
  return availability.hasData ? "has data here" : "nothing written here yet";
}

/**
 * Each fact once, from the fields alone: the reader's note only says again what they say.
 * @param {Availability} availability
 */
export function availabilityWords(availability) {
  if (!availability.installed) return availability.hasData ? "not installed, only earlier data is here" : "not installed";
  const state = availability.enabledHere ? `installed, ${LOADED_WORDS[availability.loaded]}` : "installed, switched off in this project";
  return [state, dataWords(availability)].filter(Boolean).join("; ");
}

/** @type {{ key: keyof Project['plugins'], name: string, part: string }[]} */
const pluginParts = [
  { key: "sidequest", name: "Sidequest", part: "the board: plans, tickets and what waits on you" },
  { key: "quartermaster", name: "Quartermaster", part: "setup proposals" },
  { key: "observability", name: "Observability", part: "usage" },
  { key: "liveRules", name: "Live rules", part: "project rules" },
];

/** @param {number} count @param {string} noun */
const countWords = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** @param {string} name @param {Availability} availability @param {import("../dom.js").Nested} body */
function panel(name, availability, body) {
  return h("section", { class: "evidence", key: `evidence-${name}`, "aria-label": name }, h("h3", null, name), h("p", { class: "quiet" }, availabilityWords(availability)), body);
}

/** @param {NonNullable<Project["quartermaster"]>} evidence */
function hasNothingOpen(evidence) {
  return evidence.proposals.length === 0 && !evidence.round;
}

/** @param {Project} project */
function proposalsPanel(project) {
  const evidence = project.quartermaster;
  if (!evidence || hasNothingOpen(evidence)) return null;
  const statuses = Object.entries(evidence.byStatus);
  const round = evidence.round;
  return panel("Quartermaster", project.plugins.quartermaster, [
    statuses.length > 0 ? h("ul", { class: "proposal-statuses" }, statuses.map(([status, count]) => h("li", { key: status }, `${status}: ${count}`))) : null,
    h("ul", { class: "proposals" }, evidence.proposals.map((proposal) => h("li", { key: proposal.id }, h("span", { class: "id" }, proposal.id), ` ${proposal.kind} for ${proposal.target}, ${proposal.status}, ${proposal.created}`))),
    round ? h("p", null, `A round is open at ${round.stage}: ${round.answered} of ${countWords(round.findings, "finding")} answered.`) : null,
  ]);
}

/** @param {Project} project @param {string} now */
function usagePanel(project, now) {
  const sessions = project.usage?.sessions ?? [];
  if (sessions.length === 0) return null;
  return panel("Usage", project.plugins.observability, h("ul", { class: "sessions" }, sessions.map((entry) =>
    h("li", { key: entry.session }, `Session ${entry.session.slice(0, 8)}: last turn `, timeTag(entry.lastTurnAt, now), `, model ${entry.model}, ${countWords(entry.turns, "turn")}`))));
}

/** @param {Project} project */
function rulesPanel(project) {
  const rules = project.rules;
  if (!rules) return null;
  const line = (label, names) => (names.length > 0 ? h("p", { key: label }, `${countWords(names.length, label)}: ${names.join(", ")}`) : null);
  return panel("Live rules", project.plugins.liveRules, [line("path rule", rules.pathRules), line("prompt rule", rules.promptRules)]);
}

/** @param {Project} project @param {boolean[]} drawn whether each of quartermaster, observability and live rules got a panel */
function absentLines(project, drawn) {
  const shown = new Set([...(project.boardFound ? ["sidequest"] : []), ...["quartermaster", "observability", "liveRules"].filter((_, index) => drawn[index])]);
  return pluginParts
    .filter((plugin) => !shown.has(plugin.key))
    .map((plugin) => h("li", { key: plugin.key }, h("span", { class: "source-name" }, plugin.name), ` (${plugin.part}): ${availabilityWords(project.plugins[plugin.key])}`));
}

/** @param {Project} project @param {string} now */
export function evidenceSection(project, now) {
  const all = [proposalsPanel(project), usagePanel(project, now), rulesPanel(project)];
  const panels = all.filter(Boolean);
  const absent = absentLines(project, all.map(Boolean));
  return h(
    "section",
    { class: "sources", "aria-labelledby": "sources-heading" },
    eyebrow("Where this comes from", "sources-heading"),
    panels,
    absent.length > 0 ? h("ul", { class: "source-list" }, absent) : null,
  );
}

const FACT_WORDS = { yes: "yes", no: "no", unknown: "not known" };

/** Committed, merged and released, each yes, no or not known. @param {TicketLine} ticket */
export function deliverySection(ticket) {
  if (!ticket.delivery) return null;
  const { committed, merged, released } = ticket.delivery;
  /** @type {[string, Fact][]} */
  const rows = [["Committed", committed], ["Merged", merged], ["Tagged", released]];
  return h("dl", { class: "facts delivery" }, rows.flatMap(([term, value]) => [h("dt", { key: `t-${term}` }, term), h("dd", { key: `d-${term}` }, FACT_WORDS[value])]));
}
