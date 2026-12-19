// Reading the workspace view model (version 1). Pure: values in, values out.

/**
 * @typedef {{ installed: boolean, enabledHere: boolean, loaded: 'yes' | 'no' | 'unknown', hasData: boolean, note?: string }} Availability
 * @typedef {{ known: boolean, branch?: string, worktree?: string, startedBy: 'person' | 'session' | 'unknown', lastActivity?: string, basis: 'observed' | 'inferred' | 'unknown' }} Owner
 * @typedef {{ label: string, gets?: string, costs?: string }} Option
 * @typedef {{ index: number, topic: string, question: string, recommended: string[], options: Option[] }} Question
 * @typedef {{ id: string, status: string }} Blocker
 * @typedef {'yes' | 'no' | 'unknown'} Fact
 * @typedef {{ committed: Fact, merged: Fact, released: Fact }} DeliveryFacts
 * @typedef {{ id: string, kind: string, target: string, status: string, created: string, ticketId?: string }} Proposal
 * @typedef {{ proposals: Proposal[], byStatus: Record<string, number>, round?: { id: string, started: string, stage: string, findings: number, answered: number } }} QuartermasterEvidence
 * @typedef {{ sessions: { session: string, lastTurnAt: string, model: string, turns: number }[] }} UsageEvidence
 * @typedef {{ pathRules: string[], promptRules: string[] }} RulesEvidence
 * @typedef {{ id: string, title: string, status: string, kind: string, mode: string, category: string, story?: string, branch?: string, pullRequest?: string, blockedBy: Blocker[], waitsOn?: Blocker[], owner: Owner, lastLog?: { at: string, text: string }, doneWhen?: string, issue?: string, reviewedWithStory?: boolean, reviewEnded?: 'passed' | 'found-problems' | 'skipped', delivery?: DeliveryFacts, what?: Span[], doneWhenItems?: Span[][], evidence?: Evidence[], stages?: Stage[], history?: { at?: string, text: string }[], whatFiled?: string, presented?: PresentedTask }} TicketLine
 * @typedef {{ name: string, outcome: string }} PresentedTask
 * @typedef {import("./filed-text.js").Span} Span
 * @typedef {{ at: string, kind: 'check' | 'review-passed' | 'review-found-problems' | 'review-skipped', text: string }} Evidence
 * @typedef {{ stage: 'built' | 'reviewed' | 'committed' | 'merged' | 'released', state: 'reached' | 'not-reached' | 'unknown', fact: { at?: string, text: string } }} Stage
 * @typedef {{ kind: string, label?: string, lines?: number, labels?: string[], active?: number, rows?: { label: string, note?: string }[] }} SketchRow
 * @typedef {{ letter: string, label: string, consequence: string, sketch?: SketchRow[] }} PresentedChoice
 * @typedef {{ index: number, ask: string, choices: PresentedChoice[], compare?: { aspect: string, cells: Record<string, string> }[] }} PresentedQuestion
 * @typedef {{ name?: string, summary?: string, questions: PresentedQuestion[] }} Presentation
 * @typedef {{ known: boolean, branch?: string, worktree?: string, basis: 'observed' | 'inferred' | 'unknown' }} IntendedOwner
 * @typedef {{ index: number, question: string, pick?: { letter: string, label: string }, words?: string }} HandoffAnswer
 * @typedef {'queued' | 'taken' | 'recorded' | 'answered-differently' | 'withdrawn' | 'stale'} HandoffState
 * @typedef {{
 *   sendId: string, pickupCode: string, planId: string, round: string, revision: string, intendedOwner: IntendedOwner,
 *   answers: HandoffAnswer[], yes?: boolean, note?: string, createdAt: string,
 *   receipt?: { takenAt: string, byBranch?: string, byWorktree?: string },
 *   state: HandoffState, recorded?: { question: string, answer: string }[], file: string
 * }} Handoff
 * @typedef {{ id: string, title: string, name?: string, reference?: string, purpose?: string, state: 'questions' | 'awaits-yes' | 'in-flight' | 'done', owner: Owner, round?: string, revision: string, answerSentFromBoard?: boolean, inShort: string, questions: Question[], decided: { question: string, answer: string, decidedBy: string }[], tickets: TicketLine[], path?: string[] | string, excerpts?: { file: string, firstLine: number, lines: string }[], analysis?: string, handoffs?: Handoff[], presentation?: Presentation, presentationNote?: { kind: 'stale' | 'refused', reason: string } }} Plan
 * @typedef {{ kind: 'plan' | 'ticket', id: string, title: string, why: string, owner: Owner, since?: string, presented?: PresentedTask }} Item
 * @typedef {{ at: string, id: string, text: string }} Change
 * @typedef {{ kind: 'answer-plan' | 'answer-ticket' | 'open' | 'none', id?: string, label: string }} Action
 * @typedef {{ sidequest: Availability, quartermaster: Availability, observability: Availability, liveRules: Availability }} Plugins
 * @typedef {{ id: string, key?: string, name: string, boardFound: boolean, prefix?: string, plugins: Plugins, focus: { objective: string | null, nextAction: Action | null }, needsYou: Item[], running: Item[], ready: Item[], blocked: Item[], recent: Change[], plans: Plan[], tickets: TicketLine[], quartermaster?: QuartermasterEvidence, usage?: UsageEvidence, rules?: RulesEvidence }} Project
 * @typedef {{ version: number, generatedAt: string, projects: Project[] }} Workspace
 */

