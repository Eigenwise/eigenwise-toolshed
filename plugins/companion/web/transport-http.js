// The page's only line to the companion: the view model, a quiet "something changed" stream and the answers and
// discussions it sends, all to the page's own origin.

/** @typedef {import("./model.js").Workspace} Workspace */

/**
 * @param {string | URL} url
 * @returns {Promise<Workspace>}
 */
export async function fetchWorkspace() {
  const response = await fetch("api/workspace", { headers: { accept: "application/json" }, cache: "no-store" });
  if (!response.ok) throw new Error(`the companion answered ${response.status} ${response.statusText}`);
  return /** @type {Promise<Workspace>} */ (response.json());
}

/**
 * @typedef {{
 *   outcome: 'created' | 'existing' | 'withdrawn' | 'refused', reason?: string, message?: string, pickupCode?: string,
 *   handoff?: import("./model.js").Handoff, place?: { offerHere: boolean, why: string }
 * }} DeskReply
 * @typedef {{ status: number, reply: DeskReply }} Posted
 */

/** The key this page was served with. It sits in the page, never in an address. */
function pageToken() {
  return document.querySelector('meta[name="companion-token"]')?.getAttribute("content") ?? "";
}

/** @param {Response} response @returns {Promise<DeskReply>} */
async function replyOf(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { outcome: "refused", message: text.trim() || `the companion answered ${response.status}` };
  }
}

/**
 * Posts to the companion from this page's own origin with its key. Throws only when the companion cannot be reached.
 * @param {string} url @param {unknown} body @returns {Promise<Posted>}
 */
async function post(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-companion-token": pageToken() },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  return { status: response.status, reply: await replyOf(response) };
}

/** @param {unknown} body */
export function sendAnswer(body) {
  return post("api/answers", body);
}

/** @param {unknown} body */
export function sendDiscussion(body) {
  return post("api/discussions", body);
}

/** @param {string} projectId @param {string} pickupCode */
export function withdrawAnswer(projectId, pickupCode) {
  return post("api/answers/withdraw", { project: projectId, pickupCode });
}

/** @param {unknown} parsed */
function idInParsed(parsed) {
  if (typeof parsed === "string") return parsed;
  const project = parsed && typeof parsed === "object" ? /** @type {{ project?: unknown }} */ (parsed).project : undefined;
  return typeof project === "string" ? project : undefined;
}

/** An event carries the project id alone, as plain text, a JSON string or `{ "project": id }`. @param {string} data */
function projectIdOf(data) {
  try {
    return idInParsed(JSON.parse(data));
  } catch {
    return data || undefined;
  }
}

/**
 * Calls back with the project id of each change. The browser reconnects a dropped stream by itself.
 * @param {(projectId: string | undefined) => void} onChanged
 * @param {(connected: boolean) => void} onConnection
 * @param {string} url
 * @returns {() => void} stops listening
 */
export function listenForChanges(onChanged, onConnection, url = "api/events") {
  if (typeof EventSource === "undefined") return () => {};
  const source = new EventSource(url);
  source.addEventListener("changed", (event) => onChanged(projectIdOf(/** @type {MessageEvent} */ (event).data)));
  source.addEventListener("open", () => onConnection(true));
  source.addEventListener("error", () => onConnection(false));
  return () => source.close();
}
