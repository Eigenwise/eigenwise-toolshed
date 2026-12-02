import path from "node:path";
import { showInHint } from "../hooks/show-in-hint.mjs";
import { ROUND_PAGE_SCRIPT } from "./round-page-script.mjs";
import { ROUND_PAGE_STYLE } from "./round-page-style.mjs";

export const LARGEST_PAGE_BYTES = 300 * 1024;

const KINDS = {
  round: {
    plural: "findings",
    noun: "finding",
    heading: "An improvement round",
    choices: [
      { value: "yes", label: "Yes, draft it" },
      { value: "no", label: "No" },
      { value: "never this kind", label: "Never this kind" },
    ],
  },
  review: {
    plural: "changes",
    noun: "change",
    heading: "A review of applied changes",
    choices: [
      { value: "keep", label: "Keep" },
      { value: "improve", label: "Improve" },
      { value: "roll back", label: "Roll back" },
    ],
  },
};

const HOW_TO_ANSWER = {
  round: "Pick an answer for each finding and add your own words where you have them. The block at the bottom is what you paste back into the session.",
  review: "Pick an answer for each change and add your own words where you have them. The block at the bottom is what you paste back into the session.",
};

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

const textOf = (value) => (typeof value === "string" ? value.trim() : "");

const listOf = (value) => (Array.isArray(value) ? value : [value]).map(textOf).filter((entry) => entry !== "");

const PLACES_OF_THE_PAGE = ["page", "artifact"];

const FIELD_VALUES = { basis: ["attested", "inferred"], research: ["researched", "unresearched"] };

function problemOfValue(where, field, value, allowed) {
  return value === undefined || allowed.includes(value) ? [] : [`${where}.${field} must be one of ${allowed.join(", ")}`];
}

const problemOfPaneFlag = (data) => (data.canDrawPane === undefined || typeof data.canDrawPane === "boolean" ? [] : ["data.canDrawPane must be true or false"]);

function problemsOfItem(item, index, kind) {
  const where = `items[${index}]`;
  if (typeof item !== "object" || item === null) return [`${where} is not an object`];
  const choices = KINDS[kind].choices.map((choice) => choice.value);
  return [
    ...(textOf(item.title) === "" ? [`${where} needs a title`] : []),
    ...problemOfValue(where, "recommended", item.recommended, choices),
    ...problemOfValue(where, "basis", item.basis, FIELD_VALUES.basis),
    ...problemOfValue(where, "research", item.research, FIELD_VALUES.research),
  ];
}

function problemsOfIdentifiers(items) {
  const identifiers = items.map((item, index) => idOf(item ?? {}, index));
  return identifiers.length === new Set(identifiers).size ? [] : ["two items have the same id"];
}

const hasItems = (data) => Array.isArray(data.items) && data.items.length > 0;

function problemsOfShape(data) {
  if (typeof data !== "object" || data === null) return ["the data is not an object"];
  if (!Object.hasOwn(KINDS, data.kind)) return ["kind must be round or review"];
  return hasItems(data) ? [] : ["items must list at least one finding or change"];
}

/** The reasons a round's data cannot become a page, in words the skill can act on. */
export function problemsOfRound(data) {
  const shape = problemsOfShape(data);
  if (shape.length > 0) return shape;
  const problems = [...problemOfValue("data", "place", data.place, PLACES_OF_THE_PAGE), ...problemOfPaneFlag(data), ...data.items.flatMap((item, index) => problemsOfItem(item, index, data.kind))];
  return problems.length > 0 ? problems : problemsOfIdentifiers(data.items);
}

const idOf = (item, index) => (textOf(item.id) === "" ? String(index + 1) : textOf(item.id));

// Not a security hash: it only tells one round's answers, and one project's, apart from another's in local storage.
function fingerprintOf(text) {
  let hash = 2166136261;
  for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0), 16777619) >>> 0;
  return hash.toString(36);
}

const tag = (text) => `<li class="tag">${escapeHtml(text)}</li>`;

const TAG_WORDS = { attested: "Attested by your history", inferred: "Inferred", researched: "Researched", unresearched: "Unresearched" };

function tagsOf(item) {
  const shown = [item.basis, item.research].filter((value) => value !== undefined).map((value) => tag(TAG_WORDS[value]));
  return shown.length === 0 ? "" : `<ul class="tags">${shown.join("")}</ul>`;
}

const fact = (term, body) => (body === "" ? "" : `<dt>${escapeHtml(term)}</dt><dd>${body}</dd>`);

const escapedText = (value) => escapeHtml(textOf(value));

const wrapped = (open, close, body) => (body === "" ? "" : `${open}${body}${close}`);

