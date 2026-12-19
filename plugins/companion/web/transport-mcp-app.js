// The view's line to an MCP host that draws it inline: JSON-RPC over postMessage with the window that holds it. The
// workspace arrives as the result of the tool call that opened the view; a refresh or an answer is a tool call through
// the host. Nothing is said to the conversation unless the person presses for it: Take it here, or Discuss.

/**
 * @typedef {import("./model.js").Workspace} Workspace
 * @typedef {import("./transport-http.js").DeskReply} DeskReply
 * @typedef {{ jsonrpc: '2.0', id?: number | string, method?: string, params?: any, result?: any, error?: { message?: string } }} RpcMessage
 * @typedef {{ postMessage: (message: unknown, targetOrigin: string) => void }} HostWindow
 * @typedef {{ addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void }} OwnWindow
 */

const PROTOCOL_VERSION = "2026-01-26";
const APP_INFO = { name: "toolshed-companion", version: "1" };

/** @param {unknown} value @returns {value is Workspace} */
function isWorkspace(value) {
  return Boolean(value && typeof value === "object" && Array.isArray(/** @type {{ projects?: unknown }} */ (value).projects));
}

/** @param {any} result @returns {DeskReply} */
function replyOf(result) {
  const structured = result?.structuredContent;
  if (structured && typeof structured === "object") return structured;
  const text = Array.isArray(result?.content) ? result.content.map((/** @type {{ text?: string }} */ part) => part.text ?? "").join("\n") : "";
  return { outcome: "refused", message: text || "The host gave no answer." };
}

/** @param {any} context */
function themeOf(context) {
  return context?.theme === "light" || context?.theme === "dark" ? context.theme : undefined;
}

/** How long a message to the conversation may take before the page says it was not passed on. */
const MESSAGE_WAIT_MILLISECONDS = 10000;

/** A host call that settles within the wait, or is refused after it. @template Reply @param {Promise<Reply>} call @returns {Promise<Reply>} */
function withinWait(call) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The host did not answer in time.")), MESSAGE_WAIT_MILLISECONDS);
    call.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

/**
 * @param {{ host?: HostWindow, own?: OwnWindow }} [where]
 */
