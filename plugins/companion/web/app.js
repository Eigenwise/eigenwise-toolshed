// The page: reads the workspace, draws it, and redraws in place when the companion says something changed. Served by
// the companion it talks to it over HTTP; drawn inside an MCP host it talks to the host instead, and the views are the
// same either way. Three levels, always named: the project, the parent (a feature or ticket), and that parent's agent
// tasks. A visit lands on the board of the parent last chosen in the project last open.
import { draw, h } from "./dom.js";
import { blankDraft, draftFromHandoff, draftKey, dropDraft, readDraft, rebased, refusalOfMovedSend, saveDraft, sendBodyOf, withNote, withPick, withWords, withYes } from "./drafts.js";
import { defaultParent, isParentOn, parentIdOf } from "./board.js";
import { followInputMode } from "./input-mode.js";
import { changedProjects, defaultProjectId, findPlan, findProject, findTicket, pickupLine, projectKeyOf } from "./model.js";
import { readLastProject, readPlace, rememberLastProject, rememberPlace } from "./places.js";
import { applyTheme, readThemeChoice, saveThemeChoice, themeChoices } from "./theme.js";
import { fetchWorkspace, listenForChanges, sendAnswer, withdrawAnswer } from "./transport-http.js";
import { createMcpAppTransport } from "./transport-mcp-app.js";
import { boardScreen } from "./views/board.js";
import { projectOverview } from "./views/overview.js";
import { isOpenedView, parseRoute, routeHref } from "./views/parts.js";
import { aboutView, missingPlan, planView } from "./views/plan.js";
import { topLine } from "./views/settings.js";
import { missingTicket, ticketDetail } from "./views/ticket-detail.js";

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
 * @typedef {{ text: string, button?: { label: string, press: () => void } }} Notice
 * @typedef {{
 *   workspace?: Workspace, pending?: Workspace, error?: string, route: Route,
 *   sending: Record<string, SendStatus>, theme: ThemeChoice,
 *   notice?: Notice, connection: 'sample' | 'live' | 'lost' | 'connecting',
 *   expanded: Record<string, Partial<Record<ColumnKey, boolean>>>, filter: string, steps: Record<string, number>,
 *   hasRestored: boolean, offeredHere: Set<string>, askedHere: Set<string>
 * }} PageState
 */

const isInMcpHost = document.querySelector('meta[name="companion-host"]')?.getAttribute("content") === "mcp-app";
const isFixture = !isInMcpHost && new URLSearchParams(location.search).has("fixture");
const root = /** @type {HTMLElement} */ (document.getElementById("app"));
const mcpApp = isInMcpHost ? createMcpAppTransport() : undefined;
const transport = mcpApp ?? { fetchWorkspace, listenForChanges, sendAnswer, withdrawAnswer };
/** A companion started read-only says so in its page and in its inline document; then the view offers no Send. */
const isReadOnly = document.querySelector('meta[name="companion-read-only"]')?.getAttribute("content") === "yes";

/** @type {PageState} */
const state = {
  route: { view: "board" }, sending: {}, theme: readThemeChoice(), connection: isFixture ? "sample" : "connecting",
  expanded: {}, filter: "", steps: {}, hasRestored: false, offeredHere: new Set(), askedHere: new Set(),
};
/** Routes visited in this page, so Back can step back inside it instead of leaving. */
const visited = /** @type {string[]} */ ([]);
const scrollByRoute = new Map();
const focusByRoute = new Map();
let pointerOverContent = false;

/** @param {Route} route */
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

