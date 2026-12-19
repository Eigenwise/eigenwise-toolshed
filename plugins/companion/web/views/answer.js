// Answering a plan: its questions in their written order with related ones together, the recommended answer marked but
// never chosen for the person, words of their own per question and for anything else, what the answer starts and who
// gets it, then the one Send. What was sent reads as it is on file: queued, taken, recorded or answered differently.
import { h } from "../dom.js";
import { hasAnything, movementOf, pickShown, wordsShown } from "../drafts.js";
import { checkoutWords, choicesOf, freedByAnswer, handoffStateWord, isOpenHandoff, isOwnerKnown, openHandoffOf, pickupLine, projectKeyOf } from "../model.js";
import { spansOf } from "../filed-text.js";
import { ticketName } from "../parents.js";
import { spansDrawn } from "./filed.js";
import { capitalised, presentationNote, presentedOf, presentedQuestionBlock } from "./presented.js";
import { whereLine } from "./where.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("../model.js").Question} Question
 * @typedef {import("../model.js").Choice} Choice
 * @typedef {import("../model.js").Handoff} Handoff
 * @typedef {import("../drafts.js").Draft} Draft
 * @typedef {{ phase: 'sending' } | { phase: 'failed', message: string } | { phase: 'refused', message: string, reason?: string, pickupCode?: string } | { phase: 'queued', handoff: Handoff } | { phase: 'withdrawn', message: string }} SendStatus
 * @typedef {{
 *   pick: (plan: Plan, question: Question, letter: string) => void,
 *   write: (plan: Plan, question: Question, text: string) => void,
 *   writeNote: (plan: Plan, text: string) => void,
 *   sayYes: (plan: Plan, yes: boolean) => void,
 *   send: (plan: Plan, shown: { projectKey: string, planId: string }) => void,
 *   withdraw: (plan: Plan, pickupCode: string) => void,
 *   rebase: (plan: Plan) => void,
 *   takeHere?: (plan: Plan, pickupCode: string) => void,
 *   goTo?: (plan: Plan, step: number) => void
 * }} AnswerActions
 * @typedef {{ offered: (pickupCode: string) => boolean, asked: (pickupCode: string) => boolean }} TakeHere
 * @typedef {{ draft?: Draft, sending?: SendStatus, step?: number, readOnly?: boolean, takeHere?: TakeHere }} AnswerState
 * @typedef {{ project: Project, plan: Plan, draft?: Draft, sending?: SendStatus, step?: number, readOnly?: boolean, takeHere?: TakeHere, actions: AnswerActions }} AnswerContext
 */

/** The folder answers wait in, as the project's own path. */
const HANDOFF_FOLDER = ".claude/companion/handoffs/";

/**
 * Questions in the order written, a later question with a topic already asked drawn beside the first of that topic.
 * @param {Question[]} questions @returns {Question[][]}
 */
export function groupedQuestions(questions) {
  /** @type {Map<string, Question[]>} */
  const groups = new Map();
  for (const question of questions) {
    const key = question.topic ? `topic:${question.topic.toLowerCase()}` : `question:${question.index}`;
    groups.set(key, [...(groups.get(key) ?? []), question]);
  }
  return [...groups.values()];
}

/** A choice's label as its first line, with any further lines of a recommended answer one press away. @param {Question} question @param {Choice} choice */
function labelParts(question, choice) {
  const [first, ...rest] = choice.isRecommended ? question.recommended : [choice.label];
  return { first: first ?? "", rest };
}

/** @param {Choice} choice */
function tradeoffLines(choice) {
  return [
    choice.gets ? h("span", { class: "tradeoff", key: "gets" }, h("span", { class: "tradeoff-label" }, "Gets"), " ", spansDrawn(spansOf(choice.gets))) : null,
    choice.costs ? h("span", { class: "tradeoff", key: "costs" }, h("span", { class: "tradeoff-label" }, "Costs"), " ", spansDrawn(spansOf(choice.costs))) : null,
  ];
}

