// Takes an answer or a discussion sent from the page, or its withdrawal, for one project named by its id, and a
// session's take of one queued handoff by its code. It reads that project fresh, decides by the rules in handoffs.mjs and taking.mjs, and
// writes only in the project's handoff folder: never a board file.
import { randomBytes } from "node:crypto";
import { checkoutHolding } from "./checkout.mjs";
import { handoffExists, handoffFileShown, removeHandoff, removeReceipt, writeHandoff, writeReceipt } from "./handoff-files.mjs";
import { decideDiscussion } from "./discussions.mjs";
import { PICKUP_CODE, decideSubmission, decideWithdrawal, pickupCodeFrom } from "./handoffs.mjs";
import { readProject } from "./project-reading.mjs";
import { decideTake } from "./taking.mjs";
import { projectOf } from "./view-model.mjs";

/** @typedef {{ status: number, body: Record<string, unknown> }} DeskAnswer */

const PROJECT_ID = /^p(\d+)$/;
const CODE_BYTES = 6;

function projectIndexOf(id, count) {
  const index = Number(PROJECT_ID.exec(String(id))?.[1]) - 1;
  return index >= 0 && index < count ? index : undefined;
}

// A page names the project by its id and by the key it was shown under; when the two part, the folders moved under it.
const isAnotherProject = (found, request) => found !== undefined && typeof request.projectKey === "string" && request.projectKey !== found.project.key;

function freshCode(taken) {
  let code = pickupCodeFrom(randomBytes(CODE_BYTES));
  while (taken.has(code)) code = pickupCodeFrom(randomBytes(CODE_BYTES));
  return code;
}

/** @returns {DeskAnswer} */
const refusal = (status, reason, message) => ({ status, body: { outcome: "refused", reason, message } });

/** @returns {DeskAnswer} */
function answerOf(decision) {
  const { status, ...body } = decision;
  return { status, body };
}

const withdrawnWords = (code) => `${code} was withdrawn before it was taken. Nothing was taken.`;

const handoffsOfProject = (project) => project.plans.flatMap((plan) => plan.handoffs);

const holdsCode = (code) => (found) => found.read.handoffs.some((handoff) => handoff.pickupCode === code);

function codeProblem(request) {
  if (typeof request.code !== "string" || !PICKUP_CODE.test(request.code)) return refusal(400, "not-a-code", "Give one pickup code: six letters and digits, as the page shows it.");
  return undefined;
}

/** The one project whose folder holds the code, or why there is not exactly one. */
function projectHoldingCode(candidates, code) {
  const holding = candidates.filter(holdsCode(code));
  if (holding.length === 0) return { refusal: refusal(404, "no-such-handoff", `No answer is queued under ${code} in the projects this companion reads.`) };
  if (holding.length > 1) return { refusal: refusal(409, "code-in-two-projects", `${code} is queued in ${holding.map((found) => found.project.id).join(" and ")}. Give the project too.`) };
  return { found: holding[0] };
}

/** What a take returns: the answers as given, so the session writes the board itself. */
function takenAnswer(found, handoff, receipt) {
  const plan = found.project.plans.find((candidate) => candidate.id === handoff.planId);
  const taken = { ...handoff, receipt, state: "taken", file: handoffFileShown(handoff.pickupCode) };
  return { status: 200, body: { outcome: "taken", project: { id: found.project.id, name: found.project.name }, plan: { id: plan.id, title: plan.title }, handoff: taken } };
}

/**
 * @param {{
 *   roots: string[], readingOptions?: import("./project-reading.mjs").ReadingOptions,
 *   now?: () => number, onWritten?: (projectId: string) => void
 * }} options
 */
