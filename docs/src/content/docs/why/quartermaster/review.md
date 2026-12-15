---
title: 'Review: did it help?'
description: Review looks at each applied change and asks whether it was used and whether its check moved. Then you keep it, improve it or roll it back.
---

<p class="lead">A change that nobody uses is clutter. Review finds those, and removing one is a normal outcome.</p>

## Why it exists

Most tools only ever add. A rule gets written, a skill gets installed, and nobody checks whether it did anything. A year later the setup is full of things that load every session and help nobody.

Every Quartermaster proposal carries a check with a number. Review reads that number again.

## Start it

```text
/quartermaster:review
```

This judges earlier changes only. A whole round, [`/quartermaster:resupply`](/why/quartermaster/resupply/), does the same pass as its second step, so you never need both.

Or let it come to you. An improvement is ready 3 sessions after it landed, and once it is, Claude offers the review in one line and `/quartermaster` shows it with a Review button and Later. Saying no backs the offer off for a day, then longer. What setup wrote, and a change you asked for directly, is left out: it did not come from something Quartermaster counted going wrong. You can still ask for a review of one by name.

Where you answer is the same choice as for a round. Four places: **the side pane** (`/quartermaster`, offered only where a pane can be drawn), **a page** (one file on your machine that you answer in and paste back, never published), **an artifact** (the same page, handed by your session to its own publishing tool when it has one, so it is kept by Claude's service, outside this machine, and opens anywhere; without such a tool it is shown as a page and says so), or **plain text in the chat**. You pick once, the first time a round or a review has something to show in a project, when Claude asks. Change it whenever you like by saying so in your own words: `show me a page`, `make it an artifact`, `use the chat`, `use the side pane` (page, html, artifact, sidebar, side pane, pane, chat and text all work), and Claude confirms it in one line. Every place shows one quiet line saying where it is shown and that you can ask to change it. If you already chose for Sidequest's plans, Quartermaster follows that without asking. On a page each change has keep, improve and roll back, a box for your words and a block you paste back. See [resupply](/why/quartermaster/resupply/#where-a-round-is-shown).

You can answer one change and leave another for later. Quartermaster saves each answer with its proposal. If you close the review halfway through, the unanswered changes are still eligible when the next review offer is due.

## The ladder

Each applied change sits on one of four rungs.

| Rung | Meaning |
| --- | --- |
| **applied** | The files still hold the change. |
| **loaded** | The skill, rule, plugin or setting is visible in this session. |
| **exercised** | It was used after it landed. A skill ran. A rule's files were worked on. A permitted command ran with no prompt. |
| **useful** | Its check moved the right way from the baseline. |

Review records the evidence through **exercised**. With measured improvement and your agreement it marks the change **useful**. You can also keep a change on something you saw yourself. Your decision closes the review and the measured rung stays where the evidence puts it.

## What you are asked

Since 9 December 2026 the review reads the same worked-session count as the pane. Two main turns must finish after the change in each counted conversation, and a person must have started a turn there. The session that applied it can count. A missing or unreadable landing time falls back to midnight UTC on the proposal's creation day.

The proposal also shows the outcome Claude reported for its own check, and the UTC day, when the check ran at application. An older proposal or one with a check that needs future sessions can have no recorded outcome. A passing check then is separate from evidence of later use.

| What the evidence shows | What review recommends |
| --- | --- |
| Used, and the check moved the right way | Keep |
| Used, and the check is flat or worse | Improve, with one line on what to change. Or roll back. |
| A reliable measure covered the opportunities and showed zero uses after three worked sessions | It offers rollback. |
| The available count covers several scripts or misses how the change is used | Later use is unknown. The review stays open for evidence or your explicit decision. |
| Fewer than three worked sessions since the change | It shows the count and waits. |

Each question is worded so that "yes" accepts the recommendation.

## Rolling back

Before any change was made, the bytes of every file it touched were saved in `.claude/quartermaster/changes/`. A rollback restores those files and names any new files the change created, so you can delete them.

It only restores a file that still holds what the change wrote. A file someone edited since is left alone and named, with the difference, so a later edit is never overwritten. You undo that part by hand.

A plugin install is the one case that needs a command as well: the rollback tells you the uninstall command to run.

## What it never does

<div class="never">

- It never reads silence as "keep". No answer is recorded as no answer.
- It never judges a change too early.
- It never rolls back by itself. You say so.

</div>
