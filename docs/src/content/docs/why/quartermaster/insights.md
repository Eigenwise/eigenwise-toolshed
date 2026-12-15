---
title: How the work went
description: A view in the /quartermaster pane that shows what would help next, what changed and whether it helped, and the facts behind it, from your recent sessions.
---

<p class="lead">How the work went sits in the same pane where you answer proposals. It leads with what you can act on, then shows why.</p>

## Why it exists

Claude Code's own `/insights` writes a report about your recent sessions and ends at the suggestion. Nothing in it can be approved, and nothing checks later whether the advice helped.

Quartermaster already has the loop that report lacks: proposals you answer, changes it applies on a yes, and a review that says keep, improve or roll back. This view puts the facts next to that loop, so a lead is always something you can answer or have drafted.

## Open it

```text
/quartermaster:insights
```

That takes a look and opens the view, and changes nothing. It is the quick, read-only look: when you want to act on it, [`/quartermaster:resupply`](/why/quartermaster/resupply/) starts from the same look and carries on to writing what you say yes to. Add `all` for every project on this machine. Or open `/quartermaster` and pick the row at the bottom, **How the work went**, which says how old the last look is. **Look again** in the view takes a new one.

## What it shows

In this order, and each part is left out when it has nothing to say.

| Part | What is in it |
| --- | --- |
| **What would make it better** | The proposals waiting for your yes or no, and what Quartermaster noticed, each one opened and answered right there. |
| **What changed since last time** | Every change applied through Quartermaster, with how far it got (applied, used, its check moved, rolled back) and the last review's verdict. Then what you turned down for good, so you can see it will not come back. |
| **What the work was for** | Goals you set and never met first, then the sessions that took the most work. |
| **Where it landed** | The folders the work touched most, as bars. |
| **What got in the way** | Times you corrected Claude, by theme, with one short quote; blocked tool calls; turns you interrupted; failed tool calls. Corrections are found by their wording, so they are leads, not an exact count. |
| **What you use** | Plugins and skills by use, and what is switched on with no recorded use. A plugin that only adds context shows no use. |

With fewer than 3 sessions you worked in, the view says so in one line and keeps only what the work was for.

## Where the numbers come from

The pane never starts a program to draw. `/quartermaster:insights` runs the same reading of your past sessions a resupply round runs, and writes a small summary to `.claude/quartermaster/private/insights.json`. Every number on the view comes from that file, never from a model typing it. The file holds counts, names and a couple of clipped quotes, masked the same way recorded commands are. It sits in a folder with its own ignore file, so it stays out of git even when your team shares the rest of the records, and nothing leaves your machine.

Masking catches tokens, keys and passwords in the usual shapes. It misses a secret written as an ordinary word in a sentence, so a quote can hold one.

## The improvement round offer

When enough piled up, the same pane and the next pause show the offer in plain words: what an improvement round is, how many sessions you worked in since the last one, and what got in the way (blocked commands and times you corrected Claude; a turn you interrupted is how you steer, so it is left out of the offer and stays in the look above). It is shown once: after the row at a pause, it does not come back that day, also not after a reload, and the status line never keeps it. After a look, it adds one line from it, such as a goal you set and never met.
