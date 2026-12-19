// A plan's authored presentation: plain words and small pictures, written by hand beside the companion's own files, that
// a page shows in place of the plan's wording. It is checked strictly against the plan as it is now. Any mismatch
// refuses the whole file with its reason, and the plan's own wording shows. Nothing in it is markup or runs.

/**
 * @typedef {{ kind: "title" | "folded", label: string } | { kind: "text" | "list", lines: number } | { kind: "open", label: string, lines: number }
 *   | { kind: "tabs", labels: string[], active: number } | { kind: "buttons", labels: string[] } | { kind: "divider" }
 *   | { kind: "ranked", rows: { label: string, note?: string }[] } | { kind: "flow", steps: string[] }} SketchRow
 * @typedef {{ letter: string, label: string, consequence: string, sketch?: SketchRow[] }} PresentedChoice
 * @typedef {{ aspect: string, cells: Record<string, string> }} CompareRow
 * @typedef {{ index: number, ask: string, choices: PresentedChoice[], compare?: CompareRow[] }} PresentedQuestion
 * @typedef {{ name: string, outcome: string }} PresentedTask
 * @typedef {{ name?: string, summary?: string, questions: PresentedQuestion[], tasks: Record<string, PresentedTask> }} Presentation
 * @typedef {{ kind: "stale" | "refused", reason: string }} PresentationNote
 */

export const PRESENTATION_FOLDER_PARTS = [".claude", "companion", "presentations"];
const VERSION = 1;
const LIMITS = { name: 60, summary: 300, ask: 120, label: 60, consequence: 200, sketchLabel: 32, rankedLabel: 40, rankedNote: 60, aspect: 40, cell: 60, taskTitle: 300, taskName: 40, outcome: 160 };
const MOST_ROWS = 12;
const MOST_LINES = 8;
const MOST_LABELS = 5;
const LEAST_FLOW_STEPS = 2;
const RANKED_ROWS = { least: 2, most: 5 };
const COMPARE_ROWS = { least: 2, most: 4 };

const TOP_KEYS = ["version", "plan", "round", "name", "summary", "questions", "tasks"];
const TASK_KEYS = ["title", "name", "outcome"];
const QUESTION_KEYS = ["index", "ask", "choices", "compare"];
const CHOICE_KEYS = ["letter", "label", "consequence", "sketch"];
const COMPARE_KEYS = ["aspect", "cells"];
const RANKED_ENTRY_KEYS = ["label", "note"];
/** The fixed vocabulary of a sketch, each kind with the keys it takes. */
const ROW_KEYS = {
  title: ["kind", "label"],
  text: ["kind", "lines"],
  list: ["kind", "lines"],
  folded: ["kind", "label"],
  open: ["kind", "label", "lines"],
  tabs: ["kind", "labels", "active"],
  buttons: ["kind", "labels"],
  divider: ["kind"],
  ranked: ["kind", "rows"],
  flow: ["kind", "steps"],
};

/** Every row kind a sketch may hold, in the order the contract lists them. */
export const SKETCH_ROW_KINDS = Object.keys(ROW_KEYS);

// Step strips did not help the owner decide (2026-12-18), so the page no longer draws them. A file saved with one is
// still taken whole, and the presentation tool no longer offers the kind.
const UNDRAWN_ROW_KINDS = ["flow"];

/** The row kinds the page draws, which the presentation tool offers. */
export const DRAWN_ROW_KINDS = SKETCH_ROW_KINDS.filter((kind) => !UNDRAWN_ROW_KINDS.includes(kind));

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** The first problem a list of checks finds, each check run only when the ones before it passed. */
const firstProblem = (checks) => checks.reduce((found, check) => found || check(), "");

function keysProblem(value, allowed, where) {
  if (!isPlainObject(value)) return `${where} is not an object`;
  const unknown = Object.keys(value).find((key) => !allowed.includes(key));
  return unknown === undefined ? "" : `${where} has an unknown key "${unknown}"`;
}

function textProblem(value, limit, where) {
  if (typeof value !== "string" || value.trim() === "") return `${where} is missing or not text`;
  return value.length > limit ? `${where} is over ${limit} characters` : "";
}

const optionalTextProblem = (value, limit, where) => (value === undefined ? "" : textProblem(value, limit, where));

function countProblem(value, least, most, where) {
  const isCount = Number.isInteger(value) && value >= least && value <= most;
  return isCount ? "" : `${where} is not a whole number from ${least} to ${most}`;
}

function listProblem(value, least, most, where) {
  if (!Array.isArray(value)) return `${where} is not a list`;
  return value.length >= least && value.length <= most ? "" : `${where} holds ${value.length}, not ${least} to ${most}`;
}

const labelsProblem = (labels, where, least = 1) =>
  firstProblem([() => listProblem(labels, least, MOST_LABELS, where), () => labels.map((label, at) => textProblem(label, LIMITS.sketchLabel, `${where} ${at + 1}`)).find(Boolean) ?? ""]);

