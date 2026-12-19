// Discuss without answering: the person's own question or alternative about one question or one part of a plan, sent
// to the plan's session as a discussion. It answers nothing and the question stays open. It opens in place from one
// quiet press, the press inside shows what it sends, and what was sent reads as it is on file: queued and not yet
// picked up, passed to this conversation, picked up, or not delivered, with the code and the line to say. A read-only
// companion shows the kept words and offers no press.
import { fieldValue, h } from "../dom.js";
import { hasDiscussionWords, isDiscussionMoved, targetKey } from "../discussion-drafts.js";
import { checkoutKey, handoffStateWord, isDiscussion, pickupLine, projectKeyOf } from "../model.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("../model.js").Handoff} Handoff
 * @typedef {import("../discussion-drafts.js").DiscussionTarget} DiscussionTarget
 * @typedef {import("../discussion-drafts.js").DiscussionDraft} DiscussionDraft
 * @typedef {import("../discussing.js").DiscussStatus} DiscussStatus
 * @typedef {import("../discussing.js").Shown} Shown
 * @typedef {{
 *   discussionOf?: (plan: Plan, target: DiscussionTarget) => { draft?: DiscussionDraft, status?: DiscussStatus },
 *   writeDiscussion?: (plan: Plan, target: DiscussionTarget, words: string) => void,
 *   rebaseDiscussion?: (plan: Plan, target: DiscussionTarget) => void,
 *   discuss?: (plan: Plan, target: DiscussionTarget, shown: Shown) => void
 * }} DiscussActions
 * @typedef {{ project: Project, plan: Plan, target: DiscussionTarget, readOnly?: boolean, actions: DiscussActions }} DiscussContext
 * @typedef {{ draft?: DiscussionDraft, status?: DiscussStatus }} DiscussKept
 */

/** @param {Handoff} handoff @param {DiscussionTarget} target */
function isAbout(handoff, target) {
  const about = handoff.about;
  if (!about) return false;
  return "index" in target ? "index" in about && about.index === target.index : "section" in about && about.section === target.section;
}

/** The discussions on file about this one thing, newest first as the workspace lists them. @param {Plan} plan @param {DiscussionTarget} target */
export function discussionsAbout(plan, target) {
  return (plan.handoffs ?? []).filter((handoff) => isDiscussion(handoff) && isAbout(handoff, target));
}

/** @param {DiscussionTarget} target */
function aboutWords(target) {
  return "index" in target ? `question ${target.index}` : `"${target.heading}"`;
}

/** The same line takes an answer or a discussion; a discussion taken answers nothing. @param {string} pickupCode */
function sayLine(pickupCode) {
  return h("p", null, "In the session that should take it, say: ", h("code", { class: "say" }, pickupLine(pickupCode)), " It takes the discussion and answers nothing.");
}

/** A discussion's state, named as a discussion so it never reads as an answer. @param {Handoff} handoff */
function discussionStateWords(handoff) {
  const words = handoffStateWord(handoff.state);
  return `Discussion ${words.charAt(0).toLowerCase()}${words.slice(1)}`;
}

/** One discussion on file, in its own words and state, and the line to say while it waits. @param {Handoff} handoff */
function sentCard(handoff) {
  return h("div", { class: "handoff discussion-sent", "data-state": handoff.state, key: `d-${handoff.pickupCode}` },
    h("p", { class: "handoff-state" }, discussionStateWords(handoff), " ", h("span", { class: "id" }, handoff.pickupCode)),
    h("p", { class: "sent" }, handoff.words ?? ""),
    handoff.state === "queued" ? sayLine(handoff.pickupCode) : null);
}

/**
 * Where a queued discussion went; the line to say is given here only while the discussion is not listed above with it.
 * @param {Extract<DiscussStatus, { phase: 'queued' }>} status @param {Handoff[]} sent
 */
function queuedLines(status, sent) {
  const code = status.handoff.pickupCode;
  if (status.delivered) return [h("p", null, `Passed to this conversation as "${pickupLine(code)}". It shows as picked up once a session takes it.`)];
  const isListed = sent.some((handoff) => handoff.pickupCode === code);
  return [h("p", null, `Not delivered: ${status.why ?? ""} Your words stay here, and it waits under code `, h("strong", { class: "code" }, code), "."), isListed ? null : sayLine(code)];
}

