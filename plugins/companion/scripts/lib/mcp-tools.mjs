// The companion's three MCP tools over the same view model and answer desk as the loopback page. `workspace` reads,
// `answer` is the inline view's own (hidden from the model), and `take_answer` takes exactly one queued answer by its
// code. None takes more than one, and none takes by project or plan alone.
import { APP_RESOURCE_URI } from "./app-document.mjs";
import { createAnswerDesk } from "./answer-desk.mjs";
import { checkoutWords, mayTakeHere } from "./checkout.mjs";
import { aboutWords } from "./discussions.mjs";
import { PICKUP_CODE, isDiscussion } from "./handoffs.mjs";
import { readProject } from "./project-reading.mjs";
import { ownerWords, pickupLine, workspaceText } from "./text-route.mjs";
import { buildWorkspace } from "./view-model.mjs";

const PROJECT_ID = { type: "string", pattern: "^p[0-9]+$", description: "A project's id as the workspace gives it, like p1. Never a path." };
const CODE_PATTERN = PICKUP_CODE.source;
const READ_ONLY = { outcome: "refused", reason: "read-only", message: "This companion was started read-only: it takes no answers and writes nothing." };

const WORKSPACE_TOOL = {
  name: "workspace",
  title: "Workspace",
  description:
    "The workspace over the selected projects: what is being worked on, the next action, what waits on the person and for which checkout (branch and worktree), what runs, what is blocked and why, and answers queued from the workspace by pickup code. Give an id for one plan or ticket. It reads only: it never takes a queued answer.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", description: "A plan or ticket id, like OR-S1 or OR-4. Leave out for the overview." }, project: PROJECT_ID },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
};

const ANSWER_TOOL = {
  name: "answer",
  title: "Queue an answer from the workspace view",
  description:
    "The workspace view's own: queues the person's answer to a plan as a handoff, queues their words about a question or a part of the plan as a discussion that answers nothing, or withdraws one no session took. Never called for the person.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["send", "discuss", "withdraw"] },
      project: PROJECT_ID,
      projectKey: { type: "string", description: "The project's key as the view showed it; a send is refused when it no longer matches the id." },
      ownerShown: { type: "string", description: "The owner's checkout as the view showed it; a send is refused when the plan's owner changed since." },
      plan: { type: "string" },
      round: { type: "string" },
      revision: { type: "string" },
      sendId: { type: "string" },
      answers: { type: "array", items: { type: "object", properties: { index: { type: "integer" }, letter: { type: "string" }, words: { type: "string" } }, required: ["index"] } },
      yes: { type: "boolean" },
      note: { type: "string" },
      about: { type: "object", properties: { index: { type: "integer" }, section: { type: "string" } }, description: "What a discussion is about: one open question by its index, or one part of the plan." },
      words: { type: "string", description: "A discussion's words, as the person wrote them." },
      pickupCode: { type: "string", pattern: CODE_PATTERN },
    },
    required: ["project"],
  },
};

const TAKE_TOOL = {
  name: "take_answer",
  title: "Take one queued answer",
  description:
    "Takes in one answer or discussion the person queued from the workspace, by its six-character pickup code, once, and returns it. Use it when the person says \"Take the companion answer <code>.\" It refuses an unknown code, one already taken, one whose plan changed since, and one addressed to another checkout. Taking records nothing on the board: write an answer's decisions on the board yourself afterwards, with the board's own tools. A discussion answers nothing: reply to the person's words in the conversation, and the question stays open until they answer it.",
  inputSchema: {
    type: "object",
    properties: { code: { type: "string", pattern: CODE_PATTERN, description: "One pickup code, as the page shows it." }, project: PROJECT_ID },
    required: ["code"],
    additionalProperties: false,
  },
};

const withUi = (tool, ui) => ({ ...tool, _meta: { ui: { resourceUri: APP_RESOURCE_URI, ...ui } } });

const textResult = (text, structuredContent, isError = false) => ({ content: [{ type: "text", text }], structuredContent, ...(isError ? { isError: true } : {}) });

const isText = (value) => typeof value === "string";

const selectionOf = (args) => ({ ...(isText(args.id) ? { id: args.id } : {}), ...(isText(args.project) ? { projectId: args.project } : {}) });

/** Whether this conversation may be offered the press that takes the answer here, and why, in words. */
function placeOf(handoff, here) {
  const offerHere = mayTakeHere(handoff.intendedOwner, here);
  if (!handoff.intendedOwner.known) return { offerHere, why: "No owner is on file for this plan, so a session in any checkout of the project may take it by its code." };
  if (offerHere) return { offerHere, why: `This companion runs in ${checkoutWords(here)}, the checkout it is addressed to. Which chat in that checkout is not recorded.` };
  return { offerHere, why: `It is addressed to ${checkoutWords(handoff.intendedOwner)}, and this companion runs in ${checkoutWords(here)}. Say the line in a session in the checkout it is addressed to.` };
}