const rankedEntryProblem = (entry, where) =>
  firstProblem([
    () => keysProblem(entry, RANKED_ENTRY_KEYS, where),
    () => textProblem(entry.label, LIMITS.rankedLabel, `${where} label`),
    () => optionalTextProblem(entry.note, LIMITS.rankedNote, `${where} note`),
  ]);

const rankedProblem = (rows, where) =>
  firstProblem([
    () => listProblem(rows, RANKED_ROWS.least, RANKED_ROWS.most, `${where} rows`),
    () => rows.map((entry, at) => rankedEntryProblem(entry, `${where} row ${at + 1}`)).find(Boolean) ?? "",
  ]);

/** What each row kind needs besides its kind. */
const ROW_CHECKS = {
  title: (row, where) => textProblem(row.label, LIMITS.sketchLabel, `${where} label`),
  text: (row, where) => countProblem(row.lines, 1, MOST_LINES, `${where} lines`),
  list: (row, where) => countProblem(row.lines, 1, MOST_LINES, `${where} lines`),
  folded: (row, where) => textProblem(row.label, LIMITS.sketchLabel, `${where} label`),
  open: (row, where) => textProblem(row.label, LIMITS.sketchLabel, `${where} label`) || countProblem(row.lines, 1, MOST_LINES, `${where} lines`),
  tabs: (row, where) => labelsProblem(row.labels, `${where} tab`) || countProblem(row.active, 0, row.labels.length - 1, `${where} active tab`),
  buttons: (row, where) => labelsProblem(row.labels, `${where} button`),
  divider: () => "",
  ranked: (row, where) => rankedProblem(row.rows, where),
  flow: (row, where) => labelsProblem(row.steps, `${where} step`, LEAST_FLOW_STEPS),
};

function rowProblem(row, where) {
  const kind = isPlainObject(row) ? row.kind : undefined;
  if (!Object.hasOwn(ROW_KEYS, kind)) return `${where} is not one of the sketch row kinds`;
  return keysProblem(row, ROW_KEYS[kind], where) || ROW_CHECKS[kind](row, `${where} (${kind})`);
}

function sketchProblem(sketch, where) {
  if (sketch === undefined) return "";
  return listProblem(sketch, 1, MOST_ROWS, `${where} sketch`) || (sketch.map((row, at) => rowProblem(row, `${where} sketch row ${at + 1}`)).find(Boolean) ?? "");
}

function choiceProblem(choice, letters, where) {
  return firstProblem([
    () => keysProblem(choice, CHOICE_KEYS, where),
    () => (letters.includes(choice.letter) ? "" : `${where} names letter "${choice.letter}", which the plan's question does not have`),
    () => textProblem(choice.label, LIMITS.label, `${where} label`),
    () => textProblem(choice.consequence, LIMITS.consequence, `${where} consequence`),
    () => sketchProblem(choice.sketch, where),
  ]);
}

/** The letters a question's answers carry, as the page letters them: A the recommended answer, B and on the others. */
export const lettersOf = (question) => [
  ...(question.recommended.length > 0 ? ["A"] : []),
  ...question.options.map((_, position) => String.fromCharCode(66 + position)),
];

function coverageProblem(choices, letters, where) {
  const given = choices.map((choice) => choice.letter);
  const missing = letters.find((letter) => !given.includes(letter));
  if (missing !== undefined) return `${where} leaves out choice ${missing}`;
  return new Set(given).size === given.length ? "" : `${where} names a choice twice`;
}

function compareRowProblem(row, letters, where) {
  return firstProblem([
    () => keysProblem(row, COMPARE_KEYS, where),
    () => textProblem(row.aspect, LIMITS.aspect, `${where} aspect`),
    () => keysProblem(row.cells, letters, `${where} cells`),
    () => letters.map((letter) => textProblem(row.cells[letter], LIMITS.cell, `${where} cell ${letter}`)).find(Boolean) ?? "",
  ]);
}

function compareProblem(compare, letters, where) {
  if (compare === undefined) return "";
  const rows = listProblem(compare, COMPARE_ROWS.least, COMPARE_ROWS.most, `${where} compare`);
  return rows || (compare.map((row, at) => compareRowProblem(row, letters, `${where} compare row ${at + 1}`)).find(Boolean) ?? "");
}

// A sketch is for a choice about layout or a ranking and a table for a tradeoff, so a question carries one kind or
// neither, and a sketch for every choice or for none.
function pictureProblem(question, where) {
  const sketched = question.choices.filter((choice) => choice.sketch !== undefined).length;
  if (sketched > 0 && question.compare !== undefined) return `${where} has both sketches and a compare`;
  return sketched === 0 || sketched === question.choices.length ? "" : `${where} sketches some choices and not others`;
}

function choicesProblem(question, letters, where) {
  return firstProblem([
    () => listProblem(question.choices, 1, letters.length, `${where} choices`),
    () => question.choices.map((choice, at) => choiceProblem(choice, letters, `${where} choice ${at + 1}`)).find(Boolean) ?? "",
    () => coverageProblem(question.choices, letters, where),
  ]);
}

