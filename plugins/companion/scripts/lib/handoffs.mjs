// An answer given in the workspace, addressed to the main session that owns the plan. What one holds, whether a send
// makes one, and which state it is in, each from what is on file. Pure: values in, values out.

export const HANDOFF_VERSION = 1;
// A discussion is a handoff of its own kind, at a version a reader that knows only answers leaves alone, so no
// companion ever takes one as an answer.
export const DISCUSSION_VERSION = 2;
export const DISCUSSION_KIND = "discussion";
export const PICKUP_CODE = /^[A-HJ-NP-Z2-9]{6}$/;
// No 0, O, 1 or I, so a code read aloud or retyped from a screen comes out the same.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const SEND_ID = /^[A-Za-z0-9_-]{8,64}$/;
const WORDS_LIMIT = 4000;
const FIRST_LETTER = 65;
const OPEN_STATES = new Set(["queued", "taken"]);
const UNTAKEN_STATES = new Set(["queued", "stale"]);
const ANSWERABLE_STATES = new Set(["questions", "awaits-yes"]);

/**
 * @typedef {{ known: boolean, branch?: string, worktree?: string, basis: "observed" | "inferred" | "unknown" }} IntendedOwner
 * @typedef {{ index: number, question: string, pick?: { letter: string, label: string }, words?: string }} Answer
 * @typedef {{ takenAt: string, byBranch?: string, byWorktree?: string, ownerNotRecorded?: true }} Receipt
 * @typedef {{
 *   version: 1, sendId: string, pickupCode: string, projectId: string, planId: string, round: string, revision: string,
 *   intendedOwner: IntendedOwner, answers: Answer[], yes?: boolean, note?: string, createdAt: string, receipt?: Receipt
 * }} Handoff
 * @typedef {"queued" | "taken" | "recorded" | "answered-differently" | "withdrawn" | "stale"} HandoffState
 * @typedef {{ question: string, answer: string }} RecordedAnswer
 * @typedef {{ index: number, question: string } | { section: string, heading: string }} DiscussionAbout
 * @typedef {{
 *   version: 2, kind: "discussion", sendId: string, pickupCode: string, projectId: string, planId: string, round: string,
 *   revision: string, intendedOwner: IntendedOwner, about: DiscussionAbout, words: string, createdAt: string, receipt?: Receipt
 * }} Discussion
 * @typedef {(Handoff | Discussion) & { state: HandoffState, recorded?: RecordedAnswer[] }} HandoffView
 * @typedef {{
 *   id: string, state: string, round: string, revision: string, answerSentFromBoard?: true,
 *   owner: import("./ownership.mjs").Owner, questions: import("./story-parts.mjs").Question[],
 *   decided: { question: string, answer: string }[]
 * }} PlanAsked
 * @typedef {{ outcome: "refused", status: number, reason: string, message: string, pickupCode?: string }} Refusal
 */

