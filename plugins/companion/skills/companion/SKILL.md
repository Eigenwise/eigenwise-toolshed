---
name: companion
description: Use when the person asks to see their workspace (what they are working on, what waits on them, what is next) in a page, a terminal or inline, or says "Take the companion answer <code>." Starts nothing unless asked or named at a plan's first round; takes one queued answer by its code and records it on the board with the board's own tools, or one queued discussion and replies to it, recording nothing.
---

# Companion

A view over the boards of the projects the person picks, read from the files the other plugins keep. It writes no board file. An answer the person gives a plan there is queued as a handoff with a six-character pickup code, for a main session to take in and record itself.

The page and servers start only when asked, or by the one command the `present` tool's reply names at a plan's first round in a project that has turned that on: never from a hook, at install or unasked. The plugin's hooks module starts nothing; in process, it adds one tool, `present`, that writes a plan's presentation.

## The summary, with nothing started

When the person wants to know where things stand, print it once:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/companion.mjs" --text --root .
```

Give `--root` once per project folder. It prints how many features wait on the person, then per project which wait or stopped, the work, next action, what waits and for which checkout, what runs or is blocked, and answers queued by code.

## The page

When the person asks for the page, start it in the background and give them the address it prints:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/companion.mjs" --root .
```

Add `--read-only` when they only want to look: then it takes no answers and writes nothing. It listens on 127.0.0.1 only, on 4747 or the next free port. Ctrl+C stops it; started in the background, stop it by the process id you started it with, and never stop a companion you did not start.

## When a plan starts

At a plan's first round, the `present` tool's reply may add one line on the companion for this project. With the project's switch unset it says where the companion stands (an address, a read-only viewer that takes no answers, or none running) and what the person can say to have it opened; it names no command, so run nothing unless the person asks. With the switch on it names one command: run it once, as written, through your normal permission, and tell the person the line it prints. It starts a writable companion in the background when none serves the project (beside a read-only viewer, which it leaves alone) and opens the plan's page once; with a page up it opens nothing, and on CI, over SSH or with no display it starts nothing. With the switch off the reply adds nothing.

When the person asks for the companion, run the same `--open` command, whatever the switch says.

Whether one is running, as one JSON line, exit 0 only while one serves the project (a worktree counts as its main checkout):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/companion.mjs" --root . --status
```

When the person says "open the companion at planning", run the same command with `--open-at-planning` in place of `--status`: it writes `openAtPlanning: true` for this project. "Keep the companion closed" is `--keep-closed`, which writes `false`. `--status` prints the switch as `on`, `off` or `unset`, and reports a writable companion over a read-only viewer. When a line says a folder's name cannot be passed safely, name no command: offer to start the companion through this skill instead.

## Inline in a host that draws MCP Apps

The person adds the server once, by hand, with the folders it should read:

```bash
claude mcp add companion -- node "<plugin folder>/scripts/mcp-server.mjs" --root "<project folder>"
```

It opens no port. The `workspace` tool draws the view inline where the host draws MCP Apps and answers in text where it does not. `claude mcp remove companion` takes it away; the host stops the process with the session.

## Taking an answer

When the person says `Take the companion answer <code>.`, call `take_answer` with that one code. There is no take of more than one, and never take an answer the person did not name.

It refuses, and says why, an unknown code, one already taken (with when and from which checkout), one whose plan changed since it was queued, and one addressed to a checkout other than the one the companion runs in (it names both). Say the refusal as it is; do not work around it.

Taken, it returns the plan, the questions and the person's answers. Taking records nothing on the board: record each answer there yourself, with the board's own tools, as you would an answer given in this chat. The view reads the answer as recorded once the plan's file shows it.

A code can hold a discussion instead: the person's question about the plan, and the take says so. It answers nothing and the question stays open: reply to their words here and record no decision from it.

A checkout is a branch and a worktree. Two chats can share one, so a match names where the answer is addressed, never which chat.

## Writing a plan's presentation

Plain wording and small pictures for a plan go in one file. No model runs: the page draws only what the file says. Without it the page shows the plan's own wording, tidied, and never makes up a rewording, a name, a sketch or a comparison.

Write it with the companion's `present` tool after writing or changing a plan's open questions, before your message to the person, and at the playback for task names. Give the plan's id and the fields below but `version`, `round` and a task's `title`: the tool stamps those, checks the whole with the page's own check and writes the file. A problem writes nothing and answers the reason with the plan's questions and letters. Each call replaces the file. A file written by hand is checked the same way.

- The file is `.claude/companion/presentations/<plan id>.json` in the project's main checkout, with a `.gitignore` of `*` beside it so it is never committed. The tool writes both; the page only reads them.
- `round` ties it to the plan's questions as they are now (the `workspace` tool prints it). Once they change, or the file breaks a rule, the page shows the plan's own wording and one quiet line with the reason.
- Fields: `version: 1`, `plan`, `round`, optional `name` and `summary`. Per question by `index`: a plain `ask`, and per choice by `letter` a short `label` and one `consequence`; give every choice of a question you cover. Optionally a `sketch` on every choice of a question or on none, or one `compare` (two to four rows of `aspect` and `cells` by letter). Under `tasks`, by task id: its filed `title`, a short `name` and a one-sentence `outcome`; an entry whose title no longer matches is ignored. Limits in characters: ask 120, label 60, consequence 200, task name 40, outcome 160.
- Sketch rows: `title` (label), `text` (lines), `list` (lines), `folded` (label), `open` (label, lines), `tabs` (labels, active), `buttons` (labels), `divider`, and `ranked` (`rows`, two to five of `label` and optional `note`).

The rules:

- Say only what the plan says. Each consequence comes from the plan's own gets and costs.
- Keep the plan's letters and what each means: A stays its recommended answer, and an answer sent carries the plan's letters.
- A picture only where it helps: a sketch for a layout choice, a `ranked` preview for a choice between rules that order or pick things, a compare for a real tradeoff, and nothing for a simple choice. Its items are real ones you read, the same under every choice in that rule's order, the first with its reason as `note`; none without that data.
- Plain words, short labels, no board jargon.

A complete small example:

```json
{
  "version": 1,
  "plan": "GP-S1",
  "round": "71c0aa2f9e3d4b10",
  "questions": [
    { "index": 1, "ask": "What should you see when you open the journal?", "choices": [
      { "letter": "A", "label": "Newest entry first", "consequence": "The latest entry fills the page.",
        "sketch": [{ "kind": "title", "label": "Tomatoes staked" }, { "kind": "text", "lines": 3 }] },
      { "letter": "B", "label": "Month grid", "consequence": "Gaps show; entries shrink to dots.",
        "sketch": [{ "kind": "title", "label": "June" }, { "kind": "buttons", "labels": ["1", "2", "3"] }] }
    ] },
    { "index": 2, "ask": "Which crop comes first?", "choices": [
      { "letter": "A", "label": "Heaviest", "consequence": "Big crops lead.",
        "sketch": [{ "kind": "ranked", "rows": [{"label": "Kale", "note": "12 kg"}, {"label": "Peas"}] }] },
      { "letter": "B", "label": "Latest", "consequence": "Fresh picks lead.",
        "sketch": [{ "kind": "ranked", "rows": [{"label": "Peas", "note": "Today"}, {"label": "Kale"}] }] }
    ] }
  ],
  "tasks": { "GP-12": { "title": "Weigh each harvest", "name": "Harvest weights", "outcome": "Log what each bed gave." } }
}
```
