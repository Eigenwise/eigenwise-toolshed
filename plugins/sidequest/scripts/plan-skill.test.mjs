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
  assert.match(reading, /two or three `\[route:read-code\]` scouts are on offer for the second wave, and you decide whether to start them/);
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

test("the first stop opens with their goal, the actual problem and the weakest assumption, then the first round, before any design exists", () => {
  const found = sectionOf("2. What you found, on the board");
  const rounds = reference("rounds.md");

  assert.match(found, /create the story \(`mcp__sidequest__ticket`, `story`\): `inShort`, opening with their goal and one example of done they can check, then the actual problem and the weakest assumption/);
  assert.match(found, /the small choices you took as decisions decided by `default`; and the first round as `questions` \(section 3\)/);
  assert.match(found, /The story is written before a question is asked, however open the request: a question asked only in the chat is on no board/);
  assert.match(rounds, /\*\*Open with their goal, then challenge\.\*\*/);
  assert.match(rounds, /the weakest assumption in the request with the evidence: it contradicts the code, is larger than the problem needs, or has a cheaper route/);
  assert.match(rounds, /With nothing weak found, say so in a line; never invent one\./);
  assert.doesNotMatch(SKILL, /At most a few questions/);
  assert.doesNotMatch(SKILL, /Grill what is left/);
});

test("what is theirs is asked in rounds grouped by topic, each answer labelled, with room for their own words", () => {
  const rounds = reference("rounds.md");

  assert.match(rounds, /^Follow `references\/grilling\.md`\./m);
  assert.match(rounds, /It is your own checklist: what it turns up is sorted below, never read out as a questionnaire\./);
  for (const kind of [/edge cases/, /fails or gets bad input/, /touches or plugs into/, /what is in and what is left out/, /looks and reads to whoever uses it/, /already exists that must keep working/, /how much or how fast/]) {
    assert.match(rounds, kind);
  }
  assert.match(rounds, /What the request already says is never asked again, and what the code, the docs or a probe can answer is read, never asked/);
  assert.match(rounds, /taken at your recommended answer, decided by `default`, the answer ending with what it costs to change later\. The board lists these with the questions, and the person overrides one by saying so/);
  assert.match(rounds, /Never a choice a reviewer would argue about: unsure, ask it\./);
  assert.match(rounds, /\*\*What is theirs\.\*\* The aim is shared understanding, never fewer questions\. Theirs is wider than what cannot be undone: what changes what gets built, spends money, reaches outside the project or is taste/);
  assert.match(rounds, /Write the round to the story as `questions` before it is shown, each starting with its topic in a word or two \(`Scope: \.\.\.`, `When it fails: \.\.\.`\)\./);
  assert.match(rounds, /There is no fixed number of questions\./);
  assert.match(rounds, /Work of an hour never gets a meeting\./);
  assert.match(rounds, /every other real answer in `options`, each with a label of a few plain words, what it gets and what it costs/);
  assert.match(rounds, /gives every question a place for their own words/);
  assert.match(rounds, /A yes covers one question when exactly one is shown\./);
  assert.match(rounds, /It ends when you both can explain .*\. A plan with nothing unclear asks nothing: say so in one line/);
});