/** @param {Uint8Array} bytes six or more random bytes */
export const pickupCodeFrom = (bytes) => Array.from(bytes.subarray(0, CODE_LENGTH), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");

const letterOf = (position) => String.fromCharCode(FIRST_LETTER + position);

/** The answers a question offers, lettered as the view letters them: A is the recommended one, then the others. */
export function choicesOf(question) {
  const others = question.options.map((option, position) => ({ letter: letterOf(position + 1), label: option.label }));
  return question.recommended.length === 0 ? others : [{ letter: "A", label: question.recommended.join("; ") }, ...others];
}

export const writtenQuestion = (question) => (question.topic === undefined ? question.question : `${question.topic}: ${question.question}`);

/** @returns {Refusal} */
export const refused = (status, reason, message, extra = {}) => ({ outcome: "refused", status, reason, message, ...extra });

const isText = (value) => typeof value === "string";

/** The person's own words, trimmed and kept to a length, or nothing when there are none. */
export function wordsOf(value) {
  const words = isText(value) ? value.trim() : "";
  return words === "" ? undefined : words.slice(0, WORDS_LIMIT);
}

function answerFor(question, given) {
  const pick = choicesOf(question).find((choice) => choice.letter === given?.letter);
  const words = wordsOf(given?.words);
  if (pick === undefined && words === undefined) return [];
  return [{ index: question.index, question: writtenQuestion(question), ...(pick === undefined ? {} : { pick }), ...(words === undefined ? {} : { words }) }];
}

const givenAnswersOf = (request) => (Array.isArray(request.answers) ? request.answers.filter((given) => given !== null && typeof given === "object") : []);

function unofferedProblem(plan, given) {
  const question = plan.questions.find((candidate) => candidate.index === given.index);
  if (question === undefined) return `Question ${given.index} is not open on ${plan.id}.`;
  const isOffered = given.letter === undefined || choicesOf(question).some((choice) => choice.letter === given.letter);
  return isOffered ? undefined : `Answer ${given.letter} is not offered for question ${given.index}.`;
}

function questionAnswersOf(plan, request) {
  const given = givenAnswersOf(request);
  const problem = given.map((one) => unofferedProblem(plan, one)).find(isText);
  if (problem !== undefined) return { problem };
  return { answers: plan.questions.flatMap((question) => answerFor(question, given.find((one) => one.index === question.index))) };
}

function yesOf(plan, request) {
  if (plan.state !== "awaits-yes") return {};
  return typeof request.yes === "boolean" ? { yes: request.yes } : { problem: "Say yes or not yet before sending." };
}

const hasContent = (content) => content.answers.length > 0 || content.yes !== undefined || content.note !== undefined;

/** What a send says, read against the plan as it is now, never from labels the page sent. */
export function answerContentOf(plan, request) {
  const questions = questionAnswersOf(plan, request);
  const yes = yesOf(plan, request);
  const problem = questions.problem ?? yes.problem;
  if (problem !== undefined) return { problem };
  const note = wordsOf(request.note);
  const content = { answers: questions.answers, ...yes, ...(note === undefined ? {} : { note }) };
  return hasContent(content) ? { content } : { problem: "Nothing to send: pick or write an answer first." };
}

export const sendIdProblem = (_plan, request) =>
  SEND_ID.test(String(request.sendId)) ? undefined : refused(400, "no-send-id", "The send carried no send id. Reload the page and send again.");

/** The checkout an owner names, as one key; the page sends the key of the owner it showed. */
export const ownerKeyOf = (owner) => (owner.known ? `${owner.branch ?? ""}|${owner.worktree ?? ""}` : "not-recorded");

const checkoutShownWords = (owner) => (owner.known ? `the checkout on ${[owner.branch && `branch ${owner.branch}`, owner.worktree && `worktree ${owner.worktree}`].filter(Boolean).join(", ")}` : "no recorded owner");

// A page that names no owner it showed is not checked here: the checkout is still bound to the handoff from the plan.
export const ownerMoved = (plan, request) =>
  !isText(request.ownerShown) || request.ownerShown === ownerKeyOf(plan.owner)
    ? undefined
    : refused(409, "owner-moved", `${plan.id} belongs to ${checkoutShownWords(plan.owner)} now, not the checkout shown when this was written. Nothing was sent and your draft is kept: read where it goes, then send again.`);

const alreadyAnswered = (plan) =>
  plan.answerSentFromBoard === true || !ANSWERABLE_STATES.has(plan.state)
    ? refused(409, "already-answered", `${plan.id} is already answered on the board. Nothing was queued.`)
    : undefined;

const questionsMoved = (plan, request) =>
  request.round === plan.round
    ? undefined
    : refused(409, "questions-moved", `The questions of ${plan.id} changed since this answer was written. Nothing was queued and your draft is kept: read the questions again, then send.`);

const scopeMoved = (plan, request) =>
  request.revision === plan.revision
    ? undefined
    : refused(409, "scope-moved", `The questions of ${plan.id} are the same, but what the plan would start changed since this answer was written. Nothing was queued and your draft is kept: read the tickets again, then send.`);

const SEND_CHECKS = [sendIdProblem, alreadyAnswered, questionsMoved, scopeMoved, ownerMoved];

/** @param {import("./ownership.mjs").Owner} owner @returns {IntendedOwner} */
export function intendedOwnerOf(owner) {
  const checkout = { ...(owner.branch === undefined ? {} : { branch: owner.branch }), ...(owner.worktree === undefined ? {} : { worktree: owner.worktree }) };
  return { known: owner.known, ...checkout, basis: owner.basis };
}

const contentKey = (record) => JSON.stringify({ answers: record.answers, yes: record.yes, note: record.note });

/** @param {{ kind?: string }} handoff */
export const isDiscussion = (handoff) => handoff.kind === DISCUSSION_KIND;

// A discussion answers nothing, so it never stands in the way of an answer to the same questions.
const isOpenAnswerTo = (plan) => (handoff) => !isDiscussion(handoff) && handoff.planId === plan.id && handoff.round === plan.round && OPEN_STATES.has(handoff.state);

const openInRound = (handoffs, plan) => handoffs.find(isOpenAnswerTo(plan));

function sendWithRoundChecked(context, content) {
  const open = openInRound(context.handoffs, context.plan);
  if (open === undefined) return { outcome: "created", handoff: newHandoff(context, content) };
  if (contentKey(open) === contentKey(content)) return { outcome: "existing", handoff: open };
  return refused(409, "round-has-answer", `A different answer to these questions is already queued under ${open.pickupCode}. Withdraw it first to send this one.`, { pickupCode: open.pickupCode });
}

/** @returns {Handoff} */
function newHandoff({ plan, projectId, request, now, pickupCode }, content) {
  return {
    version: HANDOFF_VERSION,
    sendId: request.sendId,
    pickupCode,
    projectId,
    planId: plan.id,
    round: plan.round,
    revision: plan.revision,
    intendedOwner: intendedOwnerOf(plan.owner),
    ...content,
    createdAt: new Date(now).toISOString(),
  };
}

/**
 * Whether a send queues a new handoff, returns the one it already made, or is refused, and why.
 * The same send id twice is the same send: it returns the first handoff, whatever changed since.
 * @param {{ plan: PlanAsked, projectId: string, request: Record<string, unknown>, handoffs: HandoffView[], now: number, pickupCode: string }} context
 */
export function decideSubmission(context) {
  const same = context.handoffs.find((handoff) => handoff.sendId === context.request.sendId);
  if (same !== undefined) return { outcome: "existing", handoff: same };
  const refusal = SEND_CHECKS.map((check) => check(context.plan, context.request)).find((found) => found !== undefined);
  if (refusal !== undefined) return refusal;
  const read = answerContentOf(context.plan, context.request);
  return read.problem === undefined ? sendWithRoundChecked(context, read.content) : refused(400, "not-an-answer", read.problem);
}

/** Only a handoff no session took yet can be withdrawn. @param {HandoffView[]} handoffs @param {unknown} pickupCode */
export function decideWithdrawal(handoffs, pickupCode) {
  const handoff = handoffs.find((candidate) => candidate.pickupCode === pickupCode);
  if (handoff === undefined) return refused(404, "no-such-handoff", `Nothing is queued under ${String(pickupCode)}.`);
  if (!UNTAKEN_STATES.has(handoff.state)) return refused(409, "not-withdrawable", `What is queued under ${handoff.pickupCode} is ${handoff.state}, so it can no longer be withdrawn.`);
  return { outcome: "withdrawn", handoff };
}

const plainWords = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function isSameQuestion(decided, asked) {
  const [recorded, written] = [plainWords(decided), plainWords(asked)];
  return recorded !== "" && written !== "" && (recorded === written || recorded.endsWith(written) || written.endsWith(recorded));
}

function answerMatches(answer, recordedAnswer) {
  const recorded = plainWords(recordedAnswer);
  const wanted = [answer.pick?.label, answer.words].filter(isText).map(plainWords).filter((words) => words !== "");
  return wanted.some((words) => recorded === words || ` ${recorded} `.includes(` ${words} `));
}

const decisionFor = (answer, decided) => decided.find((decision) => isSameQuestion(decision.question, answer.question));

function answersRecording(handoff, plan) {
  const found = handoff.answers.map((answer) => ({ answer, decision: decisionFor(answer, plan.decided) }));
  const differs = found.filter(({ answer, decision }) => decision !== undefined && !answerMatches(answer, decision.answer));
  const isComplete = found.length > 0 && found.every(({ decision }) => decision !== undefined);
  return { differs: differs.map(({ answer, decision }) => ({ question: answer.question, answer: decision.answer })), isComplete };
}

const AGREED = { question: "Build the proposed tickets?", answer: "Agreed on the board: the plan is being built." };

// A yes is on the board once the plan no longer waits for one and is being built.
function yesRecording(handoff, plan) {
  const isAgreed = plan.state === "in-flight" || plan.state === "done";
  if (!isAgreed) return { differs: [], isComplete: false };
  return handoff.yes ? { differs: [], isComplete: true } : { differs: [AGREED], isComplete: false };
}

const recordingOf = (handoff, plan) => (handoff.yes === undefined ? answersRecording(handoff, plan) : yesRecording(handoff, plan));

/**
 * Derived, never claimed: recorded only when the board shows the same answer, taken only from a receipt on the handoff.
 * @param {Handoff} handoff @param {PlanAsked} plan @returns {{ state: HandoffState, recorded?: RecordedAnswer[] }}
 */
export const handoffStateOf = (handoff, plan) => (isDiscussion(handoff) ? discussionStateOf(handoff, plan) : answerStateOf(handoff, plan));

/** @param {Handoff} handoff @param {PlanAsked} plan @returns {{ state: HandoffState, recorded?: RecordedAnswer[] }} */
function answerStateOf(handoff, plan) {
  const recording = recordingOf(handoff, plan);
  if (recording.differs.length > 0) return { state: "answered-differently", recorded: recording.differs };
  if (recording.isComplete) return { state: "recorded" };
  if (handoff.receipt !== undefined) return { state: "taken" };
  return { state: isAskedAsNow(handoff, plan) ? "queued" : "stale" };
}

const isAskedAsNow = (handoff, plan) => handoff.round === plan.round && handoff.revision === plan.revision;

/** A discussion is never recorded and never answered differently: it is picked up, waits, or the plan moved under it. */
function discussionStateOf(handoff, plan) {
  if (handoff.receipt !== undefined) return { state: "taken" };
  return { state: isAskedAsNow(handoff, plan) ? "queued" : "stale" };
}

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const HANDOFF_TEXT_FIELDS = ["sendId", "projectId", "planId", "round", "revision", "createdAt"];

const isAddressed = (value) => PICKUP_CODE.test(String(value.pickupCode)) && HANDOFF_TEXT_FIELDS.every((field) => isText(value[field])) && isPlainObject(value.intendedOwner);

// Written by 0.1.0 and still the shape of every answer: version 1 and no kind.
const isAnswerShaped = (value) => value.version === HANDOFF_VERSION && value.kind === undefined && Array.isArray(value.answers);

const isAboutQuestion = (about) => Number.isInteger(about.index) && isText(about.question);

const isAboutSection = (about) => isText(about.section) && isText(about.heading);

const isAboutSomething = (about) => isPlainObject(about) && (isAboutQuestion(about) || isAboutSection(about));

const isDiscussionShaped = (value) => value.version === DISCUSSION_VERSION && isDiscussion(value) && isText(value.words) && isAboutSomething(value.about);

/**
 * A file that holds an answer or a discussion with every part is a handoff; anything else is not one.
 * @param {unknown} value @returns {value is Handoff | Discussion}
 */
export const isHandoff = (value) => isPlainObject(value) && isAddressed(value) && (isAnswerShaped(value) || isDiscussionShaped(value));

/** @param {unknown} value @returns {value is Receipt} */
export const isReceipt = (value) => isPlainObject(value) && isText(value.takenAt);