function factsOf(item) {
  const evidence = listOf(item.evidence).map((line) => `<li>${escapeHtml(line)}</li>`).join("");
  const facts = [
    fact("What was counted", escapedText(item.counted)),
    fact("Evidence", wrapped("<ul>", "</ul>", evidence)),
    fact("Where the change lands", escapedText(item.lands)),
    fact("The exact change", wrapped("<pre>", "</pre>", escapedText(item.text))),
  ].join("");
  return wrapped('<dl class="facts">', "</dl>", facts);
}

function choiceOf(choice, identifier, item) {
  const isRecommended = item.recommended === choice.value;
  const mark = isRecommended ? '<small>recommended</small>' : "";
  const recommendedAttribute = isRecommended ? " data-recommended" : "";
  return `<label class="choice"><input type="radio" name="pick-${escapeHtml(identifier)}" value="${escapeHtml(choice.value)}"${recommendedAttribute}><span>${escapeHtml(choice.label)}${mark}</span></label>`;
}

function itemSection(item, index, kind) {
  const identifier = idOf(item, index);
  const safe = escapeHtml(identifier);
  const why = textOf(item.why) === "" ? "" : `<p class="why">${escapeHtml(textOf(item.why))}</p>`;
  const choices = KINDS[kind].choices.map((choice) => choiceOf(choice, identifier, item)).join("");
  return `<section class="item" data-id="${safe}" data-hash="${fingerprintOf(JSON.stringify(item))}" aria-labelledby="title-${safe}">
<h2 id="title-${safe}"><span class="number">${safe}</span><span>${escapeHtml(textOf(item.title))}</span></h2>
${tagsOf(item)}${why}${factsOf(item)}
<fieldset><legend>Your answer</legend><div class="choices">${choices}</div></fieldset>
<label class="words" for="words-${safe}">Your own words on this one</label>
<textarea id="words-${safe}" rows="2"></textarea>
</section>`;
}

function pageHead(title) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<style>${ROUND_PAGE_STYLE}</style>
</head>`;
}

// Pages opened from files share one storage in common browsers, so the key names the project as well as the round.
const keyOf = (data, date, projectPath) => `${data.kind}-${date}-${fingerprintOf(path.resolve(projectPath))}-${fingerprintOf(JSON.stringify(data.items))}`;

function pageBody(data, date, projectPath) {
  const kind = KINDS[data.kind];
  const title = textOf(data.title) === "" ? kind.heading : textOf(data.title);
  const intro = textOf(data.intro) === "" ? HOW_TO_ANSWER[data.kind] : textOf(data.intro);
  const key = keyOf(data, date, projectPath);
  const sections = data.items.map((item, index) => itemSection(item, index, data.kind)).join("\n");
  return `<body data-key="${escapeHtml(key)}" data-plural="${kind.plural}" data-noun="${kind.noun}">
<main>
<header>
<p class="kicker">Quartermaster, ${escapeHtml(date)}</p>
<h1>${escapeHtml(title)}</h1>
<p class="lead">${escapeHtml(intro)}</p>
<p class="shown">${escapeHtml(showInHint(data.place ?? "page", data.canDrawPane !== false))}</p>
</header>
<form id="answers" autocomplete="off">
${sections}
<section class="rest">
<h2>Anything else</h2>
<label class="words" for="also">Something that is not about one item</label>
<textarea id="also" rows="3"></textarea>
</section>
<section class="result">
<h2>Paste this back into the session</h2>
<p>It holds your picks and your words as plain lines. Nothing leaves this machine until you paste it.</p>
<textarea id="block" rows="6" readonly aria-label="Your answers as one block of text"></textarea>
<div class="actions">
<button type="button" id="copy">Copy</button>
<button type="button" id="recommended" class="quiet">Take all recommended</button>
<span id="status" role="status"></span>
</div>
</section>
</form>
</main>
<script>${ROUND_PAGE_SCRIPT}</script>
</body>
</html>
`;
}

/** One self-contained page from a round's data. It throws, naming each problem, when the data cannot make one. */
export function renderRoundPage(data, date, projectPath = process.cwd()) {
  const problems = problemsOfRound(data);
  if (problems.length > 0) throw new Error(`the round's data cannot make a page: ${problems.join("; ")}`);
  const title = textOf(data.title) === "" ? KINDS[data.kind].heading : textOf(data.title);
  const page = `${pageHead(title)}\n${pageBody(data, date, projectPath)}`;
  const size = Buffer.byteLength(page);
  if (size > LARGEST_PAGE_BYTES) throw new Error(`the page would be ${Math.ceil(size / 1024)} KB, over the ${LARGEST_PAGE_BYTES / 1024} KB limit: shorten the findings`);
  return page;
}
