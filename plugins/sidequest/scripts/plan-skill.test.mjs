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

test("work larger than one ticket may be read from several sides, offered with when it pays off, and the session reads the files itself", () => {
  const reading = reference("reading.md");

  assert.match(SKILL, /`references\/reading\.md`, before the first read/);
  assert.match(reading, /Larger than one ticket is work that clearly takes more than one: more than one behaviour, or more than one area of code\./);
  assert.match(reading, /two or three `\[route:explore\]` scouts are on offer for the second wave, and you decide whether to start them/);
  assert.match(reading, /They pay off when the area is large or you do not know it/);
  assert.match(reading, /They do not pay off when you can read the whole area in a call or two/);
  assert.match(reading, /what already does something like this; the structure and the flow around it; the tests and the places meant to be extended/);
  assert.match(reading, /the five to ten files that matter most, a line each on why\. Read those files yourself, in one wave, before you say anything\./);
  assert.match(reading, /A mid-tier or smaller main session keeps using them for any work larger than one ticket: nothing has shown/);
  assert.match(SKILL, /a mid-tier or smaller main session keeps using them for work larger than one ticket/);
  assert.doesNotMatch(reading, /even where you could read it all yourself/);
  assert.match(reading, /the layout \(the file list and the readme, no code yet\)/);
  assert.match(reading, /One ticket: read a small area yourself; give a scout only an area too large to read in a call or two\./);
  assert.match(reading, /Never read in the background, since each return wakes you again/);
  assert.match(SKILL, /How you work stays out of what you say: no scout, no pass, no check of your own draft, no model name\./);
  assert.match(SKILL, /With no Agent tool, or a scout that fails or returns nothing, do its part yourself\./);
});

test("after reading, what was found and the first round of questions are written as a story before any design exists", () => {
  const found = sectionOf("2. What you found, on the board");

  assert.match(found, /create the story \(`mcp__sidequest__ticket`, `story`\): `inShort`, the `analysis` so far \(what is asked, how it works today, what surprised you\)/);
  assert.match(found, /the first round as `questions` \(section 3\)/);
  assert.doesNotMatch(SKILL, /At most a few questions/);
  assert.doesNotMatch(SKILL, /Grill what is left/);
});

test("every open point is asked in rounds on the board, the seven kinds as the checklist, each with a recommended answer", () => {
  const rounds = reference("rounds.md");

  assert.match(rounds, /in a plan every point the request leaves open is asked, not only what is theirs by its rule/);
  for (const kind of [/edge cases/, /fails or gets bad input/, /touches or plugs into/, /what is in and what is left out/, /looks and reads to whoever uses it/, /already exists that must keep working/, /how much or how fast/]) {
    assert.match(rounds, kind);
  }
  assert.match(rounds, /What the request already says is never asked again, and what the code, the docs or a probe can answer is read, never asked/);
  assert.match(rounds, /A round is the whole frontier, every question whose prerequisites are answered, written to the story as `questions` before it is shown/);
  assert.match(rounds, /or yes for every recommended answer of the round/);
  assert.match(rounds, /in the same call write the next round: what the answers opened/);
  assert.match(rounds, /"You decide" ends it at once: the rest is taken at its recommended answer, decided by `default`/);
  assert.match(rounds, /an open point found later goes in the next round\. What has one answer \(the code or the request leaves no other, or a blind pass struck it\) is taken and said in a line, decided by `default`; what is theirs is asked, and only their "you decide" makes it a default\./);
  assert.match(rounds, /It ends when no branch is assumed: .*\. A plan with nothing unclear asks nothing: say so in one line/);
});

