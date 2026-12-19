// The loopback server: the page, its assets, the view model and a stream that says which project changed. It binds
// 127.0.0.1 only, answers only a request whose Host is that address and port, sends no CORS header, and takes no path,
// file or command from a request: a project is named by its id and an asset by a plain name under the web folder.
// The one thing it takes is an answer or a discussion: a POST from its own page, with that page's Origin and the key the page was given.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const WEB_FOLDER = fileURLToPath(new URL("../../web/", import.meta.url));
export const LOOPBACK = "127.0.0.1";
const PORT_TRIES = 20;
const KEEP_ALIVE_MILLISECONDS = 25000;
const TEXT = "text/plain; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
const HTML = "text/html; charset=utf-8";
const FIXED_ROUTES = new Map([
  ["/", "page"],
  ["/api/workspace", "workspace"],
  ["/api/events", "events"],
  ["/api/instance", "instance"],
]);
const POSTED_ROUTES = new Map([
  ["/api/answers", "submit"],
  ["/api/answers/withdraw", "withdraw"],
  ["/api/discussions", "discuss"],
]);
const TOKEN_HEADER = "x-companion-token";
const TOKEN_PLACE = '<meta name="companion-token" content="">';
const READ_ONLY_PLACE = '<meta name="companion-read-only" content="">';
const BODY_LIMIT = 64 * 1024;
// Plain names only: no segment starts with a dot, so nothing climbs out of the web folder or reaches a hidden file.
const ASSET_PATH = /^\/assets\/((?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*)$/;
const CONTENT_TYPES = {
  ".html": HTML,
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": JSON_TYPE,
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": TEXT,
};
const BASE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const PAGE_POLICY = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const PLACEHOLDER_SCRIPT = `const shown = document.getElementById("workspace");
const refresh = () => fetch("/api/workspace").then((answer) => answer.json()).then((workspace) => { shown.textContent = JSON.stringify(workspace, null, 2); });
new EventSource("/api/events").addEventListener("changed", refresh);
refresh();`;
const PLACEHOLDER_SCRIPT_HASH = createHash("sha256").update(PLACEHOLDER_SCRIPT).digest("base64");
const PLACEHOLDER_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Companion</title></head>
<body><h1>Companion</h1><p>The workspace view is not here yet. This is what it will draw, read-only, and it refreshes when a board changes.</p>
<pre id="workspace">Reading the boards...</pre><script>${PLACEHOLDER_SCRIPT}</script></body></html>
`;
const PLACEHOLDER_POLICY = `default-src 'self'; script-src 'sha256-${PLACEHOLDER_SCRIPT_HASH}'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`;

function pathnameOf(url = "/") {
  try {
    return new URL(url, `http://${LOOPBACK}`).pathname;
  } catch {
    return "";
  }
}

const isServedType = (name) => Object.hasOwn(CONTENT_TYPES, extname(name).toLowerCase());

function routeOfPath(pathname) {
  const fixed = FIXED_ROUTES.get(pathname);
  if (fixed !== undefined) return { kind: fixed };
  const name = ASSET_PATH.exec(pathname)?.[1];
  return name !== undefined && isServedType(name) ? { kind: "asset", name } : { kind: "not-found" };
}

const postedRouteOf = (method, pathname) => (method === "POST" ? POSTED_ROUTES.get(pathname) : undefined);

/** What a request gets, decided from its method, its Host and its path alone. */
export function routeOf(request, expectedHost) {
  const pathname = pathnameOf(request.url);
  const posted = postedRouteOf(request.method, pathname);
  if (posted === undefined && request.method !== "GET") return { kind: "method-not-allowed" };
  if (request.headers.host !== expectedHost) return { kind: "wrong-host" };
  return posted === undefined ? routeOfPath(pathname) : { kind: "posted", desk: posted };
}

function send(response, status, contentType, body, extraHeaders = {}) {
  response.writeHead(status, { ...BASE_HEADERS, "Content-Type": contentType, ...extraHeaders });
  response.end(body);
}

