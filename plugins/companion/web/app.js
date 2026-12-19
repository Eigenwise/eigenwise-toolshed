// The page: reads the workspace, draws it, and redraws in place when the companion says something changed. Served by
// the companion it talks to it over HTTP; drawn inside an MCP host it talks to the host instead, and the views are the
// same either way. Three levels: the project, the parent (a feature or ticket), and that parent's agent tasks. Every
// screen sits in one frame, with Overview and a Back that names where it goes, and every screen of a feature under one
// header with its tabs. A visit lands on the view last open in the project last open, else on the overview. Where the
// person was is kept in one store (places.js): a change read in the background redraws in place and never moves the
// route, the focus, the scroll or a draft.
import { projectAttention, workspaceAttention } from "./attention.js";
import { draw, h } from "./dom.js";
import { blankDraft, draftFromHandoff, draftKey, dropDraft, hasAnything, readDraft, rebased, refusalOfMovedSend, saveDraft, sendBodyOf, withNote, withPick, withWords, withYes } from "./drafts.js";
import { defaultParent, isParentOn, parentIdOf } from "./board.js";
import { createDiscussing } from "./discussing.js";
import { planPartDiscussedAt } from "./plan-discussion.js";
import { discussControl } from "./views/discuss.js";
import { followInputMode } from "./input-mode.js";
import { changedProjects, findPlan, findProject, findTicket, pickupLine, projectIdsMoved, projectKeyOf } from "./model.js";
import { parentName } from "./parents.js";
import { lookKey, previousOf, readLastProject, readPlace, rememberLastProject, rememberPlace, sectionNames, startTrail, trailAfter, trailRenamed, trailReplaced } from "./places.js";
import { applyTheme, readThemeChoice, saveThemeChoice, themeChoices } from "./theme.js";
import { fetchWorkspace, listenForChanges, sendAnswer, sendDiscussion, withdrawAnswer } from "./transport-http.js";
import { createMcpAppTransport } from "./transport-mcp-app.js";
import { boardScreen } from "./views/board.js";
import { currentTab, featureHead, featureTabs } from "./views/feature.js";
import { nameOfRoute, rail, repeatedNames, skipLink, topLine } from "./views/frame.js";
import { projectOverview } from "./views/overview.js";
import { OVERVIEW_HREF, hrefMoved, isOpenedView, parseRoute, routeAbove, routeHref } from "./views/parts.js";
import { aboutView, missingPlan, planView } from "./views/plan.js";
import { missingTicket, ticketDetail } from "./views/ticket-detail.js";
import { workspaceOverview } from "./views/workspace-overview.js";

/**
 * @typedef {import("./model.js").Workspace} Workspace
 * @typedef {import("./model.js").Project} Project
 * @typedef {import("./views/parts.js").Route} Route
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {import("./model.js").Question} Question
 * @typedef {import("./drafts.js").Draft} Draft
 * @typedef {import("./drafts.js").DraftStorage} DraftStorage
 * @typedef {import("./views/answer.js").SendStatus} SendStatus
 * @typedef {import("./theme.js").ThemeChoice} ThemeChoice
 * @typedef {import("./board.js").ColumnKey} ColumnKey
 * @typedef {import("./places.js").Trail} Trail
 * @typedef {import("./places.js").ViewLook} ViewLook
 * @typedef {{ text: string, button?: { label: string, press: () => void }, isHeld?: boolean }} Notice
 * @typedef {{
 *   workspace?: Workspace, pending?: Workspace, error?: string, route: Route,
 *   sending: Record<string, SendStatus>, theme: ThemeChoice,
 *   notice?: Notice, connection: 'live' | 'lost' | 'connecting',
 *   expanded: Record<string, Partial<Record<ColumnKey, boolean>>>, filter: string, steps: Record<string, number>,
 *   hasRestored: boolean, offeredHere: Set<string>, askedHere: Set<string>, announcement: string
 * }} PageState
 */

const isInMcpHost = document.querySelector('meta[name="companion-host"]')?.getAttribute("content") === "mcp-app";
const root = /** @type {HTMLElement} */ (document.getElementById("app"));
const mcpApp = isInMcpHost ? createMcpAppTransport() : undefined;
const transport = mcpApp ?? { fetchWorkspace, listenForChanges, sendAnswer, sendDiscussion, withdrawAnswer };
/** A companion started read-only says so in its page and in its inline document; then the view offers no Send. */
const isReadOnly = document.querySelector('meta[name="companion-read-only"]')?.getAttribute("content") === "yes";

