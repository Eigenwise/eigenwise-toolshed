---
name: plan
description: Use for a feature, a reported problem or a new project that needs the human's decisions, or when they ask for a step of their own before anything is built (a written plan, a design note). Reads the whole request and the code, talks it through on the board where the person reads plans, shows the approaches side by side, then files tickets.
---

# Plan

Turn a request into a plan the human agreed to, then into tickets. The stops, one message each: a reproduction's go-ahead, if any; what you found, with the first round of questions; each next round, until nothing is left unclear; the approaches side by side; the rounds that hang off the pick; the plan and the tickets, for one yes. A correction at any point is folded in before you go on, and is never the yes.

The board holds the conversation: from its first stop the plan is one story, and each stop is written there. The chat says only what the tool's reply hands you, which already follows where the person reads plans (`references/where-plans-show.md`): only where that is the chat is the whole text typed there. A question lives in one place.

You orchestrate; `sidequest:scout` agents do the legwork, one sharp brief each, its prompt starting with the route: `[route:explore]` reads the codebase, `[route:research]` anything outside it. Real digging (a reproduction, a measurement) goes on the board first as a `research` ticket. With no Agent tool, or a scout that fails or returns nothing, do its part yourself. Say in one line what is being looked at, in the project's own words, and show what it found before you use it. How you work stays out of what you say: no scout, no pass, no check of your own draft, no model name.

## 0. Read first

The first thing the person gets is what you found (section 2), except a reproduction's go-ahead (section 1). Saying in one line what you read, read:

- **The board, once.** The `planning` view has the settings, the stories and the open tickets: the only board call before your first message. A story that already covers this changes everything. Its `showPlansIn` line says where the person reads a plan, or gives the question to ask once: `references/where-plans-show.md`.
- **The whole request.** A tracker issue is its description, its comments, the issues it links and every attachment: ask the tracker for them even when the text mentions none, and open every image. One you cannot fetch or open is named in your first message, with the question what it shows. Never plan from the text while an image went unread.
- **The code** it touches, and what the project wrote about it.

**Read in waves, each one message in the foreground:** first the board, the issue with its links and attachments, and the layout (the file list and the readme, no code yet), together; then the code, the outside docs and a probe, together. Never read in the background, since each return wakes you again, and never one call after another.

**Larger than one ticket** is work that clearly takes more than one: more than one behaviour, or more than one area of code. Then the second wave is two or three `[route:explore]` scouts, one side of the code each (what already does something like this; the structure and the flow around it; the tests and the places meant to be extended), each returning what it found and the five to ten files that matter most, a line each on why. Start them even where you could read it all yourself: each goes deeper on its side. Read those files yourself, in one wave, before you say anything. One ticket: read a small area yourself; give a scout only an area too large to read in a call or two.

What the team would see, or closing this conversation would not undo (a tracker status, a branch, a commit, a comment), is not reading: it waits for its own yes.

**The first message for one ticket goes out when the reading is done**; a longer check (never a reproduction) never holds it back: send what you know, say in one line what is being checked, and bring its result next.

## 1. Find out what is true

- **A reported problem**, unless the request says otherwise:
  1. If making it fail needs a yes (a tracker status, a branch, data added or changed, anything shared), ask only that, first, in the chat, before any story: the steps alone, not a grilling question, no cause, findings, options or decisions.
  2. Make it fail. A failure seen here on demand, or one an earlier run left on disk that fails again, is enough; otherwise a research ticket. Until it fails, say only what is being tried.
  3. Read the logs and see what went wrong.
  4. Plan from that.

  If it will not fail, say so and what was tried before proposing anything, and ask for what is missing; with nothing more, offer a ticket that captures the next failure, or parking it. Never ship a guessed fix. Asked for the failing test first, the first ticket writes it (a build ticket) and blocks the fix.
- **An empty project**: there is no code to read, see A new project in `references/slicing.md`.

## 2. What you found, on the board

After reading, create the story (`mcp__sidequest__ticket`, `story`): `inShort`, the `analysis` so far (what is asked, how it works today, what surprised you), `path` and `excerpts` when known, and as `questions` the first round (section 3). When `showPlansIn` is not asked yet, do what the view's line says: with a pane, no place question; without, it rides last with these, never a stop of its own.

Larger than one ticket with questions: run the pass in `references/blind-passes.md` before this message.

## 3. Clarify every open point, in rounds

Follow `references/grilling.md`, widened: in a plan every point the request leaves open is asked, not only what is theirs by its rule. Go through this list against the request and the code, and down every branch an answer opens:

- the odd inputs and edge cases;
- what happens when it fails or gets bad input;
- what it touches or plugs into;
- where it stops: what is in and what is left out;
- how it looks and reads to whoever uses it;
- what already exists that must keep working;
- how much or how fast it has to cope with.

What the request already says is never asked again, and what the code, the docs or a probe can answer is read, never asked: say it with where you found it. Never ask how it gets executed or shipped.

**With a person here on work that changes code, the design is in the same rounds**: every new name, type and shape other code or a client will see; what is left out on purpose; the seam it is tested at, and the tests by name. Where the behaviour lives, when more than one place is defensible, and any other that depends on the approach, comes in the round after the pick.

A round is the whole frontier, every question whose prerequisites are answered, written to the story as `questions` before it is shown. Each gives your recommended answer, written the way the code will read (`retries: number`; several parts as a list; code in backticks), and in `otherCosts` the other answer and what it costs, or each other answer in `options` with its label, what it gets and what it costs. The board letters them, A the recommended. They answer like 2B with words, or yes for every recommended answer of the round. Record each answer as a decision on the story, decided by `human`, and in the same call write the next round: what the answers opened. "You decide" ends it at once: the rest is taken at its recommended answer, decided by `default`.