/** @type {Record<string, string>} */
const statusWords = {
  inbox: "proposed",
  ready: "ready",
  doing: "in progress",
  review: "in review",
  "needs-you": "waits on you",
  blocked: "blocked",
  waiting: "waiting",
  parked: "set aside",
  done: "done",
  dropped: "dropped",
  "not-on-board": "not on this board",
};

/** @param {string} status */
export function statusWord(status) {
  return statusWords[status] ?? status;
}

/** @type {Record<Plan['state'], string>} */
const planStateWords = {
  questions: "questions for you",
  "awaits-yes": "waits for your yes",
  "in-flight": "being built",
  done: "done",
};

/** @param {Plan['state']} state */
export function planStateWord(state) {
  return planStateWords[state] ?? state;
}

/** @param {Owner | undefined} owner */
export function isOwnerKnown(owner) {
  return Boolean(owner?.known && (owner.branch || owner.worktree));
}

/**
 * The checkout an owner names, in words. Never a session or a chat: two chats can share a checkout.
 * @param {Owner | undefined} owner
 */
export function checkoutWords(owner) {
  if (!owner || !isOwnerKnown(owner)) return "owner not recorded";
  const parts = [owner.branch && `branch ${owner.branch}`, owner.worktree && `worktree ${owner.worktree}`];
  return parts.filter(Boolean).join(", ");
}

/** @param {Owner | undefined} owner */
export function basisWord(owner) {
  return isOwnerKnown(owner) ? owner?.basis ?? "unknown" : "unknown";
}

/** @param {Owner | undefined} owner */
function checkoutKey(owner) {
  return isOwnerKnown(owner) ? `${owner?.branch ?? ""}|${owner?.worktree ?? ""}` : "not-recorded";
}

/**
 * @param {Item[]} items
 * @returns {{ key: string, owner: Owner | undefined, items: Item[] }[]}
 */