const DISCUSSION_QUEUED = "It is a discussion: it answers nothing, and the question stays open.";

function queuedText(body, place) {
  const handoff = body.handoff;
  return [
    `Queued under ${handoff.pickupCode} in ${body.projectName}/${handoff.file}, for ${ownerWords(handoff.intendedOwner)}.`,
    ...(isDiscussion(handoff) ? [DISCUSSION_QUEUED] : []),
    place.why,
    `To take it in, say in that session: ${pickupLine(handoff.pickupCode)}`,
  ].join("\n");
}

function answerLines(answer) {
  return [
    `${answer.index}. ${answer.question}`,
    ...(answer.pick === undefined ? [] : [`   Picked ${answer.pick.letter}: ${answer.pick.label}`]),
    ...(answer.words === undefined ? [] : [`   In their words: ${answer.words}`]),
  ];
}

function receiptWords(receipt) {
  const where = `Taken at ${receipt.takenAt} from ${checkoutWords({ branch: receipt.byBranch, worktree: receipt.byWorktree })}.`;
  return receipt.ownerNotRecorded ? `${where} Its owner was not recorded, so it was taken here by its code.` : where;
}

/** A taken discussion says first that it is one, so the session replies to it and records no answer. */
function discussionTakenText({ handoff, plan, project }) {
  return [
    `Taken: ${handoff.pickupCode}, a discussion of ${plan.title} (${plan.id}) in ${project.name} (${project.id}).`,
    receiptWords(handoff.receipt),
    "This is a discussion, not an answer: nothing was answered, and the question is still open.",
    `About: ${aboutWords(handoff.about)}`,
    `In their words: ${handoff.words}`,
    "Reply to it in this conversation. Record no decision on the board from it: the plan's questions stay open until the person answers them.",
  ].join("\n");
}

function takenText(body) {
  const { handoff, plan, project } = body;
  if (isDiscussion(handoff)) return discussionTakenText(body);
  return [
    `Taken: ${handoff.pickupCode}, the answer to ${plan.title} (${plan.id}) in ${project.name} (${project.id}).`,
    receiptWords(handoff.receipt),
    "Answers:",
    ...handoff.answers.flatMap(answerLines),
    ...(handoff.yes === undefined ? [] : [`Build the proposed tickets: ${handoff.yes ? "yes" : "not yet"}`]),
    ...(handoff.note === undefined ? [] : [`Also: ${handoff.note}`]),
    "Record these on the board yourself, with the board's own tools: taking it recorded nothing there. The workspace reads it as recorded once the plan's file shows the answer.",
  ].join("\n");
}

const deskResult = (answer, describe) =>
  answer.body.outcome === "refused" ? textResult(answer.body.message, answer.body, true) : textResult(describe(answer.body), answer.body);

/**
 * @param {{ roots: string[], readOnly?: boolean, readingOptions?: import("./project-reading.mjs").ReadingOptions, now?: () => number }} options
 */
export function createCompanionTools({ roots, readOnly = false, readingOptions = {}, now = Date.now }) {
  const readWorkspace = () => buildWorkspace(roots.map((root) => readProject(root, readingOptions)), now());
  const desk = readOnly ? undefined : createAnswerDesk({ roots, readingOptions, now });

  function workspace(args) {
    const read = readWorkspace();
    return textResult(workspaceText(read, selectionOf(args), { readOnly: desk === undefined }), read);
  }

  function sendOrWithdraw(args) {
    if (args.action === "withdraw") return deskResult(desk.withdraw(args), (body) => `Withdrawn: ${body.handoff.pickupCode} is no longer queued.`);
    const answer = args.action === "discuss" ? desk.discuss(args) : desk.submit(args);
    if (answer.body.outcome === "refused") return deskResult(answer);
    const place = placeOf(answer.body.handoff, desk.checkoutHere(answer.body.handoff.projectId));
    return textResult(queuedText(answer.body, place), { ...answer.body, place });
  }

  const answer = (args) => (desk === undefined ? textResult(READ_ONLY.message, READ_ONLY, true) : sendOrWithdraw(args));

  const takeAnswer = (args) => (desk === undefined ? textResult(READ_ONLY.message, READ_ONLY, true) : deskResult(desk.take(args), takenText));

  return {
    readOnly: desk === undefined,
    /** @param {boolean} hasUi */
    list(hasUi) {
      return hasUi ? [withUi(WORKSPACE_TOOL, {}), withUi(ANSWER_TOOL, { visibility: ["app"] }), TAKE_TOOL] : [WORKSPACE_TOOL, TAKE_TOOL];
    },
    /** The handler of a tool listed for this client, or nothing. @param {string} name @param {boolean} hasUi */
    handlerOf(name, hasUi) {
      const handlers = { workspace, take_answer: takeAnswer, ...(hasUi ? { answer } : {}) };
      return Object.hasOwn(handlers, name) ? handlers[name] : undefined;
    },
  };
}
