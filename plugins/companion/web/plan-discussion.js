// Which part of a plan each section of its reading is discussed as. The parts read first share one press for the plan
// as a whole, so the page stays quiet; a section not named here has no press. The ids and headings are the ones the
// companion accepts for a discussion about a plan (scripts/lib/discussions.mjs), which a test holds them to.

/** @typedef {{ section: string, heading: string }} PlanPart */

/** @type {Map<string, PlanPart>} */
const DISCUSSED_AS = new Map([
  ["whole", { section: "whole", heading: "The plan as a whole" }],
  ["rationale", { section: "approach", heading: "The approach and why" }],
  ["steps", { section: "steps", heading: "The steps" }],
  ["evidence", { section: "evidence", heading: "Evidence and code" }],
  ["left-out", { section: "exclusions", heading: "What is left out" }],
]);

/** The part of the plan a section of its reading is discussed as; nothing for a section with no press. @param {string} sectionKey */
export const planPartDiscussedAt = (sectionKey) => DISCUSSED_AS.get(sectionKey);

/** Every section of the reading that has a press, with its part. */
export const discussedSections = () => [...DISCUSSED_AS];
