// A draft answer lives in this browser, one per plan, with the round and revision it was written at. A reload or a
// failed send keeps it, and a plan that moved under it can say whether the questions or the scope moved.
// Pure but for the storage handed in.

/**
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {import("./model.js").Question} Question
 * @typedef {{
 *   planId: string, round: string, revision: string, sendId: string,
 *   picks: Record<string, string>, words: Record<string, string>, asked: Record<string, string>,
 *   note: string, yes?: boolean
 * }} Draft
 * @typedef {{ getItem: (key: string) => string | null, setItem: (key: string, value: string) => void, removeItem: (key: string) => void }} DraftStorage
 * @typedef {'none' | 'questions' | 'scope'} Movement
 */

/** Under the project's own key and the plan's id, so a look-alike plan in another project never shows it. @param {string} projectKey @param {string} planId */
export function draftKey(projectKey, planId) {
  return `companion-draft:${projectKey}:${planId}`;
}

/** @param {unknown} value @returns {value is Draft} */
function isDraft(value) {
  const draft = /** @type {Partial<Draft> | null} */ (value);
  return Boolean(draft && typeof draft.sendId === "string" && typeof draft.revision === "string" && draft.picks && draft.words);
}

/** @param {DraftStorage} storage @param {string} key @returns {Draft | undefined} */
export function readDraft(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) ?? "null");
    return isDraft(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** @param {DraftStorage} storage @param {string} key @param {Draft} draft */
export function saveDraft(storage, key, draft) {
  try {
    storage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** @param {DraftStorage} storage @param {string} key */
export function dropDraft(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    // A storage that refuses leaves an old draft behind, which the next send replaces.
  }
}

/** What a question was when it was answered, so an answer is kept only while its question reads the same. @param {Question} question */
function fingerprintOf(question) {
  return JSON.stringify(question);
}

/** @param {Plan} plan @param {string} sendId @returns {Draft} */
export function blankDraft(plan, sendId) {
  return { planId: plan.id, round: plan.round ?? "", revision: plan.revision, sendId, picks: {}, words: {}, asked: {}, note: "" };
}

/**
 * Every change takes a new send id: a send of the changed draft is a new send, never mistaken for the one before.
 * @param {Draft} draft @param {Partial<Draft>} change @param {string} sendId @returns {Draft}
 */
function changed(draft, change, sendId) {
  return { ...draft, ...change, sendId };
}

/** @param {Draft} draft @param {Question} question @param {string} letter @param {string} sendId */
export function withPick(draft, question, letter, sendId) {
  const key = String(question.index);
  return changed(draft, { picks: { ...draft.picks, [key]: letter }, asked: { ...draft.asked, [key]: fingerprintOf(question) } }, sendId);
}

/** @param {Draft} draft @param {Question} question @param {string} text @param {string} sendId */
export function withWords(draft, question, text, sendId) {
  const key = String(question.index);
  return changed(draft, { words: { ...draft.words, [key]: text }, asked: { ...draft.asked, [key]: fingerprintOf(question) } }, sendId);
}

/** @param {Draft} draft @param {string} text @param {string} sendId */
export function withNote(draft, text, sendId) {
  return changed(draft, { note: text }, sendId);
}

/** @param {Draft} draft @param {boolean} yes @param {string} sendId */
export function withYes(draft, yes, sendId) {
  return changed(draft, { yes }, sendId);
}

/** Whether the plan moved since the draft was written, and what moved. @param {Draft} draft @param {Plan} plan @returns {Movement} */
export function movementOf(draft, plan) {
  if (draft.round !== (plan.round ?? "")) return "questions";
  return draft.revision === plan.revision ? "none" : "scope";
}

/** @param {Draft} draft @param {Question} question */
function isAnsweredAsAsked(draft, question) {
  return draft.asked[String(question.index)] === fingerprintOf(question);
}

/** @param {Record<string, string>} values @param {string[]} keys */
function onlyKeys(values, keys) {
  return Object.fromEntries(Object.entries(values).filter(([key]) => keys.includes(key)));
}

/** @param {Draft} draft @param {Plan} plan @param {string} index */
function isAskedAsNow(draft, plan, index) {
  const question = plan.questions.find((candidate) => String(candidate.index) === index);
  return question !== undefined && isAnsweredAsAsked(draft, question);
}

/**
 * The person's own words written for a question that reads differently now, or is no longer asked: kept in view, and
 * carried into the draft when they answer the plan as it is now. @param {Draft} draft @param {Plan} plan
 * @returns {{ index: number, words: string }[]}
 */
export function wordsForEarlierWording(draft, plan) {
  return Object.entries(draft.words)
    .filter(([index, words]) => words.trim() !== "" && !isAskedAsNow(draft, plan, index))
    .map(([index, words]) => ({ index: Number(index), words }));
}

/**
 * Earlier words carried into the own-words field of the question with the same number, or the first question when that
 * one is gone, after anything already written there. @param {Record<string, string>} words @param {Record<string, string>} asked
 * @param {Plan} plan @param {{ index: number, words: string }} earlier
 */
function carried(words, asked, plan, earlier) {
  const question = plan.questions.find((candidate) => candidate.index === earlier.index) ?? plan.questions[0];
  if (!question) return { words, asked };
  const key = String(question.index);
  const before = words[key]?.trim();
  return { words: { ...words, [key]: before ? `${before}\n${earlier.words}` : earlier.words }, asked: { ...asked, [key]: fingerprintOf(question) } };
}

/**
 * The draft moved to the plan as it is now. An answer whose question still reads the same is kept. A pick whose
 * question changed is dropped, so nothing is sent to a question the person did not see; the words written for it are
 * carried into the own-words field, to read again before they are sent.
 * @param {Draft} draft @param {Plan} plan @param {string} sendId @returns {Draft}
 */
export function rebased(draft, plan, sendId) {
  const kept = plan.questions.filter((question) => isAnsweredAsAsked(draft, question)).map((question) => String(question.index));
  const moved = wordsForEarlierWording(draft, plan).reduce((own, earlier) => carried(own.words, own.asked, plan, earlier), { words: onlyKeys(draft.words, kept), asked: onlyKeys(draft.asked, kept) });
  const change = { round: plan.round ?? "", revision: plan.revision, picks: onlyKeys(draft.picks, kept), ...moved };
  return changed(draft, change, sendId);
}

/** The pick shown for a question: only one made by the person, to this question as it reads now. @param {Draft | undefined} draft @param {Question} question */
export function pickShown(draft, question) {
  return draft && isAnsweredAsAsked(draft, question) ? draft.picks[String(question.index)] : undefined;
}

/** @param {Draft | undefined} draft @param {Question} question */
export function wordsShown(draft, question) {
  return draft && isAnsweredAsAsked(draft, question) ? draft.words[String(question.index)] ?? "" : "";
}

/** @param {Draft | undefined} draft */
export function hasAnything(draft) {
  if (!draft) return false;
  const words = Object.values(draft.words).some((text) => text.trim() !== "");
  return Object.keys(draft.picks).length > 0 || words || draft.note.trim() !== "" || draft.yes !== undefined;
}

/**
 * What goes to the companion: letters and words only; the companion reads the labels from the plan itself. The project
 * goes by its id and by the key it was shown under, so the companion refuses it if the folders moved under the page; the
 * owner by the checkout it was shown as, so it refuses it if the plan changed owner.
 * @param {string} projectId @param {Draft} draft @param {string} [projectKey] @param {string} [ownerShown]
 */
export function sendBodyOf(projectId, draft, projectKey, ownerShown) {
  const indexes = [...new Set([...Object.keys(draft.picks), ...Object.keys(draft.words)])];
  const answers = indexes.map((key) => ({ index: Number(key), letter: draft.picks[key], words: draft.words[key] }));
  const shown = { ...(projectKey ? { projectKey } : {}), ...(ownerShown ? { ownerShown } : {}) };
  return { project: projectId, ...shown, plan: draft.planId, round: draft.round, revision: draft.revision, sendId: draft.sendId, answers, note: draft.note, yes: draft.yes };
}

/**
 * A withdrawn answer back as a draft, so withdrawing to change one word does not lose the rest.
 * @param {import("./model.js").Handoff} handoff @param {Plan} plan @param {string} sendId @returns {Draft}
 */
export function draftFromHandoff(handoff, plan, sendId) {
  const questions = new Map(plan.questions.map((question) => [question.index, question]));
  let draft = blankDraftOfHandoff(handoff, plan, sendId);
  for (const answer of handoff.answers ?? []) {
    const question = questions.get(answer.index);
    if (question) draft = withHandoffAnswer(draft, question, answer, sendId);
  }
  return draft;
}

/** @param {import("./model.js").Handoff} handoff @param {Plan} plan @param {string} sendId @returns {Draft} */
function blankDraftOfHandoff(handoff, plan, sendId) {
  return { ...blankDraft(plan, sendId), round: handoff.round, revision: handoff.revision, note: handoff.note ?? "", ...(handoff.yes === undefined ? {} : { yes: handoff.yes }) };
}

/** @param {Draft} draft @param {Question} question @param {import("./model.js").HandoffAnswer} answer @param {string} sendId @returns {Draft} */
function withHandoffAnswer(draft, question, answer, sendId) {
  const picked = answer.pick ? withPick(draft, question, answer.pick.letter, sendId) : draft;
  return answer.words ? withWords(picked, question, answer.words, sendId) : picked;
}

/**
 * Why a send is refused because what is on screen moved under the form: the project or the plan shown above Send is no
 * longer the one open. Nothing when they still match.
 * @param {{ projectKey: string, planId: string }} shown @param {{ projectKey: string, planId?: string }} current
 */
export function refusalOfMovedSend(shown, current) {
  if (shown.projectKey !== current.projectKey) return "The project changed under this form, so nothing was sent. Your draft is kept with the project it was written in.";
  if (shown.planId !== current.planId) return "The feature on screen changed under this form, so nothing was sent. Your draft is kept with the feature it was written for.";
  return undefined;
}