/** @type {PageState} */
const state = {
  route: { view: "board" }, sending: {}, theme: readThemeChoice(), connection: "connecting",
  expanded: {}, filter: "", steps: {}, hasRestored: false, offeredHere: new Set(), askedHere: new Set(), announcement: "",
};
/** The page's own half of the store: the addresses visited, as the history holds them, and how each view was left. */
const navigation = { trail: startTrail(""), looks: /** @type {Map<string, ViewLook>} */ (new Map()) };
/** A Back pressed where the history cannot be used: the next address is a step back on the trail, not a new entry. */
let isSteppingBack = false;
/** A tab pressed: once it is drawn, focus stays on the tab bar, on the tab now open. */
let isTabPressed = false;
let pointerOverContent = false;

/** The address of a route, written the same however it was reached. @param {Route} route */
function routeKey(route) {
  return routeHref(route.projectId ?? "", route.view, route.id);
}

/** Drafts kept in this page alone, for a browser or a host frame that refuses storage. @type {DraftStorage} */
const pageMemory = (() => {
  const items = new Map();
  return {
    getItem: (/** @type {string} */ key) => items.get(key) ?? null,
    setItem: (/** @type {string} */ key, /** @type {string} */ value) => { items.set(key, String(value)); },
    removeItem: (/** @type {string} */ key) => { items.delete(key); },
  };
})();

/** The browser's own storage, or the page's memory when it refuses: then a draft lasts as long as the page. @returns {DraftStorage} */
function browserStorage() {
  try {
    return window.localStorage ?? pageMemory;
  } catch {
    return pageMemory;
  }
}

const storage = browserStorage();
const NO_DRAFTS = "This browser keeps no drafts, so an answer lasts only until the page closes.";

/** A new id for a send: 32 hex characters from the browser's random source. */
function newSendId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** @param {Route} route */
function projectOf(route) {
  return state.workspace ? findProject(state.workspace, route.projectId) : undefined;
}

function currentProject() {
  return projectOf(state.route);
}

/** A draft belongs to the project's own key and the plan: never to the project's place in the list. @param {Plan} plan */
function keyOf(plan) {
  const project = currentProject();
  return draftKey(project ? projectKeyOf(project) : "", plan.id);
}

/** @param {string} key @param {SendStatus | undefined} status */
function setSending(key, status) {
  const { [key]: _old, ...rest } = state.sending;
  state.sending = status ? { ...rest, [key]: status } : rest;
  render();
}

/** @param {Plan} plan @param {(draft: Draft, sendId: string) => Draft} edit */
function editDraft(plan, edit) {
  const key = keyOf(plan);
  const draft = readDraft(storage, key) ?? blankDraft(plan, newSendId());
  const isKept = saveDraft(storage, key, edit(draft, newSendId()));
  if (!isKept || storage === pageMemory) state.notice = { text: NO_DRAFTS };
  setSending(key, state.sending[key]?.phase === "sending" ? state.sending[key] : undefined);
}

const UNREACHABLE = "The companion could not be reached, so nothing was sent. Your draft is kept in this browser: start the companion again, then press Send.";

/** @param {import("./transport-http.js").DeskReply} reply */
function queuedHandoffOf(reply) {
  const isQueued = reply.outcome === "created" || reply.outcome === "existing";
  return isQueued ? reply.handoff : undefined;
}

/** @param {import("./transport-http.js").DeskReply} reply @returns {SendStatus} */
function refusedStatusOf(reply) {
  return { phase: "refused", message: reply.message ?? "The companion refused the answer. Your draft is kept.", reason: reply.reason, pickupCode: reply.pickupCode };
}

/**
 * Only the answer tool's own word that this conversation's checkout is the one addressed, or that no owner is on
 * file, offers the press that asks this conversation to take it. A queued answer is never handed over by itself.
 * @param {import("./transport-http.js").DeskReply} reply @param {string} pickupCode
 */
function offerTakingHere(reply, pickupCode) {
  if (mcpApp && reply.place?.offerHere === true) state.offeredHere.add(pickupCode);
}

/** @param {string} key @param {import("./transport-http.js").DeskReply} reply */
function receiveSendReply(key, reply) {
  const handoff = queuedHandoffOf(reply);
  if (!handoff) return setSending(key, refusedStatusOf(reply));
  offerTakingHere(reply, handoff.pickupCode);
  dropDraft(storage, key);
  setSending(key, { phase: "queued", handoff });
  refreshSoon();
}

/** @param {Plan} plan @param {string} pickupCode */
function handoffNamed(plan, pickupCode) {
  const sending = state.sending[keyOf(plan)];
  const justQueued = sending?.phase === "queued" ? [sending.handoff] : [];
  return [...(plan.handoffs ?? []), ...justQueued].find((handoff) => handoff.pickupCode === pickupCode);
}

/** @param {Plan} plan @param {string} pickupCode @param {import("./transport-http.js").DeskReply} reply */
function receiveWithdrawReply(plan, pickupCode, reply) {
  if (reply.outcome !== "withdrawn") {
    state.notice = { text: reply.message ?? `The answer under ${pickupCode} could not be withdrawn.` };
    return render();
  }
  const key = keyOf(plan);
  const handoff = handoffNamed(plan, pickupCode);
  if (handoff && !readDraft(storage, key)) saveDraft(storage, key, draftFromHandoff(handoff, plan, newSendId()));
  setSending(key, { phase: "withdrawn", message: `Withdrawn: ${pickupCode} is no longer queued. Your answer is back here as a draft.` });
  refreshSoon();
}