test("the design questions on code changes are part of the same rounds, after the pick where they depend on it", () => {
  const rounds = reference("rounds.md");

  assert.match(rounds, /\*\*With a person here on work that changes code, the design is in the same rounds\*\*/);
  assert.match(rounds, /every new name, type and shape other code or a client will see; what is left out on purpose; the seam it is tested at/);
  assert.match(rounds, /Where the behaviour lives, when more than one place is defensible, and any other that depends on the approach, comes in the round after the pick\./);
  assert.equal((SKILL.match(/^## .*(Grill|rounds)/gm) ?? []).length, 1);
  assert.match(sectionOf("3. Clarify every open point, in rounds"), /`references\/rounds\.md`/);
});

test("the approaches come after the rounds, patch the same story, recommended first, before the playback", () => {
  const approaches = reference("approaches.md");
  const order = ["2. What you found, on the board", "3. Clarify every open point, in rounds", "4. The approaches, side by side", "5. Write the plan on the board", "8. Play back, then publish"].map(headingAt);

  assert.equal(order.includes(-1), false);
  assert.deepEqual([...order].sort((first, second) => first - second), order);
  assert.match(approaches, /Once the rounds settle what they rest on, work out the approaches/);
  assert.match(approaches, /Patch the story with them under `Options` in its analysis, the one you recommend for this piece of work first and why/);
  assert.match(approaches, /Which one is the question of this stop, A the recommended/);
  assert.match(approaches, /never dress one up as three/);
  assert.match(sectionOf("5. Write the plan on the board"), /the chosen approach as a decision with `words` in their words/);
});

test("for work larger than one ticket the approaches come from separate designers with different aims, compared by the session", () => {
  const approaches = reference("approaches.md");

  assert.match(approaches, /For work larger than one ticket, designers are on offer: two or three scouts started in one foreground message, each prompt starting `\[route:build\]`/);
  assert.match(approaches, /They pay off when the approaches really differ/);
  assert.match(approaches, /A mid-tier or smaller main session keeps using them for any work larger than one ticket/);
  assert.doesNotMatch(approaches, /however clear the approach already looks/);
  assert.match(approaches, /each handed what was found, the answers so far and one aim: the smallest change that reuses the most; the cleanest structure; the pragmatic middle\./);
  assert.match(approaches, /where it lands \(`file:line`\), what changes there, what the person gets, what it costs, what it makes harder later/);
  assert.match(approaches, /Each returns one approach in the shape above and writes nothing\./);
  assert.match(approaches, /Compare what comes back side by side yourself; two that came out the same are merged, and then there are two\. One ticket: work them out yourself\./);
  assert.match(approaches, /A point that turns up here joins this stop's round, never a default\./);
  assert.match(reference("playback.md"), /add only what it changes; a gap only they can settle is never filled in: one more round, then the playback again\./);
});

test("the path is written the way the code branches, and a change that does not branch gets a short chain and no diagram", () => {
  const plan = reference("approaches.md");

  assert.match(plan, /Write the path the way the code branches: where it refuses, where it asks, where two callers meet, each with `from` and the outcome words in `when`\./);
  assert.match(plan, /A change with none of that gets a short chain, and no diagram\./);
});

test("the board holds the conversation from its first stop, and the chat only says what the reply hands over", () => {
  assert.match(SKILL, /The board holds the conversation: from its first stop the plan is one story, and each stop is written there\./);
  assert.match(SKILL, /which follows where the person reads plans.*A question lives in one place\./);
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
  assert.match(places, /Where a pane draws, nothing is asked: plans show there, the first message of a plan says the one quiet line, and nothing is written until they name a place\. Where none draws, ask it once, last in your first message with the plan's first questions \(section 2\), never on the story\./);
  assert.match(places, /page, html, web page, artifact, sidebar, side pane, pane, board, chat, text/);
  assert.match(places, /only when they are talking about where things are shown, never because the word page or chat appears in a request about their own code/);
  assert.match(places, /confirm in one line/);
  assert.match(places, /Every showing carries one quiet line saying where it is shown and what to type to change that/);
});

test("a reported problem is still made to fail first, asking only for the go-ahead", () => {
  const truth = sectionOf("1. Find out what is true");

  assert.ok(headingAt("1. Find out what is true") < headingAt("2. What you found, on the board"));
  assert.match(truth, /ask only that, first, in the chat, before any story: the steps alone, not a grilling question, no cause, findings, options or decisions/);
  assert.match(truth, /Never ship a guessed fix/);
});

test("the playback keeps its one yes and stays the last stop before anything is built", () => {
  const playback = reference("playback.md");

  assert.match(playback, /Never skip it\. The playback carries no open question: one found while writing the tickets is one more round first \(`references\/rounds\.md`\)\./);
  assert.match(playback, /That yes is the only one, and no ticket of the plan starts before it\./);
  assert.match(playback, /`awaitsYes: true`/);
  assert.match(playback, /These are not it: a yes that took a round's recommended answers, and a reply that corrects the plan/);
  assert.match(reference("rounds.md"), /An answer settles the questions and nothing else, however eager it reads \("ok go on"\): nothing is filed or started on it/);
});

test("the place question rides with the first questions and never stops a plan on its own", () => {
  const places = reference("where-plans-show.md");

  assert.match(sectionOf("2. What you found, on the board"), /When `showPlansIn` is not asked yet, do what the view's line says/);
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

test("asked to plan it, talk it through or be asked first, the front door loads the plan whatever the size", () => {
  const frontDoor = readFileSync(path.join(SKILL_FOLDER, "..", "sidequest", "SKILL.md"), "utf8");

  assert.match(frontDoor, /^- \*\*They ask to plan it, talk it through or be asked first\*\*, whatever the size: load `sidequest:plan`\.$/m);
});
