// The parts of a plan's file a person answers or reads: the open questions, what was already decided, the path through
// the code and the excerpts. Read by the format the board writes them in, never changed.

/** @typedef {{ label: string, gets?: string, costs?: string }} QuestionOption */
/** @typedef {{ index: number, topic?: string, question: string, recommended: string[], options: QuestionOption[] }} Question */
/** @typedef {{ question: string, answer: string, decidedBy: string }} Decided */
/** @typedef {{ file: string, firstLine: number, lines: string }} Excerpt */

const RECOMMENDED = "Recommended:";
const OTHER_COSTS = "The other answer costs:";
const OPTION_LINE = /^Option [A-Z]:\s*(.*)$/;
const GETS = "Gets:";
const COSTS = "Costs:";
const LIST_ITEM = "- ";
const QUESTION_OPENS = /^\d+\.\s+(.*)$/;
const LETTER_AS_LABEL = /^(?:option\s+)?[A-Z][.):]?$/i;
const LETTER_BEFORE_THE_RECOMMENDED = /^(?:option\s+)?A\s*(?:\(recommended\))?\s*[:.)]\s+/i;
const TOPIC_BEFORE_THE_QUESTION = /^([^:?]{1,40}):\s+(\S[\s\S]*)$/;

const afterLabel = (line, label) => (line.startsWith(label) ? line.slice(label.length).trim() : undefined);

const withPart = (recommended, part) => (recommended === "" ? part : `${recommended}\n${part}`);

function fillInLastOption(options, line) {
  const last = options.at(-1);
  if (last === undefined) return;
  last.gets = afterLabel(line, GETS) ?? last.gets;
  last.costs = afterLabel(line, COSTS) ?? last.costs;
}

function fillInOption(question, line) {
  const label = OPTION_LINE.exec(line)?.[1];
  if (label === undefined) fillInLastOption(question.options, line);
  else question.options.push({ label: label.trim(), gets: "", costs: "" });
}

function fillIn(question, line) {
  if (line.startsWith(LIST_ITEM)) question.recommended = withPart(question.recommended, line.slice(LIST_ITEM.length).trim());
  question.recommended = afterLabel(line, RECOMMENDED) ?? question.recommended;
  question.otherCosts = afterLabel(line, OTHER_COSTS) ?? question.otherCosts;
  fillInOption(question, line);
}

function readQuestionLine(questions, line) {
  const opened = QUESTION_OPENS.exec(line)?.[1];
  const current = questions.at(-1);
  if (opened !== undefined) questions.push({ question: opened.trim(), recommended: "", otherCosts: "", options: [] });
  else if (current !== undefined) fillIn(current, line);
}

function recommendedParts(recommended) {
  const parts = recommended.split("\n").map((part) => part.trim()).filter((part) => part !== "");
  return parts.length === 1 ? parts.map((part) => part.replace(LETTER_BEFORE_THE_RECOMMENDED, "")) : parts;
}

// The board letters the answers itself, so a label that is only its letter takes what it gets as its label.
function withoutLetterAsLabel(option) {
  const isOnlyALetter = LETTER_AS_LABEL.test(option.label.trim()) && option.gets.trim() !== "";
  return isOnlyALetter ? { label: option.gets, gets: "", costs: option.costs } : option;
}

const withoutEmptyParts = (option) => ({
  label: option.label,
  ...(option.gets === "" ? {} : { gets: option.gets }),
  ...(option.costs === "" ? {} : { costs: option.costs }),
});

function optionsOf(question) {
  if (question.options.length > 0) return question.options.map(withoutLetterAsLabel).map(withoutEmptyParts);
  return question.otherCosts === "" ? [] : [{ label: question.otherCosts }];
}

function topicAndQuestion(text) {
  const match = TOPIC_BEFORE_THE_QUESTION.exec(text);
  return match === null ? { question: text } : { topic: match[1].trim(), question: match[2].trim() };
}

/** @param {string} sectionText @returns {Question[]} */
export function openQuestionsFrom(sectionText) {
  const questions = [];
  for (const line of sectionText.split("\n")) readQuestionLine(questions, line.trim());
  return questions.map((question, index) => ({
    index: index + 1,
    ...topicAndQuestion(question.question),
    recommended: recommendedParts(question.recommended),
    options: optionsOf(question),
  }));
}

const DECISION_LINE_START = /^- D-\d+: /;
// The first status that runs to the end of the line, so a person's words that quote one stay words.
const DECISION_STATUS = / Decided by: (human|default)(?: on (\d{4}-\d{2}-\d{2}))?(?:\. Their words: "([\s\S]*)")?$/;
const ANSWER_MARK = " Answer: ";

function questionAndAnswer(text) {
  const markAt = text.indexOf(ANSWER_MARK);
  return markAt < 0 ? { question: text, answer: "" } : { question: text.slice(0, markAt), answer: text.slice(markAt + ANSWER_MARK.length) };
}

function decisionRead(line) {
  const text = line.trim();
  const start = DECISION_LINE_START.exec(text);
  const status = DECISION_STATUS.exec(text);
  if (start === null || status === null) return [];
  return [{ ...questionAndAnswer(text.slice(start[0].length, status.index)), decidedBy: status[1] }];
}

/** @param {string} sectionText @returns {Decided[]} */
export const decisionsRead = (sectionText) => sectionText.split("\n").flatMap(decisionRead);

const PATH_STEP = /^\d+\.\s+(.*\S)\s*$/;

/** One line per stop on the path, as written after its number. @param {string} sectionText @returns {string[]} */
export const pathStepsFrom = (sectionText) => sectionText.split("\n").flatMap((line) => PATH_STEP.exec(line)?.[1] ?? []);

const FENCE = "```";
const PLACE_LINE = /^(.+):(\d+)$/;

function closeFence(reading) {
  if (reading.place !== undefined) reading.excerpts.push({ ...reading.place, lines: reading.lines.join("\n") });
  reading.lines = undefined;
  reading.place = undefined;
}

function readOutsideFence(reading, line) {
  const place = PLACE_LINE.exec(line.trim());
  if (line.trim().startsWith(FENCE)) reading.lines = [];
  else if (place !== null) reading.place = { file: place[1], firstLine: Number(place[2]) };
}

function readExcerptLine(reading, line) {
  if (reading.lines === undefined) readOutsideFence(reading, line);
  else if (line.trim() === FENCE) closeFence(reading);
  else reading.lines.push(line);
}

/** @param {string} sectionText @returns {Excerpt[]} */
export function excerptsFrom(sectionText) {
  const reading = { excerpts: [], place: undefined, lines: undefined };
  for (const line of sectionText.split("\n")) readExcerptLine(reading, line);
  return reading.excerpts;
}