/** @param {Question} question @param {Choice} choice @param {AnswerContext} context */
function choiceRow(question, choice, context) {
  const { first, rest } = labelParts(question, choice);
  return h(
    "div",
    { class: "option-row", key: choice.letter },
    h("label", { class: "option" },
      h("input", {
        type: "radio",
        name: `${context.plan.id}-question-${question.index}`,
        value: choice.letter,
        checked: pickShown(context.draft, question) === choice.letter,
        disabled: Boolean(context.readOnly),
        onchange: () => context.actions.pick(context.plan, question, choice.letter),
      }),
      h("span", { class: "option-text" },
        h("span", { class: "option-head" },
          h("span", { class: "option-letter" }, `${choice.letter}.`), " ",
          h("span", { class: "option-label" }, spansDrawn(spansOf(first))),
          choice.isRecommended ? h("span", { class: "tag" }, "recommended") : null),
        tradeoffLines(choice))),
    rest.length > 0 ? h("details", { class: "option-more", key: "more" }, h("summary", null, `The rest of ${choice.letter} (${rest.length} more)`), h("ul", null, rest.map((line, index) => h("li", { key: `r-${index}` }, spansDrawn(spansOf(line)))))) : null,
  );
}

/** @param {Question} question @param {AnswerContext} context */
function wordsField(question, context) {
  if (context.readOnly) return null;
  const id = `${context.plan.id}-words-${question.index}`;
  const words = wordsShown(context.draft, question);
  return h("details", { class: "words", ...(words ? { open: true } : {}) },
    h("summary", null, "Or say it in your own words"),
    h("label", { for: id, class: "visually-hidden" }, "In your own words"),
    h("textarea", { id, rows: 2, value: words, oninput: (event) => context.actions.write(context.plan, question, /** @type {HTMLTextAreaElement} */ (event.target).value) }));
}

/**
 * One question with its choices; the others stay drawn but hidden, so a half-typed answer keeps its place. A valid
 * presentation asks it in plain words with small pictures; the plan's own wording is then one press away.
 * @param {Question} question @param {AnswerContext} context @param {boolean} isShown
 */
function questionBlock(question, context, isShown) {
  const presented = presentedOf(context.plan, question);
  if (presented) return presentedQuestionBlock(question, presented, context, isShown, wordsField(question, context));
  return h(
    "fieldset",
    { class: "question", key: `q-${question.index}`, hidden: !isShown },
    h("legend", null,
      question.topic ? h("span", { class: "topic" }, question.topic) : null,
      h("span", { class: "question-text" }, spansDrawn(spansOf(capitalised(question.question))))),
    choicesOf(question).map((choice) => choiceRow(question, choice, context)),
    wordsField(question, context),
  );
}

/** The questions in the order they are stepped through: written order, a later one on a topic already asked beside the first. @param {Plan} plan */
export function questionsInSteps(plan) {
  return groupedQuestions(plan.questions).flat();
}

/** @param {AnswerContext} context @param {number} last */
function stepShown(context, last) {
  return Math.min(Math.max(context.step ?? 0, 0), last);
}

/** @param {Question} question @param {AnswerContext} context */
function answeredWords(question, context) {
  const letter = pickShown(context.draft, question);
  const words = wordsShown(context.draft, question);
  if (letter) return `${letter}${words ? " and your words" : ""}`;
  return words ? "your words" : "not answered";
}

/** @param {Question[]} questions @param {AnswerContext} context */
function answeredCount(questions, context) {
  return questions.filter((question) => answeredWords(question, context) !== "not answered").length;
}

/** @param {number} step @param {number} last @param {AnswerContext} context */
function stepButtons(step, last, context) {
  const go = (/** @type {number} */ to) => () => context.actions.goTo?.(context.plan, to);
  return h("div", { class: "step-buttons", key: "steps" },
    step > 0 ? h("button", { type: "button", class: "step-back", onclick: go(step - 1) }, "Previous") : null,
    step < last ? h("button", { type: "button", class: "step-next", onclick: go(step + 1) }, !context.readOnly && step === last - 1 ? "Next: check and send" : "Next") : null);
}

/** @param {boolean} yes @param {string} label @param {AnswerContext} context */
function yesRow(yes, label, context) {
  return h("label", { class: "option", key: String(yes) },
    h("input", { type: "radio", name: `${context.plan.id}-yes`, value: String(yes), checked: context.draft?.yes === yes, disabled: Boolean(context.readOnly), onchange: () => context.actions.sayYes(context.plan, yes) }),
    h("span", { class: "option-text" }, h("span", { class: "option-label" }, label)));
}

/** @param {AnswerContext} context */
function yesBlock(context) {
  const count = context.plan.tickets.length === 1 ? "this ticket" : `these ${context.plan.tickets.length} tickets`;
  return h("fieldset", { class: "question", key: "yes" },
    h("legend", null, h("span", { class: "topic" }, "Your yes"), h("span", { class: "question-text" }, `Build ${count}?`)),
    yesRow(true, "Yes, build them", context),
    yesRow(false, "Not yet", context));
}