/** The parent a route shows: the one it names, the one an opened task or plan belongs to, or the one last chosen. @param {Project} project @param {Route} route */
function parentOfRoute(project, route) {
  return parentByView[route.view]?.(project, route);
}

/** @type {Partial<Record<Route["view"], (project: Project, route: Route) => string | undefined>>} */
const parentByView = {
  plan: (_project, route) => route.id,
  about: (_project, route) => route.id,
  ticket: parentOfTicketRoute,
  board: parentOnBoardRoute,
};

/** @param {Project} project @param {Route} route */
function parentOfTicketRoute(project, route) {
  const ticket = route.id ? findTicket(project, route.id) : undefined;
  return ticket ? parentIdOf(project, ticket) : undefined;
}

/** @param {Project} project @param {Route} route */
function parentOnBoardRoute(project, route) {
  if (isParentOn(project, route.id)) return route.id;
  const kept = readPlace(storage, projectKeyOf(project))?.parentId;
  return isParentOn(project, kept) ? kept : defaultParent(project);
}

/** The plan the page is showing as a decision, if it shows one. */
function planOnScreen() {
  return state.route.view === "plan" ? state.route.id : undefined;
}

/** A plan can be discussed from its decision and from its reading. */
function planReadOnScreen() {
  return state.route.view === "plan" || state.route.view === "about" ? state.route.id : undefined;
}

const discussing = createDiscussing({
  storage, sendDiscussion: transport.sendDiscussion, conversation: mcpApp, projectNow: currentProject, planIdOnScreen: planReadOnScreen, newSendId,
  render: () => render(), refreshSoon: () => refreshSoon(),
});

const actions = {
  ...discussing,
  /** @param {Plan} plan @param {string} key */
  sectionControl(plan, key) {
    const target = planPartDiscussedAt(key);
    const project = currentProject();
    return target && project ? discussControl({ project, plan, target, readOnly: isReadOnly, actions }) : null;
  },
  /** @param {Plan} plan @param {Question} question @param {string} letter */
  pick(plan, question, letter) {
    editDraft(plan, (draft, sendId) => withPick(draft, question, letter, sendId));
  },
  /** @param {Plan} plan @param {Question} question @param {string} text */
  write(plan, question, text) {
    editDraft(plan, (draft, sendId) => withWords(draft, question, text, sendId));
  },
  /** @param {Plan} plan @param {string} text */
  writeNote(plan, text) {
    editDraft(plan, (draft, sendId) => withNote(draft, text, sendId));
  },
  /** @param {Plan} plan @param {boolean} yes */
  sayYes(plan, yes) {
    editDraft(plan, (draft, sendId) => withYes(draft, yes, sendId));
  },
  /** @param {Plan} plan */
  rebase(plan) {
    editDraft(plan, (draft, sendId) => rebased(draft, plan, sendId));
  },
  /**
   * Sends what was shown above Send, and only that: a project or plan that changed under the form refuses the send
   * and keeps the draft where it was written.
   * @param {Plan} plan @param {{ projectKey: string, planId: string, ownerKey: string }} shown
   */
  async send(plan, shown) {
    const project = currentProject();
    const key = keyOf(plan);
    const draft = readDraft(storage, key);
    if (!project || !draft) return;
    const moved = refusalOfMovedSend(shown, { projectKey: projectKeyOf(project), planId: planOnScreen() });
    if (moved) return setSending(key, { phase: "refused", message: moved });
    setSending(key, { phase: "sending" });
    try {
      receiveSendReply(key, (await transport.sendAnswer(sendBodyOf(project.id, draft, projectKeyOf(project), shown.ownerKey))).reply);
    } catch {
      setSending(key, { phase: "failed", message: UNREACHABLE });
    }
  },
  /** @param {Plan} plan @param {string} pickupCode */
  async withdraw(plan, pickupCode) {
    const project = currentProject();
    if (!project) return;
    try {
      receiveWithdrawReply(plan, pickupCode, (await transport.withdrawAnswer(project.id, pickupCode)).reply);
    } catch {
      state.notice = { text: `The companion could not be reached, so ${pickupCode} is still queued.` };
      render();
    }
  },
  /** On the person's press only: asks this conversation to take that one answer by its code. @param {Plan} _plan @param {string} pickupCode */
  async takeHere(_plan, pickupCode) {
    if (!mcpApp || !state.offeredHere.has(pickupCode) || state.askedHere.has(pickupCode)) return;
    state.askedHere.add(pickupCode);
    render();
    try {
      await mcpApp.askConversation(pickupLine(pickupCode));
    } catch {
      state.askedHere.delete(pickupCode);
      state.notice = { text: `The host did not pass the request on. In the session that should take it, say: ${pickupLine(pickupCode)}` };
      render();
    }
  },
  /**
   * Back to the view the person came from inside this page, through the browser's own history where it can be used;
   * in a host frame, or with nothing before it, by the page's own trail, else one level up.
   */
  back() {
    const target = backTarget();
    if (!target) return;
    if (target.isPrevious && !mcpApp) return history.back();
    isSteppingBack = target.isPrevious;
    location.hash = target.href;
  },
  /** A project opens on the view last open in it. @param {string} projectId */
  selectProject(projectId) {
    const project = state.workspace ? findProject(state.workspace, projectId) : undefined;
    location.hash = project ? placeHrefOf(project) : routeHref(projectId);
  },
  /** @param {Plan} plan @param {number} step */
  goTo(plan, step) {
    state.steps = { ...state.steps, [keyOf(plan)]: step };
    render();
    /** @type {HTMLElement | null | undefined} */ (document.getElementById("main")?.querySelector("[aria-live]"))?.focus?.({ preventScroll: true });
  },
  /**
   * A tab switches the feature's screen in place: it replaces the address rather than adding a step, so Back leaves the
   * feature for where the person came from, and comes back to the tab, scroll and draft left. A press that asks for a
   * new window is the browser's. @param {Event} event @param {string} href
   */
  openTab(event, href) {
    const press = /** @type {MouseEvent} */ (event);
    if (press.ctrlKey || press.metaKey || press.shiftKey) return;
    event.preventDefault?.();
    isTabPressed = true;
    moveInPlace(href);
  },
  /** Past the frame to the screen's own title, without changing the address. @param {Event} event */
  skipToContent(event) {
    event.preventDefault();
    /** @type {HTMLElement | null} */ (document.getElementById("work-title") ?? document.getElementById("main"))?.focus();
  },
  /** @param {ColumnKey} lane @param {boolean} shown */
  expandLane(lane, shown) {
    const key = boardKey();
    state.expanded = { ...state.expanded, [key]: { ...state.expanded[key], [lane]: shown } };
    render();
  },
  /** @param {string} text */
  filterParents(text) {
    state.filter = text;
    render();
  },
  /** @param {string} text */
  copy(text) {
    const done = () => { state.notice = { text: `Copied ${text}` }; render(); };
    const failed = () => { state.notice = { text: `This page may not copy here. Select ${text} and copy it by hand.` }; render(); };
    Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(done, failed);
  },
  /** @param {ThemeChoice} choice */
  setTheme(choice) {
    state.theme = choice;
    saveThemeChoice(choice);
    if (choice === "system") mcpApp?.followTheme(followHostTheme);
    render();
  },
};

