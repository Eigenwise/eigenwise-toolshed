// Discussing a plan from the page: the words kept as a draft per project, feature and what they are about, the one
// press that sends them as a discussion, and where it went. Inside a host that takes messages, a discussion addressed
// to this conversation's checkout is handed to it by its code; anywhere else, or when the host refuses, the words stay
// and the page gives the code and the line to say. Nothing here ever claims a session read it.
import { blankDiscussionDraft, discussionBodyOf, discussionDraftKey, discussionRebased, hasDiscussionWords, readDiscussionDraft, withDiscussionWords } from "./discussion-drafts.js";
import { dropDraft, refusalOfMovedSend, saveDraft } from "./drafts.js";
import { pickupLine, projectKeyOf } from "./model.js";

/**
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {import("./model.js").Project} Project
 * @typedef {import("./model.js").Handoff} Handoff
 * @typedef {import("./discussion-drafts.js").DiscussionTarget} DiscussionTarget
 * @typedef {import("./discussion-drafts.js").DiscussionDraft} DiscussionDraft
 * @typedef {import("./drafts.js").DraftStorage} DraftStorage
 * @typedef {import("./transport-http.js").DeskReply} DeskReply
 * @typedef {{ projectKey: string, planId: string, ownerKey: string }} Shown
 * @typedef {{ phase: 'sending' } | { phase: 'refused' | 'failed', message: string } | { phase: 'queued', handoff: Handoff, delivered: boolean, why?: string }} DiscussStatus
 * @typedef {{
 *   storage: DraftStorage,
 *   sendDiscussion: (body: Record<string, unknown>) => Promise<{ reply: DeskReply }>,
 *   conversation?: { askConversation: (line: string) => Promise<unknown> },
 *   projectNow: () => Project | undefined, planIdOnScreen: () => string | undefined,
 *   newSendId: () => string, render: () => void, refreshSoon: () => void
 * }} DiscussingNeeds
 */

const UNREACHABLE = "The companion could not be reached, so nothing was sent. Your words are kept: start the companion again, then press Discuss.";
const REFUSED = "The companion refused the discussion. Your words are kept.";
const NO_CONVERSATION = "this page has no conversation to hand it to.";
const HOST_REFUSED = "the host did not take the message.";

/** @param {DeskReply} reply */
function queuedOf(reply) {
  return reply.outcome === "created" || reply.outcome === "existing" ? reply.handoff : undefined;
}

/** @param {DiscussingNeeds} needs */
export function createDiscussing(needs) {
  /** @type {Map<string, DiscussStatus>} */
  const statuses = new Map();

  /** @param {Plan} plan @param {DiscussionTarget} target */
  function keyOf(plan, target) {
    const project = needs.projectNow();
    return discussionDraftKey(project ? projectKeyOf(project) : "", plan.id, target);
  }

  /** @param {string} key @param {DiscussStatus | undefined} status */
  function setStatus(key, status) {
    if (status) statuses.set(key, status);
    else statuses.delete(key);
    needs.render();
  }

  /** @param {Plan} plan @param {DiscussionTarget} target @param {(draft: DiscussionDraft, sendId: string) => DiscussionDraft} change */
  function edit(plan, target, change) {
    const key = keyOf(plan, target);
    const draft = readDiscussionDraft(needs.storage, key) ?? blankDiscussionDraft(plan, needs.newSendId());
    saveDraft(needs.storage, key, change(draft, needs.newSendId()));
    setStatus(key, statuses.get(key)?.phase === "sending" ? statuses.get(key) : undefined);
  }

  /**
   * Hands the discussion to this conversation only where the companion said its checkout is the one addressed, or no
   * owner is on file. @param {Handoff} handoff @param {{ offerHere: boolean, why: string } | undefined} place @returns {Promise<DiscussStatus>}
   */
  async function deliveryOf(handoff, place) {
    if (!needs.conversation) return { phase: "queued", handoff, delivered: false, why: NO_CONVERSATION };
    if (place?.offerHere !== true) return { phase: "queued", handoff, delivered: false, why: place?.why ?? NO_CONVERSATION };
    try {
      await needs.conversation.askConversation(pickupLine(handoff.pickupCode));
      return { phase: "queued", handoff, delivered: true };
    } catch {
      return { phase: "queued", handoff, delivered: false, why: HOST_REFUSED };
    }
  }

  /**
   * Words written while the press was on its way are a new draft under a new send id: only the draft that was sent is
   * dropped once it reached the conversation. @param {string} key @param {string} sentId
   */
  function dropIfSent(key, sentId) {
    if (readDiscussionDraft(needs.storage, key)?.sendId === sentId) dropDraft(needs.storage, key);
  }

  /** @param {string} key @param {DeskReply} reply @param {string} sentId */
  async function receive(key, reply, sentId) {
    const handoff = queuedOf(reply);
    if (!handoff) return setStatus(key, { phase: "refused", message: reply.message ?? REFUSED });
    needs.refreshSoon();
    const status = await deliveryOf(handoff, reply.place);
    if (status.phase === "queued" && status.delivered) dropIfSent(key, sentId);
    setStatus(key, status);
  }

  /** The words a press sends, or none: nothing written, or the same discussion already on its way. @param {string} key */
  function draftToSend(key) {
    const draft = readDiscussionDraft(needs.storage, key);
    return hasDiscussionWords(draft) && statuses.get(key)?.phase !== "sending" ? draft : undefined;
  }

  /** Why the press is refused because the project or the plan on screen moved under it, if they did. @param {Shown} shown */
  function movedOnScreen(shown) {
    const project = needs.projectNow();
    return refusalOfMovedSend(shown, { projectKey: project ? projectKeyOf(project) : "", planId: needs.planIdOnScreen() });
  }

  /** @param {DiscussionDraft} draft @param {DiscussionTarget} target @param {Shown} shown */
  function bodyFor(draft, target, shown) {
    return discussionBodyOf(needs.projectNow()?.id ?? "", draft, target, shown);
  }

  return {
    /** What is kept for one discussion: its words and how its last press went. @param {Plan} plan @param {DiscussionTarget} target */
    discussionOf(plan, target) {
      const key = keyOf(plan, target);
      return { draft: readDiscussionDraft(needs.storage, key), status: statuses.get(key) };
    },
    /** @param {Plan} plan @param {DiscussionTarget} target @param {string} words */
    writeDiscussion(plan, target, words) {
      edit(plan, target, (draft, sendId) => withDiscussionWords(draft, words, sendId));
    },
    /** @param {Plan} plan @param {DiscussionTarget} target */
    rebaseDiscussion(plan, target) {
      edit(plan, target, (draft, sendId) => discussionRebased(draft, plan, sendId));
    },
    /**
     * Sends the words shown above the press, once: a second press while it is on its way sends nothing, and a press of
     * the same words again is the same discussion. @param {Plan} plan @param {DiscussionTarget} target @param {Shown} shown
     */
    async discuss(plan, target, shown) {
      const key = keyOf(plan, target);
      const draft = draftToSend(key);
      if (!draft) return;
      const moved = movedOnScreen(shown);
      if (moved) return setStatus(key, { phase: "refused", message: moved });
      setStatus(key, { phase: "sending" });
      try {
        await receive(key, (await needs.sendDiscussion(bodyFor(draft, target, shown))).reply, draft.sendId);
      } catch {
        setStatus(key, { phase: "failed", message: UNREACHABLE });
      }
    },
  };
}