/** @param {AnswerContext} context */
function noteField(context) {
  const id = `${context.plan.id}-note`;
  return h("div", { class: "words note" },
    h("label", { for: id, class: "words-label" }, "Anything else for the session (optional)"),
    h("textarea", { id, rows: 2, value: context.draft?.note ?? "", oninput: (event) => context.actions.writeNote(context.plan, /** @type {HTMLTextAreaElement} */ (event.target).value) }));
}

/** @param {Plan} plan */
function startsWords(plan) {
  const freed = freedByAnswer(plan).map((id) => ticketName(plan.tickets.find((ticket) => ticket.id === id) ?? { id, title: "" }));
  if (plan.state === "awaits-yes") return `A yes lets ${plan.tickets.length === 1 ? "its task" : `its ${plan.tickets.length} tasks`} start${freed.length > 0 ? `, ${freed.join("; ")} first` : ""}.`;
  if (freed.length === 0) return "Answering lets no task start yet.";
  return `Answering lets these start: ${freed.join("; ")}.`;
}

/** Who an answer goes to: a checkout, never a chat; or nobody on file, and then any session by its code. @param {Plan} plan */
function addressWords(plan) {
  if (!isOwnerKnown(plan.owner)) return "The owner of this plan is not recorded, so the answer is queued for any session in this project to take by its code.";
  return `It is queued for the checkout on ${checkoutWords(plan.owner)} (${plan.owner.basis}). Which chat in that checkout is not recorded.`;
}

/** @param {AnswerContext} context */
function summary(context) {
  return h("div", { class: "answer-summary" },
    h("h4", null, "What sending does"),
    h("p", null, startsWords(context.plan)),
    h("p", null, addressWords(context.plan)),
    h("p", { class: "quiet" }, "Nothing starts from this page. The session that takes the answer records it on the board."));
}

/** @param {Draft | undefined} draft @param {SendStatus | undefined} sending */
function statusText(draft, sending) {
  if (sending?.phase === "sending") return "Sending...";
  if (sending && "message" in sending) return sending.message;
  return hasAnything(draft) ? "Draft saved in this browser. Nothing is sent until you press Send." : "Nothing chosen yet. No answer is chosen for you.";
}

/** @param {AnswerContext} context */
function sendRow(context) {
  const { draft, sending } = context;
  // What was on screen when Send was drawn: the page refuses the send if the project or the plan changed under it.
  const shown = { projectKey: projectKeyOf(context.project), planId: context.plan.id };
  const isProblem = sending?.phase === "failed" || sending?.phase === "refused";
  return h("div", { class: "send-row" },
    h("button", { type: "button", class: "send", disabled: !hasAnything(draft) || sending?.phase === "sending", onclick: () => context.actions.send(context.plan, shown) }, "Send"),
    h("p", { class: isProblem ? "send-status is-problem" : "send-status", role: isProblem ? "alert" : "status" }, statusText(draft, sending)));
}

/** @type {Record<string, string>} */
const movementWords = {
  questions: "The questions changed since this draft was written. Answers to a question that changed are not shown.",
  scope: "The questions are the same, but what the plan would start changed since this draft was written: read the tickets again.",
};

/** @param {AnswerContext} context */
function movementNote(context) {
  const movement = context.draft ? movementOf(context.draft, context.plan) : "none";
  if (movement === "none") return null;
  return h("div", { class: "moved", role: "note" },
    h("p", null, movementWords[movement], " Your draft is kept."),
    h("button", { type: "button", onclick: () => context.actions.rebase(context.plan) }, "Answer the plan as it is now"));
}

/** @param {Handoff} handoff */
function sentLines(handoff) {
  const lines = handoff.answers.map((answer) => `${answer.index}. ${[answer.pick && `${answer.pick.letter}. ${answer.pick.label}`, answer.words].filter(Boolean).join(" · ")}`);
  const yes = handoff.yes === undefined ? [] : [handoff.yes ? "Yes, build them" : "Not yet"];
  return [...lines, ...yes, ...(handoff.note ? [`Also: ${handoff.note}`] : [])];
}

/** @param {Project} project @param {Handoff} handoff */
function handoffPlaceLine(project, handoff) {
  return h("p", null, "Under code ", h("strong", { class: "code" }, handoff.pickupCode), ` in ${project.name}/${handoff.file ?? `${HANDOFF_FOLDER}${handoff.pickupCode}.json`}.`);
}