function currentProject() {
  return state.workspace ? findProject(state.workspace, state.route.projectId) : undefined;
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

const actions = {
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
   * @param {Plan} plan @param {{ projectKey: string, planId: string }} shown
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
      receiveSendReply(key, (await transport.sendAnswer(sendBodyOf(project.id, draft, projectKeyOf(project)))).reply);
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
  /** Back to where the person came from inside this page, else to the board of the parent on screen. */
  back() {
    const project = currentProject();
    if (visited.length > 1) return history.back();
    const parentId = project ? parentOfRoute(project, state.route) : undefined;
    location.hash = routeHref(state.route.projectId ?? "", "board", parentId);
  },
  /** A project opens on the board of the parent last chosen in it. @param {string} projectId */
  selectProject(projectId) {
    location.hash = routeHref(projectId);
  },
  /** @param {Plan} plan @param {number} step */
  goTo(plan, step) {
    state.steps = { ...state.steps, [keyOf(plan)]: step };
    render();
    /** @type {HTMLElement | null} */ (document.querySelector("[aria-live]"))?.focus?.({ preventScroll: true });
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
  return h("p", { class: "read-error", role: "alert" }, `The last read failed: ${state.error}. Showing the read before it.`);
}

function plainState() {
  if (state.error) return h("main", { class: "plain", id: "main" }, h("h1", { class: "work-title" }, "The workspace could not be read"), h("p", null, state.error), h("p", { class: "quiet" }, "This page tries again when the companion says something changed. Reload to try now."));
  if (!state.workspace) return h("main", { class: "plain", id: "main" }, h("p", { class: "quiet" }, "Reading the workspace..."));
  return h("main", { class: "plain", id: "main" }, h("h1", { class: "work-title" }, "No projects selected"), h("p", null, "The companion was started without a project. Start it again with the folders of the projects to show."));
}

function noticeLine() {
  const notice = state.notice;
  const content = notice ? [h("span", null, notice.text), notice.button ? h("button", { type: "button", onclick: notice.button.press }, notice.button.label) : null] : [];
  return h("div", { class: notice ? "notice is-shown" : "notice", role: "status" }, content);
}

function pageContent() {
  const workspace = state.workspace;
  const project = currentProject();
  const top = topLine({ theme: state.theme, themeChoices, connection: state.connection, readOnly: isReadOnly, project, now: workspace?.generatedAt }, actions);
  const main = workspace && project ? h("main", { class: "page", id: "main", key: `main-${state.route.view}` }, pageFor(workspace, project)) : plainState();
  return [top, readErrorLine(), main, noticeLine()];
}

function render() {
  draw(root, pageContent());
  const project = currentProject();
  document.title = project ? `${project.name} · Workspace` : "Workspace";
  mcpApp?.reportSize(document.documentElement.scrollWidth, document.documentElement.scrollHeight);
}

/** Changes the address without a history entry. @param {string} href */
function replaceAddress(href) {
  try {
    history.replaceState(null, "", href);
  } catch {
    // A document a host drew from text may refuse a new address; the route still settles.
  }
}

/** The project a visit that names none, or one no longer here, lands in: the one last open, else the first that needs the person. @param {Workspace} workspace */
function landingProjectId(workspace) {
  const lastKey = readLastProject(storage);
  return workspace.projects.find((project) => projectKeyOf(project) === lastKey)?.id ?? defaultProjectId(workspace);
}

/** Settles the route on a project that exists, without adding a history entry. */
function settleRoute() {
  const workspace = state.workspace;
  if (!workspace || findProject(workspace, state.route.projectId)) return;
  const fallback = landingProjectId(workspace);
  if (!fallback) return;
  replaceAddress(routeHref(fallback));
  state.route = { projectId: fallback, view: "board" };
}

/** Keeps the project and the parent on screen, so a later visit lands there. @param {Route} route */
function rememberRoute(route) {
  const project = state.workspace ? findProject(state.workspace, route.projectId) : undefined;
  if (!project) return;
  rememberLastProject(storage, projectKeyOf(project));
  const parentId = parentOfRoute(project, route);
  if (parentId && isParentOn(project, parentId)) rememberPlace(storage, projectKeyOf(project), { parentId });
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
  state.route = parseRoute(href);
  location.hash = href;
}

/** @param {Workspace} next @param {Project[]} changed */
function apply(next, changed) {
  state.workspace = next;
  state.pending = undefined;
  state.error = undefined;
  openAskedItem(next);
  settleRoute();
  if (!state.hasRestored) {
    state.hasRestored = true;
    rememberRoute(state.route);
  }
  const elsewhere = changed.filter((project) => project.id !== state.route.projectId && project.needsYou.length > 0);
  state.notice = elsewhere.length > 0 ? noticeElsewhere(elsewhere[0]) : state.notice;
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
  state.notice = { text: `New on the board in ${changed.map((project) => project.name).join(", ")}.`, button: { label: "Show", press } };
  render();
}

async function refresh() {
  try {
    receive(isFixture ? await fetchWorkspace(new URL("assets/fixtures/workspace.json", document.baseURI)) : await transport.fetchWorkspace());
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

/**
 * An opened page starts at its top with focus on its title; on the way back the board is where it was, with focus on
 * the card that opened it.
 * @param {Route} route @param {Route} left
 */
function restoreView(route, left) {
  window.scrollTo(0, scrollByRoute.get(routeKey(route)) ?? 0);
  const title = /** @type {HTMLElement | null} */ (document.getElementById("work-title"));
  /** @type {HTMLElement | undefined | null} */ (isOpenedView(route.view) ? title : focusOnReturn(route, left) ?? title)?.focus({ preventScroll: true });
}

/** The card that had focus on the way out of this board, else the one that opened the page just left. @param {Route} route @param {Route} left */
function focusOnReturn(route, left) {
  const link = focusByRoute.get(routeKey(route));
  const returning = link ? linksTo(link.href)[link.index] : undefined;
  return returning ?? linksTo(routeKey(left))[0];
}

function onRouteChange() {
  const left = state.route;
  const leaving = routeKey(left);
  scrollByRoute.set(leaving, window.scrollY);
  focusByRoute.set(leaving, focusedLink());
  state.route = parseRoute(location.hash);
  const key = routeKey(state.route);
  if (visited[visited.length - 2] === key) visited.pop();
  else visited.push(key);
  settleRoute();
  rememberRoute(state.route);
  render();
  restoreView(state.route, left);
}

const TEXT_INPUT_TYPES = ["text", "search"];

/** @param {EventTarget | null} target */
function isTypingInField(target) {
  return target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && TEXT_INPUT_TYPES.includes(target.type));
}

/** Escape steps back from what was opened, unless the person is typing in a field there. @param {KeyboardEvent} event */
function onKey(event) {
  if (event.key !== "Escape" || !isOpenedView(state.route.view) || isTypingInField(event.target)) return;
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
  mcpApp.followTheme(followHostTheme);
  mcpApp.followInput((input) => { askedToOpen = input; });
  root.addEventListener("click", openOutsideLink);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshSoon();
  });
}

function start() {
  state.route = parseRoute(location.hash);
  visited.push(routeKey(state.route));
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
  if (!isFixture) transport.listenForChanges(refreshSoon, onConnection);
  if (isFixture) Object.assign(window, { companionSample: { receive } });
}

start();
