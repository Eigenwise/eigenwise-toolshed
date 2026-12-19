// Where the person is needed, counted once for every face: the overview page, the inline view and the text summary.
// A feature waits for you only when a decision or a review of your own is pending in it, as the board counts what
// waits on you. An automatic retry, an agent's own review, work that waits on another task and a proposed task are
// not that, so they never mark a feature. A feature whose run stopped with nothing asked reads stopped, and asks
// nothing. A board that could not be read reads unavailable, never quiet. Quartermaster's proposals are counted apart
// and never as waiting. Pure: values in, values out.
import { everyTicket, parentIdOf } from "./board.js";
import { counted, parentOfItem, parentSummaries } from "./parents.js";

/**
 * @typedef {import("./model.js").Workspace} Workspace
 * @typedef {import("./model.js").Project} Project
 * @typedef {'waits' | 'stopped' | 'quiet'} Signal
 * @typedef {{ id: string, name: string, signal: Signal }} FeatureRow
 * @typedef {'unavailable' | 'no-board' | 'empty' | 'features'} BoardState
 * @typedef {{ project: Project, board: BoardState, features: FeatureRow[], waiting: number, observations: number }} ProjectAttention
 * @typedef {{ projects: ProjectAttention[], waiting: number, unavailable: number }} WorkspaceAttention
 */

/** @type {Record<Signal, string>} */
export const SIGNAL_WORDS = { waits: "Waiting for you", stopped: "Stopped", quiet: "No action needed" };

/** Each feature with something of the person's own pending, once however much is pending in it. @param {Project} project */
function waitingFeatures(project) {
  return new Set(project.needsYou.map((item) => parentOfItem(project, item)));
}

/** @param {Project} project */
function stoppedFeatures(project) {
  return new Set(everyTicket(project).filter((ticket) => ticket.stopped === true).map((ticket) => parentIdOf(project, ticket)));
}

/** @param {string} featureId @param {Set<string>} waiting @param {Set<string>} stopped @returns {Signal} */
function signalOf(featureId, waiting, stopped) {
  if (waiting.has(featureId)) return "waits";
  return stopped.has(featureId) ? "stopped" : "quiet";
}

/** @param {Project} project @param {FeatureRow[]} features @returns {BoardState} */
function boardStateOf(project, features) {
  if (project.boardUnreadable !== undefined) return "unavailable";
  if (!project.boardFound) return "no-board";
  return features.length === 0 ? "empty" : "features";
}

/** @param {Project} project @returns {FeatureRow[]} */
function featureRows(project) {
  const waiting = waitingFeatures(project);
  const stopped = stoppedFeatures(project);
  return parentSummaries(project).open.map((parent) => ({ id: parent.id, name: parent.name, signal: signalOf(parent.id, waiting, stopped) }));
}

/** One project's open features, each with its one signal, and how many wait for the person. @param {Project} project @returns {ProjectAttention} */
export function projectAttention(project) {
  const features = project.boardFound ? featureRows(project) : [];
  const waiting = features.filter((feature) => feature.signal === "waits").length;
  return { project, board: boardStateOf(project, features), features, waiting, observations: project.quartermaster?.proposals.length ?? 0 };
}

/** Every project's attention, the features waiting for the person summed, and the boards that could not be read. @param {Workspace} workspace @returns {WorkspaceAttention} */
export function workspaceAttention(workspace) {
  const projects = workspace.projects.map(projectAttention);
  const sum = (/** @type {(each: ProjectAttention) => number} */ count) => projects.reduce((total, each) => total + count(each), 0);
  return { projects, waiting: sum((each) => each.waiting), unavailable: sum((each) => (each.board === "unavailable" ? 1 : 0)) };
}

/** The heading's count in words. @param {number} waiting */
export function waitingWords(waiting) {
  if (waiting === 0) return "Nothing waits for you";
  return waiting === 1 ? "1 feature waits for you" : `${waiting} features wait for you`;
}

/** Said beside the count when a board went unread, so the count is never taken for the whole. @param {number} unavailable */
export function unavailableWords(unavailable) {
  if (unavailable === 0) return "";
  return `${unavailable === 1 ? "1 board" : `${unavailable} boards`} could not be read, so nothing in ${unavailable === 1 ? "it" : "them"} is counted.`;
}

/** @type {Record<Exclude<BoardState, 'features'>, (project: Project) => string>} */
const BOARD_WORDS = {
  unavailable: (project) => `Unavailable: ${project.boardUnreadable}.`,
  "no-board": () => "No board in this project.",
  empty: () => "Nothing open on its board.",
};

/** What a project with no feature row says instead, by why it has none. @param {ProjectAttention} attention */
export function boardWords(attention) {
  return attention.board === "features" ? "" : BOARD_WORDS[attention.board](attention.project);
}

/** Said in a project whose board has a file that could not be read, so its rows are never taken for the whole. @param {Project} project */
export function unreadFilesWords(project) {
  const files = project.boardUnreadFiles ?? [];
  if (files.length === 0) return "";
  return `${files.length === 1 ? "1 file" : `${files.length} files`} on this board could not be read, so what ${files.length === 1 ? "it holds" : "they hold"} is not counted: ${files.join(", ")}.`;
}

/** Quartermaster's proposals for the project, as one quiet line. @param {number} observations */
export function observationWords(observations) {
  return observations === 0 ? "" : `Quartermaster: ${counted(observations, "proposal")} for this project`;
}