function questionProblem(presented, planQuestions) {
  const where = `question ${isPlainObject(presented) ? presented.index : "?"}`;
  const asked = planQuestions.find((question) => isPlainObject(presented) && question.index === presented.index);
  return firstProblem([
    () => keysProblem(presented, QUESTION_KEYS, where),
    () => (asked === undefined ? `${where} is not a question the plan asks` : ""),
    () => textProblem(presented.ask, LIMITS.ask, `${where} ask`),
    () => choicesProblem(presented, lettersOf(asked), where),
    () => compareProblem(presented.compare, lettersOf(asked), where),
    () => pictureProblem(presented, where),
  ]);
}

function repeatProblem(questions) {
  const indexes = questions.map((question) => (isPlainObject(question) ? question.index : undefined));
  return new Set(indexes).size === indexes.length ? "" : "a question is given twice";
}

function questionsProblem(questions, planQuestions) {
  if (questions === undefined) return "";
  return firstProblem([
    () => listProblem(questions, 0, planQuestions.length, "questions"),
    () => repeatProblem(questions),
    () => questions.map((question) => questionProblem(question, planQuestions)).find(Boolean) ?? "",
  ]);
}

function taskProblem(entry, where) {
  return firstProblem([
    () => keysProblem(entry, TASK_KEYS, where),
    () => textProblem(entry.title, LIMITS.taskTitle, `${where} title`),
    () => textProblem(entry.name, LIMITS.taskName, `${where} name`),
    () => textProblem(entry.outcome, LIMITS.outcome, `${where} outcome`),
  ]);
}

function tasksProblem(tasks) {
  if (tasks === undefined) return "";
  if (!isPlainObject(tasks)) return "tasks is not an object";
  return Object.entries(tasks).map(([id, entry]) => taskProblem(entry, `task ${id}`)).find(Boolean) ?? "";
}

function fileProblem(value, plan) {
  return firstProblem([
    () => keysProblem(value, TOP_KEYS, "the file"),
    () => (value.version === VERSION ? "" : `the file is not version ${VERSION}`),
    () => (value.plan === plan.id ? "" : `the file names plan "${value.plan}", not ${plan.id}`),
    () => (value.round === plan.round ? "" : "the file has no round of the plan's questions"),
    () => optionalTextProblem(value.name, LIMITS.name, "name"),
    () => optionalTextProblem(value.summary, LIMITS.summary, "summary"),
    () => questionsProblem(value.questions, plan.questions),
    () => tasksProblem(value.tasks),
  ]);
}

const onlyPresent = (record, keys) => Object.fromEntries(keys.filter((key) => record[key] !== undefined).map((key) => [key, record[key]]));

/**
 * The task entries written for a task of this plan under the title it has now. One written for a title since changed,
 * or for a task the plan no longer has, is left out, and that task shows its own title.
 */
function tasksFrom(tasks, planTickets) {
  const current = new Map(planTickets.map((ticket) => [ticket.id, ticket.title]));
  const kept = Object.entries(tasks ?? {}).filter(([id, entry]) => current.has(id) && current.get(id) === entry.title);
  return Object.fromEntries(kept.map(([id, entry]) => [id, { name: entry.name, outcome: entry.outcome }]));
}

/** The checked file as the view model carries it, the questions in the plan's order. @returns {Presentation} */
function presentationFrom(value, planTickets) {
  const questions = (value.questions ?? []).map((question) => ({
    ...onlyPresent(question, ["index", "ask", "compare"]),
    choices: [...question.choices].sort((left, right) => left.letter.localeCompare(right.letter)).map((choice) => onlyPresent(choice, CHOICE_KEYS)),
  }));
  return { ...onlyPresent(value, ["name", "summary"]), questions: questions.sort((left, right) => left.index - right.index), tasks: tasksFrom(value.tasks, planTickets) };
}

/**
 * The presentation a plan shows, or why it shows its own wording. The round binds it to the open questions as they are:
 * once they change, the file is out of date and ignored whatever else it holds.
 * @param {{ value?: unknown, unreadable?: string } | undefined} read
 * @param {{ id: string, round: string, questions: import("./story-parts.mjs").Question[], tickets: { id: string, title: string }[] }} plan
 * @returns {{ presentation?: Presentation, presentationNote?: PresentationNote }}
 */
export function presentationOf(read, plan) {
  if (read === undefined) return {};
  if (read.unreadable !== undefined) return refused(read.unreadable);
  if (isStale(read.value, plan)) return { presentationNote: { kind: "stale", reason: "the plan's questions changed since it was written" } };
  return checkedPresentationOf(read.value, plan);
}

// A mangled or hostile file must never take the board's view down with it: whatever the check trips over is a refusal.
function checkedPresentationOf(value, plan) {
  try {
    const problem = fileProblem(value, plan);
    return problem ? refused(problem) : { presentation: presentationFrom(value, plan.tickets) };
  } catch {
    return refused("the file could not be checked");
  }
}

const refused = (reason) => ({ presentationNote: { kind: "refused", reason } });

/** Written for another round of the plan's questions: a file with a round that is not the plan's own now. */
const isStale = (value, plan) => isPlainObject(value) && typeof value.round === "string" && value.round !== plan.round;
