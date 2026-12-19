// A plan read for its page, in the order a person needs it: what it ends in, what is still open, what is settled and
// how the result will be checked; then the rationale and approach as written, the alternatives, the steps, the code
// and evidence, what is left out and every decision with who made it. Each part comes from a section the plan's file
// has, cut only at its own headings and labels, never reworded. A part with nothing on file is absent. Pure.
import { paragraphsOf } from "./prose.js";

/**
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {import("./prose.js").Paragraph} Paragraph
 * @typedef {{ heading?: string, text: string }} Written
 * @typedef {{ kind: 'prose', text: string } | { kind: 'code', lines: string }} Piece
 * @typedef {{ text: string, place?: string, after?: string }} PathStop
 * @typedef {{
 *   outcome: Paragraph[], proof: Written[], rationale: Written[], alternatives: Written[], stepsWritten: Written[]
 * }} PlanReading
 */

/** The labels and headings a plan names its proof by. */
const PROOF = /^(proof|verification|verified by|checked by|how it is (checked|proven|verified)|done you can check)$/i;
const ALTERNATIVES = /^(options|alternatives( considered)?)$/i;
const STEPS = /^(steps|slices)$/i;
const SUBHEADING = /^###\s+(.+?)\s*$/;
const DONE_YOU_CAN_CHECK = /Done you can check:\s*([^\n]+?[.!?])(?=\s|$)/;

/** @param {string | undefined} label */
function isProofLabel(label) {
  return PROOF.test((label ?? "").trim());
}

/**
 * A text cut at its `###` headings: what comes before the first one, then each heading with what follows it.
 * @param {string | undefined} text @returns {Written[]}
 */
export function subsectionsOf(text) {
  /** @type {{ heading?: string, lines: string[] }[]} */
  const parts = [{ lines: [] }];
  for (const line of (text ?? "").split("\n")) {
    const heading = SUBHEADING.exec(line)?.[1];
    if (heading === undefined) parts[parts.length - 1].lines.push(line);
    else parts.push({ heading, lines: [] });
  }
  return parts.map((part) => ({ heading: part.heading, text: part.lines.join("\n").trim() })).filter((part) => part.heading !== undefined || part.text !== "");
}

/** @param {Written[]} parts @param {RegExp} pattern */
function partsNamed(parts, pattern) {
  return parts.filter((part) => pattern.test(part.heading ?? ""));
}

/**
 * Prose and fenced code, in their order: code keeps its lines exactly as written.
 * @param {string} text @returns {Piece[]}
 */
export function piecesOf(text) {
  return text.split(/^```[^\n]*$/m).map((chunk, index) => (index % 2 === 1 ? { kind: "code", lines: chunk.replace(/^\s*\n|\n\s*$/g, "") } : { kind: "prose", text: chunk.trim() }))
    .filter((piece) => piece.kind === "code" || piece.text !== "");
}

/** The proof the plan names: labelled paragraphs of its destination and short version, and an analysis heading for it. @param {Plan} plan @param {Written[]} analysis */
function proofOf(plan, analysis) {
  const labelled = [...paragraphsOf(plan.destination), ...paragraphsOf(plan.inShort)].filter((paragraph) => isProofLabel(paragraph.label));
  const written = [...labelled.map((paragraph) => ({ text: paragraph.text })), ...analysis.filter((part) => isProofLabel(part.heading))];
  return written.length > 0 ? written : proofInsideShortVersion(plan);
}

/** The short version opens with a goal and one example of done to check, often in one paragraph with it. @param {Plan} plan */
function proofInsideShortVersion(plan) {
  const sentence = DONE_YOU_CAN_CHECK.exec(plan.inShort ?? "")?.[1];
  return sentence ? [{ text: sentence }] : [];
}

/** @param {Written} part */
function isOtherPart(part) {
  return !isProofLabel(part.heading) && !ALTERNATIVES.test(part.heading ?? "") && !STEPS.test(part.heading ?? "");
}

/**
 * Every part of a plan's written sections, sorted by what it is for.
 * @param {Plan} plan @returns {PlanReading}
 */
export function planReading(plan) {
  const analysis = subsectionsOf(plan.analysis);
  const shortVersion = plan.inShort ? [{ heading: "In short", text: plan.inShort }] : [];
  return {
    outcome: paragraphsOf(plan.destination).filter((paragraph) => !isProofLabel(paragraph.label)),
    proof: proofOf(plan, analysis),
    rationale: [...shortVersion, ...analysis.filter(isOtherPart)],
    alternatives: partsNamed(analysis, ALTERNATIVES),
    stepsWritten: partsNamed(analysis, STEPS),
  };
}

const PLACE = /\(([^()\s]+:\d+)\)/;

/**
 * One stop on the path through the code, with its file and line apart, as the board writes it: `what (file:line) note`.
 * @param {string} step @returns {PathStop}
 */
export function pathStopOf(step) {
  const place = PLACE.exec(step);
  if (!place) return { text: step };
  return { text: step.slice(0, place.index).trim(), place: place[1], after: step.slice(place.index + place[0].length).trim() };
}

/** @param {Plan} plan */
export function pathStopsOf(plan) {
  const steps = Array.isArray(plan.path) ? plan.path : (plan.path ?? "").split("\n").filter(Boolean);
  return steps.map(pathStopOf);
}

/** @type {Record<string, string>} */
const DECIDED_BY = { human: "Decided by a person", default: "Taken by default" };

/** Who made a decision, in words, as the board records it. @param {string} decidedBy */
export function decidedByWords(decidedBy) {
  return DECIDED_BY[decidedBy] ?? `Decided by ${decidedBy}`;
}