export function createAnswerDesk({ roots, readingOptions = {}, now = Date.now, onWritten = () => {} }) {
  function projectAt(index) {
    const read = readProject(roots[index], readingOptions);
    return { index, read, project: projectOf(read, index) };
  }

  function projectNamed(id) {
    const index = projectIndexOf(id, roots.length);
    return index === undefined ? undefined : projectAt(index);
  }

  const checkoutOf = (found) => checkoutHolding(found.read.worktrees, roots[found.index]);

  function takeDecision(found, code) {
    const handoff = found.read.handoffs.find((candidate) => candidate.pickupCode === code);
    if (handoff === undefined) return { decision: { outcome: "refused", status: 409, reason: "withdrawn", message: withdrawnWords(code) } };
    const plan = found.project.plans.find((candidate) => candidate.id === handoff.planId);
    return { handoff, decision: decideTake({ handoff, plan, here: checkoutOf(found), now: now() }) };
  }

  // A withdraw that removed the handoff after the receipt was written wins: the receipt goes and nothing was taken.
  function takenOrWithdrawn(found, handoff, receipt) {
    const folder = found.read.handoffFolder;
    if (!handoffExists(folder, handoff.pickupCode)) {
      removeReceipt(folder, handoff.pickupCode);
      return refusal(409, "withdrawn", withdrawnWords(handoff.pickupCode));
    }
    onWritten(found.project.id);
    return takenAnswer(found, handoff, receipt);
  }

  function takeFrom(found, code) {
    const { handoff, decision } = takeDecision(found, code);
    if (decision.outcome === "refused") return answerOf(decision);
    if (writeReceipt(found.read.handoffFolder, code, decision.receipt)) return takenOrWithdrawn(found, handoff, decision.receipt);
    // Another take wrote the receipt first: read again, so the refusal says when and where.
    const again = takeDecision(projectAt(found.index), code).decision;
    return again.outcome === "refused" ? answerOf(again) : refusal(409, "already-taken", `${code} was already taken. An answer is taken once.`);
  }

  const candidatesFor = (request) => (request.project === undefined ? roots.map((_root, index) => projectAt(index)) : [projectNamed(request.project) ?? []].flat());

  function keep(decision, found) {
    if (decision.outcome === "refused") return answerOf(decision);
    if (decision.outcome === "existing") return { status: 200, body: { outcome: "existing", projectName: found.project.name, handoff: decision.handoff } };
    writeHandoff(found.read.handoffFolder, decision.handoff);
    onWritten(found.project.id);
    const handoff = { ...decision.handoff, state: "queued", file: handoffFileShown(decision.handoff.pickupCode) };
    return { status: 201, body: { outcome: "created", projectName: found.project.name, handoff } };
  }

  /** The plan a send names, in the project it was shown under, with what a decision needs; or why there is none. */
  function sendContext(request) {
    const found = projectNamed(request.project);
    if (isAnotherProject(found, request)) return { refusal: refusal(409, "project-moved", "The project shown above Send is not the one under that id any more. Nothing was queued; your draft is kept.") };
    const plan = found?.project.plans.find((candidate) => candidate.id === request.plan);
    if (plan === undefined) return { refusal: refusal(404, "no-such-plan", "That plan is not on this board. Nothing was queued.") };
    const pickupCode = freshCode(new Set(found.read.handoffs.map((handoff) => handoff.pickupCode)));
    return { found, context: { plan, projectId: found.project.id, request, handoffs: handoffsOfProject(found.project), now: now(), pickupCode } };
  }

  /** @param {Record<string, unknown>} request @param {(context: object) => object} decide @returns {DeskAnswer} */
  function decideAndKeep(request, decide) {
    const sent = sendContext(request);
    return sent.refusal ?? keep(decide(sent.context), sent.found);
  }

  return {
    /** @param {Record<string, unknown>} request @returns {DeskAnswer} */
    submit(request) {
      return decideAndKeep(request, decideSubmission);
    },

    /** Queues the person's words about a question or a part of a plan as a discussion: never an answer. @param {Record<string, unknown>} request @returns {DeskAnswer} */
    discuss(request) {
      return decideAndKeep(request, decideDiscussion);
    },

    /** @param {Record<string, unknown>} request @returns {DeskAnswer} */
    withdraw(request) {
      const found = projectNamed(request.project);
      if (found === undefined) return refusal(404, "no-such-project", "That project is not in this workspace.");
      const decision = decideWithdrawal(handoffsOfProject(found.project), request.pickupCode);
      if (decision.outcome === "refused") return answerOf(decision);
      removeHandoff(found.read.handoffFolder, decision.handoff.pickupCode);
      onWritten(found.project.id);
      return { status: 200, body: { outcome: "withdrawn", handoff: { ...decision.handoff, state: "withdrawn" } } };
    },

    /**
     * Takes exactly the one handoff under the code, once, and writes its receipt. There is no take of more than one.
     * @param {Record<string, unknown>} request `{ code, project? }` @returns {DeskAnswer}
     */
    take(request) {
      const problem = codeProblem(request);
      if (problem !== undefined) return problem;
      const holding = projectHoldingCode(candidatesFor(request), request.code);
      return holding.refusal ?? takeFrom(holding.found, request.code);
    },

    /** The checkout this companion runs in for a project, or nothing when git lists none. @param {string} projectId */
    checkoutHere(projectId) {
      const found = projectNamed(projectId);
      return found === undefined ? undefined : checkoutOf(found);
    },
  };
}
