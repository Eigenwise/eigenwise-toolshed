# Showing the round

`mcp__quartermaster__proposal` with `operation: show-in` answers one of two ways. The places are `pane`, `page`, `artifact` and `chat`.

- `Show this in: <place>`: do not ask. The place is the person's choice for this project, or one they made for Sidequest that Quartermaster follows. An artifact they chose for Sidequest's plans is followed as a page, never as an artifact: the answer then carries one line to say once, that rounds are shown as a page and can be an artifact if they ask. The answer carries one line that says where it is shown and that the person can ask to change it: say it once in the view, in those words. If it says a fallback was used (no pane, or no publishing tool), follow the place it names and say so in one line.
- `Not chosen yet`: ask once with the question it gives, in its words (the pane is the recommended option where one can be drawn, the chat where none can; Sidequest asks the same question for plans). Then call `show-in` again with `choice` set to the answer. The question rides with the round's other questions and is never a stop of its own. When the round has nothing else to ask, the answer names the default to use for now: show the round there, say its one line, record nothing and wait for nothing. A pane is never offered where none can be drawn.

When the person says later, in their own words, to show rounds somewhere else (page, html, artifact, sidebar, side pane, pane, chat, text), record the place with `choice`: one of those words, as the tool lists them. Do it only when the person is talking about where things are shown, never because the word page or chat appears in a request about their own code. Confirm the change in one line and show this round there.

## pane

The round itself is in the pane: `mcp__quartermaster__round` drew it, and redraws it at each `step: show`. Ask the questions in the chat, batched through the question tool, each with one yes, no, later or never this kind, recommended option first, then record each answer as the skill's step 6 says. Never repeat in the chat what the pane already shows. The pane says where it is shown itself.

## chat

The round's text as the tool returned it, then the same questions as plain numbered text: title, why, the expected effect, how it is checked, attested or inferred, researched or `unresearched`, where the change lands, and your recommendation. Close with how to answer in words: `1 yes, 2 no, 3 later, 4 never this kind`, with any words after an answer, and anything else on a line of its own, then the one line from `show-in`.

## the write question

Asked after the answers are recorded, in the same place, for the approved proposals the round lists as not written. For each: the files it creates or edits, the exact diff or command, how it is checked and how it is undone. Then one question, worded so the choice is plain: `write now: P-0007, P-0009` or `leave approved for later`. A permission rule or a plugin install is asked by itself. Their answer is recorded per proposal with `step: write`, and only a `now` is written.

## page

A page is a file on the person's machine. Plugin code writes it and nothing in this skill sends it anywhere: never publish, upload or share it.

1. Write the round as JSON to `${CLAUDE_PROJECT_DIR}/.claude/quartermaster/private/round-data.json`: `{ "kind": "round", "title"?, "intro"?, "items": [...] }`. Each item has `title` and, where you have them, `why`, `evidence` (a list of short lines), `lands` (where the change lands), `text` (the exact text or command), `basis` (`attested` or `inferred`), `research` (`researched` or `unresearched`) and `recommended` (`yes`, `no` or `never this kind`). Add `"canDrawPane": false` when the `show-in` answer says no pane can be drawn in this session, so the page does not offer one; leave it out otherwise. Numbers are given by position. The page says where it is shown itself.
2. Run it.

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/round-page.mjs" "${CLAUDE_PROJECT_DIR}"
```

3. It prints the page's path. Give the person that path as a link, and say in one line that their picks and words come back by pasting the block at the bottom of the page. If it fails, it names the problem: fix the data and run it again, or show the round in the chat.

## artifact

Only on the person's own pick. It is the same page file, made as for a page with `"place": "artifact"` in the data. The plugin and its script never put anything online: you hand the file to this session's own publishing tool, if it has one, and give the person the link it returns. Say plainly that an artifact is kept by Claude's service, outside this machine, and opens anywhere, where the page stays here. Without a publishing tool `show-in` has already named the page as the fallback: use the page flow and say so in one line.

## Reading the pasted block back

The block has one line of picks, a line for each remark and a line for anything else:

```text
findings: 1 yes, 2 no, 3 never this kind, 4 not answered
On finding 2: this runs weekly, leave it
Also: look at the docs folder too
```

- `N yes`: `operation: create`, then `decide` with `decision: approve` and their words on that finding as the `reason` (`yes` when there are none). The yes is the approval: the proposal is accepted there and then, and never waits for a second yes in `/quartermaster`.
- `N no`: create the proposal and `decide` it with `decision: reject` and their words as the `reason` (`no reason given` when there are none), so it is not brought again.
- `N later`: `mcp__quartermaster__round`, `step: finding` with that finding's `key`, `answer: later` and their words. Nothing is drafted, and it comes back after its wait.
- `N never this kind`: create the proposal, then `decide` with `decision: never-this-kind` and their words as the `reason`.
- `N not answered`: nothing. Do not treat it as a no.
- `Also:` lines are answered in the chat, in words.
