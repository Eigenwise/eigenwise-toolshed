# Where a plan is shown

The person reads what a plan has to show (the approaches, the open decisions, the playback) in one of four places, picked once per project and kept as `showPlansIn` in the settings of `.sidequest/board.json`:

- `pane`: the side pane next to the chat, where they pick and send without leaving it.
- `page`: one HTML file on this machine they open in a browser, pick and type on, then paste one block back.
- `artifact`: the same page, kept by Claude's service outside this machine, so it opens anywhere. Only on their pick.
- `chat`: plain text in the chat.

## Asking once

The `planning` view's `showPlansIn` line says which it is, or that nobody asked yet with the question to ask in its own words (a session where no pane draws leaves the pane out). Where a pane draws, nothing is asked: plans show there, the first message of a plan says the one quiet line, and nothing is written until they name a place. Where none draws, ask it once, last in your first message with the plan's first questions (section 2), never on the story. The question is never a stop of its own. A plan with no other question for the person takes the default the line names (the side pane where one can be drawn, else the chat), says the one line about it and goes on, with nothing written and nothing waiting. Write their answer into the setting yourself and confirm it in one line. Never ask again. Where nothing is stored but Quartermaster published a place for its rounds, the line says the place is followed, not stored: do not ask, and never write it into `board.json` as their answer. An artifact they chose for rounds is followed as a page, never as an artifact, and the line gives the one sentence to say once about it. Their own answer here wins. An artifact leaves the machine, so it is only ever what they answered to this question or asked for in words.

## Changing it

They change it by saying so, at any time, in any words for it (page, html, web page, artifact, sidebar, side pane, pane, board, chat, text), and only when they are talking about where things are shown, never because the word page or chat appears in a request about their own code. Write the new value as exactly one of the words `pane`, `page`, `artifact` or `chat`, confirm in one line, and show what is open in the new place. Every showing carries one quiet line saying where it is shown and what to type to change that: the pane and the page draw it themselves, and a reply that hands you the chat text or a page ends with it. Say it once a showing, never more.

## Where the picture goes

Where a plan's picture is drawn is its own setting, `drawPicturesOn` (`whiteboard` or `page`), and this one never decides it: wherever a person reads plans, the picture follows its own setting and default. `hostedPictures: false` in `.sidequest/board.json` keeps pictures on this machine for whoever uses that board file, whatever their own setting says, and for a whole team only where `.sidequest/` is committed. How it is decided, the one line said the first time and how a person changes it: `references/picture.md`.

## Showing it

Every stop of a plan is written to its story first, as sections 2 to 5 say, and the chat does what the reply hands you: it already follows the setting. A question lives in one place: the chat points at it, and only where plans show in the chat is it typed there.

- `pane`: two sentences and the pointer the reply gives.
- `chat`: the text the reply gives, as it is.
- `page`: write it with `node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-page.mjs" <story id> <project folder>`, with `--no-pane` added when the reply says this session draws no pane. It prints the file's path, inside `.sidequest/pages/`, a folder that keeps itself out of git. Give the person that path as a link and say in one line that their picks and words come back by pasting the block at its bottom. Never publish it or upload it anywhere.
- `artifact`: the same command with `--artifact` (and `--no-pane` on the same condition), then hand that file to your own tool that publishes a page, and give them its link. The plugin and the script never publish anything. With no such tool in this session, give them the file's path instead and say in one line that it stays a page on this machine.

On a page or an artifact, write the page again after each write that changes what it shows.

## Reading the answer back

The block they paste is the shape the chat already takes: `yes` at a playback, `1A` or `2B` per decision, `drop 2` on a line of its own. With one question open a letter alone is the answer (`B`), and `1B` reads the same. Words they typed in a box are prefixed by the page: `On decision 2: words` or `On ticket 3: words` for an item, and `Also: words` for the rest. Only a line with no prefix is a pick or a yes; a `yes`, `1A` or `drop 2` after `Also:` or `On ticket 3:` is a remark, never an answer. On a plan whose picture has two lanes, a lane they changed comes as `Correction to Current flow: steps` or `Correction to Proposed flow: steps`, and a block that carries one never carries a yes: `references/picture.md`. A correction to another line of the picture comes as their words after `Also:`. Read the rest as if they typed it.
