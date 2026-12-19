#!/usr/bin/env node
// Writes one page a person can answer a plan on: open it in a browser, pick and type, then paste the block it builds
// back into the chat. Read-only on the board, no network, and it is never published from here.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { whereShownLine } from "../hooks/where-shown-line.mjs";

export const BOARD_FOLDER = ".sidequest";
export const PAGES_FOLDER = "pages";
export const LARGEST_PAGE_BYTES = 300 * 1024;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const CLOSED_STATUSES = ["done", "dropped"];

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);

const unquoted = (value) => (value.startsWith('"') ? JSON.parse(value) : value);

const listValue = (value) =>
  value
    .slice(1, -1)
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

const frontmatterValue = (value) => (value.startsWith("[") && value.endsWith("]") ? listValue(value) : unquoted(value));

function frontmatterOf(text) {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  const fields = {};
  for (const line of (match?.[1] ?? "").split(/\r?\n/)) {
    const field = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (field) fields[field[1]] = frontmatterValue(field[2].trim());
  }
  return { fields, body: match ? text.slice(match[0].length) : text };
}

function sectionsOf(body) {
  const sections = new Map();
  let heading = "";
  for (const line of body.split(/\r?\n/)) {
    const opened = /^## (.+)$/.exec(line);
    if (opened) heading = opened[1].trim();
    else sections.set(heading, `${sections.get(heading) ?? ""}${line}\n`);
  }
  return new Map([...sections].map(([name, text]) => [name, text.trim()]));
}

export function readBoardFile(text) {
  const { fields, body } = frontmatterOf(text);
  return { fields, sections: sectionsOf(body) };
}

const afterLabel = (line, label) => (line.startsWith(label) ? line.slice(label.length).trim() : undefined);

function fillInOption(question, line) {
  const label = /^Option [A-Z]:\s*(.*)$/.exec(line)?.[1];
  const last = question.options.at(-1);
  if (label !== undefined) question.options.push({ label: label.trim(), gets: "", costs: "" });
  else if (last) Object.assign(last, { gets: afterLabel(line, "Gets:") ?? last.gets, costs: afterLabel(line, "Costs:") ?? last.costs });
}

function fillInQuestion(question, line) {
  const recommended = afterLabel(line, "Recommended:");
  const otherCosts = afterLabel(line, "The other answer costs:");
  if (line.startsWith("- ")) question.recommended.push(line.slice(2).trim());
  else if (recommended) question.recommended.push(recommended);
  else if (otherCosts) question.options.push({ label: otherCosts, gets: "", costs: "" });
  else fillInOption(question, line);
}

export function openQuestionsIn(sectionText) {
  const questions = [];
  for (const line of (sectionText ?? "").split("\n").map((part) => part.trim())) {
    const opened = /^\d+\.\s+(.*)$/.exec(line)?.[1];
    if (opened !== undefined) questions.push({ question: opened.trim(), recommended: [], options: [] });
    else if (questions.length > 0) fillInQuestion(questions.at(-1), line);
  }
  return questions;
}

const PATH_STOP = /^\d+\.\s+(.*?)\s+\(((?:[^()]|\([^()]*\))+):(\d+)\)\s*(\[changed\])?\s*(.*)$/;

const pathStopOf = (match) => ({ what: match[1], file: match[2], line: Number(match[3]), isChanged: match[4] !== undefined, note: match[5] });

// A line under a stop says where it comes from (`from 1`, `another start`) or the outcome it is reached under (`when refused`).
const linkKeyOf = (line) => (line.startsWith("when ") ? "when" : "from");

function readPathLine(stops, line) {
  const stop = PATH_STOP.exec(line);
  if (stop) stops.push(pathStopOf(stop));
  else if (stops.length > 0 && line !== "") stops.at(-1)[linkKeyOf(line)] = line;
}

export function pathStopsIn(sectionText) {
  const stops = [];
  for (const line of (sectionText ?? "").split("\n")) readPathLine(stops, line.trim());
  return stops;
}

const DECIDED_BY_DEFAULT = /^- D-\d+: (.*?) Answer: (.*) Decided by: default/;

export const defaultsIn = (decisionsText) =>
  (decisionsText ?? "")
    .split("\n")
    .map((line) => DECIDED_BY_DEFAULT.exec(line.trim()))
    .filter((match) => match !== null)
    .map((match) => ({ question: match[1], answer: match[2] }));