export function createMcpAppTransport(where = {}) {
  const host = where.host ?? /** @type {HostWindow} */ (window.parent);
  const own = where.own ?? window;
  let nextId = 1;
  /** @type {Map<number | string, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
  const waiting = new Map();
  /** @type {Workspace | undefined} */
  let unread;
  let hasReceived = false;
  /** @type {((workspace: Workspace) => void)[]} */
  const firstWaiters = [];
  const listeners = {
    /** @type {(projectId: string | undefined) => void} */ changed: () => {},
    /** @type {(connected: boolean) => void} */ connection: () => {},
    /** @type {(theme: 'light' | 'dark') => void} */ theme: () => {},
    /** @type {(input: Record<string, unknown>) => void} */ input: () => {},
  };
  /** @type {'light' | 'dark' | undefined} */
  let hostTheme;

  /** @param {Omit<RpcMessage, 'jsonrpc'>} message */
  function post(message) {
    host.postMessage({ jsonrpc: "2.0", ...message }, "*");
  }

  /** @param {string} method @param {unknown} params @returns {Promise<any>} */
  function request(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      post({ id, method, params });
    });
  }

  /** @param {string} method @param {unknown} params */
  function notify(method, params) {
    post({ method, params });
  }

  /** @param {RpcMessage} message */
  function settle(message) {
    const id = message.id;
    if (id === undefined) return;
    const waiter = waiting.get(id);
    if (!waiter) return;
    waiting.delete(id);
    if (message.error) waiter.reject(new Error(message.error.message ?? "The host refused the call."));
    else waiter.resolve(message.result);
  }

  /** @param {any} result */
  function receiveResult(result) {
    const workspace = result?.structuredContent;
    if (!isWorkspace(workspace)) return;
    const isFirst = !hasReceived;
    hasReceived = true;
    if (isFirst && firstWaiters.length > 0) return firstWaiters.splice(0).forEach((resolve) => resolve(workspace));
    unread = workspace;
    if (!isFirst) listeners.changed(undefined);
  }

  /** @param {any} context */
  function receiveContext(context) {
    const theme = themeOf(context);
    if (!theme) return;
    hostTheme = theme;
    listeners.theme(theme);
  }

  /** @type {Record<string, (params: any) => void>} */
  const notifications = {
    "ui/notifications/tool-result": receiveResult,
    "ui/notifications/tool-input": (params) => listeners.input(params?.arguments ?? {}),
    "ui/notifications/host-context-changed": receiveContext,
  };

  /** A request from the host, such as a teardown or a ping, is answered with nothing to report. @param {RpcMessage} message */
  function answerHost(message) {
    if (message.id !== undefined) post({ id: message.id, result: {} });
  }

  /** @param {RpcMessage} message */
  function receive(message) {
    if (!message || message.jsonrpc !== "2.0") return;
    if (message.method === undefined) return settle(message);
    const handler = notifications[message.method];
    if (handler) return handler(message.params);
    answerHost(message);
  }

  own.addEventListener("message", (event) => {
    if (event.source === host) receive(event.data);
  });

  const initialized = request("ui/initialize", { protocolVersion: PROTOCOL_VERSION, appInfo: APP_INFO, appCapabilities: {} }).then((result) => {
    receiveContext(result?.hostContext);
    notify("ui/notifications/initialized", {});
    listeners.connection(true);
  });
  initialized.catch(() => listeners.connection(false));

  /** @param {Record<string, unknown>} body @returns {Promise<{ status: number, reply: DeskReply }>} */
  async function callAnswer(body) {
    const result = await request("tools/call", { name: "answer", arguments: body });
    return { status: result?.isError ? 409 : 200, reply: replyOf(result) };
  }

  return {
    kind: /** @type {const} */ ("mcp-app"),

    /** The workspace the opening tool call carried, then a fresh one through the host on each later refresh. @returns {Promise<Workspace>} */
    async fetchWorkspace() {
      if (unread) {
        const workspace = unread;
        unread = undefined;
        return workspace;
      }
      if (!hasReceived) return new Promise((resolve) => firstWaiters.push(resolve));
      const result = await request("tools/call", { name: "workspace", arguments: {} });
      if (!isWorkspace(result?.structuredContent)) throw new Error("The host returned no workspace.");
      return result.structuredContent;
    },

    /** @param {(projectId: string | undefined) => void} onChanged @param {(connected: boolean) => void} onConnection */
    listenForChanges(onChanged, onConnection) {
      listeners.changed = onChanged;
      listeners.connection = onConnection;
      return () => {
        listeners.changed = () => {};
      };
    },

    /** @param {Record<string, unknown>} body */
    sendAnswer(body) {
      return callAnswer({ action: "send", ...body });
    },

    /** @param {Record<string, unknown>} body */
    sendDiscussion(body) {
      return callAnswer({ action: "discuss", ...body });
    },

    /** @param {string} projectId @param {string} pickupCode */
    withdrawAnswer(projectId, pickupCode) {
      return callAnswer({ action: "withdraw", project: projectId, pickupCode });
    },

    /** Only on the person's press: asks this conversation to take one queued answer or discussion by its code. @param {string} line */
    /**
     * A message the host answers with an error result, or not within the wait, was not passed on: the caller says so
     * and keeps the words. @param {string} line
     */
    async askConversation(line) {
      const result = await withinWait(request("ui/message", { role: "user", content: [{ type: "text", text: line }] }));
      if (result?.isError === true) throw new Error("The host did not take the message.");
      return result;
    },

    /** Only on a press: the host opens the address, if it allows it. @param {string} url */
    openLink(url) {
      return request("ui/open-link", { url });
    },

    /** @param {number} width @param {number} height */
    reportSize(width, height) {
      notify("ui/notifications/size-changed", { width, height });
    },

    /** @param {(theme: 'light' | 'dark') => void} onTheme */
    followTheme(onTheme) {
      listeners.theme = onTheme;
      if (hostTheme) onTheme(hostTheme);
    },

    /** @param {(input: Record<string, unknown>) => void} onInput */
    followInput(onInput) {
      listeners.input = onInput;
    },
  };
}