/** @param {Handoff} handoff */
function addressLine(handoff) {
  const owner = handoff.intendedOwner;
  if (!isOwnerKnown({ ...owner, startedBy: "unknown" })) return h("p", null, "The owner of this plan is not recorded, so any session in this project may pick it up by that code.");
  return h("p", null, `Addressed to the checkout on ${checkoutWords({ ...owner, startedBy: "unknown" })} (${owner.basis}). Which chat in that checkout is not recorded.`);
}

/** @param {Handoff} handoff */
function sayLine(handoff) {
  return h("p", null, "In the session that should take it, say: ", h("code", { class: "say" }, pickupLine(handoff.pickupCode)));
}

/** @param {Handoff} handoff */
function takenLine(handoff) {
  const by = [handoff.receipt?.byBranch && `branch ${handoff.receipt.byBranch}`, handoff.receipt?.byWorktree && `worktree ${handoff.receipt.byWorktree}`].filter(Boolean).join(", ");
  return h("p", null, `Taken in ${by ? `the checkout on ${by}` : "a session"}${handoff.receipt?.takenAt ? ` at ${handoff.receipt.takenAt}` : ""}. It reads as recorded once the board shows the answer.`);
}

/** @param {Handoff} handoff */
function differentLines(handoff) {
  return h("div", { class: "both" },
    h("p", null, h("strong", null, "You sent: "), sentLines(handoff).join("; ")),
    h("p", null, h("strong", null, "The board records: "), (handoff.recorded ?? []).map((entry) => `${entry.question} ${entry.answer}`).join("; ")));
}

/**
 * Inside an MCP host, a separate press asks this conversation to take the answer, offered only when the answer tool said
 * this companion runs in the checkout the answer is addressed to, or that no owner is on file. It is never pressed for
 * the person, and a match names the checkout, not one chat in it.
 * @param {Handoff} handoff @param {AnswerContext} context
 */
function takeHerePart(handoff, context) {
  if (handoff.state !== "queued" || !context.takeHere?.offered(handoff.pickupCode) || !context.actions.takeHere) return null;
  if (context.takeHere.asked(handoff.pickupCode)) return h("p", { class: "quiet" }, `Asked this conversation to take ${handoff.pickupCode}.`);
  const press = () => context.actions.takeHere?.(context.plan, handoff.pickupCode);
  return h("div", { class: "take-here" },
    h("button", { type: "button", class: "take-here-button", onclick: press }, "Take it in this conversation"),
    h("p", { class: "quiet" }, `Sends "${pickupLine(handoff.pickupCode)}" to this conversation. It runs in the checkout this answer is addressed to, or no owner is on file; which chat in that checkout is not recorded.`));
}

/** @param {Project} project @param {Handoff} handoff */
function handoffDetail(project, handoff) {
  if (handoff.state === "queued") return [handoffPlaceLine(project, handoff), addressLine(handoff), sayLine(handoff)];
  if (handoff.state === "taken") return [handoffPlaceLine(project, handoff), takenLine(handoff)];
  if (handoff.state === "answered-differently") return [differentLines(handoff)];
  if (handoff.state === "stale") return [handoffPlaceLine(project, handoff), h("p", null, "Withdraw it and answer the plan as it is now.")];
  return [h("p", null, "The board shows this answer.")];
}

/** @param {Handoff} handoff @param {AnswerContext} context */
function withdrawButton(handoff, context) {
  if (handoff.state !== "queued" && handoff.state !== "stale") return null;
  return h("button", { type: "button", class: "withdraw", onclick: () => context.actions.withdraw(context.plan, handoff.pickupCode) }, "Withdraw");
}

/** @param {Handoff} handoff @param {AnswerContext} context */
function handoffCard(handoff, context) {
  return h("div", { class: "handoff", "data-state": handoff.state, key: `h-${handoff.pickupCode}` },
    h("p", { class: "handoff-state" }, handoffStateWord(handoff.state), " ", h("span", { class: "id" }, handoff.pickupCode)),
    handoff.state === "answered-differently" ? null : h("p", { class: "sent" }, sentLines(handoff).join("; ")),
    handoffDetail(context.project, handoff),
    takeHerePart(handoff, context),
    withdrawButton(handoff, context));
}

/**
 * The answers sent for this plan, newest first, with one just queued shown before the workspace is read again.
 * @param {AnswerContext} context @returns {Handoff[]}
 */
