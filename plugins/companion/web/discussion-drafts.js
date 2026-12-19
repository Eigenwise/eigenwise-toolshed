// A discussion the person is writing, kept in this browser under the project's own key, the feature and what it is
// about, with the round and revision of the plan it was written against, so it never shows under another feature and a
// plan that moved under it says so. Pure but for the storage handed in.

/**
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {{ index: number } | { section: string, heading: string }} DiscussionTarget
 * @typedef {{ planId: string, round: string, revision: string, sendId: string, words: string }} DiscussionDraft
 * @typedef {import("./drafts.js").DraftStorage} DraftStorage
 */

/** @param {DiscussionTarget} target */
export function targetKey(target) {
  return "index" in target ? `question-${target.index}` : `section-${target.section}`;
}

/** @param {string} projectKey @param {string} planId @param {DiscussionTarget} target */
export function discussionDraftKey(projectKey, planId, target) {
  return `companion-discussion:${projectKey}:${planId}:${targetKey(target)}`;
}

/** @param {object} value @param {string} name */
function hasText(value, name) {
  return typeof Reflect.get(value, name) === "string";
}

/** @param {unknown} value @returns {value is DiscussionDraft} */
function isDiscussionDraft(value) {
  if (typeof value !== "object" || value === null) return false;
  return ["sendId", "revision", "words"].every((name) => hasText(value, name));
}

/** @param {DraftStorage} storage @param {string} key @returns {DiscussionDraft | undefined} */
export function readDiscussionDraft(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) ?? "null");
    return isDiscussionDraft(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** @param {Plan} plan @param {string} sendId @returns {DiscussionDraft} */
export function blankDiscussionDraft(plan, sendId) {
  return { planId: plan.id, round: plan.round ?? "", revision: plan.revision, sendId, words: "" };
}

/** Every change takes a new send id, so changed words are a new discussion. @param {DiscussionDraft} draft @param {string} words @param {string} sendId */
export function withDiscussionWords(draft, words, sendId) {
  return { ...draft, words, sendId };
}

/** The words moved to the plan as it is now, once the person read it again. @param {DiscussionDraft} draft @param {Plan} plan @param {string} sendId */
export function discussionRebased(draft, plan, sendId) {
  return { ...draft, round: plan.round ?? "", revision: plan.revision, sendId };
}

/** @param {DiscussionDraft | undefined} draft */
export function hasDiscussionWords(draft) {
  return Boolean(draft && draft.words.trim() !== "");
}

/** Whether the plan changed since the words were written. @param {DiscussionDraft} draft @param {Plan} plan */
export function isDiscussionMoved(draft, plan) {
  return draft.round !== (plan.round ?? "") || draft.revision !== plan.revision;
}

/** What it is about, as the companion takes it: a question by its index or a part of the plan by its id, never a heading. @param {DiscussionTarget} target */
function aboutSent(target) {
  return "index" in target ? { index: target.index } : { section: target.section };
}

/**
 * What goes to the companion: the words, what they are about, and what was on screen, so a project, a plan or an owner
 * that moved under the page refuses it.
 * @param {string} projectId @param {DiscussionDraft} draft @param {DiscussionTarget} target @param {{ projectKey: string, ownerKey: string }} shown
 */
export function discussionBodyOf(projectId, draft, target, shown) {
  return { project: projectId, projectKey: shown.projectKey, ownerShown: shown.ownerKey, plan: draft.planId, round: draft.round, revision: draft.revision, sendId: draft.sendId, about: aboutSent(target), words: draft.words };
}