/** Which board's lanes are expanded: per project key and parent. */
function boardKey() {
  const project = currentProject();
  return project ? `${projectKeyOf(project)}:${parentOfRoute(project, state.route) ?? ""}` : "";
}

/** @param {Plan} plan */
function answerStateOf(plan) {
  const key = keyOf(plan);
  const takeHere = mcpApp ? { offered: (/** @type {string} */ code) => state.offeredHere.has(code), asked: (/** @type {string} */ code) => state.askedHere.has(code) } : undefined;
  return { draft: readDraft(storage, key), sending: state.sending[key], step: state.steps[key], readOnly: isReadOnly, takeHere };
}

/** A window too narrow for two columns, where long parts start folded. */
function isNarrowWindow() {
  return window.matchMedia?.("(max-width: 759.98px)").matches === true;
}

/** @param {Project} project @param {string} now */
function openedView(project, now) {
  const { view, id = "" } = state.route;
  if (view === "ticket") {
    const ticket = findTicket(project, id);
    return ticket ? ticketDetail(project, ticket, now, actions, { isNarrow: isNarrowWindow() }) : missingTicket(project, id, actions);
  }
  const plan = findPlan(project, id);
  if (!plan) return missingPlan(project, id, actions);
  return view === "about" ? aboutView(project, plan, actions, isReadOnly) : planView(project, plan, answerStateOf(plan), actions);
}

/** The parent whose board is on screen; none when the project has no board or the route is not a board. @param {Project} project */
function boardParentOf(project) {
  return project.boardFound && state.route.view === "board" ? parentOfRoute(project, state.route) : undefined;
}

/** @param {Workspace} workspace @param {Project} project */
function pageFor(workspace, project) {
  const now = workspace.generatedAt;
  const view = state.route.view;
  if (isOpenedView(view)) return openedView(project, now);
  const parentId = boardParentOf(project);
  if (!parentId) return projectOverview(workspace, project, { now, filter: state.filter, readOnly: isReadOnly }, actions);
  return boardScreen(workspace, project, { now, parentId, expanded: state.expanded[boardKey()] ?? {}, readOnly: isReadOnly }, actions);
}

