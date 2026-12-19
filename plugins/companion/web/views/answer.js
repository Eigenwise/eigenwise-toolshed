// Answering a plan, in two columns where the window allows. On the left why the person is asked, the question, and the
// choices compared: the authored comparison, else each choice with what it gets and costs side by side, the
// recommended one marked in words and never chosen for the person. On the right their answer: each choice as a plain
// press with none chosen, a field for their own words that is enough by itself, exactly what would be sent once there
// is something to send, Submit answer, and Discuss beside it for talking a question through without answering. Several
// questions are asked one at a time, the last showing all that is sent. What was sent reads as it is on file: queued
// and not yet picked up, picked up, recorded or answered differently.
import { fieldValue, h } from "../dom.js";
import { hasAnything, movementOf, pickShown, wordsForEarlierWording, wordsShown } from "../drafts.js";
import { checkoutKey, checkoutWords, choicesOf, freedByAnswer, handoffStateWord, isDiscussion, isOpenHandoff, isOwnerKnown, openHandoffOf, pickupLine, projectKeyOf } from "../model.js";
import { spansOf } from "../filed-text.js";
import { parentName, planPurpose, ticketName } from "../parents.js";
import { discussControl } from "./discuss.js";
import { spansDrawn } from "./filed.js";
import { capitalised, originalWording, presentationNote, presentedComparison, presentedOf } from "./presented.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("../model.js").Question} Question
 * @typedef {import("../model.js").Choice} Choice
 * @typedef {import("../model.js").Handoff} Handoff
 * @typedef {import("../drafts.js").Draft} Draft
 * @typedef {import("../dom.js").Nested} Nested
 * @typedef {{ phase: 'sending' } | { phase: 'failed', message: string } | { phase: 'refused', message: string, reason?: string, pickupCode?: string } | { phase: 'queued', handoff: Handoff } | { phase: 'withdrawn', message: string }} SendStatus
 * @typedef {import("./discuss.js").DiscussActions & {
 *   pick: (plan: Plan, question: Question, letter: string) => void,
 *   write: (plan: Plan, question: Question, text: string) => void,
 *   writeNote: (plan: Plan, text: string) => void,
 *   sayYes: (plan: Plan, yes: boolean) => void,
 *   send: (plan: Plan, shown: { projectKey: string, planId: string, ownerKey: string }) => void,
 *   withdraw: (plan: Plan, pickupCode: string) => void,
 *   rebase: (plan: Plan) => void,
 *   takeHere?: (plan: Plan, pickupCode: string) => void,
 *   goTo?: (plan: Plan, step: number) => void
 * }} AnswerActions
 * @typedef {{ offered: (pickupCode: string) => boolean, asked: (pickupCode: string) => boolean }} TakeHere
 * @typedef {{ draft?: Draft, sending?: SendStatus, step?: number, readOnly?: boolean, takeHere?: TakeHere }} AnswerState
 * @typedef {{ project: Project, plan: Plan, draft?: Draft, sending?: SendStatus, step?: number, readOnly?: boolean, takeHere?: TakeHere, actions: AnswerActions }} AnswerContext
 * @typedef {{ letter: string, label: string }} Press
 */

/** The folder answers wait in, as the project's own path. */
const HANDOFF_FOLDER = ".claude/companion/handoffs/";
const SUBMIT = "Submit answer";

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

/** A choice's label as its first line, with any further lines of a recommended answer listed under it. @param {Question} question @param {Choice} choice */
function labelParts(question, choice) {
  const [first, ...rest] = choice.isRecommended ? question.recommended : [choice.label];
  return { first: first ?? "", rest };
}

/** A choice at the head of its column: its letter, its label, recommended in words, and any further lines. @param {Question} question @param {Choice} choice */
function choiceHead(question, choice) {
  const { first, rest } = labelParts(question, choice);
  return h("th", { scope: "col", key: choice.letter, "data-letter": choice.letter },
    h("span", { class: "option-letter" }, `${choice.letter}.`), " ", h("span", { class: "option-label" }, spansDrawn(spansOf(first))),
    choice.isRecommended ? [" ", h("span", { class: "tag" }, "recommended")] : null,
    rest.length > 0 ? h("ul", { class: "option-more" }, rest.map((line, index) => h("li", { key: `r-${index}` }, spansDrawn(spansOf(line))))) : null);
}

