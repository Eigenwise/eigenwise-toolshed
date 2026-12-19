// One MCP conversation with a client: newline-delimited JSON-RPC in, answers out. Whether the client draws an inline
// view is read once, from what it declares at initialize; without it the tools carry no view and the answer is text.
import { APP_MIME_TYPE, APP_RESOURCE_URI, appDocument } from "./app-document.mjs";

export const UI_EXTENSION = "io.modelcontextprotocol/ui";
const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "toolshed-companion", title: "Workspace", version: "0.1.0" };
const INSTRUCTIONS =
  "The workspace over the selected projects. Call workspace for what waits on the person, by checkout. When the person says \"Take the companion answer <code>.\", call take_answer with that one code, then record the answers on the board yourself.";
const ERRORS = {
  parse: { code: -32700, message: "The line is not JSON." },
  request: { code: -32600, message: "Not a JSON-RPC request." },
  method: { code: -32601, message: "No such method." },
  tool: { code: -32602, message: "No such tool." },
  resource: { code: -32002, message: "No such resource." },
};

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const NOT_JSON = Symbol("not JSON");

function parsedLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return NOT_JSON;
  }
}

const isRequest = (message) => isPlainObject(message) && typeof message.method === "string";

/** Whether the client says it draws an MCP App, from its initialize capabilities. */
export function declaresUi(params) {
  const mimeTypes = params?.capabilities?.extensions?.[UI_EXTENSION]?.mimeTypes;
  return Array.isArray(mimeTypes) && mimeTypes.includes(APP_MIME_TYPE);
}

const versionFor = (asked) => (SUPPORTED_VERSIONS.includes(asked) ? asked : SUPPORTED_VERSIONS[0]);

const APP_RESOURCE = { uri: APP_RESOURCE_URI, name: "workspace", title: "Workspace view", mimeType: APP_MIME_TYPE };

class RpcError extends Error {
  constructor(error) {
    super(error.message);
    this.rpc = error;
  }
}

/** @param {ReturnType<typeof import("./mcp-tools.mjs").createCompanionTools>} tools */
export function createMcpSession(tools) {
  let hasUi = false;

  function readResource(params) {
    if (!hasUi || params?.uri !== APP_RESOURCE_URI) throw new RpcError(ERRORS.resource);
    return { contents: [{ uri: APP_RESOURCE_URI, mimeType: APP_MIME_TYPE, text: appDocument({ readOnly: tools.readOnly === true }) }] };
  }

  function callTool(params) {
    const handler = tools.handlerOf(String(params?.name), hasUi);
    if (handler === undefined) throw new RpcError(ERRORS.tool);
    return handler(isPlainObject(params?.arguments) ? params.arguments : {});
  }

  const methods = {
    initialize(params) {
      hasUi = declaresUi(params);
      return { protocolVersion: versionFor(params?.protocolVersion), capabilities: { tools: { listChanged: false }, resources: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS };
    },
    ping: () => ({}),
    "tools/list": () => ({ tools: tools.list(hasUi) }),
    "tools/call": callTool,
    "resources/list": () => ({ resources: hasUi ? [APP_RESOURCE] : [] }),
    "resources/templates/list": () => ({ resourceTemplates: [] }),
    "resources/read": readResource,
  };

  function answerOf(message) {
    const method = Object.hasOwn(methods, message.method) ? methods[message.method] : undefined;
    if (method === undefined) throw new RpcError(ERRORS.method);
    return method(message.params);
  }

  function respond(message) {
    try {
      return { jsonrpc: "2.0", id: message.id, result: answerOf(message) };
    } catch (error) {
      const rpc = error instanceof RpcError ? error.rpc : { code: -32603, message: "The companion could not read the boards." };
      return { jsonrpc: "2.0", id: message.id, error: rpc };
    }
  }

  return {
    /** The answer to one line, or nothing for a notification. @param {string} line @returns {object | undefined} */
    receive(line) {
      const message = parsedLine(line);
      if (message === NOT_JSON) return { jsonrpc: "2.0", id: null, error: ERRORS.parse };
      if (!isRequest(message)) return { jsonrpc: "2.0", id: null, error: ERRORS.request };
      return message.id === undefined ? undefined : respond(message);
    },
  };
}