/** A read that failed after one that worked: the last read stays drawn, and the line says what failed. */
function readErrorLine() {
  if (!state.error || !state.workspace) return null;
  return h("p", { class: "read-error", role: "alert", key: "read-error" }, `The last read failed: ${state.error}. Showing the read before it.`);
}

function plainState() {
  const main = (/** @type {import("./dom.js").Nested[]} */ ...content) => h("main", { class: "plain", id: "main", key: "main-plain", tabindex: "-1" }, content);
  if (state.error) return main(h("h1", { class: "work-title" }, "The workspace could not be read"), h("p", null, state.error), h("p", { class: "quiet" }, "This page tries again when the companion says something changed. Reload to try now."));
  if (!state.workspace) return main(h("p", { class: "quiet" }, "Reading the workspace..."));
  return main(h("h1", { class: "work-title" }, "No projects selected"), h("p", null, "The companion was started without a project. Start it again with the folders of the projects to show."));
}

function noticeLine() {
  const notice = state.notice;
  const content = notice ? [h("span", null, notice.text), notice.button ? h("button", { type: "button", onclick: notice.button.press }, notice.button.label) : null] : [];
  return h("div", { class: notice ? "notice is-shown" : "notice", role: "status", "aria-live": "polite", key: "notice" }, content);
}

/** What a step of the person's says out loud, quietly, such as a draft kept when they left it. */
function announcer() {
  return h("p", { class: "visually-hidden", "aria-live": "polite", key: "announcer" }, state.announcement);
}

/** The feature a route shows: the one it names, the one its task or plan belongs to, or the one last chosen. @param {Route} route */
function parentShownBy(route) {
  const project = projectOf(route);
  return project ? parentOfRoute(project, route) : undefined;
}

/** What a view is kept under in the store: the project's key, the view and the feature or item it shows. @param {Route} route */
function lookKeyOf(route) {
  const project = projectOf(route);
  if (!project) return lookKey("", route.view);
  return lookKey(projectKeyOf(project), route.view, route.view === "board" ? parentOfRoute(project, route) : route.id);
}

/** Where Back goes: the view the person came from, else one level up; nothing on the overview reached first. */
function backTarget() {
  const previous = previousOf(navigation.trail);
  if (previous) return { href: previous, isPrevious: true };
  const above = routeAbove(state.route, parentShownBy(state.route));
  return above ? { href: above, isPrevious: false } : undefined;
}

/** @param {string} href */
function nameOfAddress(href) {
  const route = parseRoute(href);
  return nameOfRoute(state.workspace, route, parentShownBy(route));
}

/** The address a project's line in the rail leads to: the view last open in it, while it is still on its board. @param {Project} project */
function placeHrefOf(project) {
  const place = readPlace(storage, projectKeyOf(project));
  const isOn = place?.view ? placeIsOn[place.view]?.(project, place.id ?? "") : false;
  return isOn ? routeHref(project.id, /** @type {Route["view"]} */ (place?.view), place?.id) : routeHref(project.id);
}

/** @type {Record<string, (project: Project, id: string) => boolean>} */
const placeIsOn = {
  board: (project, id) => isParentOn(project, id),
  parents: () => true,
  plan: (project, id) => Boolean(findPlan(project, id)),
  about: (project, id) => Boolean(findPlan(project, id)),
  ticket: (project, id) => Boolean(findTicket(project, id)),
};

function railView() {
  const workspace = state.workspace;
  const projects = workspace?.projects ?? [];
  const waiting = workspace ? workspaceAttention(workspace).waiting : undefined;
  return { isOverview: state.route.view === "overview", waiting, projects: projects.map((project) => ({ project, href: placeHrefOf(project), isCurrent: project.id === state.route.projectId, waiting: projectAttention(project).waiting, unavailable: project.boardUnreadable !== undefined })) };
}

/** The overview names itself and offers no Back; every other screen offers one, named for where it goes. */
function topLineView() {
  const isOverview = state.route.view === "overview";
  const target = isOverview ? undefined : backTarget();
  const settings = { theme: state.theme, themeChoices, connection: state.connection, readOnly: isReadOnly, project: currentProject(), now: state.workspace?.generatedAt };
  return { isOverview, back: target ? { name: nameOfAddress(target.href) } : undefined, settings };
}

/** The feature whose screen the route shows, when it is on its project's board; none for a project's own page. @param {Project} project */
function featureOnScreen(project) {
  if (!project.boardFound || state.route.view === "parents") return undefined;
  const parentId = parentOfRoute(project, state.route);
  return isParentOn(project, parentId) ? parentId : undefined;
}