test("it is a discussion: an answer is followed up before the next round, and a question left unanswered is never filled in", () => {
  const rounds = reference("rounds.md");

  assert.match(rounds, /\*\*It is a discussion: wait, then work with what comes back\.\*\*/);
  assert.match(rounds, /After every full or partial reply: say back what you took from it, look into what it changes in the code, and say what that does to the plan/);
  assert.match(rounds, /Where an answer changes the design, the next round goes deeper there\./);
  assert.match(rounds, /A question they left unanswered stays open: never take its recommended answer for them, ask it again with the next round\./);
  assert.match(rounds, /"You decide" covers what is shown and named: this round's questions, taken at their recommended answers, decided by `default`/);
  assert.match(rounds, /"You decide" covers the design and nothing else: never a commit, a push, money or anything that leaves the project\./);
  assert.match(SKILL, /It is a discussion they steer, back and forth\./);
  assert.match(sectionOf("3. Clarify what is theirs, in grouped rounds"), /Then wait, say back what their answers changed, look into it, and go deeper where the design moved\. A question they left unanswered stays open\./);
});

test("the design on code changes is part of the same rounds, after the pick where it depends on it", () => {
  const rounds = reference("rounds.md");

  assert.match(rounds, /\*\*With a person here on work that changes code, the design is in the same rounds\*\*/);
  assert.match(rounds, /every new name, type and shape other code or a client will see; what is left out on purpose; the seam it is tested at/);
  assert.match(rounds, /Where the behaviour lives, when more than one place is defensible, and any other that depends on the approach, comes in the round after the pick\./);
  assert.equal((SKILL.match(/^## .*(Grill|rounds|question)/gim) ?? []).length, 1);
  assert.match(sectionOf("3. Clarify what is theirs, in grouped rounds"), /`references\/rounds\.md`/);
});

test("talking first comes before every step, writes and starts nothing, and going on is never the yes", () => {
  assert.match(SKILL, /\*\*Talk first\.\*\* When they say to talk it through first, to hold on, or to stop and discuss, that comes before every step here\./);
  assert.match(SKILL, /Write nothing to the board, draw nothing, file nothing and start nothing until they say to go on; agents already running may finish\./);
  assert.match(SKILL, /Going on is never the yes\./);
});

test("a picture is drawn only where relationships carry the decision, as those relationships around one real example, and their correction to it stands and is never a yes", () => {
  const picture = reference("picture.md");

  assert.match(sectionOf("3. Clarify what is theirs, in grouped rounds"), /The picture is redrawn as the discussion moves, and their corrections to it are kept: `references\/picture\.md`\./);
  const firstStop = sectionOf("2. What you found, on the board");
  assert.match(firstStop, /^2\. \*\*The picture, where relationships carry the decision\.\*\* Draw one only when the decision turns on how parts relate: who owns which data, what passes between which parts and when, where two changes can conflict, what happens when a step fails, a boundary that moves\. A choice of rule, wording or layout gets none: its choices are shown by their own previews\. A person who asks for a picture gets one; one who said text or code only gets none\./m);
  for (const line of [/^   ### Canvas$/m, /^   - Parts: /m, /^   - Relations: .*a -> b: what/m, /^   - Conflict: /m, /^   - Failure: /m, /^   - Example: /m, /^   - Evidence: /m, /^   - Unknown: /m, /^   - Rollback: /m]) {
    assert.match(firstStop, line);
  }
  for (const line of [/^   - Current: /m, /^   - Proposed: /m, /^   - Provisional: /m]) {
    assert.doesNotMatch(firstStop, line);
  }
  assert.doesNotMatch(SKILL, /today beside|provisional way forward|by default and unasked/);
  assert.match(firstStop, /on Claude's editable whiteboard where the session has the template tools and the board store's write tool and nobody kept pictures local, after one line the first time; otherwise write the page/);
  assert.match(firstStop, /It is there to be discussed and redrawn with them before any approach is chosen\./);
  assert.match(picture, /A picture is drawn where relationships carry the decision: who owns which data, what passes between which parts and when, where two changes can conflict, what happens when a step fails, a boundary that moves\./);
  assert.match(picture, /A choice of rule, wording or layout gets none: its choices are shown by their own previews\./);
  assert.match(picture, /never the compulsory pair of before and after strips/);
  assert.match(picture, /A plan written earlier with `Current` and `Proposed` lanes still reads, and its page still draws the two lanes; a new plan does not write them\./);
  assert.doesNotMatch(picture, /today's path|provisional/i);
  assert.match(picture, /It is there to be discussed and redrawn together before any approach is chosen; tickets, checks and the question to build come only after that\./);
  assert.match(picture, /A sketch of theirs is a contribution to the design, never approval of it\./);
  assert.match(picture, /Nobody has to opt in or type a command/);
  assert.match(picture, /Never as decoration: a change in one place with nothing to choose gets none and stays fast, and someone who said they want text or code only gets that\./);
  for (const line of [/^### Canvas$/m, /^- Parts: /m, /^- Relations: /m, /^- Conflict: /m, /^- Failure: /m, /^- Example: /m, /^- Evidence: /m, /^- Data: /m, /^- Permissions: /m, /^- Tradeoff: /m, /^- Unknown: /m, /^- Rollback: /m]) {
    assert.match(picture, line);
  }
  assert.match(picture, /when they say one level higher, or no function names, redraw it there/);
  assert.match(picture, /link the drawing at the first stop/);
  assert.match(picture, /a plan with no story yet gets its story first/);
  assert.match(picture, /Never upload that local page/);
  assert.match(picture, /\*\*Claude's editable whiteboard, by default\.\*\* Where the session has the template tools and the board store's write tool, the project has not switched hosted pictures off \(`hostedPictures: false`/);
  assert.match(picture, /evidence and the reproduction, then the picture, then its assumptions challenged and agreed on it, and only then a design, tickets or edits/);
  assert.match(picture, /never decides where the picture goes: a choice of pane or chat for that is no opt-out/);
  assert.match(picture, /The line only informs: it asks nothing and permits nothing/);
  assert.match(picture, /counts it as seen once a turn of the person's own follows the message that carried it; until then the next plan carries it again/);
  assert.match(picture, /a hosted Claude whiteboard kept with their Claude account, Sidequest never shares it/);
  assert.match(picture, /Never call a hosted board private\./);
  assert.match(picture, /reopens the board its `Whiteboard:` line names: never a new one/);
  assert.match(reference("where-plans-show.md"), /`drawPicturesOn` \(`whiteboard` or `page`\), and this one never decides it/);
  assert.match(picture, /Read the board again before redrawing/);
  assert.match(picture, /Someone who would sooner read code gets the same picture as code/);
  assert.match(picture, /a changed box or boundary is a redesign, never a relabel/);
  assert.match(picture, /Look into the code before answering: what their change moves, in which files and lines, and what now has to exist that did not\./);
  assert.match(picture, /Say which earlier decisions still hold and which their change reopens, by name\. A reopened one goes back into `questions`; one that holds is left alone and never asked again\./);
  assert.match(picture, /Their edit stands: never redraw over it, and never put back a step they took out\./);
  assert.match(picture, /Record what they changed as a decision decided by `human`, in their words, redraw the canvas and the page from it, and ask the next real questions it opens/);
  assert.match(picture, /A correction is never a yes, also when it arrives beside one/);
  assert.match(reference("where-plans-show.md"), /`Correction to Current flow: steps` or `Correction to Proposed flow: steps`, and a block that carries one never carries a yes/);
});

test("the plan says how it gets built before the yes: what it reuses, where each rule lives, what code checks and where judgement sits", () => {
  const written = sectionOf("5. Write the plan on the board");
  const playback = reference("playback.md");

  assert.match(written, /under `### Engineering choices`, a line each with its reason: what existing code it reuses and where \(`file:line`\), or why nothing fits; where each rule lives, one place a rule; what code checks at the boundary, and where a person or a model judges\./);
  assert.match(written, /Only the lines this change has: one place with nothing to choose gets one line\./);
  assert.match(playback, /3\. The engineering choices, a line each with its reason: what it reuses, where each rule lives, what code checks and where a person or a model judges\./);
});

test("the approaches come after the rounds, patch the same story, recommended first, with the code that differs, before the playback", () => {
  const approaches = reference("approaches.md");
  const order = ["2. What you found, on the board", "3. Clarify what is theirs, in grouped rounds", "4. The approaches, side by side", "5. Write the plan on the board", "8. Play back, then publish"].map(headingAt);

  assert.equal(order.includes(-1), false);
  assert.deepEqual([...order].sort((first, second) => first - second), order);
  assert.match(approaches, /Once the rounds settle what they rest on, work out the approaches/);
  assert.match(approaches, /Patch the story with them under `Options` in its analysis, the one you recommend for this piece of work first and why/);
  assert.match(approaches, /Which one is the question of this stop, A the recommended, with what each does to the plan and the code that differs between them \(the lines that would change, never a description alone\)/);
  assert.match(approaches, /never dress one up as three/);
  assert.match(sectionOf("5. Write the plan on the board"), /the chosen approach as a decision with `words` in their words/);
});

test("for work larger than one ticket the approaches come from separate designers with different aims, compared by the session", () => {
  const approaches = reference("approaches.md");

  assert.match(approaches, /For work larger than one ticket, designers are on offer: two or three scouts started in one foreground message, each prompt starting `\[route:implement\]`/);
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
  assert.match(playback, /typed at the playback it is not the yes: it hands over the design, never the go-ahead/);
  assert.match(sectionOf("8. Play back, then publish"), /a reply that corrects the plan, or "you decide" is not it/);
  assert.match(playback, /These are not it: words that took a round's recommended answers, a correction to the picture, and a reply that corrects the plan/);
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
  assert.match(frontDoor, /\*\*Small and exact\.\*\* One place and a clear outcome\. Ask first only the choices that are theirs by the rule below, one coherent topic at a time/);
  assert.match(frontDoor, /A go-ahead settles the question it answered; words that add scope are new scope, never a yes to build\./);
  assert.match(frontDoor, /^Unsure between two paths: take the lighter, say why\.$/m);
  assert.match(frontDoor, /^The lighter path is never the edit when a choice is still theirs: between building and asking, ask\.$/m);
  assert.match(frontDoor, /Ambiguity and consequence decide the path, never the size of the change or the kind of ticket\./);
  assert.match(frontDoor, /They are your own check, never a questionnaire for the person:/);
  assert.match(frontDoor, /^1\. Is the intended outcome clear, as something a person could check\? "Make it easier to search" is not, however small the project is\.$/m);
  assert.match(frontDoor, /^2\. Does the codebase already show how to do it: a pattern in use, a test, the ticket\?$/m);
  assert.match(frontDoor, /^3\. Could choosing wrongly matter: stored data, a calculation, behaviour other code or other people rely on, anything costly to undo\?$/m);
  assert.match(frontDoor, /Question 3 is answered by a search, never by how small the edit looks: before the first edit, find everything that uses what you are about to change \(the function, the value, the format\)\./);
  assert.match(frontDoor, /Yes, yes, no: build it and verify it within what was asked, with no planning talk\./);
  assert.match(frontDoor, /goes to the person before any edit: the consequence in a line or two, your recommendation, that one question\./);
  assert.match(frontDoor, /an unclear outcome or more than one goes to `sidequest:plan`, and nothing is edited before its plan has their yes\./);
  assert.match(frontDoor, /That line is never a stand-in for their answer: with a choice left that is theirs, nothing is edited before they made it\./);
});

test("asked to plan it, talk it through or be asked first, the front door loads the plan whatever the size", () => {
  const frontDoor = readFileSync(path.join(SKILL_FOLDER, "..", "sidequest", "SKILL.md"), "utf8");

  assert.match(frontDoor, /^- \*\*They ask to plan it, talk it through or be asked first\*\*, whatever the size: load `sidequest:plan`\.$/m);
});

// Seen on 2026-12-18: questions went out as batches, a yes took a whole batch, "you decide" took questions the person
// had not seen, and meaningful choices were taken without asking.
test("a round is one coherent topic, an answer is worked through again, and a vague yes never settles a group", () => {
  const rounds = reference("rounds.md");
  const frontDoor = readFileSync(path.join(SKILL_FOLDER, "..", "sidequest", "SKILL.md"), "utf8");

  for (const text of [SKILL, rounds, frontDoor]) {
    assert.match(text, /one coherent topic/);
  }
  assert.match(rounds, /share context and can each be answered without the others/);
  assert.match(rounds, /Sharing a file or a department alone does not make questions one topic\./);
  assert.match(rounds, /When one answer could invalidate or materially change another question, ask the upstream one first, alone\./);
  assert.match(rounds, /the assumption it rests on, the evidence for it .*, what each answer leads to, your recommended answer and a plain invitation to challenge it in their own words/);
  assert.match(rounds, /drop what it made pointless and say it was dropped, rewrite what it changed, keep what it left unanswered open/);
  assert.match(rounds, /Adding questions after an answer is not a failure/);
  assert.match(rounds, /reopen only that decision: show what was decided, the new evidence, what it affects and the next step/);
  assert.match(rounds, /It ends when you both can explain the same intended behaviour, constraints, trade-offs and verification case, or when a specific missing fact prevents that: name it\./);
  assert.match(rounds, /A yes covers one question when exactly one is shown\. On a group a bare or vague yes .*settles nothing/);
  assert.match(rounds, /"take the recommended answers for this round"/);
  assert.match(rounds, /"You decide" covers what is shown and named/);
  assert.match(rounds, /Nothing ever settles a question they have not seen/);
  assert.doesNotMatch(rounds, /A round is every question whose prerequisites are answered|or yes for every recommended answer of the round|"You decide" ends the questions at once/);
  assert.match(sectionOf("3. Clarify what is theirs, in grouped rounds"), /drop what it made pointless, rewrite what it changed/);
  assert.match(frontDoor, /On a group of questions a bare yes settles none of them/);
});

test("what is theirs is wider than what cannot be undone, and skipping a real decision needs their scoped words", () => {
  const rounds = reference("rounds.md");
  const frontDoor = readFileSync(path.join(SKILL_FOLDER, "..", "sidequest", "SKILL.md"), "utf8");

  for (const text of [rounds, frontDoor]) {
    assert.match(text, /product direction, an architectural boundary, which place is the source of truth, a convention with competing precedents in the code, a risky trade-off/);
    assert.match(text, /even when it could be undone/);
    assert.match(text, /explicit, scoped words/);
  }
  assert.match(rounds, /Only what the code or the request leaves no other answer for, .*and trivial choices \(a private name, where a helper lives\), are taken/);
  assert.match(frontDoor, /^Yes, yes, no: build it and verify it within what was asked, with no planning talk\./m);
});

test("the question picks the picture: one flow of a journey as it runs, then on the board only what the question warrants, each thing labelled", () => {
  const picture = reference("picture.md");
  const firstStop = sectionOf("2. What you found, on the board");

  for (const text of [picture, firstStop]) {
    assert.match(text, /The question picks the representation/);
    assert.match(text, /one simple annotated flow of that case as it runs today/);
    assert.match(text, /context diagram/);
    assert.match(text, /a sequence for ordering and retries/);
    assert.match(text, /a state machine for which transitions are allowed/);
    assert.match(text, /a counterexample/);
    assert.match(text, /a preview/);
    assert.match(text, /known, proposed or unresolved/);
    assert.match(text, /- Journey: /);
  }
  assert.match(picture, /https:\/\/c4model\.com\/diagrams\/notation/);
  assert.match(picture, /https:\/\/docs\.arc42\.org\/section-6\//);
  assert.match(picture, /never the compulsory pair of before and after strips/);
  assert.doesNotMatch(picture, /never a strip of before and after steps/);
});