It ends when no branch is assumed: an open point found later goes in the next round. What has one answer (the code or the request leaves no other, or a blind pass struck it) is taken and said in a line, decided by `default`; what is theirs is asked, and only their "you decide" makes it a default. A plan with nothing unclear asks nothing: say so in one line and go on in the same call.

An answer settles the questions and nothing else, however eager it reads ("ok go on"): nothing is filed or started on it, and the playback comes last. Work they add in an answer has a scope nobody agreed: it goes into the playback as its own ticket block. Work the asked-for result depends on stays in the story as a default they can turn off; only work it does not depend on goes to the inbox.

## 4. The approaches, side by side

Once the rounds settle what they rest on, work out the approaches that would work, two or three, each named: where it lands (`file:line`), what changes there, what the person gets, what it costs, what it makes harder later. Larger than one ticket (section 0), however clear the approach already looks, they come from two or three scouts started in one foreground message, each prompt starting `[route:build]`, each handed what was found, the answers so far and one aim: the smallest change that reuses the most; the cleanest structure; the pragmatic middle. Each returns one approach in that shape and writes nothing. Compare them side by side yourself; two that came out the same are merged, and then there are two. One ticket: work them out yourself. A part in real doubt (a library, an API, behaviour nobody has seen yet) is proven cheaply first, by a scout or a throwaway probe: say what was proven, what not, and what changes if it fails.

Patch the story with them under `Options` in its analysis, the one you recommend for this piece of work first and why. Which one is the question of this stop, A the recommended. When there is honestly one approach, say why there is no choice and go on; never dress one up as three. A point that turns up here joins this stop's round, never a default. Nothing is filed before their pick.

## 5. Write the plan on the board

The story is written as the stops go, never a second time. It holds `inShort`; the `analysis` (section 2's, with how you made it fail and the cause, then `Options` lettered A, B, C; never number an option); the chosen approach as a decision with `words` in their words; the path through the code as `path`; the code that matters as `excerpts`; and the open round as `questions`. Path and excerpts are data the board draws: never draw them with typed characters. Write the path the way the code branches: where it refuses, where it asks, where two callers meet, each with `from` and the outcome words in `when`. A change with none of that gets a short chain, and no diagram. No tables.

Never point at the plan by an id or a file path, except the page's own path when it is on a page.

With nothing left open, the playback (section 8) follows in the same message. A change in one place with nothing to choose needs no long form: the story is three or four lines.

## 6. Agree how it gets delivered

In the last round, once per story, as How it gets delivered in `references/slicing.md` lays out. Skip it for one ticket, or when the request or an earlier story already says: record that as a default.

## 7. Record and slice

Complete the story: the **destination** (what is true when this is done), the **decisions** (`D-1`, `D-2`, ... each with who decided: `human` or `default`), what is **out of scope**. Slice it by `references/slicing.md`.

When the plan has the project's own step, `references/before-building.md` governs from here on.

## 8. Play back, then publish

Never skip it. The playback carries no open question: one found while writing the tickets is one more round first (section 3). Once answered, say in a line that you are writing the tickets, then file them in two `mcp__sidequest__ticket` calls so no id is guessed: one patches the story (destination, decisions with your defaults, proof and delivery, out of scope, `awaitsYes: true`) and creates every ticket under it, `ready`, its own text with its technical plan (Play them back, `references/slicing.md`); the next sets `blockedBy` from the first reply's ids. Where the reply asks for the playback in the chat, one message, in this order, each item a line one word changes:

1. The destination.
2. What you took by default, a line each; nothing they just answered is said again.
3. How it is proven on the real thing, and where it ends: a branch, a PR or an earlier delivery rule.
4. How it gets delivered.
5. With a `before building:` line in the `planning` view: whether you would do that step for work of this size. Never pick it with nobody here; it is done after the yes.
6. The ticket blocks the reply gave, as they are, then who does what.
7. The question: are the plan and slicing right?

In the same message, for one ticket too, start the blind pass on the ticket text (`references/blind-passes.md`); when it returns, add only what it changes; a gap only they can settle is never filled in: one more round, then the playback again.

An approval the project's rules ask for before a commit or a push comes in `land`, after the build.

That yes is the only one, and no ticket of the plan starts before it. These are not it: a yes that took a round's recommended answers, and a reply that corrects the plan (patch the tickets, play back what changed, ask again). "You decide" never skips the slicing or this playback.

A yes pressed on the board with words in its change field never reaches you as a yes: the board sends those words as a correction. A yes can carry answers: on a decision still open, words on a ticket, or a dropped ticket (`drop 2` on a line of its own). First check them: one you cannot simply apply (a decision not A, a decision answered in their own words with no letter such as `none of these`, words that change the plan, a ticket that needs a dropped one) makes the yes a correction, and nothing is published; a drop whose words contradict it is asked about once. Otherwise publish in one call: patch the story `awaitsYes: false` first; append each answer on a decision; `drop` each dropped ticket and `note` it with its own part of the yes; patch each ticket with words. Load the `run` skill and go. With the project's own step, publish behind its hold as `references/before-building.md` says; nothing starts.

After that yes, never ask a go-ahead question again. Dispatch, retries and the PR are yours, and the merge when the `land` skill says it is. A checkpoint, or the hold of a step before building, is the one planned stop.
