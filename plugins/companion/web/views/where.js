// The words that name each level: the project, then the feature or ticket (the parent), then its agent tasks. The
// names beside them are what reads.
import { h } from "../dom.js";

export const PROJECT_LABEL = "Project";
export const PARENT_LABEL = "Feature / Ticket";
export const TASKS_LABEL = "Agent tasks";

/** @param {string} text */
export function levelLabel(text) {
  return h("span", { class: "level-label" }, text);
}
