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

test("after reading, what was found and the person's questions are written as a story before any design exists", () => {
  const found = sectionOf("4. What you found, on the board");

  assert.match(found, /create the story \(`mcp__sidequest__ticket`, `story`\): `inShort`, the `analysis` so far \(what is asked, how it works today, what surprised you\)/);
  assert.match(found, /as `questions` the ones that are theirs/);
  assert.match(found, /each with your recommended answer, plus anything you cannot go on without knowing/);
  assert.match(found, /Nothing is designed and nothing else is filed before it/);
  assert.match(found, /every other choice is taken and said in one line/);
  assert.match(found, /record each as a decision on the story/);
});

test("the approaches patch the same story, recommended first, after the questions and before the playback", () => {
  const approaches = sectionOf("5. The approaches, side by side");
  const order = ["4. What you found, on the board", "5. The approaches, side by side", "6. Write the plan on the board", "10. Play back, then publish"].map(headingAt);

  assert.equal(order.includes(-1), false);
  assert.deepEqual([...order].sort((first, second) => first - second), order);
  assert.match(approaches, /patch the story with the approaches from section 2 side by side under `Options`/);
  assert.match(approaches, /Which one is its one open question, A the recommended/);
  assert.match(sectionOf("2. Work out the approaches"), /never dress one up as three/);
  assert.match(sectionOf("6. Write the plan on the board"), /the chosen approach as a decision with `words` in their words/);
});

test("the path is written the way the code branches, and a change that does not branch gets a short chain and no diagram", () => {
  const plan = sectionOf("6. Write the plan on the board");

  assert.match(plan, /Write the path the way the code branches: where it refuses, where it asks, where two callers meet, each with `from` and the outcome words in `when`\./);
  assert.match(plan, /A change with none of that gets a short chain, and no diagram\./);
});

test("the board holds the conversation from its first stop, and the chat only says what the reply hands over", () => {
  assert.match(SKILL, /The board holds the conversation: from its first stop the plan is one story, and each stop is written there\./);
  assert.match(SKILL, /only where that is the chat is the whole text typed there\. A question lives in one place\./);
  assert.doesNotMatch(SKILL, /The conversation happens in the chat/);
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
  assert.match(places, /Where a pane draws, nothing is asked: plans show there, the first message of a plan says the one quiet line, and nothing is written until they name a place\. Where none draws, ask it once, last in your first message with the plan's first questions \(section 4\), never on the story\./);
  assert.match(places, /page, html, web page, artifact, sidebar, side pane, pane, board, chat, text/);
  assert.match(places, /only when they are talking about where things are shown, never because the word page or chat appears in a request about their own code/);
  assert.match(places, /confirm in one line/);
  assert.match(places, /Every showing carries one quiet line saying where it is shown and what to type to change that/);
});

test("a reported problem is still made to fail first, asking only for the go-ahead", () => {
  const truth = sectionOf("1. Find out what is true");

  assert.ok(headingAt("1. Find out what is true") < headingAt("4. What you found, on the board"));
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

  assert.match(sectionOf("4. What you found, on the board"), /do what the view's line says: with a pane, no place question; without, it rides last with these, never a stop of its own/);
  assert.match(places, /The question is never a stop of its own/);
  assert.match(places, /A question lives in one place: the chat points at it, and only where plans show in the chat is it typed there\./);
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

test("work of more than one part with a choice left, or asked for loosely, reaches the plan; one place with one choice stays inline", () => {
  const frontDoor = readFileSync(path.join(SKILL_FOLDER, "..", "sidequest", "SKILL.md"), "utf8");
  const choiceAt = frontDoor.indexOf("**More than one part with a choice left, or a loose request.**");

  assert.ok(choiceAt > 0 && choiceAt < frontDoor.indexOf("**Small and exact.**") && choiceAt < frontDoor.indexOf("**More than one part, spelled out whole**"));
  assert.match(frontDoor, /In work with more than one part, count the choices a reviewer would argue about and the behaviours that change for other people/);
  assert.match(frontDoor, /One is enough, also when the direction is set; so is a loose ask \("whatever is missing", "anything else"\)\. Load `sidequest:plan`/);
  assert.match(frontDoor, /\*\*Small and exact\.\*\* One place and a clear outcome\. Ask first, in one message, only the choices that are theirs/);
  assert.match(frontDoor, /A go-ahead settles the question it answered; words that add scope are new scope, never a yes to build\./);
  assert.match(frontDoor, /^Unsure between two paths: take the lighter, say why\.$/m);
});