export function groupByCheckout(items) {
  /** @type {Map<string, { key: string, owner: Owner | undefined, items: Item[] }>} */
  const groups = new Map();
  for (const item of items) {
    const key = checkoutKey(item.owner);
    const group = groups.get(key) ?? { key, owner: item.owner, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/**
 * Every project with something waiting, the chosen one first.
 * @param {Workspace} workspace
 * @param {string | undefined} chosenId
 */
export function inboxProjects(workspace, chosenId) {
  const waiting = workspace.projects.filter((project) => project.needsYou.length > 0);
  return [...waiting.filter((project) => project.id === chosenId), ...waiting.filter((project) => project.id !== chosenId)];
}

/** The project's own key from the server, which stays the same whatever order the folders are given in. @param {Project} project */
export function projectKeyOf(project) {
  return project.key ?? project.name;
}

/** @param {Workspace} workspace @param {string | undefined} id */
export function findProject(workspace, id) {
  return workspace.projects.find((project) => project.id === id);
}

/** @param {Workspace} workspace */
export function defaultProjectId(workspace) {
  const waiting = workspace.projects.find((project) => project.needsYou.length > 0);
  return (waiting ?? workspace.projects[0])?.id;
}

/**
 * The one item the person should see first: the one the next action names, else the first waiting.
 * @param {Project} project
 * @returns {Item | undefined}
 */
export function mostBlocking(project) {
  const actionId = project.focus.nextAction?.id;
  return project.needsYou.find((item) => item.id === actionId) ?? project.needsYou[0];
}

/** @param {Project} project @param {string} id */
export function findPlan(project, id) {
  return project.plans.find((plan) => plan.id === id);
}

/** @param {Project} project @param {string} id */
export function findTicket(project, id) {
  return project.tickets.find((ticket) => ticket.id === id) ?? project.plans.flatMap((plan) => plan.tickets).find((ticket) => ticket.id === id);
}

/**
 * The plan the wide screen shows beside the overview: the one the next action names, else the first still open.
 * @param {Project} project
 */
export function defaultPlan(project) {
  const actionId = project.focus.nextAction?.id;
  const open = project.plans.filter((plan) => plan.state !== "done");
  return project.plans.find((plan) => plan.id === actionId) ?? open[0];
}

/**
 * Which tickets each ticket waits for and which it unlocks, within the list given.
 * @param {TicketLine[]} tickets
 * @returns {Map<string, string[]>}
 */
export function unlocksByTicket(tickets) {
  /** @type {Map<string, string[]>} */
  const unlocks = new Map(tickets.map((ticket) => [ticket.id, []]));
  for (const ticket of tickets) {
    for (const blocker of ticket.blockedBy) unlocks.get(blocker.id)?.push(ticket.id);
  }
  return unlocks;
}

/** @param {Blocker} blocker */
function isCleared(blocker) {
  return blocker.status === "done";
}

/**
 * The tickets that can start once this plan is answered: nothing else left in their way.
 * @param {Plan} plan
 */
export function freedByAnswer(plan) {
  if (plan.state !== "questions" && plan.state !== "awaits-yes") return [];
  return plan.tickets.filter((ticket) => ticket.blockedBy.every(isCleared)).map((ticket) => ticket.id);
}

/**
 * @typedef {{ letter: string, label: string, gets?: string, costs?: string, isRecommended: boolean }} Choice
 */

/**
 * The answers a question offers, lettered as the board letters them: A is the recommended answer, the others follow.
 * @param {Question} question
 * @returns {Choice[]}
 */
export function choicesOf(question) {
  const others = question.options.map((option, position) => ({ ...option, letter: String.fromCharCode(66 + position), isRecommended: false }));
  if (question.recommended.length === 0) return others;
  return [{ letter: "A", label: question.recommended.join("; "), isRecommended: true }, ...others];
}

/** A handoff still waiting on a session: queued, or taken and not yet on the board. @param {Handoff} handoff */
export function isOpenHandoff(handoff) {
  return handoff.state === "queued" || handoff.state === "taken";
}

/** The answer queued for the questions as they are now, if there is one. @param {Plan} plan */
export function openHandoffOf(plan) {
  return (plan.handoffs ?? []).find((handoff) => handoff.round === plan.round && isOpenHandoff(handoff));
}

/** @type {Record<HandoffState, string>} */
const handoffStateWords = {
  queued: "Queued",
  taken: "Taken by a session",
  recorded: "Recorded on the board",
  "answered-differently": "Answered differently elsewhere",
  withdrawn: "Withdrawn",
  stale: "Not taken, and the plan changed since",
};

/** @param {HandoffState} state */
export function handoffStateWord(state) {
  return handoffStateWords[state] ?? state;
}

/** The one line a person says in a session to have it take this answer in. @param {string} pickupCode */
export function pickupLine(pickupCode) {
  return `Take the companion answer ${pickupCode}.`;
}

/**
 * How long ago, counted from when the workspace was read, so the page never claims a fresher view than it has.
 * @param {string | undefined} at
 * @param {string} now
 */
export function ago(at, now) {
  const minutes = Math.round((Date.parse(now) - Date.parse(at ?? "")) / 60000);
  return Number.isFinite(minutes) ? minutesInWords(minutes) : "";
}

/** @param {number} minutes */
function minutesInWords(minutes) {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return minutes < 2880 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`;
}

/**
 * What a person would see move if this workspace replaced the one on screen: the ids, in order.
 * @param {Workspace} workspace
 */
export function shapeOf(workspace) {
  return workspace.projects
    .map((project) => [project.id, ...[project.needsYou, project.running, project.ready, project.blocked].map((items) => items.map((item) => item.id).join(","))].join(":"))
    .join(";");
}

/**
 * The projects whose waiting list differs between two reads.
 * @param {Workspace} before
 * @param {Workspace} after
 */
export function changedProjects(before, after) {
  const earlier = new Map(before.projects.map((project) => [project.id, shapeOf({ ...before, projects: [project] })]));
  return after.projects.filter((project) => earlier.get(project.id) !== shapeOf({ ...after, projects: [project] }));
}
