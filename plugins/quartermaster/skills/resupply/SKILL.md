---
name: resupply
description: Run a Quartermaster resupply round. Use when asked what would make this work easier, after Draft a fix in /quartermaster, or for one named candidate.
argument-hint: "[candidate fingerprint]"
---

# Resupply

Find what this workspace is short of, from what the work was for first. Up to seven findings, each with a yes or no, and a proposal in the `/quartermaster` inbox for each yes. Nothing is applied here: the human approves in `/quartermaster` and the `apply` skill makes the change.

Quartermaster offers this skill when a round is due: 4 sessions worked in or 6 friction events since the last round. Claude hears it once beside a first prompt, and the person sees it with Run a round and Later at a pause and in `/quartermaster`. A no in words is recorded with `mcp__quartermaster__proposal`, `operation: round-later`. A person can also ask for it, or press Draft a fix on a line in `/quartermaster`. Quartermaster's own code drafts some proposals without it, with no model: at a session's start, at most one new one a day on the machine, from a template for its kind. Only a project or user skill nobody ran in 30 days has a template: one `skillOverrides` entry in `.claude/settings.local.json`. Code never drafts a permission rule. A command the person approved at the prompt in 3 separate sessions is a candidate named `approved <program> <hash>`, never the command: the person sees it in `/quartermaster`, so ask them which command it is before proposing anything for it. A command typed by hand (the evidence shows its first two words), a repeated error and a blocked command stay candidates for this skill. A denial is a deny rule, a hook, a mode that does not ask or the classifier, never the person granting anything: draft an allow rule only from approvals the history shows, as the `outfit` skill says.

If an argument was given, it is one candidate fingerprint. Work on that candidate only.

## 1. Mine the history

A full round starts here. With no argument, first call `mcp__quartermaster__proposal` with `operation: round-started`, so the offer waits until enough piles up again; drafting one named candidate does not start a round, so with an argument skip that call. Then:

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/mine.mjs" "${CLAUDE_PROJECT_DIR}"
```

One JSON object for this project's last 30 days or 40 sessions, whichever is fewer, newest first (`--days`, `--sessions`, `--all-projects` change that): what the work was for, where it hit friction, what was used, what the project already decided. Its quotes are clipped snippets of the person's own words, read on this machine and sent nowhere. Never open a transcript yourself. `references/mining-fields.md` says what each field holds and how to weigh it. With no human session or a failing script, say so in one line and go on with the counters.

## 2. Read the counters

Call `mcp__quartermaster__evidence`. It returns the candidates (each a fingerprint and a sentence such as "ran `npm run build:x` by hand 14 times in 6 sessions"), the skills exercised and the top failures. It is one input beside the aggregate. Then `mcp__quartermaster__proposal` with `operation: list` shows what is already proposed. If the evidence tool is missing, the mod is not loaded: say so in one line and use the aggregate's `decisions`.

Drop every candidate that already has a proposal, and anything in `decisions.rejected`. A rejection is the human's no and is never proposed again. A proposal in status `handled` is not a no: it keeps its candidate off the list for the 30 days after the day it was answered (the evidence window), and after that the same evidence, if it keeps piling up, may be proposed again.

## 3. Read what the work was for

An explicit goal is the strongest signal, and its absence means nothing. Rank sessions by effort (`toolCalls`, `minutes`), never by count, and ignore `humanDriven: false` ones: hooks and harnesses spawned them. **An unmet goal is the single best lead**: the person asked and the workspace could not deliver. State your read in a sentence or two and offer it for correction ("the last weeks went into the ingest path, with an open goal about it not dropping rows. Still what matters?"). Ask a real question only when the signals are thin or contradict.

## 4. Score the last round

For each entry in `decisions.applied` and `decisions.rolledBack`: is it used (`attribution`), and did what it targeted get cheaper? One line each: keep, improve or roll back. `/quartermaster:review` gives the formal verdict. Say plainly what did not work.

## 5. Look for what should already cover it

Before inventing anything new, search for an existing skill, rule, script or plugin that should have handled it: `.claude/skills/`, `.claude/rules/`, `CLAUDE.md`, `package.json` scripts or `Makefile`, the installed plugins, and earlier changes in `.claude/quartermaster/changes/`.

When one exists, the proposal improves it: a sharper skill description, a rule with the right `paths:`, a script that takes the missing flag. A capability that exists but never fires is the problem to fix, and a second one beside it makes things worse. When something added earlier was never exercised, the right proposal may be to retire it (kind `retire`).

## 6. Look in this order

A new capability moves the baseline, removing friction only gets back to it. `references/finding-order.md` has the tells.

1. **Missing measurement.** A standard nothing can check.
2. **Work done by hand** that a script or skill should own.
3. **A capability that underperforms.**
4. **Knowledge worked out again and again.**
5. **Friction.** Friction that traces to a shipped plugin is kind `upstream`, and its body points at `/quartermaster:report`.

## 7. Present up to seven findings

Best first, each with one yes or no. Say for each whether the history attests it (a goal restated across sessions, a check improvised dozens of times) or you inferred it (one title plus a habit). An inferred finding ranks below a cheap fix you are sure of, and is labelled so the person can drop it in one line. Open with the answer in a sentence, then your read of the purpose, the findings, and what you looked at and are not proposing.

Proposing nothing is a valid outcome: "looked at 4 candidates and 12 sessions, nothing to build: ...". Never pad a round to look useful.

## 8. Draft what they said yes to

One `mcp__quartermaster__proposal` with `operation: create` per yes. `references/proposal-fields.md` lists the fields. The tool refuses a proposal the human already rejected: take that as final. A permission proposal follows the veto list in the `outfit` skill, and is never a broad rule.

This skill never writes to the project or the human's setup. Drafting is all it does. Finish with the proposals by id and title, and that `/quartermaster` shows them with Approve, Reject, Never this kind, Already handled and Later.
