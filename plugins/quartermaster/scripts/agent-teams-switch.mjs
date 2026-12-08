import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const AGENT_TEAMS_SWITCH = "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS";

const VALUES_THE_HOST_READS_AS_TRUE = ["1", "true", "yes", "on"];

const WHAT_IT_DOES_TO_A_RETURN =
  "With it on, a routed agent's return arrives as a teammate message: the host cuts it at about 4,000 characters and it does not start a turn, so a long report can arrive cut and be read late. Nothing in the Toolshed needs it.";

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function isSwitchOn(value) {
  if (value === true || value === 1) return true;
  return typeof value === "string" && VALUES_THE_HOST_READS_AS_TRUE.includes(value.trim().toLowerCase());
}

const withoutByteOrderMark = (text) => text.replace(/^﻿/, "");

function parsedOrUndefined(text) {
  try {
    const parsed = JSON.parse(withoutByteOrderMark(text));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function switchStateOf(settings) {
  return isSwitchOn(isRecord(settings.env) ? settings.env[AGENT_TEAMS_SWITCH] : undefined) ? "on" : "off";
}

const holdsNothing = (text) => withoutByteOrderMark(text).trim() === "";

// "missing" is a file that is not there, "unreadable" is one that is there and could not be read as settings.
// A file with nothing in it holds no switch.
export function readSwitchState(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    return error.code === "ENOENT" ? "missing" : "unreadable";
  }
  if (holdsNothing(text)) return "off";
  const settings = parsedOrUndefined(text);
  return settings === undefined ? "unreadable" : switchStateOf(settings);
}

const isOn = (entry) => entry.state === "on";

const isUnreadable = (entry) => entry.state === "unreadable";

const filesOf = (entries) => entries.map((entry) => entry.file).join(", ");

const sentenceWhenThereAre = (entries, sentence) => (entries.length === 0 ? [] : [sentence(entries)]);

const byHandSentence = (entries) =>
  `To turn it off, take the ${AGENT_TEAMS_SWITCH} line out of env in ${filesOf(entries)} by hand; keep it if you use agent teams on purpose.`;

const trackedSentence = (entries) => `Git tracks ${filesOf(entries)}: the removal is yours to commit.`;

const environmentSentence = () => `For the environment of this session, unset ${AGENT_TEAMS_SWITCH} where this session was started.`;

const onSentence = (entries) => {
  const inSettingsFiles = entries.filter((entry) => !entry.isEnvironment);
  const parts = [
    `agent teams switch (${AGENT_TEAMS_SWITCH}) is on in ${filesOf(entries)}.`,
    WHAT_IT_DOES_TO_A_RETURN,
    ...sentenceWhenThereAre(inSettingsFiles, byHandSentence),
    ...sentenceWhenThereAre(inSettingsFiles.filter((entry) => entry.isTracked), trackedSentence),
    ...sentenceWhenThereAre(entries.filter((entry) => entry.isEnvironment), environmentSentence),
  ];
  return parts.join(" ");
};

const unreadableSentence = (entries) => `could not read ${filesOf(entries)}, so the agent teams switch was not checked there.`;

export function inspectLineOf(entries) {
  const sentences = [...sentenceWhenThereAre(entries.filter(isOn), onSentence), ...sentenceWhenThereAre(entries.filter(isUnreadable), unreadableSentence)];
  return sentences.length === 0 ? `agent teams switch (${AGENT_TEAMS_SWITCH}): off here` : sentences.join(" ");
}

const PROJECT_FILES = [".claude/settings.json", ".claude/settings.local.json"];

const sameFile = (first, second) => {
  const [left, right] = [resolve(first), resolve(second)];
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
};

function projectEntry({ project, isTracked }, file) {
  const path = join(project, file);
  const state = readSwitchState(path);
  return { file, state, isTracked: state === "on" && isTracked(path) };
}

function homeEntries({ project, userSettingsFile }) {
  if (userSettingsFile === undefined) return [];
  const isAlreadyNamed = PROJECT_FILES.some((file) => sameFile(join(project, file), userSettingsFile));
  return isAlreadyNamed ? [] : [{ file: userSettingsFile, state: readSwitchState(userSettingsFile), isTracked: false }];
}

export const environmentEntryOf = (environment) => ({
  file: "the environment of this session",
  state: isSwitchOn(environment[AGENT_TEAMS_SWITCH]) ? "on" : "off",
  isEnvironment: true,
});

export function switchEntriesOf(options) {
  return [...PROJECT_FILES.map((file) => projectEntry(options, file)), ...homeEntries(options)];
}