/** The one header of a feature's screens, its tabs, and whether an unsent answer is kept for it. @param {Workspace} workspace @param {Project} project @param {string} parentId */
function featureHeadOf(workspace, project, parentId) {
  const tabs = featureTabs(project, parentId);
  const isNameShared = repeatedNames(workspace.projects.map((each) => ({ project: each }))).has(project.name);
  const draftKept = hasAnything(readDraft(storage, draftKey(projectKeyOf(project), parentId)));
  return featureHead({ project, parentId, isNameShared, tabs, current: currentTab(tabs, state.route, routeKey(state.route)), draftKept, openTab: actions.openTab });
}

/** @param {Workspace} workspace */
function screenOf(workspace) {
  if (state.route.view === "overview") return workspaceOverview(workspace);
  const project = currentProject();
  if (!project) return undefined;
  const parentId = featureOnScreen(project);
  const screen = pageFor(workspace, project);
  return parentId ? [featureHeadOf(workspace, project, parentId), h("div", { class: "tab-panel", key: "tab-panel" }, screen)] : screen;
}

/** The screen, kept under the view it shows, so a read in the background redraws it in place and a move draws it anew. */
function mainPart() {
  const workspace = state.workspace;
  const screen = workspace && workspace.projects.length > 0 ? screenOf(workspace) : undefined;
  return screen ? h("main", { class: "page", id: "main", tabindex: "-1", key: `main-${lookKeyOf(state.route)}` }, screen) : plainState();
}

function pageContent() {
  const work = h("div", { class: "work", key: "work" }, topLine(topLineView(), actions), readErrorLine(), mainPart());
  const shell = h("div", { class: "shell", key: "shell" }, rail(railView()), work);
  return [skipLink(actions), shell, noticeLine(), announcer()];
}

function render() {
  draw(root, pageContent());
  const project = currentProject();
  document.title = project ? `${project.name} · Workspace` : "Workspace";
  mcpApp?.reportSize(document.documentElement.scrollWidth, document.documentElement.scrollHeight);
}

/** Changes the address without a history entry, keeping the entry's place on the trail. @param {string} href */
function replaceAddress(href) {
  navigation.trail = trailReplaced(navigation.trail, href);
  try {
    history.replaceState({ companionIndex: navigation.trail.position }, "", href);
  } catch {
    // A document a host drew from text may refuse a new address; the route still settles.
  }
}

/** Which entry of the history the browser is on, as this page marked it; none on an entry it has not marked yet. */
function historyIndex() {
  try {
    const index = history.state?.companionIndex;
    return typeof index === "number" ? index : undefined;
  } catch {
    return undefined;
  }
}

/** The project a visit that names none, or one no longer here, lands in: the one last open, if one was kept. @param {Workspace} workspace */
function landingProject(workspace) {
  const lastKey = readLastProject(storage);
  return workspace.projects.find((project) => projectKeyOf(project) === lastKey);
}

/**
 * Settles the route on a project that exists, at the view last open in it; with no place kept, on the overview. It
 * adds no history entry.
 */
function settleRoute() {
  const workspace = state.workspace;
  if (!workspace || state.route.view === "overview" || findProject(workspace, state.route.projectId)) return;
  const landing = landingProject(workspace);
  const href = landing ? placeHrefOf(landing) : OVERVIEW_HREF;
  replaceAddress(href);
  state.route = parseRoute(href);
}

/** Keeps the project and the view on screen with its feature, so a later visit, or the project's line, leads there. @param {Route} route */
function rememberRoute(route) {
  const project = projectOf(route);
  if (!project) return;
  const key = projectKeyOf(project);
  rememberLastProject(storage, key);
  const parentId = parentOfRoute(project, route);
  const kept = isParentOn(project, parentId) ? parentId : readPlace(storage, key)?.parentId;
  rememberPlace(storage, key, { parentId: kept, view: route.view, id: route.view === "board" ? parentId : route.id });
}

/** What the tool call that opened the view asked for: one plan or ticket by id, or the overview. */
let askedToOpen = /** @type {Record<string, unknown> | undefined} */ (undefined);

/** The address of the plan or ticket the opening call named, once the workspace that holds it is read. @param {Workspace} workspace @param {Record<string, unknown>} asked */
function addressAskedFor(workspace, asked) {
  const id = typeof asked.id === "string" ? asked.id : undefined;
  if (!id) return undefined;
  const project = workspace.projects.find((candidate) => (asked.project === undefined || candidate.id === asked.project) && (findPlan(candidate, id) || findTicket(candidate, id)));
  return project ? routeHref(project.id, findPlan(project, id) ? "plan" : "ticket", id) : undefined;
}

/** @param {Workspace} workspace */
function openAskedItem(workspace) {
  const href = askedToOpen ? addressAskedFor(workspace, askedToOpen) : undefined;
  askedToOpen = undefined;
  if (!href) return;
  // The item the view was opened on is where it starts, not a step the person took, so it adds no history entry.
  state.route = parseRoute(href);
  replaceAddress(href);
}

