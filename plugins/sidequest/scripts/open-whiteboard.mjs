#!/usr/bin/env node
// Opens a plan's whiteboard once in the person's default browser. It takes the plan's id and never an address: the link
// comes from the plan's own "- Whiteboard: " line, and only a Claude artifact page is ever launched.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BOARD_FOLDER, PAGES_FOLDER } from "./plan-page.mjs";

const BOARD_ID = /^[A-Za-z0-9-]+$/;
const ARTIFACT_PAGE = /^https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]+$/;
const WHITEBOARD_LINES = /^[ \t]*-[ \t]*Whiteboard:[ \t]*(.*?)[ \t]*$/gim;
const AUTOMATED_HOST_VARIABLES = ["CI", "GITHUB_ACTIONS", "SSH_CONNECTION", "SSH_TTY"];
const USAGE = "Usage: node open-whiteboard.mjs <plan id> [project folder]";

// The plan write reads the first https link as the plan's board, so a line that says none before it is passed over here too.
export function whiteboardLinkIn(storyText) {
  const values = [...storyText.matchAll(WHITEBOARD_LINES)].map((match) => match[1]);
  return values.find((value) => value.startsWith("https://")) ?? values[0] ?? "";
}

export const isArtifactPage = (link) => ARTIFACT_PAGE.test(link);

const isSet = (value) => value !== undefined && value !== "";

export function reasonNotToOpen(environment, platform) {
  if (AUTOMATED_HOST_VARIABLES.some((name) => isSet(environment[name]))) return "this is an automated or remote host";
  if (platform === "linux" && !isSet(environment.DISPLAY) && !isSet(environment.WAYLAND_DISPLAY)) return "this machine has no display";
  return undefined;
}

const OPENERS = {
  win32: (link) => ({ command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", link] }),
  darwin: (link) => ({ command: "open", args: [link] }),
  linux: (link) => ({ command: "xdg-open", args: [link] }),
};

export const openerFor = (platform, link) => (OPENERS[platform] ?? OPENERS.linux)(link);

export function launchDetached({ command, args }) {
  const child = spawn(command, args, { detached: true, stdio: "ignore", shell: false });
  child.on("error", () => {});
  child.unref();
}

const markerPathFor = (boardFolder, planId) => join(boardFolder, PAGES_FOLDER, `${planId}.whiteboard-opened`);

const openedLinkOf = (markerPath) => (existsSync(markerPath) ? readFileSync(markerPath, "utf8").trim() : "");

// The folder keeps itself out of git, the way the plan page's folder does.
function writeMarker(boardFolder, planId, link) {
  mkdirSync(join(boardFolder, PAGES_FOLDER), { recursive: true });
  writeFileSync(join(boardFolder, PAGES_FOLDER, ".gitignore"), "*\n");
  writeFileSync(markerPathFor(boardFolder, planId), `${link}\n`);
}

function storyTextOf(boardFolder, planId) {
  const storyPath = join(boardFolder, "stories", `${planId}.md`);
  if (!BOARD_ID.test(planId) || !existsSync(storyPath)) throw new Error(`No plan ${planId} at ${storyPath}.`);
  return readFileSync(storyPath, "utf8");
}

function reasonToLeaveIt(link, environment, platform) {
  if (link === "") return "the plan records no whiteboard link";
  if (!isArtifactPage(link)) return "the recorded link is not a Claude artifact page";
  return reasonNotToOpen(environment, platform);
}

export function openWhiteboard({ planId, projectFolder, environment = process.env, platform = process.platform, launch = launchDetached }) {
  const boardFolder = join(resolve(projectFolder), BOARD_FOLDER);
  const link = whiteboardLinkIn(storyTextOf(boardFolder, planId));
  const reason = reasonToLeaveIt(link, environment, platform);
  if (reason !== undefined) return `Launched nothing: ${reason}.`;
  if (openedLinkOf(markerPathFor(boardFolder, planId)) === link) return `Launched nothing: this board was already opened (${link}).`;
  launch(openerFor(platform, link));
  writeMarker(boardFolder, planId, link);
  return `Opened the whiteboard in the default browser: ${link}`;
}

export function runFromCommandLine(commandLineArguments) {
  const [planId, projectFolder = process.cwd()] = commandLineArguments;
  if (planId === undefined) return { text: USAGE, exitCode: 2 };
  try {
    return { text: openWhiteboard({ planId, projectFolder }), exitCode: 0 };
  } catch (error) {
    return { text: error.message, exitCode: 1 };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outcome = runFromCommandLine(process.argv.slice(2));
  (outcome.exitCode === 0 ? console.log : console.error)(outcome.text);
  process.exitCode = outcome.exitCode;
}