function handoffsShown(context) {
  const onFile = context.plan.handoffs ?? [];
  const justQueued = queuedNotYetOnFile(context, onFile);
  return justQueued ? [justQueued, ...onFile] : onFile;
}

/** The answer just queued from this page for this plan, while the workspace read does not list it yet. @param {AnswerContext} context @param {Handoff[]} onFile */
function queuedNotYetOnFile(context, onFile) {
  const justQueued = context.sending?.phase === "queued" ? context.sending.handoff : undefined;
  if (!justQueued) return undefined;
  const isOnFile = onFile.some((handoff) => handoff.pickupCode === justQueued.pickupCode);
  return !isOnFile && justQueued.planId === context.plan.id ? justQueued : undefined;
}

/** @param {AnswerContext} context */
function handoffsPart(context) {
  const shown = handoffsShown(context);
  if (shown.length === 0) return null;
  return h("div", { class: "handoffs", "aria-label": "Answers sent from this page", role: "region" }, shown.map((handoff) => handoffCard(handoff, context)));
}

/** @param {AnswerContext} context */
function openHandoffShown(context) {
  return openHandoffOf(context.plan) ?? handoffsShown(context).find((handoff) => handoff.round === context.plan.round && isOpenHandoff(handoff));
}

/** A read-only companion takes no answers, so it offers no Send that would fail. */
function readOnlyLine() {
  return h("p", { class: "read-only-note", key: "read-only" }, "This companion was started read-only, so it takes no answers. Answer in the plan's own session, or start the companion without --read-only.");
}

/** What comes after the last question: anything else to say, what sending does, and the one Send. @param {AnswerContext} context @param {boolean} isShown */
function sendPart(context, isShown) {
  const parts = context.readOnly ? [readOnlyLine()] : [noteField(context), summary(context), whereLine(context.project, context.plan.id, "Sending for"), sendRow(context)];
  return h("div", { class: "send-part", key: "send-part", hidden: !isShown }, parts);
}

/** @param {AnswerContext} context */
function yesForm(context) {
  return h("div", { class: "answer-form" }, movementNote(context), yesBlock(context), sendPart(context, true));
}

// A read-only companion has nothing to check and send, so its last step is the last question, with the reason beside it.
/** @param {number} count @param {AnswerContext} context */
const lastStepOf = (count, context) => (context.readOnly ? Math.max(count - 1, 0) : count);

/** The questions one at a time, then what sending does and Send. @param {AnswerContext} context */
function form(context) {
  if (context.plan.state === "awaits-yes") return yesForm(context);
  const questions = questionsInSteps(context.plan);
  const count = questions.length;
  const last = lastStepOf(count, context);
  const step = stepShown(context, last);
  return h("div", { class: "answer-form" },
    movementNote(context),
    presentationNote(context.plan),
    h("p", { class: "step-position", key: "position", "aria-live": "polite" }, step < count ? `Question ${step + 1} of ${count}` : `Check and send: ${answeredCount(questions, context)} of ${count} answered`),
    questions.map((question, position) => questionBlock(question, context, position === step)),
    sendPart(context, step === last),
    stepButtons(step, last, context));
}

/** @param {Plan} plan */
function isAnswerable(plan) {
  return plan.state === "questions" || plan.state === "awaits-yes";
}

/** @param {AnswerContext} context */
function formOrWhyNot(context) {
  if (context.plan.answerSentFromBoard) return h("p", { class: "quiet" }, "Answered from the board already. Nothing to send from here.");
  if (openHandoffShown(context)) return h("p", { class: "quiet" }, "An answer to these questions waits for a session. To change it, withdraw it first.");
  return form(context);
}

/** @param {Plan} plan */
function hasHandoffs(plan) {
  return (plan.handoffs ?? []).length > 0;
}

/** @param {AnswerContext} context */
export function answerSection(context) {
  const isOpen = isAnswerable(context.plan);
  if (!isOpen && !hasHandoffs(context.plan)) return null;
  return h(
    "section",
    { class: "questions", "aria-labelledby": "questions-heading" },
    h("h3", { id: "questions-heading", class: "visually-hidden" }, isOpen ? openHeading(context.plan) : "Answers sent"),
    handoffsPart(context),
    isOpen ? formOrWhyNot(context) : null,
  );
}

/** @param {Plan} plan */
function openHeading(plan) {
  return plan.state === "awaits-yes" ? "Waits for your yes" : "Questions for you";
}
