import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "skills", "plan");
const SKILL = readFileSync(path.join(SKILL_FOLDER, "SKILL.md"), "utf8");
const reference = (name) => readFileSync(path.join(SKILL_FOLDER, "references", name), "utf8");
const sectionOf = (heading) => SKILL.split(/^## /m).find((section) => section.startsWith(heading)) ?? "";
const headingAt = (heading) => SKILL.indexOf(`## ${heading}`);

test("after reading, the plan says what it found and asks its questions in the chat before any design exists", () => {
  const found = sectionOf("4. What you found, in the chat");

  assert.match(found, /in the chat, in a few lines: what is asked, how it works today, what surprised you/);
  assert.match(found, /each with your recommended answer, plus anything you cannot go on without knowing/);
  assert.match(found, /Nothing is designed and nothing is filed before it/);
  assert.match(found, /every other choice is taken and said in one line/);
});

test("the approaches come side by side, recommended first, after the questions and before the board is written", () => {
  const approaches = sectionOf("5. The approaches, side by side");
  const order = ["4. What you found, in the chat", "5. The approaches, side by side", "6. Write the plan on the board", "10. Play back, then publish"].map(headingAt);

  assert.equal(order.includes(-1), false);
  assert.deepEqual([...order].sort((first, second) => first - second), order);
  assert.match(approaches, /what the person gets, what it costs and where it lands, the one you recommend first and why, then the question which they want/);
  assert.match(sectionOf("2. Work out the approaches"), /never dress one up as three/);
  assert.match(sectionOf("6. Write the plan on the board"), /the chosen approach as a decision with `words` in their words/);
});

test("the conversation is in the chat, the result is written once on the board, never a second copy", () => {
  assert.match(SKILL, /The conversation happens in the chat\. The result is written once, on the board, and the board is never a second copy of a question still being talked through\./);
  assert.doesNotMatch(SKILL, /Never write the analysis, the options or the decisions into the chat yourself/);
});

test("the skill never tells the session to publish a page, and an artifact only on the person's own pick", () => {
  const places = reference("where-plans-show.md");

  assert.doesNotMatch(SKILL, /\bpublish (it|the page)\b/i);
  assert.match(places, /`page`: write it with `node "\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/plan-page\.mjs" <story id> <project folder>`/);
  assert.match(places, /Never publish it or upload it anywhere\./);
  assert.match(places, /`artifact`: the same page, kept by Claude's service outside this machine, so it opens anywhere\. Only on their pick\./);
  assert.match(places, /The plugin and the script never publish anything\./);
  assert.match(places, /With no such tool in this session, give them the file's path instead and say in one line that it stays a page on this machine\./);
});

test("the place is asked once and changed by the person's words, with each showing saying where it is", () => {
  const places = reference("where-plans-show.md");

  assert.match(sectionOf("0. Read first"), /`showPlansIn` line/);
  assert.match(places, /Ask it once, last in your first message/);
  assert.match(places, /page, html, web page, artifact, sidebar, side pane, pane, board, chat, text/);
  assert.match(places, /only when they are talking about where things are shown, never because the word page or chat appears in a request about their own code/);
  assert.match(places, /confirm in one line/);
  assert.match(places, /Every showing carries one quiet line saying where it is shown and what to type to change that/);
});

test("a reported problem is still made to fail first, asking only for the go-ahead", () => {
  const truth = sectionOf("1. Find out what is true");

  assert.ok(headingAt("1. Find out what is true") < headingAt("4. What you found, in the chat"));
  assert.match(truth, /ask only that, first, in the chat, before any story: the steps alone, not a grilling question, no cause, findings, options or decisions/);
  assert.match(truth, /Never ship a guessed fix/);
});

test("the playback keeps its one yes and stays the last stop before anything is built", () => {
  const playback = sectionOf("10. Play back, then publish");

  assert.match(playback, /Never skip it\. The playback carries no open question/);
  assert.match(playback, /That yes is the only one, and no ticket of the plan starts before it\./);
  assert.match(playback, /`awaitsYes: true`/);
  assert.match(playback, /a go-ahead given earlier in an answer to the questions/);
});

test("the place question rides with the first questions and never stops a plan on its own", () => {
  const places = reference("where-plans-show.md");

  assert.match(sectionOf("4. What you found, in the chat"), /in the same message: it is never a stop of its own, and a plan with no other question takes the default the view names/);
  assert.match(places, /the question is never a stop of its own/);
  assert.match(places, /the side pane where one can be drawn, else the chat/);
});

test("a followed place is never written down as the person's answer, and an artifact is only ever their own", () => {
  const places = reference("where-plans-show.md");

  assert.match(places, /followed, not stored: do not ask, and never write it into `board.json` as their answer/);
  assert.match(places, /An artifact they chose for rounds is followed as a page, never as an artifact/);
  assert.match(places, /An artifact leaves the machine, so it is only ever what they answered to this question or asked for in words\./);
});

test("the read-back takes only a line with no prefix for a pick, so a remark that says yes is never the yes", () => {
  const places = reference("where-plans-show.md");

  assert.match(places, /On decision 2: words` or `On ticket 3: words` for an item, and `Also: words` for the rest/);
  assert.match(places, /Only a line with no prefix is a pick or a yes; a `yes`, `1A` or `drop 2` after `Also:` or `On ticket 3:` is a remark, never an answer/);
});
