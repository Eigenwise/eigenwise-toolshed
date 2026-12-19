// A discussion the person opens from the workspace: their own words about one open question or one section of a plan,
// for the plan's own session to reply to. It is a handoff of its own kind and never an answer: it carries no pick, the
// question stays open, and nothing on the board is read as answered by it. Pure: values in, values out.
import { DISCUSSION_KIND, DISCUSSION_VERSION, intendedOwnerOf, ownerMoved, refused, sendIdProblem, wordsOf, writtenQuestion } from "./handoffs.mjs";

/** The parts of a plan a discussion can be about, by the id the page sends; the heading is the companion's own. */
export const PLAN_SECTIONS = new Map([
  ["whole", "The plan as a whole"],
  ["outcome", "What it is for"],
  ["approach", "The approach and why"],
  ["evidence", "Evidence and code"],
  ["settled", "What is settled"],
  ["open", "What is still open"],
  ["steps", "The steps"],
  ["verification", "How it is checked"],
  ["exclusions", "What is left out"],
]);

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const NO_ABOUT = "Say what the discussion is about: one open question or one section of the plan.";

function questionAbout(plan, index) {
  const question = plan.questions.find((candidate) => candidate.index === index);
  if (question === undefined) return { problem: `Question ${String(index)} is not open on ${plan.id}.` };
  return { about: { index: question.index, question: writtenQuestion(question) } };
}

function sectionAbout(section) {
  const heading = PLAN_SECTIONS.get(String(section));
  return heading === undefined ? { problem: NO_ABOUT } : { about: { section: String(section), heading } };
}

/** What the discussion is about, read against the plan as it is now, never from words the page sent. */
function aboutOf(plan, about) {
  if (!isPlainObject(about)) return { problem: NO_ABOUT };
  return about.index === undefined ? sectionAbout(about.section) : questionAbout(plan, about.index);
}

/** @returns {{ about?: import("./handoffs.mjs").DiscussionAbout, words?: string, problem?: string }} */
function contentOf(plan, request) {
  const read = aboutOf(plan, request.about);
  if (read.problem !== undefined) return read;
  const words = wordsOf(request.words);
  return words === undefined ? { problem: "Nothing to discuss yet: write your question or what you would do instead." } : { about: read.about, words };
}

const planMoved = (plan, request) =>
  request.round === plan.round && request.revision === plan.revision
    ? undefined
    : refused(409, "plan-moved", `${plan.id} changed since you wrote this. Nothing was sent and your words are kept: read the plan again, then discuss.`);

const DISCUSSION_CHECKS = [sendIdProblem, planMoved, ownerMoved];

/** @returns {import("./handoffs.mjs").Discussion} */
function newDiscussion({ plan, projectId, request, now, pickupCode }, content) {
  return {
    version: DISCUSSION_VERSION,
    kind: DISCUSSION_KIND,
    sendId: request.sendId,
    pickupCode,
    projectId,
    planId: plan.id,
    round: plan.round,
    revision: plan.revision,
    intendedOwner: intendedOwnerOf(plan.owner),
    about: content.about,
    words: content.words,
    createdAt: new Date(now).toISOString(),
  };
}

/**
 * Whether a Discuss queues a new discussion, returns the one it already made, or is refused, and why. The same send id
 * twice is the same discussion. Any number of discussions may wait beside one answer: none of them answers anything.
 * @param {{ plan: import("./handoffs.mjs").PlanAsked, projectId: string, request: Record<string, unknown>, handoffs: import("./handoffs.mjs").HandoffView[], now: number, pickupCode: string }} context
 */
export function decideDiscussion(context) {
  const same = context.handoffs.find((handoff) => handoff.sendId === context.request.sendId);
  if (same !== undefined) return { outcome: "existing", handoff: same };
  const refusal = DISCUSSION_CHECKS.map((check) => check(context.plan, context.request)).find((found) => found !== undefined);
  if (refusal !== undefined) return refusal;
  const content = contentOf(context.plan, context.request);
  return content.problem === undefined ? { outcome: "created", handoff: newDiscussion(context, content) } : refused(400, "not-a-discussion", content.problem);
}

/** What a discussion is about, in words. @param {import("./handoffs.mjs").DiscussionAbout} about */
export const aboutWords = (about) => ("index" in about ? `question ${about.index}, "${about.question}"` : `the plan's part "${about.heading}"`);
