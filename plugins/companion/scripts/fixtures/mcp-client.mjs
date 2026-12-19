// Drives the real MCP server over stdio for the tests, as a host would: one process per server, newline-delimited
// JSON-RPC, with or without the inline-view extension declared at initialize.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../mcp-server.mjs", import.meta.url));
const UI_EXTENSION = "io.modelcontextprotocol/ui";
const APP_MIME_TYPE = "text/html;profile=mcp-app";

function readLines(stream, onLine) {
  let buffered = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    buffered += chunk;
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) if (line.trim() !== "") onLine(JSON.parse(line));
  });
}

/**
 * @param {string[]} roots @param {{ ui?: boolean, readOnly?: boolean, cwd?: string }} [options]
 */
export async function startMcpServer(roots, { ui = false, readOnly = false, cwd } = {}) {
  const args = [SCRIPT, ...roots.flatMap((root) => ["--root", root]), ...(readOnly ? ["--read-only"] : [])];
  const child = spawn(process.execPath, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
  const waiting = new Map();
  let nextId = 1;
  let errors = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => (errors += chunk));
  readLines(child.stdout, (message) => {
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  });
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  /** The whole JSON-RPC answer, result or error. */
  const exchange = (method, params) =>
    new Promise((resolveAnswer) => {
      const id = nextId++;
      waiting.set(id, resolveAnswer);
      send({ id, method, params });
    });
  const request = async (method, params) => {
    const answer = await exchange(method, params);
    if (answer.error) throw new Error(`${method}: ${answer.error.message}`);
    return answer.result;
  };
  const capabilities = ui ? { extensions: { [UI_EXTENSION]: { mimeTypes: [APP_MIME_TYPE] } } } : {};
  const initialized = await request("initialize", { protocolVersion: "2025-06-18", capabilities, clientInfo: { name: "sample-host", version: "1" } });
  send({ method: "notifications/initialized" });
  return {
    initialized,
    exchange,
    request,
    send,
    call: (name, args = {}) => request("tools/call", { name, arguments: args }),
    stderr: () => errors,
    async stop() {
      const exited = child.exitCode === null ? once(child, "exit") : Promise.resolve();
      child.stdin.end();
      await exited;
    },
  };
}