function readFileOrNothing(path) {
  try {
    return readFileSync(path);
  } catch {
    return undefined;
  }
}

// The key goes into the page itself, never into an address, so only a page this server served can send an answer.
// Without a desk the page is told it is read-only, so it offers no Send that would only be refused.
const withToken = (page, state) =>
  page
    .toString("utf8")
    .replace(TOKEN_PLACE, `<meta name="companion-token" content="${state.token}">`)
    .replace(READ_ONLY_PLACE, `<meta name="companion-read-only" content="${state.readOnly ? "yes" : "no"}">`);

function servePage(_request, response, state) {
  const page = readFileOrNothing(resolve(state.webFolder, "index.html"));
  if (page === undefined) send(response, 200, HTML, PLACEHOLDER_PAGE, { "Content-Security-Policy": PLACEHOLDER_POLICY });
  else send(response, 200, HTML, withToken(page, state), { "Content-Security-Policy": PAGE_POLICY });
}

function serveAsset(_request, response, state, route) {
  const folder = resolve(state.webFolder);
  const path = resolve(folder, route.name);
  const file = path.startsWith(folder + sep) ? readFileOrNothing(path) : undefined;
  if (file === undefined) send(response, 404, TEXT, "Not here.\n");
  else send(response, 200, CONTENT_TYPES[extname(path).toLowerCase()], file);
}

const serveWorkspace = (_request, response, state) => send(response, 200, JSON_TYPE, JSON.stringify(state.readWorkspace()));

// Which companion answers on this port, so a second start can tell its own running server from anything else there,
// and how many pages wait on its change stream, so a running server is never taken for a page someone can see.
const serveInstance = (_request, response, state) => send(response, 200, JSON_TYPE, JSON.stringify({ instanceId: state.instanceId, pagesOpen: state.listeners.size }));

// A page of another origin never counts as a page open here: only a request with no Origin or this server's own is kept.
function openEvents(request, response, state) {
  const origin = request.headers.origin;
  if (origin !== undefined && origin !== `http://${state.expectedHost}`) return send(response, 403, TEXT, "Refused: the change stream is for this companion's own page.\n");
  response.writeHead(200, { ...BASE_HEADERS, "Content-Type": "text/event-stream; charset=utf-8", Connection: "keep-alive" });
  response.write(": connected\n\n");
  state.listeners.add(response);
  request.on("close", () => state.listeners.delete(response));
}

function isOwnToken(given, token) {
  const [sent, own] = [Buffer.from(String(given ?? "")), Buffer.from(token)];
  return sent.length === own.length && timingSafeEqual(sent, own);
}

function postRefusalOf(request, state) {
  if (request.headers.origin !== `http://${state.expectedHost}`) return "Refused: an answer is taken only from this companion's own page.\n";
  if (!isOwnToken(request.headers[TOKEN_HEADER], state.token)) return "Refused: the page's key is missing or old. Reload the page, then send again.\n";
  return undefined;
}

