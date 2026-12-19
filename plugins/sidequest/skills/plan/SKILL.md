---
name: plan
description: Use for a feature, a reported problem or a new project that needs the human's decisions, or when they ask for a step of their own before anything is built (a written plan, a design note). Reads the whole request and the code, opens with their goal and the actual problem, talks it through in grouped questions on the board where the person reads plans, draws a diagram where relationships carry the decision or when asked, then files tickets.
---

# Plan

Turn a request into a plan the human agreed to, then into tickets. It is a discussion they steer, back and forth. The stops, one message each: a reproduction's go-ahead, if any; their goal, the actual problem and the weakest assumption, a picture where the question needs one, and the first round, one coherent topic; each next round, one topic again, after what their answers changed was looked into; the approaches side by side; the rounds that hang off the pick; the plan and the tickets, for one yes. A correction is folded in first and is never the yes.

**Talk first.** When they say to talk it through first, to hold on, or to stop and discuss, that comes before every step here. Answer what they raise, in the chat. Write nothing to the board, draw nothing, file nothing and start nothing until they say to go on; agents already running may finish. Then return to the open point with what they said folded in, and say what it changed. Going on is never the yes.

The board holds the conversation: from its first stop the plan is one story, and each stop is written there. The chat says only what the tool's reply hands you, which follows where the person reads plans (`references/where-plans-show.md`). A question lives in one place.

You orchestrate; `sidequest:scout` agents do the legwork, one sharp brief each, the prompt starting with the route: `[route:read-code]` reads the codebase, `[route:investigate]` anything outside it. Real digging (a reproduction, a measurement) goes on the board first as a `research` ticket. With no Agent tool, or a scout that fails or returns nothing, do its part yourself. Say in one line what is being looked at, in the project's own words, and show what it found before you use it. How you work stays out of what you say: no scout, no pass, no check of your own draft, no model name.

## 0. Read first

The first thing the person gets is what you found (section 2), except a reproduction's go-ahead (section 1). Saying in one line what you read, read:

- **The board, once.** The `planning` view has the settings, the stories and the open tickets: the only board call before your first message. A story or ticket that already covers this is where you start: its decisions, its agreed plan and a reproduction on it stand. Read what changed since (new scope, evidence against it, the code it names), reopen only the decision that touches, and ask nothing it already answers. Its `showPlansIn` line says where the person reads a plan: `references/where-plans-show.md`.
- **The whole request.** A tracker issue is its description, its comments, the issues it links and every attachment: ask the tracker for them even when the text mentions none, and open every image. One you cannot open is named in your first message, with the question what it shows. Never plan while an image went unread.
- **The code** it touches, and what the project wrote about it.

How to read, in which waves, and when explorer scouts pay off: `references/reading.md`, before the first read. Explorers are offered for a large or unfamiliar area of work larger than one ticket, and you decide; a mid-tier or smaller main session keeps using them for work larger than one ticket.

What the team would see, or closing this conversation would not undo (a tracker status, a branch, a commit, a comment), is not reading: it waits for its own yes.

## 1. Find out what is true

- **A reported problem**, unless the request says otherwise:
  1. If making it fail needs a yes (a tracker status, a branch, data added or changed, anything shared), ask only that, first, in the chat, before any story: the steps alone, not a grilling question, no cause, findings, options or decisions.
  2. Make it fail. A failure seen here on demand, or one an earlier run left on disk that fails again, is enough; otherwise a research ticket. Until then, say only what is being tried.
  3. Read the logs and see what went wrong. What you saw is a fact; a cause you did not see is said as a guess.
  4. Plan from that. The fix ticket carries what should happen against what happens as `problem`, and the smallest failing check with what it printed as `reproduction`: its brief hands them on and `start` asks for them.

  If it will not fail, say so and what was tried before proposing anything, and ask for the smallest thing that is missing; with nothing more, offer a ticket that captures the next failure, or parking it. Never ship a guessed fix. Only their answer builds one unseen: the ticket says `not reproduced:` with what was tried and waits at `needs-you`. Asked for the failing test first, the first ticket writes it (a build ticket) and blocks the fix.
- **A feature**: show how it behaves today, then settle what the person will be able to do, what is left out, and one or two examples that fail today and a person can check. Those become each ticket's `Done when`. There is nothing to reproduce: never dress a missing behaviour up as a bug.
- **An empty project**: explain why there is no code to read under ### New code only in the analysis. See A new project in `references/slicing.md`.

## 2. What you found, on the board

Two things, in this order, both before your first message:

