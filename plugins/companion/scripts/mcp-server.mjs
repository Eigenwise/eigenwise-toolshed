#!/usr/bin/env node
// The companion as a stdio MCP server, for a host that adds it by hand: the workspace as one tool, drawn inline where the
// host draws MCP Apps and as text where it does not, and the take of one queued answer by its code. It opens no port.
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parsedArguments, rootsFrom } from "./companion.mjs";
import { createCompanionTools } from "./lib/mcp-tools.mjs";
import { createMcpSession } from "./lib/mcp-session.mjs";

const USAGE = "Usage: node plugins/companion/scripts/mcp-server.mjs --root <project folder> [--root <project folder>] [--read-only]";
const OPTIONS = { root: { type: "string", multiple: true }, "read-only": { type: "boolean" } };

/** @param {string[]} args @returns {{ roots: string[], readOnly: boolean }} */
export function serverOptionsFrom(args) {
  const parsed = parsedArguments(args, OPTIONS);
  return { roots: rootsFrom(parsed.root), readOnly: parsed["read-only"] === true };
}

function serve(options) {
  const session = createMcpSession(createCompanionTools(options));
  const lines = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
  lines.on("line", (line) => {
    if (line.trim() === "") return;
    const answer = session.receive(line);
    if (answer !== undefined) process.stdout.write(`${JSON.stringify(answer)}\n`);
  });
  const writes = options.readOnly ? "read-only: it takes no answers and writes nothing" : "answers are queued in each project's .claude/companion/handoffs/";
  process.stderr.write(`Companion MCP server over ${options.roots.length} project folder(s); ${writes}.\n`);
}

function main(args) {
  try {
    serve(serverOptionsFrom(args));
  } catch (error) {
    process.stderr.write(`${error.message}\n${USAGE}\n`);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