/** The body as text, or nothing when it runs past the limit. */
function readBody(request) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size <= BODY_LIMIT) chunks.push(chunk);
    });
    request.on("end", () => resolveBody(size > BODY_LIMIT ? undefined : Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function parsedObjectOf(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

const sendJson = (response, status, value) => send(response, status, JSON_TYPE, JSON.stringify(value));

const isJsonBody = (request) => /^application\/json\b/i.test(String(request.headers["content-type"] ?? ""));

async function receivePosted(request, response, state, route) {
  const refusal = postRefusalOf(request, state);
  if (refusal !== undefined) return send(response, 403, TEXT, refusal);
  if (!isJsonBody(request)) return send(response, 415, TEXT, "An answer is sent as JSON.\n");
  const text = await readBody(request);
  const body = text === undefined ? undefined : parsedObjectOf(text);
  if (body === undefined) return send(response, 400, TEXT, "The answer could not be read as one JSON object.\n");
  const answered = state.desk[route.desk](body);
  sendJson(response, answered.status, answered.body);
}

const RESPONDERS = {
  "method-not-allowed": (_request, response) => send(response, 405, TEXT, "Only GET is answered here.\n", { Allow: "GET" }),
  "wrong-host": (_request, response, state) => send(response, 403, TEXT, `Refused: this companion answers only at ${state.expectedHost}.\n`),
  "not-found": (_request, response) => send(response, 404, TEXT, "Not here.\n"),
  page: servePage,
  asset: serveAsset,
  workspace: serveWorkspace,
  events: openEvents,
  instance: serveInstance,
  posted: receivePosted,
};

function failed(response) {
  if (response.headersSent) response.end();
  else send(response, 500, TEXT, "The boards could not be read.\n");
}

function answer(request, response, state) {
  const route = routeOf(request, state.expectedHost);
  Promise.resolve()
    .then(() => RESPONDERS[route.kind](request, response, state, route))
    .catch(() => failed(response));
}

function listenOnce(server, port) {
  return new Promise((resolveListening, reject) => {
    const onError = (error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolveListening(server.address().port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, LOOPBACK);
  });
}

/** The first free port from the one asked for, trying the next ones after it. Port 0 lets the system pick. */
export async function listenFrom(server, firstPort, tries = PORT_TRIES) {
  for (let offset = 0; offset < tries; offset += 1) {
    try {
      return await listenOnce(server, firstPort + offset);
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
    }
  }
  throw Object.assign(new Error(`No free port from ${firstPort} to ${firstPort + tries - 1}.`), { code: "EADDRINUSE" });
}

const changedEvent = (projectId) => `event: changed\ndata: ${JSON.stringify({ project: projectId })}\n\n`;

function writeToAll(listeners, text) {
  for (const response of listeners) response.write(text);
}

// Without a desk the companion takes no answers: each one is refused and nothing is written.
const NO_DESK_ANSWER = { status: 405, body: { outcome: "refused", reason: "read-only", message: "This companion takes no answers." } };
const NO_DESK = { submit: () => NO_DESK_ANSWER, discuss: () => NO_DESK_ANSWER, withdraw: () => NO_DESK_ANSWER };

/**
 * @param {{
 *   readWorkspace: () => unknown, webFolder?: string, instanceId?: string,
 *   desk?: Record<"submit" | "discuss" | "withdraw", (body: Record<string, unknown>) => { status: number, body: unknown }>
 * }} options
 */
export function createCompanionServer(options) {
  const state = {
    readWorkspace: options.readWorkspace,
    webFolder: options.webFolder ?? WEB_FOLDER,
    desk: options.desk ?? NO_DESK,
    readOnly: options.desk === undefined,
    token: randomBytes(32).toString("base64url"),
    instanceId: options.instanceId ?? randomUUID(),
    listeners: new Set(),
    expectedHost: "",
  };
  const server = createServer((request, response) => answer(request, response, state));
  const keepAlive = setInterval(() => writeToAll(state.listeners, ": still here\n\n"), KEEP_ALIVE_MILLISECONDS);
  keepAlive.unref();
  return {
    instanceId: state.instanceId,
    /** @param {number} port @param {{ movesOn?: boolean }} [choice] movesOn false takes that port or fails, never the next one. */
    async listen(port, { movesOn = true } = {}) {
      const bound = await listenFrom(server, port, movesOn ? PORT_TRIES : 1);
      state.expectedHost = `${LOOPBACK}:${bound}`;
      return bound;
    },
    announceChange: (projectId) => writeToAll(state.listeners, changedEvent(projectId)),
    close() {
      clearInterval(keepAlive);
      for (const response of state.listeners) response.end();
      state.listeners.clear();
      server.closeAllConnections();
      return new Promise((resolveClosed) => server.close(() => resolveClosed()));
    },
  };
}