/** How the last press went, in words; nothing before one. @param {DiscussStatus | undefined} status @param {Handoff[]} sent */
function statusPart(status, sent) {
  if (!status) return null;
  if (status.phase === "sending") return h("p", { class: "send-status", role: "status" }, "Sending...");
  if (status.phase === "queued") return h("div", { class: status.delivered ? "discuss-status" : "discuss-status is-problem", role: "status" }, queuedLines(status, sent));
  return h("p", { class: "send-status is-problem", role: "alert" }, status.message);
}

/** What the press sends, shown beside it before it is pressed. @param {DiscussContext} context @param {DiscussionDraft | undefined} draft */
function preview(context, draft) {
  if (!hasDiscussionWords(draft)) return h("p", { class: "quiet" }, "Nothing written yet.");
  return h("p", { class: "discuss-preview" }, `Discuss sends "${draft?.words.trim()}" about ${aboutWords(context.target)} to the plan's session. It answers nothing.`);
}

/** @param {DiscussContext} context @param {DiscussionDraft | undefined} draft */
function movedNote(context, draft) {
  if (!draft || !isDiscussionMoved(draft, context.plan)) return null;
  return h("div", { class: "moved", role: "note" },
    h("p", null, "The plan changed since you wrote this. Your words are kept: read it again first."),
    h("button", { type: "button", onclick: () => context.actions.rebaseDiscussion?.(context.plan, context.target) }, "Discuss the plan as it is now"));
}

/** @param {DiscussContext} context @param {DiscussKept} kept @param {Handoff[]} sent */
function form(context, kept, sent) {
  const id = `${context.plan.id}-discuss-${targetKey(context.target)}`;
  const shown = { projectKey: projectKeyOf(context.project), planId: context.plan.id, ownerKey: checkoutKey(context.plan.owner) };
  const isSending = kept.status?.phase === "sending";
  return [
    h("label", { for: id, class: "words-label" }, "Your question, or what you would do instead"),
    h("textarea", { id, rows: 2, value: kept.draft?.words ?? "", oninput: (event) => context.actions.writeDiscussion?.(context.plan, context.target, fieldValue(event)) }),
    movedNote(context, kept.draft),
    preview(context, kept.draft),
    h("button", { type: "button", class: "discuss-button", disabled: !hasDiscussionWords(kept.draft) || isSending, onclick: () => context.actions.discuss?.(context.plan, context.target, shown) }, "Discuss"),
    statusPart(kept.status, sent),
  ];
}

/** A read-only companion shows the words kept here and sends nothing. @param {DiscussionDraft | undefined} draft */
function readOnlyPart(draft) {
  return [
    h("p", { class: "quiet" }, "This companion was started read-only, so it sends no discussion."),
    hasDiscussionWords(draft) ? h("p", { class: "kept-words" }, h("span", { class: "words-label" }, "Your kept words: "), draft?.words ?? "") : null,
  ];
}

/** Open whenever there is something in it to read: words, a press, or a discussion on file. @param {DiscussKept} kept @param {Handoff[]} sent */
function isOpenWith(kept, sent) {
  return hasDiscussionWords(kept.draft) || kept.status !== undefined || sent.length > 0;
}

/**
 * The Discuss control for one question or one part of a plan: one call wherever a plan shows something the person may
 * want to talk through before answering. @param {DiscussContext} context
 */
export function discussControl(context) {
  const kept = context.actions.discussionOf?.(context.plan, context.target) ?? {};
  const sent = discussionsAbout(context.plan, context.target);
  return h("details", { class: "discuss", key: `discuss-${targetKey(context.target)}`, ...(isOpenWith(kept, sent) ? { open: true } : {}) },
    h("summary", null, "Discuss, no decision"),
    h("p", { class: "quiet" }, "Discussing never answers or approves anything. Ask about it or suggest something else: it goes to the plan's session as a discussion, and the question stays open."),
    sent.map(sentCard),
    context.readOnly ? readOnlyPart(kept.draft) : form(context, kept, sent));
}