/**
 * A server started again with the folders in another order numbers the projects anew: the route and the trail follow
 * each project by its key to its new id, so the screen stays on the same project and never shows another's.
 * @param {Map<string, string | undefined>} moved
 */
function followMovedProjects(moved) {
  if (moved.size === 0) return;
  const rename = (/** @type {string} */ href) => hrefMoved(href, moved);
  navigation.trail = trailRenamed(navigation.trail, rename);
  const href = rename(routeKey(state.route));
  state.route = parseRoute(href);
  replaceAddress(href);
}

/** @param {Workspace} next @param {Project[]} changed */
function apply(next, changed) {
  const before = state.workspace;
  state.workspace = next;
  state.pending = undefined;
  state.error = undefined;
  if (before) followMovedProjects(projectIdsMoved(before, next));
  openAskedItem(next);
  settleRoute();
  if (!state.hasRestored) {
    state.hasRestored = true;
    rememberRoute(state.route);
  }
  const elsewhere = changed.filter((project) => project.id !== state.route.projectId && project.needsYou.length > 0);
  // A read held under the pointer is applied now, so its Show would only bring back an older one.
  const kept = state.notice?.isHeld ? undefined : state.notice;
  state.notice = elsewhere.length > 0 ? noticeElsewhere(elsewhere[0]) : kept;
  render();
}

/** @param {Project} project @returns {Notice} */
function noticeElsewhere(project) {
  const press = () => { state.notice = undefined; actions.selectProject(project.id); };
  return { text: `Something changed in ${project.name}.`, button: { label: `Open ${project.name}`, press } };
}

/** @param {Workspace} next */
function receive(next) {
  const current = state.workspace;
  const changed = current ? changedProjects(current, next) : [];
  if (!current || changed.length === 0 || !pointerOverContent) return apply(next, changed);
  // A list that grows under the pointer would move what the person is about to press: hold it.
  state.pending = next;
  const press = () => apply(next, changed);
  state.notice = { text: `New on the board in ${changed.map((project) => project.name).join(", ")}.`, button: { label: "Show", press }, isHeld: true };
  render();
}

async function refresh() {
  try {
    receive(await transport.fetchWorkspace());
    state.error = undefined;
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    render();
  }
}

let refreshTimer = 0;
function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(refresh, 150);
}

/** @param {boolean} connected */
function onConnection(connected) {
  state.connection = connected ? "live" : "lost";
  render();
}

/** @param {string} href */
function linksTo(href) {
  return [...root.querySelectorAll(`[href="${CSS.escape(href)}"]`)];
}

/** Which link had focus, as its address and its place among links to the same address. */
function focusedLink() {
  const href = document.activeElement?.getAttribute("href");
  return href ? { href, index: linksTo(href).indexOf(/** @type {Element} */ (document.activeElement)) } : undefined;
}

/** The screen's foldable sections, each with the name the store keeps it under. */
function sectionsOnScreen() {
  const sections = [...(document.getElementById("main")?.querySelectorAll("details") ?? [])];
  const names = sectionNames(sections.map((section) => section.getAttribute("class") ?? ""));
  return sections.map((section, index) => ({ section, name: names[index] }));
}

/** How the view looks as the person leaves it: where it was scrolled, which sections were open, which link had focus. @returns {ViewLook} */
function lookNow() {
  const opened = sectionsOnScreen().filter(({ section }) => section.getAttribute("open") !== null).map(({ name }) => name);
  return { scroll: window.scrollY, opened, focus: focusedLink() };
}

/** @param {string[]} opened */
function openSections(opened) {
  for (const { section, name } of sectionsOnScreen()) if (opened.includes(name)) section.setAttribute("open", "");
}

/** The link that had focus on the way out of this view, else the one that opened the page just left. @param {ViewLook | undefined} look @param {Route} left */
function focusOnReturn(look, left) {
  const link = look?.focus;
  const returning = link ? linksTo(link.href)[link.index] : undefined;
  return returning ?? linksTo(routeKey(left))[0];
}

/** The screen's own title: a task's under its feature's header, else the screen's. */
function titleOnScreen() {
  return document.getElementById("task-title") ?? document.getElementById("work-title");
}

/**
 * Where focus goes after a move: the tab now open when a tab was pressed; on a step back or forward through the
 * history, the link that had it when the view was left; on any move ahead, the new screen's title.
 * @param {Route} route @param {ViewLook | undefined} look @param {Route} left @param {boolean} isReturn
 */
function focusAfterMove(route, look, left, isReturn) {
  const tab = isTabPressed ? root.querySelector('a[aria-current="page"]') : null;
  isTabPressed = false;
  if (tab) return tab;
  return isReturn && !isOpenedView(route.view) ? focusKeptOrTitle(look, left) : titleOnScreen();
}