// The analysis keeps the approaches under a heading of their own, lettered A, B, C.
export const optionsPartOf = (analysis) => analysisSection(analysis, /^#{2,4}\s+(Options|Approaches)\b/i);

function analysisSection(analysis, heading) {
  const lines = (analysis ?? "").split("\n");
  const start = lines.findIndex((line) => heading.test(line.trim()));
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^#{2,4}\s/.test(line.trim()));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
}

const idNumber = (id) => Number(/(\d+)$/.exec(id)?.[1] ?? 0);

const textIn = (sections, heading) => sections.get(heading) ?? "";

const fieldText = (fields, name) => String(fields[name] ?? "");

const proposedTicketOf = (ticket) => ({
  id: fieldText(ticket.fields, "id"),
  title: fieldText(ticket.fields, "title"),
  waitsFor: Array.isArray(ticket.fields.blockedBy) ? ticket.fields.blockedBy : [],
  what: textIn(ticket.sections, "What"),
  doneWhen: textIn(ticket.sections, "Done when"),
});

function proposedTicketsFrom(ticketTexts, storyId) {
  return ticketTexts
    .map(readBoardFile)
    .filter((ticket) => ticket.fields.story === storyId && !CLOSED_STATUSES.includes(ticket.fields.status))
    .map(proposedTicketOf)
    .sort((first, second) => idNumber(first.id) - idNumber(second.id));
}

const isAwaitingYes = (fields) => fields.awaitsYes === "true" || fields.awaitsYes === true;

export function planPageData(storyText, ticketTexts) {
  const { fields, sections } = readBoardFile(storyText);
  const storyId = fieldText(fields, "id");
  return {
    storyId,
    title: fieldText(fields, "title") || storyId,
    inShort: textIn(sections, "In short"),
    destination: textIn(sections, "Destination"),
    options: optionsPartOf(sections.get("Analysis")),
    canvas: analysisSection(sections.get("Analysis"), /^###\s+Canvas$/i),
    engineeringChoices: analysisSection(sections.get("Analysis"), /^###\s+Engineering choices$/i),
    questions: openQuestionsIn(sections.get("Decisions for you")),
    picksSent: Array.isArray(fields.decisionPicksSent) ? fields.decisionPicksSent : [],
    path: pathStopsIn(sections.get("Path")),
    takenByDefault: defaultsIn(sections.get("Decisions")),
    proposed: isAwaitingYes(fields) ? proposedTicketsFrom(ticketTexts, storyId) : [],
  };
}

// A field's name carries a hash of what it answers, so typing kept for an earlier question never fills in a new one.
const shortHash = (text) => [...text].reduce((hash, character) => (hash * 33 + character.charCodeAt(0)) >>> 0, 5381).toString(36);

const inlineMarkup = (escaped) => escaped.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

const LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;

function blockOf(lines) {
  const isList = lines.every((line) => LIST_ITEM.test(line));
  if (!isList) return `<p>${lines.map((line) => inlineMarkup(escapeHtml(line.replace(/^#+\s+/, "")))).join("<br>")}</p>`;
  return `<ul>${lines.map((line) => `<li>${inlineMarkup(escapeHtml(LIST_ITEM.exec(line)[1]))}</li>`).join("")}</ul>`;
}

// Plain text with lists and inline code, every character escaped first: a story is data, never markup.
export function textAsHtml(text) {
  return (text ?? "")
    .replace(/```[^\n]*\n?/g, "")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.split("\n").filter((line) => line.trim() !== ""))
    .filter((lines) => lines.length > 0)
    .map(blockOf)
    .join("\n");
}

const sentence = (text) => (text.trim() === "" ? "" : `${text.trim().replace(/\.+$/, "")}.`);

const LETTER_AS_LABEL = /^(?:option\s+)?[A-Z][.):]?$/i;

// The page letters the answers itself, so a label that is only its letter is left out and what it gets leads.
const isLetterOnly = (option) => LETTER_AS_LABEL.test(option.label.trim()) && option.gets.trim() !== "";

const wordedOption = (option) => (isLetterOnly(option) ? { lead: option.gets, gets: "" } : { lead: option.label, gets: sentence(option.gets) });

const costsOf = (option) => (option.costs.trim() === "" ? "" : `Costs: ${sentence(option.costs)}`);

const withItsCost = (lead, costs) => (costs === "" ? lead : `${sentence(lead)} ${costs}`);

function optionText(option) {
  const { lead, gets } = wordedOption(option);
  const costs = costsOf(option);
  if (gets === "") return withItsCost(lead, costs);
  return `${lead}: ${[gets, costs].filter((part) => part !== "").join(" ")}`;
}

const recommendedText = (question) =>
  question.recommended.length <= 1 ? (question.recommended[0] ?? "") : question.recommended.map((part) => `- ${part}`).join("\n");

const choicesOf = (question) => [
  { letter: "A", text: recommendedText(question), isRecommended: true },
  ...question.options.map((option, index) => ({ letter: LETTERS[index + 1] ?? String(index + 2), text: optionText(option), isRecommended: false })),
];

function radio(name, value, label, isChecked, extraAttributes = "") {
  const id = `${name}-${value}`;
  const checked = isChecked ? " checked" : "";
  return `<div class="choice"><input type="radio" id="${escapeHtml(id)}" name="${escapeHtml(name)}" value="${escapeHtml(value)}"${checked}${extraAttributes}><label for="${escapeHtml(id)}">${label}</label></div>`;
}

const wordsBox = (name, label, extraAttributes = "") =>
  `<label class="words-label" for="${escapeHtml(name)}">${escapeHtml(label)}</label><textarea id="${escapeHtml(name)}" name="${escapeHtml(name)}" rows="2"${extraAttributes}></textarea>`;

function choiceLabel(choice, isEarlierPick) {
  const mark = choice.isRecommended ? ' <span class="recommended">recommended</span>' : "";
  const earlier = isEarlierPick ? ' <span class="earlier">your earlier pick</span>' : "";
  return `<span class="letter">${choice.letter}</span>${mark}${earlier}<span class="choice-text">${textAsHtml(choice.text)}</span>`;
}

function decisionSection(question, index, picksSent) {
  const number = index + 1;
  const name = `decision-${number}-${shortHash(JSON.stringify(question))}`;
  const choices = choicesOf(question)
    .map((choice) => {
      const isEarlierPick = picksSent[index] === choice.letter;
      return radio(name, choice.letter, choiceLabel(choice, isEarlierPick), isEarlierPick);
    })
    .join("");
  return `<fieldset class="card" data-kind="decision" data-number="${number}" data-name="${name}"><legend><span class="number">${number}</span> ${escapeHtml(question.question)}</legend>${choices}${wordsBox(`${name}-words`, "Your own words on this, if any")}</fieldset>`;
}

function ticketSection(ticket, index) {
  const number = index + 1;
  const name = `ticket-${shortHash(JSON.stringify(ticket))}`;
  const waits = ticket.waitsFor.length === 0 ? "" : `<p class="meta">Waits for ${escapeHtml(ticket.waitsFor.join(", "))}</p>`;
  const doneWhen = ticket.doneWhen === "" ? "" : `<h4>Done when</h4>${textAsHtml(ticket.doneWhen)}`;
  const choices = [radio(name, "build", "Build it as written", false), radio(name, "drop", "Leave it out", false)].join("");
  return `<fieldset class="card" data-kind="ticket" data-number="${number}" data-name="${name}"><legend><span class="number">${number}</span> ${escapeHtml(ticket.title)}</legend>${waits}${textAsHtml(ticket.what)}${doneWhen}${choices}${wordsBox(`${name}-words`, "Your words on this ticket, if any")}</fieldset>`;
}

const section = (heading, inner) => (inner.trim() === "" ? "" : `<section><h2>${escapeHtml(heading)}</h2>${inner}</section>`);

const pathStopText = (stop) => [stop.what, `${stop.file}:${stop.line}`, stop.isChanged ? "changes here" : "", stop.note, stop.from ?? "", stop.when ?? ""].filter((part) => part !== "").join(", ");

const pathList = (path) => (path.length === 0 ? "" : `<ol class="path">${path.map((stop) => `<li>${escapeHtml(pathStopText(stop))}</li>`).join("")}</ol>`);

const CHANGE_A_DEFAULT = "Small choices that can be changed later. To change one, say so in Anything else.";

const defaultsList = (defaults) =>
  defaults.length === 0 ? "" : `<p class="meta">${CHANGE_A_DEFAULT}</p><ul>${defaults.map((decision) => `<li>${escapeHtml(decision.question)} <strong>${escapeHtml(decision.answer)}</strong></li>`).join("")}</ul>`;

// The yes is never kept: a page drawn again after a correction shows tickets the person has not seen, and an earlier tick
// must not answer for them.
const NEVER_KEPT = " data-never-kept";

// Seen on 2026-12-18: a yes offered beside open decisions settled them too. The yes comes once no question is open.
const planAsAWhole = (data) =>
  data.proposed.length === 0 || data.questions.length > 0
    ? ""
    : `<fieldset class="card" data-kind="plan" data-name="plan-yes"><legend>Your answer on the plan</legend>${radio("plan-yes", "yes", "Yes, build it", false, NEVER_KEPT)}${radio("plan-yes", "correction", "Not yet: what I typed is a correction", false, NEVER_KEPT)}</fieldset>`;

function optionsSection(data, isLeftOut) {
  if (isLeftOut) return section("The options", "<p>The options are too long for this page. They are in the plan on the board.</p>");
  return section("The options", textAsHtml(data.options));
}

function flowLane(label, value) {
  const name = `flow-${label.toLowerCase()}-${shortHash(value)}`;
  const boxes = value.split(/\s*(?:->|→)\s*/).map((text) => `<li>${escapeHtml(text)}</li>`).join("");
  return `<div><h3>${label}</h3><ol class="flow">${boxes}</ol><label for="${name}">Edit ${label.toLowerCase()} flow</label>
    <textarea id="${name}" name="${name}" data-flow="${label}" rows="3">${escapeHtml(value)}</textarea></div>`;
}

// A lane is one line of the canvas, written `Current: a -> b` on its own or as a list item.
const laneIn = (lines, label) => lines.map((line) => new RegExp(`^\\s*(?:[-*]\\s+)?${label}:\\s*(.*)$`).exec(line)).find((match) => match !== null);

const HOW_TO_CORRECT = "Choose a step to edit it below. Separate steps with arrows (→ or ->). Your correction goes into the block at the bottom to paste back, and is never a yes.";

// A picture without lanes is relationships written as lines: the parts and what passes between them lead, the rest follow
// in the plan's own order. Parts and relations hold several items each, separated by `;`.
const PICTURE_LINE = /^\s*(?:[-*]\s+)?([A-Za-z]+):\s*(.*)$/;
const LEADING_LINES = ["Parts", "Relations", "Conflict", "Failure"];
const LINES_OF_ITEMS = ["Parts", "Relations"];
const CORRECT_A_LINE = "To correct a line, say so in Anything else.";

function pictureLineOf(line) {
  const labelled = PICTURE_LINE.exec(line);
  return labelled ? { label: labelled[1], value: labelled[2].trim() } : { label: "", value: line.replace(/^\s*[-*]\s+/, "").trim() };
}

const leadingRank = (line) => (LEADING_LINES.includes(line.label) ? LEADING_LINES.indexOf(line.label) : LEADING_LINES.length);

const itemsOf = (line) => (LINES_OF_ITEMS.includes(line.label) ? line.value.split(";").map((item) => item.trim()).filter((item) => item !== "") : [line.value]);

const shownText = (text) => inlineMarkup(escapeHtml(text));

function pictureRow(line) {
  const items = itemsOf(line);
  const value = items.length > 1 ? `<ul>${items.map((item) => `<li>${shownText(item)}</li>`).join("")}</ul>` : shownText(items[0] ?? "");
  if (line.label === "") return `<li class="picture-line">${value}</li>`;
  return `<li class="picture-line"><strong>${escapeHtml(line.label)}</strong>${items.length > 1 ? value : `: ${value}`}</li>`;
}

function pictureLines(lines) {
  const rows = lines.filter((line) => line.trim() !== "").map(pictureLineOf).sort((first, second) => leadingRank(first) - leadingRank(second));
  return section("The picture", `<ul class="picture">${rows.map(pictureRow).join("")}</ul><p class="meta">${CORRECT_A_LINE}</p>`);
}

function twoLanes(lines, current, proposed) {
  const notes = lines.filter((line) => line !== current[0] && line !== proposed[0]).join("\n");
  const flows = flowLane("Current", current[1]) + flowLane("Proposed", proposed[1]);
  return section("Today and proposed", `<div class="comparison">${flows}</div><p class="meta">${HOW_TO_CORRECT}</p>${textAsHtml(notes)}`);
}

// One case as it runs today, recorded as `Journey:` (an older plan's lone `Current:` reads the same), is drawn as one flow
// with the plan's other lines listed under it.
function oneJourney(lines, journey) {
  const notes = lines.filter((line) => line !== journey[0]).join("\n");
  return section("The case as it runs", `${flowLane("Journey", journey[1])}<p class="meta">${HOW_TO_CORRECT}</p>${textAsHtml(notes)}`);
}

function oneLaneOrLines(lines, current) {
  const journey = laneIn(lines, "Journey") ?? current;
  return journey ? oneJourney(lines, journey) : pictureLines(lines);
}

function canvasOf(text) {
  if (!text) return "";
  const lines = text.split("\n");
  const current = laneIn(lines, "Current");
  const proposed = laneIn(lines, "Proposed");
  return current && proposed ? twoLanes(lines, current, proposed) : oneLaneOrLines(lines, current);
}

function mainOf(data, isOptionsLeftOut) {
  return [
    section("In short", textAsHtml(data.inShort)),
    data.proposed.length > 0 ? section("Where it ends", textAsHtml(data.destination)) : "",
    canvasOf(data.canvas),
    section("Engineering choices", textAsHtml(data.engineeringChoices)),
    optionsSection(data, isOptionsLeftOut),
    section("Decisions for you", data.questions.map((question, index) => decisionSection(question, index, data.picksSent)).join("")),
    section("Taken by default", defaultsList(data.takenByDefault)),
    section("The proposed tickets", data.proposed.map(ticketSection).join("")),
    planAsAWhole(data),
    section("Anything else", wordsBox(`anything-else-${shortHash(JSON.stringify(data))}`, "Anything else about the plan, a line per remark", " data-anything-else")),
    section("The path through the code", pathList(data.path)),
  ].join("\n");
}

// Runs in the page as well as in the tests: the page embeds this very function, so what the test checks is what the
// person copies. A line with no prefix is a pick (yes, 1B, drop 2); everything a person typed is prefixed (On decision 1:,
// On ticket 2:, Also:), so a remark that reads "yes" or "drop 2" is never taken for the answer.
export function blockFrom(answers) {
  const oneLine = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const wordsLine = (about, words) => (oneLine(words) ? [`On ${about}: ${oneLine(words)}`] : []);
  const decisionLines = answers.decisions.flatMap((decision) => [
    ...(decision.letter ? [`${decision.number}${decision.letter}`] : []),
    ...wordsLine(`decision ${decision.number}`, decision.words),
  ]);
  const ticketLines = answers.tickets.flatMap((ticket) => [
    ...(ticket.choice === "drop" ? [`drop ${ticket.number}`] : []),
    ...wordsLine(`ticket ${ticket.number}`, ticket.words),
  ]);
  const remarks = String(answers.anythingElse ?? "").split("\n").map(oneLine).filter((line) => line !== "").map((line) => `Also: ${line}`);
  const corrections = (answers.flows ?? []).map((flow) => `Correction to ${flow.label} flow: ${oneLine(flow.value) || "(clear)"}`);
  const approve = answers.planYes === "yes" && corrections.length === 0;
  return [...(approve ? ["yes"] : []), ...decisionLines, ...ticketLines, ...remarks, ...corrections].join("\n");
}

function pickedIn(form, name) {
  const picked = form.querySelector(`input[name="${name}"]:checked`);
  return picked ? picked.value : "";
}

function answersIn(form) {
  const cards = (kind) => [...form.querySelectorAll(`fieldset[data-kind="${kind}"]`)];
  const wordsOf = (card) => form.querySelector(`[name="${card.dataset.name}-words"]`)?.value ?? "";
  return {
    planYes: pickedIn(form, "plan-yes"),
    decisions: cards("decision").map((card) => ({ number: card.dataset.number, letter: pickedIn(form, card.dataset.name), words: wordsOf(card) })),
    tickets: cards("ticket").map((card) => ({ number: card.dataset.number, choice: pickedIn(form, card.dataset.name), words: wordsOf(card) })),
    flows: [...form.querySelectorAll("textarea[data-flow]")].filter((field) => field.defaultValue !== field.value)
      .map((field) => ({ label: field.dataset.flow, value: field.value })),
    anythingElse: form.querySelector("[data-anything-else]")?.value ?? "",
  };
}

function keptAnswers(storageKey) {
  try {
    return JSON.parse(localStorage.getItem(storageKey) ?? "{}");
  } catch {
    return {};
  }
}

function keepAnswers(storageKey, form) {
  const kept = {};
  for (const field of form.querySelectorAll("textarea")) kept[field.name] = field.value;
  for (const field of form.querySelectorAll("input:checked")) if (field.dataset.neverKept === undefined) kept[field.name] = field.value;
  try {
    localStorage.setItem(storageKey, JSON.stringify(kept));
  } catch {
    return;
  }
}

function isKeptFor(field, kept) {
  return field.dataset.neverKept === undefined && kept[field.name] !== undefined;
}

function putBack(form, kept) {
  for (const field of form.querySelectorAll("textarea")) field.value = kept[field.name] ?? field.value;
  for (const field of form.querySelectorAll("input[type=radio]")) if (isKeptFor(field, kept)) field.checked = kept[field.name] === field.value;
}

function flowSteps(value) {
  const parts = value.split(/(\s*(?:->|→)\s*)/);
  const steps = [];
  let start = 0;
  for (const [index, part] of parts.entries()) {
    if (index % 2 === 0) steps.push({ text: part, start });
    start += part.length;
  }
  return steps;
}

function stepButton(field, step) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = step.text || "Add a step";
  button.addEventListener("click", () => {
    field.focus();
    field.setSelectionRange(step.start, step.start + step.text.length);
  });
  const item = document.createElement("li");
  item.append(button);
  return item;
}

function redrawFlow(field) {
  const list = field.parentElement.querySelector("ol");
  if (list.dataset.drawn === field.value) return;
  list.dataset.drawn = field.value;
  list.replaceChildren(...flowSteps(field.value).map((step) => stepButton(field, step)));
}

function showBlock(form, output) {
  form.querySelectorAll("textarea[data-flow]").forEach(redrawFlow);
  const block = blockFrom(answersIn(form));
  output.value = block === "" ? "" : block;
  output.placeholder = "Pick or type above and your answer appears here.";
}

function copyBlock(output, status) {
  const said = (words) => {
    status.textContent = words;
  };
  const byHand = () => {
    output.select();
    said(document.execCommand("copy") ? "Copied." : "Select the text and copy it.");
  };
  if (navigator.clipboard) navigator.clipboard.writeText(output.value).then(() => said("Copied."), byHand);
  else byHand();
}

function startTheme() {
  const selector = document.getElementById("theme");
  const key = "sidequest-plan-theme";
  const setTheme = (value) => {
    selector.value = ["light", "dark"].includes(value) ? value : "system";
    document.documentElement.dataset.theme = selector.value;
  };
  selector.addEventListener("change", () => {
    setTheme(selector.value);
    try {
      localStorage.setItem(key, selector.value);
    } catch {
      // The selection still works when storage is disabled.
    }
  });
  try {
    setTheme(localStorage.getItem(key));
  } catch {
    setTheme("system");
  }
}

function startPage(storageKey) {
  startTheme();
  const form = document.getElementById("plan");
  const output = document.getElementById("answer");
  putBack(form, keptAnswers(storageKey));
  const refresh = () => {
    keepAnswers(storageKey, form);
    showBlock(form, output);
  };
  form.addEventListener("input", refresh);
  form.addEventListener("change", refresh);
  document.getElementById("copy").addEventListener("click", () => copyBlock(output, document.getElementById("copy-status")));
  showBlock(form, output);
}

const PAGE_FUNCTIONS = [blockFrom, pickedIn, answersIn, keptAnswers, keepAnswers, isKeptFor, putBack, flowSteps, stepButton, redrawFlow, showBlock, copyBlock, startTheme, startPage];

const STYLE = `
:root{color-scheme:light dark;--paper:#fbfaf7;--ink:#1d1d1b;--quiet:#5d5b55;--line:#dcd8cf;--card:#ffffff;--accent:#1f5f8b;--accent-soft:#e3edf5}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--paper:#161615;--ink:#ecebe6;--quiet:#a9a69d;--line:#34332f;--card:#1e1e1c;--accent:#7fb2d8;--accent-soft:#1d2c38}}
:root[data-theme=dark]{color-scheme:dark;--paper:#161615;--ink:#ecebe6;--quiet:#a9a69d;--line:#34332f;--card:#1e1e1c;--accent:#7fb2d8;--accent-soft:#1d2c38}
:root[data-theme=light]{color-scheme:light}
.theme{display:flex;align-items:center;justify-content:flex-end;gap:.55rem;color:var(--quiet);font-size:.875rem;margin-bottom:1.25rem}
.theme select{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:.5rem;font:inherit;padding:.45rem .7rem}
.theme select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
main{max-width:44rem;margin:0 auto;padding:1.25rem 1rem 4rem}
h1{font-size:1.75rem;line-height:1.25;margin:0 0 .5rem}
.lead{color:var(--quiet);margin:0 0 2.5rem}
h2{font-size:1.05rem;letter-spacing:.02em;text-transform:uppercase;color:var(--quiet);margin:3rem 0 1rem;padding-bottom:.4rem;border-bottom:1px solid var(--line)}
h4{font-size:.95rem;margin:1rem 0 .25rem}
p,ul,ol{margin:.5rem 0}
code{font:.9em ui-monospace,"Cascadia Code",Menlo,Consolas,monospace;background:var(--accent-soft);padding:.05em .3em;border-radius:4px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:1.25rem 1.25rem 1rem;margin:0 0 1.25rem;min-width:0}
legend{font-weight:600;padding:0 .4rem;margin-left:-.4rem;font-size:1.05rem}
.number{display:inline-block;min-width:1.6rem;color:var(--accent)}
.choice{display:flex;gap:.6rem;align-items:flex-start;padding:.55rem .25rem;border-top:1px solid var(--line)}
.choice:first-of-type{border-top:0}
.choice input{margin-top:.35rem;accent-color:var(--accent);width:1.05rem;height:1.05rem;flex:none}
.choice label{flex:1;cursor:pointer}
.choice label p,.choice label ul{margin:.1rem 0}
.letter{font-weight:700;margin-right:.4rem}
.recommended{font-size:.8rem;color:var(--accent);border:1px solid var(--accent);border-radius:99px;padding:0 .5rem;margin-right:.4rem}
.meta{color:var(--quiet);font-size:.9rem}
.words-label{display:block;font-size:.9rem;color:var(--quiet);margin:.9rem 0 .3rem}
textarea{width:100%;font:inherit;color:inherit;background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:.6rem .7rem;resize:vertical}
textarea:focus,input:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.path li{margin:.25rem 0}
.picture-line{margin:.4rem 0}
.comparison{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1.25rem}
.comparison h3{margin:.25rem 0}
.comparison label{font-size:.9rem;color:var(--quiet)}
.comparison textarea{font-size:.92rem;margin-top:.35rem}
.flow{list-style:none;padding:0}
.flow li{background:var(--card);border:1px solid var(--line);border-radius:8px;overflow-wrap:anywhere;position:relative}
.flow button{display:block;width:100%;padding:.65rem .85rem;margin:0;font:inherit;text-align:left;background:transparent;color:inherit;overflow-wrap:anywhere}
.flow button:is(:hover,:focus-visible){background:var(--accent-soft);color:var(--accent)}
.comparison>div+div .flow li{border-left:4px solid var(--accent)}
.comparison>div+div h3{color:var(--accent)}
.comparison>div{min-width:0}
.flow li+li{margin-top:1.55rem}
.flow li+li:before{content:"↓";position:absolute;top:-1.55rem;left:48%;color:var(--quiet)}
.answer textarea{font:.95rem/1.5 ui-monospace,"Cascadia Code",Menlo,Consolas,monospace;min-height:7rem}
button{font:inherit;font-weight:600;color:var(--paper);background:var(--accent);border:0;border-radius:8px;padding:.6rem 1.2rem;margin-top:.75rem;cursor:pointer}
.status{margin-left:.75rem;color:var(--quiet)}
.earlier{font-size:.8rem;color:var(--quiet);border:1px dashed var(--quiet);border-radius:99px;padding:0 .5rem;margin-right:.4rem}
.where-shown{color:var(--quiet);font-size:.85rem;margin:-1.75rem 0 2.5rem}
`;

// Pages opened from files share one storage in common browsers, so the key names the project folder as well as the story.
export const storageKeyFor = (projectFolder, storyId) => `sidequest-plan-page:${shortHash(resolve(projectFolder))}:${storyId}`;

function pageHtml(data, isOptionsLeftOut, shownAs, storageKey, canDrawPane) {
  const script = `${PAGE_FUNCTIONS.map((pageFunction) => pageFunction.toString()).join("\n")}\nstartPage(${JSON.stringify(storageKey)});`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(data.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<label class="theme">Appearance <select id="theme">
<option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
</select></label>
<h1>${escapeHtml(data.title)}</h1>
<p class="lead">Pick and type what you like, then copy the block at the bottom and paste it into the chat. What you type stays on this page if you reload it.</p>
<p class="where-shown">${inlineMarkup(escapeHtml(whereShownLine(shownAs, canDrawPane)))}</p>
<form id="plan" onsubmit="return false">
${mainOf(data, isOptionsLeftOut)}
</form>
<section class="answer"><h2>Your answer, to paste into the chat</h2>
<label class="words-label" for="answer">Built from what you picked and typed above</label>
<textarea id="answer" readonly rows="6"></textarea>
<button type="button" id="copy">Copy</button><span class="status" id="copy-status" role="status" aria-live="polite"></span>
</section>
</main>
<script>${script.replace(/<\/script/gi, "<\\/script")}</script>
</body>
</html>
`;
}

const byteSize = (text) => Buffer.byteLength(text, "utf8");

// `shownAs` is page for a file on this machine and artifact for the same file the session publishes with its own tool.
// `canDrawPane` is false only when the session said so; a script run by hand does not know, and offers the pane as before.
export function renderPlanPage(data, shownAs = "page", projectFolder = process.cwd(), canDrawPane = true) {
  const storageKey = storageKeyFor(projectFolder, data.storyId);
  const whole = pageHtml(data, false, shownAs, storageKey, canDrawPane);
  if (byteSize(whole) <= LARGEST_PAGE_BYTES) return whole;
  const withoutOptions = pageHtml(data, true, shownAs, storageKey, canDrawPane);
  if (byteSize(withoutOptions) <= LARGEST_PAGE_BYTES) return withoutOptions;
  throw new Error(`The page would be ${Math.ceil(byteSize(withoutOptions) / 1024)} KB, past the ${LARGEST_PAGE_BYTES / 1024} KB a page may take, so nothing was written.`);
}

function ticketTextsIn(boardFolder) {
  const folder = join(boardFolder, "tickets");
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => /^[A-Za-z]+-\d+\.md$/.test(name))
    .map((name) => readFileSync(join(folder, name), "utf8"));
}

// The folder keeps itself out of git, the way the board's briefs do, so a board a team commits never shows a page.
function writePage(boardFolder, storyId, html) {
  const folder = join(boardFolder, PAGES_FOLDER);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, ".gitignore"), "*\n");
  const path = join(folder, `${storyId}.html`);
  writeFileSync(path, html);
  return path;
}

export function writePlanPage(projectFolder, storyId, shownAs = "page", canDrawPane = true) {
  const boardFolder = join(resolve(projectFolder), BOARD_FOLDER);
  const storyPath = join(boardFolder, "stories", `${storyId}.md`);
  if (!/^[A-Za-z]+-S?\d+$/.test(storyId) || !existsSync(storyPath)) throw new Error(`No story ${storyId} at ${storyPath}.`);
  const html = renderPlanPage(planPageData(readFileSync(storyPath, "utf8"), ticketTextsIn(boardFolder)), shownAs, projectFolder, canDrawPane);
  return writePage(boardFolder, storyId, html);
}

const USAGE = "Usage: node plan-page.mjs <story id> [project folder] [--artifact] [--no-pane]";
const ARTIFACT_OPTION = "--artifact";
const NO_PANE_OPTION = "--no-pane";
const OPTIONS = [ARTIFACT_OPTION, NO_PANE_OPTION];

export function runFromCommandLine(commandLineArguments) {
  const [storyId, projectFolder = process.cwd()] = commandLineArguments.filter((argument) => !OPTIONS.includes(argument));
  const shownAs = commandLineArguments.includes(ARTIFACT_OPTION) ? "artifact" : "page";
  if (storyId === undefined) return { text: USAGE, exitCode: 2 };
  try {
    return { text: writePlanPage(projectFolder, storyId, shownAs, !commandLineArguments.includes(NO_PANE_OPTION)), exitCode: 0 };
  } catch (error) {
    return { text: error.message, exitCode: 1 };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outcome = runFromCommandLine(process.argv.slice(2));
  (outcome.exitCode === 0 ? console.log : console.error)(outcome.text);
  process.exitCode = outcome.exitCode;
}