/** One line of the comparison, left out when no choice says anything there. @param {string} label @param {Choice[]} choices @param {(choice: Choice) => string | undefined} valueOf */
function tradeoffRow(label, choices, valueOf) {
  if (!choices.some((choice) => valueOf(choice))) return null;
  return h("tr", { key: label }, h("th", { scope: "row" }, label), choices.map((choice) => tradeoffCell(choice, valueOf(choice))));
}

/** A choice the plan says nothing for on this line reads as not stated, so an empty box is never taken for none. @param {Choice} choice @param {string | undefined} value */
function tradeoffCell(choice, value) {
  return h("td", { key: choice.letter }, value ? spansDrawn(spansOf(value)) : h("span", { class: "not-stated" }, "Not stated"));
}

/** Each choice with what it gets and costs side by side, in a box that scrolls by itself where it is too wide. @param {Question} question */
function choicesCompared(question) {
  const choices = choicesOf(question);
  return h("div", { class: "compare-box", key: "compare" },
    h("table", { class: "compare" },
      h("thead", null, h("tr", null, h("td", null), choices.map((choice) => choiceHead(question, choice)))),
      h("tbody", null, tradeoffRow("Gets", choices, (choice) => choice.gets), tradeoffRow("Costs", choices, (choice) => choice.costs))));
}

/** The presses an answer is picked from, in the plan's own letters: the authored labels, else the filed ones. @param {Question} question @param {Plan} plan @returns {Press[]} */
function pressesOf(question, plan) {
  const presented = presentedOf(plan, question);
  if (presented) return presented.choices.map((choice) => ({ letter: choice.letter, label: choice.label }));
  return choicesOf(question).map((choice) => ({ letter: choice.letter, label: labelParts(question, choice).first }));
}

/**
 * The choices as plain presses, one radio group with none chosen until the person picks. A read-only companion lets
 * them be read, not picked. @param {Question} question @param {AnswerContext} context
 */
function choicePresses(question, context) {
  return h("fieldset", { class: "presses", key: "presses" },
    h("legend", { class: "answer-label" }, "Your answer"),
    pressesOf(question, context.plan).map((press) => h("label", { class: "press", key: press.letter },
      h("input", {
        type: "radio",
        name: `${context.plan.id}-question-${question.index}`,
        value: press.letter,
        checked: pickShown(context.draft, question) === press.letter,
        disabled: Boolean(context.readOnly),
        onchange: () => context.actions.pick(context.plan, question, press.letter),
      }),
      h("span", { class: "press-face" }, h("span", { class: "option-letter" }, `${press.letter}.`), " ", spansDrawn(spansOf(press.label))))));
}

/**
 * The person's own words, always there and enough by themselves: an answer can be words alone, with no choice picked.
 * A read-only companion shows the words kept here and takes none.
 * @param {Question} question @param {AnswerContext} context
 */
function wordsField(question, context) {
  const words = wordsShown(context.draft, question);
  if (context.readOnly) return words ? h("p", { class: "words kept-words", key: "words" }, h("span", { class: "words-label" }, "Your kept words: "), words) : null;
  const id = `${context.plan.id}-words-${question.index}`;
  return h("div", { class: "words", key: "words" },
    h("label", { for: id, class: "words-label" }, "Your own words, with or without a choice"),
    h("textarea", { id, rows: 3, value: words, oninput: (event) => context.actions.write(context.plan, question, fieldValue(event)) }));
}

/** The questions in the order they are stepped through: written order, a later one on a topic already asked beside the first. @param {Plan} plan */
export function questionsInSteps(plan) {
  return groupedQuestions(plan.questions).flat();
}

/** @param {AnswerContext} context @param {number} last */
function stepShown(context, last) {
  return Math.min(Math.max(context.step ?? 0, 0), last);
}

/** @param {number} step @param {number} last @param {AnswerContext} context */
function stepPresses(step, last, context) {
  const go = (/** @type {number} */ to) => () => context.actions.goTo?.(context.plan, to);
  return [
    step > 0 ? h("button", { type: "button", class: "step-back", key: "previous", onclick: go(step - 1) }, "Previous question") : null,
    step < last ? h("button", { type: "button", class: "step-next", key: "next", onclick: go(step + 1) }, "Next question") : null,
  ];
}

/** @param {boolean} yes @param {string} label @param {AnswerContext} context */
function yesPress(yes, label, context) {
  return h("label", { class: "press", key: String(yes) },
    h("input", { type: "radio", name: `${context.plan.id}-yes`, value: String(yes), checked: context.draft?.yes === yes, disabled: Boolean(context.readOnly), onchange: () => context.actions.sayYes(context.plan, yes) }),
    h("span", { class: "press-face" }, label));
}