/** @param {ViewLook | undefined} look @param {Route} left */
function focusKeptOrTitle(look, left) {
  return focusOnReturn(look, left) ?? titleOnScreen();
}

/**
 * After a move the person made, the view looks as they left it: its sections, its scroll, and focus on the link that
 * had it, else on the screen's title. An opened page starts with focus on its title.
 * @param {Route} route @param {Route} left @param {boolean} isReturn
 */
function restoreLook(route, left, isReturn) {
  const look = navigation.looks.get(lookKeyOf(route));
  openSections(look?.opened ?? []);
  window.scrollTo(0, look?.scroll ?? 0);
  const focused = focusAfterMove(route, look, left, isReturn);
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
}

/** Said quietly when the person leaves a decision with an unsent answer: it is kept. @param {Route} route */
function draftKeptWords(route) {
  const project = projectOf(route);
  if (route.view !== "plan" || !project || !route.id) return "";
  return hasAnything(readDraft(storage, draftKey(projectKeyOf(project), route.id))) ? `Draft kept for ${parentName(project, route.id)}.` : "";
}

/** The history entry the browser moved to, or a step back the page took by itself; none for a new entry. */
function arrivedIndex() {
  const index = historyIndex() ?? (isSteppingBack ? navigation.trail.position - 1 : undefined);
  isSteppingBack = false;
  return index;
}

/** Keeps how the view looked as the person leaves it, and says so when an unsent answer stays behind. @param {Route} left */
function leave(left) {
  navigation.looks.set(lookKeyOf(left), lookNow());
  state.announcement = draftKeptWords(left);
}

/** Draws the route arrived at and puts its view back as it was left. @param {Route} left @param {boolean} isReturn */
function arrive(left, isReturn) {
  settleRoute();
  rememberRoute(state.route);
  render();
  restoreLook(state.route, left, isReturn);
}

function onRouteChange() {
  const left = state.route;
  leave(left);
  state.route = parseRoute(location.hash);
  const index = arrivedIndex();
  navigation.trail = trailAfter(navigation.trail, routeKey(state.route), index);
  replaceAddress(routeKey(state.route));
  arrive(left, index !== undefined);
}

/** A move that takes the place of the current one on the trail and in the history: a tab of the same feature. @param {string} href */
function moveInPlace(href) {
  const left = state.route;
  leave(left);
  state.route = parseRoute(href);
  replaceAddress(routeKey(state.route));
  arrive(left, false);
}

const TEXT_INPUT_TYPES = ["text", "search"];

/** @param {EventTarget | null} target */
function isTypingInField(target) {
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && TEXT_INPUT_TYPES.includes(target.type));
}

/** Escape steps back from what was opened, unless the person is typing there. @param {KeyboardEvent} event */
function onKey(event) {
  if (event.key !== "Escape") return;
  if (!isOpenedView(state.route.view) || isTypingInField(event.target)) return;
  event.preventDefault();
  actions.back();
}

/** The host's light or dark, while the person leaves the theme to the system. @param {'light' | 'dark'} theme */
function followHostTheme(theme) {
  if (state.theme === "system") applyTheme(theme);
}

/** An address outside the view opens only through the host, and only on a press. @param {MouseEvent} event */
function openOutsideLink(event) {
  const link = /** @type {Element | null} */ (event.target)?.closest?.("a[href^='http']");
  if (!link || !mcpApp) return;
  event.preventDefault();
  mcpApp.openLink(link.getAttribute("href") ?? "").catch(() => {});
}

/** In a host: follow its theme, open outside links through it, and read the workspace again when the view shows again. */
function startInHost() {
  if (!mcpApp) return;
  document.documentElement.setAttribute("data-host", "mcp-app");
  mcpApp.followTheme(followHostTheme);
  mcpApp.followInput((input) => { askedToOpen = input; });
  root.addEventListener("click", openOutsideLink);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshSoon();
  });
}

/** The page puts each view back itself, so the browser's own scroll restoring would fight it. */
function takeScrollRestoring() {
  try {
    history.scrollRestoration = "manual";
  } catch {
    // A frame that refuses it still restores the scroll from the store, a moment later.
  }
}

function start() {
  state.route = parseRoute(location.hash);
  // A reload keeps the history's entries and their marks, so the trail starts at the entry the browser is on.
  navigation.trail = startTrail(routeKey(state.route), historyIndex());
  replaceAddress(routeKey(state.route));
  takeScrollRestoring();
  followInputMode(document.documentElement);
  window.addEventListener("hashchange", onRouteChange);
  window.addEventListener("keydown", onKey);
  root.addEventListener("pointerenter", () => { pointerOverContent = true; });
  root.addEventListener("pointerleave", () => {
    pointerOverContent = false;
    if (state.pending) apply(state.pending, []);
  });
  render();
  startInHost();
  refresh();
  transport.listenForChanges(refreshSoon, onConnection);
}

start();
