// One ticket file or one plan file, read into plain values. Nothing here touches the disk.
import { parseFrontmatter } from "./frontmatter.mjs";
import { decisionsRead, excerptsFrom, openQuestionsFrom, pathStepsFrom } from "./story-parts.mjs";

/**
 * @typedef {{
 *   id: string, title: string, status: string, kind: string, mode: string, category: string,
 *   story?: string, branch?: string, issue?: string, pullRequest?: string, startedBy?: string,
 *   blockedBy: string[], updated: string, what: string, doneWhen: string, forYou: string,
 *   answerSent?: string, log: string[], isDamaged?: true
 * }} TicketRecord
 */
/**
 * @typedef {{
 *   id: string, title: string, updated: string, awaitsYes?: true, agreedOn?: string, playbackAnswerSent?: string,
 *   decisionPicksSent?: string[], destination: string, inShort: string, analysis: string, outOfScope: string,
 *   questions: import("./story-parts.mjs").Question[], decisions: import("./story-parts.mjs").Decided[],
 *   path: string[], excerpts: import("./story-parts.mjs").Excerpt[], isDamaged?: true
 * }} StoryRecord
 */

const OPTIONAL_TICKET_FIELDS = ["story", "branch", "issue", "pullRequest", "startedBy"];
const OPTIONAL_STORY_FIELDS = ["agreedOn", "playbackAnswerSent"];
// A copy that kept no answerSent field is read as answered when the last thing on its log is the answer pressed on the board.
const ANSWER_LOG_LINE = /^\S+ answered by human in the board: (.+)$/s;

function textField(fields, key) {
  const value = fields[key];
  return Array.isArray(value) ? value.join(", ") : (value ?? "");
}

function listField(fields, key) {
  const value = fields[key];
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function optionalTextFields(fields, keys) {
  const present = {};
  for (const key of keys) {
    const value = textField(fields, key);
    if (value !== "") present[key] = value;
  }
  return present;
}

function appendToLastSection(sections, line) {
  const last = sections.at(-1);
  if (last !== undefined) last.text += `${line}\n`;
}

export function parseSections(body) {
  const sections = [];
  for (const line of body.split("\n")) {
    const heading = /^## (.+)$/.exec(line)?.[1];
    if (heading === undefined) appendToLastSection(sections, line);
    else sections.push({ heading: heading.trim(), text: "" });
  }
  return sections.map((section) => ({ heading: section.heading, text: section.text.trim() }));
}

const sectionText = (sections, heading) =>
  sections.find((section) => section.heading.toLowerCase() === heading.toLowerCase())?.text ?? "";

const logLines = (text) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2));

function answerSentOf(fields, log) {
  const written = textField(fields, "answerSent");
  if (written !== "") return { answerSent: written };
  const fromLog = textField(fields, "status") === "needs-you" ? ANSWER_LOG_LINE.exec(log.at(-1) ?? "")?.[1] : undefined;
  return fromLog === undefined ? {} : { answerSent: fromLog };
}

const damageOf = (document) => (document.isDamaged ? { isDamaged: true } : {});

/** @param {string} text @returns {TicketRecord} */
export function readTicket(text) {
  const document = parseFrontmatter(text);
  const { fields } = document;
  const sections = parseSections(document.body);
  const log = logLines(sectionText(sections, "Log"));
  return {
    id: textField(fields, "id"),
    title: textField(fields, "title"),
    status: textField(fields, "status"),
    kind: textField(fields, "kind"),
    mode: textField(fields, "mode"),
    category: textField(fields, "category"),
    ...optionalTextFields(fields, OPTIONAL_TICKET_FIELDS),
    blockedBy: listField(fields, "blockedBy"),
    updated: textField(fields, "updated"),
    what: sectionText(sections, "What"),
    doneWhen: sectionText(sections, "Done when"),
    forYou: sectionText(sections, "For you"),
    ...answerSentOf(fields, log),
    log,
    ...damageOf(document),
  };
}

function sentFromTheBoard(fields) {
  const picks = listField(fields, "decisionPicksSent");
  return picks.length === 0 ? {} : { decisionPicksSent: picks };
}

/** @param {string} text @returns {StoryRecord} */
export function readStory(text) {
  const document = parseFrontmatter(text);
  const { fields } = document;
  const sections = parseSections(document.body);
  return {
    id: textField(fields, "id"),
    title: textField(fields, "title"),
    updated: textField(fields, "updated"),
    ...(textField(fields, "awaitsYes") === "true" ? { awaitsYes: true } : {}),
    ...optionalTextFields(fields, OPTIONAL_STORY_FIELDS),
    ...sentFromTheBoard(fields),
    destination: sectionText(sections, "Destination"),
    inShort: sectionText(sections, "In short"),
    analysis: sectionText(sections, "Analysis"),
    questions: openQuestionsFrom(sectionText(sections, "Decisions for you")),
    decisions: decisionsRead(sectionText(sections, "Decisions")),
    path: pathStepsFrom(sectionText(sections, "Path")),
    excerpts: excerptsFrom(sectionText(sections, "Excerpts")),
    outOfScope: sectionText(sections, "Out of scope"),
    ...damageOf(document),
  };
}