/** @param {AnswerContext} context */
function noteField(context) {
  if (context.readOnly) return null;
  const id = `${context.plan.id}-note`;
  return h("div", { class: "words note", key: "note" },
    h("label", { for: id, class: "words-label" }, "Your own words, with or without a choice"),
    h("textarea", { id, rows: 3, value: context.draft?.note ?? "", oninput: (event) => context.actions.writeNote(context.plan, fieldValue(event)) }));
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

/** What Submit answer does, said quietly under it. @param {AnswerContext} context */
function summary(context) {
  return h("div", { class: "answer-summary", key: "summary" },
    h("p", null, addressWords(context.plan)),
    h("p", null, "Nothing starts from this page. The session that takes the answer records it on the board."));
}

/** @param {Draft | undefined} draft @param {SendStatus | undefined} sending */
function statusText(draft, sending) {
  if (sending?.phase === "sending") return "Sending...";
  if (sending && "message" in sending) return sending.message;
  return hasAnything(draft) ? `Draft saved in this browser. Nothing is sent until you press ${SUBMIT}.` : "Nothing chosen yet. No answer is chosen for you.";
}

/** @param {AnswerContext} context */
function submitPress(context) {
  const { draft, sending } = context;
  // What was on screen when the press was drawn: the page refuses the send if the project or the plan changed under it,
  // and the companion refuses it if the plan's owner did.
  const shown = { projectKey: projectKeyOf(context.project), planId: context.plan.id, ownerKey: checkoutKey(context.plan.owner) };
  return h("button", { type: "button", class: "send", key: "send", disabled: !hasAnything(draft) || sending?.phase === "sending", onclick: () => context.actions.send(context.plan, shown) }, SUBMIT);
}

/** @param {AnswerContext} context */
function sendStatus(context) {
  const isProblem = context.sending?.phase === "failed" || context.sending?.phase === "refused";
  return h("p", { class: isProblem ? "send-status is-problem" : "send-status", role: isProblem ? "alert" : "status", key: "status" }, statusText(context.draft, context.sending));
}

/**
 * The presses at the foot of the answer: Submit answer on the last step, the step presses before it, and beside them
 * Discuss for this question, which opens in place and answers nothing.
 * @param {AnswerContext} context @param {{ isLast: boolean, steps: Nested, question?: Question }} where
 */
function pressRow(context, where) {
  const discuss = where.question ? discussControl({ project: context.project, plan: context.plan, target: { index: where.question.index }, readOnly: context.readOnly, actions: context.actions }) : null;
  const submit = where.isLast && !context.readOnly ? submitPress(context) : null;
  return h("div", { class: "press-row", key: "press-row" }, where.steps, submit, discuss);
}

/** @type {Record<string, string>} */
const movementWords = {
  questions: "The questions changed since this draft was written. Answers to a question that changed are not shown.",
  scope: "The questions are the same, but what the plan would start changed since this draft was written: read the tickets again.",
};

/** The person's words for questions as they read before, shown so nothing they wrote goes out of view. @param {Draft} draft @param {Plan} plan */
function earlierWordsPart(draft, plan) {
  const earlier = wordsForEarlierWording(draft, plan);
  if (earlier.length === 0) return null;
  return [
    h("ul", { class: "earlier-words" }, earlier.map((each) => h("li", { key: `e-${each.index}` }, `Written for the earlier wording of question ${each.index}: "${each.words}"`))),
    h("p", null, "Answering the plan as it is now puts these words in your own words, to read again before anything is sent."),
  ];
}

/** @param {AnswerContext} context */
function movementNote(context) {
  const draft = context.draft;
  const movement = draft ? movementOf(draft, context.plan) : "none";
  if (!draft || movement === "none") return null;
  return h("div", { class: "moved", role: "note" },
    h("p", null, movementWords[movement], " Your draft is kept."),
    earlierWordsPart(draft, context.plan),
    h("button", { type: "button", onclick: () => context.actions.rebase(context.plan) }, "Answer the plan as it is now"));
}

/** @param {Handoff} handoff */
function sentLines(handoff) {
  const lines = (handoff.answers ?? []).map((answer) => `${answer.index}. ${[answer.pick && `${answer.pick.letter}. ${answer.pick.label}`, answer.words].filter(Boolean).join(" · ")}`);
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
  return h("p", null, `Picked up in ${by ? `the checkout on ${by}` : "a session"}${handoff.receipt?.takenAt ? ` at ${handoff.receipt.takenAt}` : ""}. It reads as recorded once the board shows the answer.`);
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
  if (context.takeHere.asked(handoff.pickupCode)) return h("p", { class: "quiet" }, `Passed to this conversation as "${pickupLine(handoff.pickupCode)}". It shows as picked up once a session takes it.`);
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

const WITHDRAWABLE = new Set(["queued", "stale"]);

/** A read-only companion sends nothing, so it offers no withdraw either. @param {Handoff} handoff @param {AnswerContext} context */
function withdrawButton(handoff, context) {
  if (context.readOnly || !WITHDRAWABLE.has(handoff.state)) return null;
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
  const onFile = answersOnFile(context.plan);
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


/** A read-only companion takes no answers, so it offers no press that would fail. */
function readOnlyLine() {
  return h("p", { class: "read-only-note", key: "read-only" }, "This companion was started read-only, so it takes no answers. Answer in the plan's own session, or start the companion without --read-only.");
}

/** One question's answer as it would be sent: the letter and label picked, the words, or that it is not answered. @param {Question} question @param {AnswerContext} context */
function previewLine(question, context) {
  const letter = pickShown(context.draft, question);
  const press = pressesOf(question, context.plan).find((candidate) => candidate.letter === letter);
  const words = wordsShown(context.draft, question).trim();
  const parts = [press && `${press.letter}. ${press.label}`, words && `"${words}"`].filter(Boolean);
  return h("li", { key: `p-${question.index}` }, `${question.index}. `, parts.length > 0 ? parts.join(" and ") : h("span", { class: "quiet" }, "not answered: the question stays open"));
}

/** @param {AnswerContext} context */
function yesPreviewLines(context) {
  const yes = context.draft?.yes;
  const note = context.draft?.note.trim();
  return [
    h("li", { key: "yes" }, yes === undefined ? h("span", { class: "quiet" }, "no yes or not yet chosen") : yes ? "Yes, build them" : "Not yet"),
    note ? h("li", { key: "note" }, `"${note}"`) : null,
  ];
}

/**
 * Exactly what Submit answer sends, in words, once there is something to send, and for which feature of which
 * project; in a read-only companion, the draft kept here. @param {AnswerContext} context
 */
function sendPreview(context) {
  if (!hasAnything(context.draft)) return null;
  const lines = context.plan.state === "awaits-yes" ? yesPreviewLines(context) : questionsInSteps(context.plan).map((question) => previewLine(question, context));
  return h("div", { class: "send-preview", key: "preview" },
    h("h3", null, context.readOnly ? "Your kept draft" : `What ${SUBMIT} sends`),
    h("p", { class: "quiet" }, `For ${parentName(context.project, context.plan.id)} in ${context.project.name}:`),
    h("ol", { class: "preview-list" }, lines));
}

/** Above the presses on the last step: what is sent and how the last press went. @param {AnswerContext} context */
function finishPart(context) {
  return [sendPreview(context), context.readOnly ? readOnlyLine() : sendStatus(context)];
}

/** Under Submit answer: where the answer goes and what happens to it. @param {AnswerContext} context @param {boolean} isLast */
function afterSubmit(context, isLast) {
  return isLast && !context.readOnly ? summary(context) : null;
}

/** Why the person is asked, in the plan's own words only: what it is for, and what waits on the answer. @param {Plan} plan */
function whyAsked(plan) {
  const purpose = planPurpose(plan);
  return h("div", { class: "why-asked", key: "why" },
    h("h3", { class: "visually-hidden" }, "Why you are asked"),
    purpose ? h("p", null, capitalised(purpose)) : null,
    h("p", null, startsWords(plan)));
}

/** The question in the plan's words, or as its presentation asks it. @param {Question} question @param {AnswerContext} context */
function askedWords(question, context) {
  const presented = presentedOf(context.plan, question);
  return presented ? presented.ask : spansDrawn(spansOf(capitalised(question.question)));
}

/** @param {Question} question @param {AnswerContext} context */
function comparisonOf(question, context) {
  const presented = presentedOf(context.plan, question);
  return presented ? [presentedComparison(question, presented), originalWording(question)] : choicesCompared(question);
}

/** Why it is asked, the question and its choices compared. @param {Question} question @param {AnswerContext} context @param {{ count: number, position: number }} at @param {string} headingId */
function askSide(question, context, at, headingId) {
  return h("div", { class: "ask-side" },
    whyAsked(context.plan),
    at.count > 1 ? h("p", { class: "step-position", "aria-live": "polite", tabindex: "-1" }, `Question ${at.position + 1} of ${at.count}`) : null,
    question.topic ? h("p", { class: "topic" }, question.topic) : null,
    h("h3", { class: "ask", id: headingId }, askedWords(question, context)),
    comparisonOf(question, context));
}

/**
 * One question: on the left why it is asked, the question and its choices compared; on the right the answer. The
 * others stay drawn but hidden, so a half-typed answer keeps its place.
 * @param {Question} question @param {AnswerContext} context @param {{ step: number, count: number, position: number }} at
 */
function questionStep(question, context, at) {
  const headingId = `${context.plan.id}-ask-${question.index}`;
  const isLast = at.position === at.count - 1;
  return h("div", { class: presentedOf(context.plan, question) ? "question presented" : "question", key: `q-${question.index}`, hidden: at.position !== at.step, role: "group", "aria-labelledby": headingId },
    askSide(question, context, at, headingId),
    h("div", { class: "answer-side" },
      choicePresses(question, context),
      wordsField(question, context),
      isLast ? finishPart(context) : null,
      pressRow(context, { isLast, question, steps: at.position === at.step ? stepPresses(at.position, at.count - 1, context) : null }),
      afterSubmit(context, isLast)));
}

/** @param {AnswerContext} context */
function yesForm(context) {
  const count = context.plan.tickets.length === 1 ? "this ticket" : `these ${context.plan.tickets.length} tickets`;
  return h("div", { class: "answer-form" }, movementNote(context),
    h("div", { class: "question yes", key: "yes", role: "group", "aria-labelledby": `${context.plan.id}-ask-yes` },
      h("div", { class: "ask-side" }, whyAsked(context.plan), h("p", { class: "topic" }, "Your yes"), h("h3", { class: "ask", id: `${context.plan.id}-ask-yes` }, `Build ${count}?`)),
      h("div", { class: "answer-side" },
        h("fieldset", { class: "presses", key: "presses" }, h("legend", { class: "answer-label" }, "Your answer"), yesPress(true, "Yes, build them", context), yesPress(false, "Not yet", context)),
        noteField(context),
        finishPart(context),
        pressRow(context, { isLast: true, steps: null }),
        afterSubmit(context, true))));
}

/** The questions one at a time, the last with what is sent and Submit answer. @param {AnswerContext} context */
function form(context) {
  if (context.plan.state === "awaits-yes") return yesForm(context);
  const questions = questionsInSteps(context.plan);
  const step = stepShown(context, questions.length - 1);
  return h("div", { class: "answer-form" },
    movementNote(context),
    presentationNote(context.plan),
    questions.map((question, position) => questionStep(question, context, { step, count: questions.length, position })));
}

/** @param {Plan} plan */
function isAnswerable(plan) {
  return plan.state === "questions" || plan.state === "awaits-yes";
}

/** @param {AnswerContext} context */
function formOrWhyNot(context) {
  if (context.plan.answerSentFromBoard) return h("p", { class: "quiet" }, "Answered from the board already. Nothing to send from here.");
  if (openHandoffShown(context)) return h("p", { class: "quiet" }, context.readOnly ? "An answer to these questions waits for a session." : "An answer to these questions waits for a session. To change it, withdraw it first.");
  return form(context);
}

/** The answers sent for a plan; its discussions are shown with what they are about. @param {Plan} plan */
function answersOnFile(plan) {
  return (plan.handoffs ?? []).filter((handoff) => !isDiscussion(handoff));
}

/** @param {Plan} plan */
function hasHandoffs(plan) {
  return answersOnFile(plan).length > 0;
}

/** @param {AnswerContext} context */
export function answerSection(context) {
  const isOpen = isAnswerable(context.plan);
  if (!isOpen && !hasHandoffs(context.plan)) return null;
  return h(
    "section",
    { class: "questions", "aria-labelledby": "questions-heading" },
    h("h2", { id: "questions-heading", class: "visually-hidden" }, isOpen ? openHeading(context.plan) : "Answers sent"),
    handoffsPart(context),
    isOpen ? formOrWhyNot(context) : null,
  );
}

/** @param {Plan} plan */
function openHeading(plan) {
  return plan.state === "awaits-yes" ? "Waits for your yes" : "Questions for you";
}
