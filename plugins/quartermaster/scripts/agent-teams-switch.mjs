import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const AGENT_TEAMS_SWITCH = "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS";

const VALUES_THE_HOST_READS_AS_TRUE = ["1", "true", "yes", "on"];

export const WHAT_IT_DOES_TO_A_RETURN =
  "With it on, a routed agent's return arrives as a teammate message: the host cuts it at about 4,000 characters and it does not start a turn, so a long report can arrive cut and be read late. This version does not need it.";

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

const TRACKED_WORDS = "Git tracks this file, so the removal shows in git status for you to commit; nothing here commits it.";

const HOME_WORDS = "A project's run does not edit it: to turn it off there, take that line out of that file yourself.";

const onFinding = (entry) => ({
  kind: "agent-teams-switch",
  file: entry.file,
  where: `${entry.file} env ${AGENT_TEAMS_SWITCH}`,
  isTracked: entry.isTracked === true,
  keepSubject: entry.keepSubject,
  why: [
    `agent teams is on in ${entry.label}. ${WHAT_IT_DOES_TO_A_RETURN}`,
    "Taking the line out turns it off, and you decide: keep it if you use agent teams on purpose.",
    ...(entry.isTracked === true ? [TRACKED_WORDS] : []),
  ].join(" "),
});

const homeFinding = (entry) => ({
  kind: "agent-teams-home",
  file: entry.file,
  where: `${entry.file} env ${AGENT_TEAMS_SWITCH}`,
  isTracked: false,
  why: `agent teams is on in ${entry.label}. ${WHAT_IT_DOES_TO_A_RETURN} ${HOME_WORDS}`,
});

const unreadableFinding = (entry) => ({
  kind: "agent-teams-unreadable",
  file: entry.file,
  where: entry.file,
  isTracked: false,
  why: `could not be read as settings, so ${AGENT_TEAMS_SWITCH} was not checked there. Open it and look for the line.`,
});

const findingOf = (entry) => {
  if (entry.state === "unreadable") return unreadableFinding(entry);
  return entry.isOutsideTheProject === true ? homeFinding(entry) : onFinding(entry);
};

const hasAFinding = (entry) => entry.state === "on" || entry.state === "unreadable";

export function agentTeamsFindings(entries) {
  return entries.filter(hasAFinding).map(findingOf);
}

const isOffer = (finding) => finding.kind === "agent-teams-switch";

const isOn = (finding) => finding.kind !== "agent-teams-unreadable";

const filesOf = (findings) => findings.map((finding) => finding.file).join(", ");

const sentenceWhenThereAre = (findings, sentence) => (findings.length === 0 ? [] : [sentence(findings)]);

const offeredSentence = (findings) => `/quartermaster:upgrade offers to take it out of ${filesOf(findings)}; keep it if you use agent teams on purpose.`;

const trackedSentence = (findings) => `Git tracks ${filesOf(findings.filter((finding) => finding.isTracked))}: the removal is yours to commit.`;

const outsideSentence = (findings) => `It is not offered for ${filesOf(findings)}: take that line out yourself, or unset it where this session was started.`;

const onSentence = (findings) => {
  const offered = findings.filter(isOffer);
  const parts = [
    `agent teams switch (${AGENT_TEAMS_SWITCH}) is on in ${filesOf(findings)}.`,
    WHAT_IT_DOES_TO_A_RETURN,
    ...sentenceWhenThereAre(offered, offeredSentence),
    ...sentenceWhenThereAre(offered.filter((finding) => finding.isTracked), trackedSentence),
    ...sentenceWhenThereAre(findings.filter((finding) => !isOffer(finding)), outsideSentence),
  ];
  return parts.join(" ");
};

const unreadableSentence = (findings) => `could not read ${filesOf(findings)}, so the agent teams switch was not checked there.`;

export function inspectLineOf(entries) {
  const findings = agentTeamsFindings(entries);
  const sentences = [
    ...sentenceWhenThereAre(findings.filter(isOn), onSentence),
    ...sentenceWhenThereAre(findings.filter((finding) => !isOn(finding)), unreadableSentence),
  ];
  return sentences.length === 0 ? `agent teams switch (${AGENT_TEAMS_SWITCH}): off here` : sentences.join(" ");
}

const PROJECT_FILES = [
  { file: ".claude/settings.json", label: "the project settings", keepSubject: "agent-teams-project-settings" },
  { file: ".claude/settings.local.json", label: "the local project settings", keepSubject: "agent-teams-local-settings" },
];

const sameFile = (first, second) => {
  const [left, right] = [resolve(first), resolve(second)];
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
};

const HOME_LABEL = "the home settings";

function projectEntry({ project, isTracked, userSettingsFile }, { file, label, keepSubject }) {
  const path = join(project, file);
  const state = readSwitchState(path);
  const isHomeFile = userSettingsFile !== undefined && sameFile(path, userSettingsFile);
  if (isHomeFile) return { file, label: HOME_LABEL, state, isOutsideTheProject: true };
  return { file, label, keepSubject, state, isTracked: state === "on" && isTracked(path) };
}

function homeEntries({ project, userSettingsFile }) {
  if (userSettingsFile === undefined) return [];
  const isAlreadyNamed = PROJECT_FILES.some(({ file }) => sameFile(join(project, file), userSettingsFile));
  return isAlreadyNamed ? [] : [{ file: userSettingsFile, label: HOME_LABEL, state: readSwitchState(userSettingsFile), isOutsideTheProject: true }];
}

export const environmentEntryOf = (environment) => ({
  file: "the environment of this session",
  label: "the environment of this session",
  state: isSwitchOn(environment[AGENT_TEAMS_SWITCH]) ? "on" : "off",
  isOutsideTheProject: true,
});

// The home settings live outside the project, so a project's run names them but never offers to edit them.
export function switchEntriesOf(options) {
  return [...PROJECT_FILES.map((projectFile) => projectEntry(options, projectFile)), ...homeEntries(options)];
}
