# Showing the review

`mcp__quartermaster__proposal` with `operation: show-in` says where this person wants it: `Show this in: <place>` means do not ask; `Not chosen yet` gives the one question, to ask once, in its words and record with `choice` (see the resupply skill's `references/show-the-round.md` for the question, the one line to say once in the view, the fallbacks and changing it in words). The places are `pane`, `page`, `artifact` and `chat`. A pane is never offered where none can be drawn. The question never stops a review on its own: with nothing else to ask, use the default it names for now and record nothing. Record a change of place only when the person is talking about where things are shown, never because the word page or chat appears in a request about their own code.

## pane

Ask each question with the question tool, recommended option first, as step 3 says.

## chat

List each change as plain text: id, title, what was counted, your recommendation. Close with how to answer in words: `C-0003 keep, C-0004 roll back`, with any words after an answer, then the one line from `show-in`.

## page

A page is a file on the person's machine. Plugin code writes it and nothing in this skill sends it anywhere: never publish, upload or share it.

1. Write the changes as JSON to `${CLAUDE_PROJECT_DIR}/.claude/quartermaster/private/round-data.json`: `{ "kind": "review", "items": [...] }`. Each item has `id` (the change id, like `C-0003`), `title`, `counted` (what was counted since it landed, in a line) and `recommended` (`keep`, `improve` or `roll back`), and where you have them `why`, `evidence` and `lands`. Add `"canDrawPane": false` when the `show-in` answer says no pane can be drawn in this session, so the page does not offer one. The page says where it is shown itself.
2. Run it.

```sh
node "${CLAUDE_PLUGIN_ROOT}/scripts/round-page.mjs" "${CLAUDE_PROJECT_DIR}"
```

3. It prints the page's path. Give the person that path as a link, and say in one line that their picks and words come back by pasting the block at the bottom of the page. If it fails, it names the problem: fix the data and run it again, or ask in the chat.

## artifact

Only on the person's own pick, and as the resupply reference says: the same page file with `"place": "artifact"` in the data, handed to this session's own publishing tool by you, never by the plugin or its script, with the plain words that an artifact is kept by Claude's service outside this machine. Without a publishing tool, use the page.

## Reading the pasted block back

```text
changes: C-0003 keep, C-0004 roll back, C-0005 not answered
On change C-0004: it never fired, take it out
Also: the next review can wait a week
```

- `keep`, `improve` or `roll back` is the verdict, recorded as step 4 says. Words on a change go into the `## Review` section beside the verdict line as `Your words: ...`.
- `not answered` is recorded as silence, never as a keep.
- `Also:` lines are answered in the chat, in words.
