---
name: insights
description: Show how the work in this project went, in the /quartermaster pane beside the proposals - what would help next, what changed and whether it helped, then what the work was for and what got in the way. Use when asked how the work went, for insights or a look back on recent sessions; with `all` for every project on this machine.
argument-hint: "[all]"
---

# How the work went

One view in the `/quartermaster` pane, in the same place the person answers proposals. It leads with the loop: what would make the work better (proposals waiting for a yes or no, and what Quartermaster noticed, each one answerable or draftable right there), then what the agent struggled with (the themes the last round's reading kept, seen in several sessions first, each with one quote and the proposal that names it or nothing proposed yet), then what changed since last time and whether it helped (each applied change with its rung and the last review's verdict, and what was turned down for good). Then, shorter, the facts behind it: the heaviest sessions with goals never met first, where the work landed, what got in the way, and what is used or carried unused.

The pane never starts a process, so the facts come from a small file this skill writes: `.claude/quartermaster/private/insights.json`. That folder has its own ignore file, so the quoted prompts, titles and goals stay out of git even when a team shares the rest of the records folder. Every number on the view comes from that file. The struggles come from `.claude/quartermaster/private/struggles.json`, which a resupply round writes: this skill never reads sessions with a model, so with no round run yet the view says so in one line. Nothing here writes an HTML page, and nothing leaves the machine.

## 1. Take the look

Run each command alone and exactly as written: one command per call, with no `cd`, `&&`, `;`, pipe or loop around it, so a person can allow `node` once.

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/insights-summary.mjs" "${CLAUDE_PROJECT_DIR}"
```

With the argument `all`, add `--all-projects`: every project on this machine, still written into this project's records folder. Every project is only ever looked at on that word: a round never does. The script reads the same sessions as a round (30 days or 40 sessions, whichever is fewer), and when a round already read exactly those it reads none again. It writes the summary: the window, the heaviest sessions a person typed in, goals, areas, corrections by theme with a clipped and masked quote, blocked calls, interrupts, failed calls, plugins and skills by use, and what is switched on with no recorded use. It prints one line. A failing script: say so in one line with its error and stop.

## 2. Open the view

Call `mcp__quartermaster__proposal` with `operation: show-insights`. It opens the pane on How the work went and returns the same content as text. Where no pane can be placed (a remote session, `claude -p`), the answer says so: show the person that text as it is. Without the tool, read the summary file and say the same sections in a few lines.

## 3. Say what stands out

Two lines, no more, from what the view shows. Lead with the loop: a proposal that waits, a struggle seen in several sessions with nothing proposed yet, an applied change that was never used, a goal never met. Then the one fact that most explains it. Quote counts only as the view printed them. Never list the sections back, never repeat a quote, and never copy a word that looks like a credential: masking misses a secret written as an ordinary word.

This is the quick look: it reads and shows, and ends there. When something would help and nothing waits for it yet, say one command does the rest, from this look to writing what they say yes to: `/quartermaster:resupply`. The person answers proposals in the pane; this skill writes no proposal and changes nothing in the project.

## How it differs from /insights

Claude Code's own `/insights` writes one report about the whole machine and ends at the suggestion. This view sits where the person answers: each lead is a proposal they can approve or a line a round can draft, and the next look shows whether the change was used.