1. **The story.** After reading, create the story (`mcp__sidequest__ticket`, `story`): `inShort`, opening with their goal and one example of done they can check, then the actual problem and the weakest assumption (`references/rounds.md`); the `analysis` so far. For existing code put the tracker key in the title when available. Put a plain explanation in `inShort`. Show the decisive lines before asking. Save `path` steps with file, line, what and note, plus matching short `excerpts` with file, firstLine and lines. Trace input, handoffs, response and consequence in their words. Follow evidence the person brings or investigate yourself. Do not copy secrets. Include the small choices you took as decisions decided by `default`; and the first round as `questions` (section 3). The story is written before a question is asked, however open the request: a question asked only in the chat is on no board, and nothing can show it, count it or keep its answer.
2. **The picture, where relationships carry the decision.** Draw one only when the decision turns on how parts relate: who owns which data, what passes between which parts and when, where two changes can conflict, what happens when a step fails, a boundary that moves. A choice of rule, wording or layout gets none: its choices are shown by their own previews. A person who asks for a picture gets one; one who said text or code only gets none. You judge this from what you read, and nothing reminds you. The question picks the representation: a real journey with a disputed handoff gets one simple annotated flow of that case as it runs today; on the board, starting from that verified case, zoom in only when the question warrants it, with a context diagram for who owns what, a sequence for ordering and retries, or a state machine for which transitions are allowed. A question of behaviour gets a counterexample and one of a screen a preview, neither a diagram. Label each thing known, proposed or unresolved. No fixed template, and not a diagram for everything. When there is one, in that same call the `analysis` ends with these lines, yours in place of the words in brackets, each left out when it has nothing to say:

   ```markdown
   ### Canvas
   - Journey: [the one case as it runs today, steps separated by ->]
   - Parts: [the things involved and what each owns, separated by ;]
   - Relations: [what passes between which parts and when, each as a -> b: what, separated by ;]
   - Conflict: [where two changes can meet]
   - Failure: [what happens when a step fails]
   - Example: [one real case]
   - Evidence: [what you saw, and where]
   - Unknown: [what nobody has seen yet]
   - Rollback: [how it is undone]
   ```

   That write's reply says where it is drawn: on Claude's editable whiteboard where the session has the template tools and the board store's write tool and nobody kept pictures local, after one line the first time; otherwise write the page (`references/where-plans-show.md`, `page`) and give its path as a link, even when the questions stay in the pane or chat. It is there to be discussed and redrawn with them before any approach is chosen. While you are still finding out what is true (section 1) there is no picture: it starts with the design discussion, from what was verified, before an approach is settled, a ticket is filed or code is written. Where to draw, the other lines and their corrections: `references/picture.md`.

When `showPlansIn` is not asked yet, do what the view's line says.

Larger than one ticket with questions: run `references/blind-passes.md` first.

## 3. Clarify what is theirs, in grouped rounds

Read `references/rounds.md` before the first round. Each round is one coherent topic: questions that share context and can each be answered without the others, and the upstream one first and alone when one answer could change another. Each question gives the assumption it rests on, the evidence, what each answer leads to, short labelled answers with what each gets and costs, your recommendation, and an invitation to challenge it in their own words. Then wait, say back what their answers changed, look into it, and go deeper where the design moved. A question they left unanswered stays open. After every full or partial reply, drop what it made pointless, rewrite what it changed, and add what it opened. A yes covers one question shown alone; on a group a reply settles a question only when their words point at it (its number, or a word of their answer), and only this round's phrase, said on its own, takes its recommended answers. Only trivial choices and what the code or the request leaves one answer for are taken at their recommended answer and listed where the person can override them; product direction, an architectural boundary, the source of truth, a convention with competing precedents and a risky trade-off are asked even when they could be undone. What the code or the request already answers is read, never asked. An answer settles the questions and nothing else: "ok go on" is never the yes.

The picture is redrawn as the discussion moves, and their corrections to it are kept: `references/picture.md`.

## 4. The approaches, side by side

Read `references/approaches.md` once the rounds settle what they rest on: two or three named approaches, and when designer scouts are offered for work larger than one ticket (a mid-tier or smaller main session keeps using them). Patch them into the story under `Options`, your recommendation first, and ask which. Nothing is filed before their pick.

## 5. Write the plan on the board

The story is written as the stops go, never twice. It holds `inShort`; the `analysis` (with how you made it fail and the cause, then `Options` lettered A, B, C; never number an option); the chosen approach as a decision with `words` in their words; the path through the code as `path`; the code that matters as `excerpts`; and the open round as `questions`. Write the path and excerpts as `references/approaches.md` says. No tables.

Before the playback the `analysis` also says how it gets built, under `### Engineering choices`, a line each with its reason: what existing code it reuses and where (`file:line`), or why nothing fits; where each rule lives, one place a rule; what code checks at the boundary, and where a person or a model judges. Only the lines this change has: one place with nothing to choose gets one line.

Never point at the plan by an id or a file path, except a page's own path. With nothing left open, the playback (section 8) follows in the same message. A change in one place with nothing to choose is a short story.

## 6. Agree how it gets delivered

In the last round, once per story, as `references/slicing.md` lays out under How it gets delivered. Skip it for one ticket, or when the request or an earlier story says: record that as a default.

## 7. Record and slice

Complete the story: the **destination** (what is true when this is done), the **decisions** (`D-1`, `D-2`, each decided by `human` or `default`), what is **out of scope**. Slice it by `references/slicing.md`. When the plan has the project's own step, `references/before-building.md` governs from here on.

## 8. Play back, then publish

Read `references/playback.md` first. The playback is never skipped and carries no open question. It ends with one question, whether the plan and slicing are right, asked on its own once no question is open, and that yes is the only one: no ticket starts before it, and words that took a round's recommended answers, a reply that corrects the plan, or "you decide" is not it. The story is patched `awaitsYes: true` with the tickets filed under it; the yes publishes them and loads `run`. After it, never ask a go-ahead question again.
