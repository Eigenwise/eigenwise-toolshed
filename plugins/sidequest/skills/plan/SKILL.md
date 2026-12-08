---
name: plan
description: Use for a feature, a reported problem or a new project that needs the human's decisions, or when they ask for a step of their own before anything is built (a written plan, a design note). Reads the whole request and the code, talks it through on the board where the person reads plans, shows the approaches side by side, then files tickets.
---

# Plan

Turn a request into a plan the human agreed to, then into tickets. The stops, one message each: a reproduction's go-ahead, if any; what you found, with the first round of questions; each next round; the approaches side by side; the rounds that hang off the pick; the plan and the tickets, for one yes. A correction is folded in first and is never the yes.

The board holds the conversation: from its first stop the plan is one story, and each stop is written there. The chat says only what the tool's reply hands you, which follows where the person reads plans (`references/where-plans-show.md`). A question lives in one place.

You orchestrate; `sidequest:scout` agents do the legwork, one sharp brief each, the prompt starting with the route: `[route:explore]` reads the codebase, `[route:research]` anything outside it. Real digging (a reproduction, a measurement) goes on the board first as a `research` ticket. With no Agent tool, or a scout that fails or returns nothing, do its part yourself. Say in one line what is being looked at, in the project's own words, and show what it found before you use it. How you work stays out of what you say: no scout, no pass, no check of your own draft, no model name.

## 0. Read first

The first thing the person gets is what you found (section 2), except a reproduction's go-ahead (section 1). Saying in one line what you read, read:

- **The board, once.** The `planning` view has the settings, the stories and the open tickets: the only board call before your first message. A story that already covers this changes everything. Its `showPlansIn` line says where the person reads a plan: `references/where-plans-show.md`.
- **The whole request.** A tracker issue is its description, its comments, the issues it links and every attachment: ask the tracker for them even when the text mentions none, and open every image. One you cannot open is named in your first message, with the question what it shows. Never plan while an image went unread.
- **The code** it touches, and what the project wrote about it.

How to read, in which waves, and when explorer scouts pay off: `references/reading.md`, before the first read. Explorers are offered for a large or unfamiliar area of work larger than one ticket, and you decide; a mid-tier or smaller main session keeps using them for work larger than one ticket.

What the team would see, or closing this conversation would not undo (a tracker status, a branch, a commit, a comment), is not reading: it waits for its own yes.

## 1. Find out what is true

- **A reported problem**, unless the request says otherwise:
  1. If making it fail needs a yes (a tracker status, a branch, data added or changed, anything shared), ask only that, first, in the chat, before any story: the steps alone, not a grilling question, no cause, findings, options or decisions.
  2. Make it fail. A failure seen here on demand, or one an earlier run left on disk that fails again, is enough; otherwise a research ticket. Until then, say only what is being tried.
  3. Read the logs and see what went wrong.
  4. Plan from that.

  If it will not fail, say so and what was tried before proposing anything, and ask for what is missing; with nothing more, offer a ticket that captures the next failure, or parking it. Never ship a guessed fix. Asked for the failing test first, the first ticket writes it (a build ticket) and blocks the fix.
- **An empty project**: there is no code to read, see A new project in `references/slicing.md`.

## 2. What you found, on the board

After reading, create the story (`mcp__sidequest__ticket`, `story`): `inShort`, the `analysis` so far (what is asked, how it works today, what surprised you), `path` and `excerpts` when known, and the first round as `questions` (section 3). When `showPlansIn` is not asked yet, do what the view's line says.

Larger than one ticket with questions: run `references/blind-passes.md` first.

## 3. Clarify every open point, in rounds

Read `references/rounds.md` before the first round. Every point the request leaves open is asked, with a recommended answer each; what the code or the request already answers is read, never asked. An answer settles the questions and nothing else: "ok go on" is never the yes.

## 4. The approaches, side by side

Read `references/approaches.md` once the rounds settle what they rest on: two or three named approaches, and when designer scouts are offered for work larger than one ticket (a mid-tier or smaller main session keeps using them). Patch them into the story under `Options`, your recommendation first, and ask which. Nothing is filed before their pick.

## 5. Write the plan on the board

The story is written as the stops go, never twice. It holds `inShort`; the `analysis` (with how you made it fail and the cause, then `Options` lettered A, B, C; never number an option); the chosen approach as a decision with `words` in their words; the path through the code as `path`; the code that matters as `excerpts`; and the open round as `questions`. Write the path and excerpts as `references/approaches.md` says. No tables.

Never point at the plan by an id or a file path, except a page's own path. With nothing left open, the playback (section 8) follows in the same message. A change in one place with nothing to choose is a short story.

## 6. Agree how it gets delivered

In the last round, once per story, as `references/slicing.md` lays out under How it gets delivered. Skip it for one ticket, or when the request or an earlier story says: record that as a default.

## 7. Record and slice

Complete the story: the **destination** (what is true when this is done), the **decisions** (`D-1`, `D-2`, each decided by `human` or `default`), what is **out of scope**. Slice it by `references/slicing.md`. When the plan has the project's own step, `references/before-building.md` governs from here on.

## 8. Play back, then publish

Read `references/playback.md` first. The playback is never skipped and carries no open question. It ends with one question, whether the plan and slicing are right, and that yes is the only one: no ticket starts before it, and a yes that took a round's recommended answers, or a reply that corrects the plan, is not it. The story is patched `awaitsYes: true` with the tickets filed under it; the yes publishes them and loads `run`. After it, never ask a go-ahead question again.
