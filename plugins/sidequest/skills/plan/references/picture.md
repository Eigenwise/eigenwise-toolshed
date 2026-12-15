# A picture, and their corrections to it

A substantive discussion starts with the picture, by default: a feature or a problem whose change runs through more than one place, moves a boundary, or has more than one way to go. Nobody has to opt in or type a command. That first picture is the problem as you understand it after reading the code and reproducing where you could: today's path as traced, what is evidence and what is still unknown, and one possible way forward, said to be provisional. It is there to be discussed and redrawn together before any approach is chosen; tickets, checks and the question to build come only after that. Also draw whenever they ask (a picture, a diagram, "show me"). Never as decoration: a change in one place with nothing to choose gets none and stays fast, and someone who said they want text or code only gets that.

The picture is today beside what is proposed, on one canvas, around one real example. Write it into the story's `analysis` under its own heading, with what is true of this change in place of every line below; a plan with no story yet gets its story first (section 2). Leave out a line with nothing to say.

```markdown
### Canvas
- Current: Viewer -> Album membership check -> Photo
- Proposed: Viewer -> Shared link check -> Photo
- Provisional: one way it could go, nothing is chosen yet.
- Example: someone with the link opens the album in a private window, until the owner revokes it.
- Evidence: seen in `canOpenPhoto`, which only knows members; the failing request was reproduced.
- Data: the link's token travels in the address and is looked up on every request.
- Permissions: read only, and thumbnails take the same check.
- Tradeoff: one more lookup on each request.
- Unknown: which caches can still serve a copy after a revoke.
- Rollback: switch link access off; albums and photos are untouched.
```

`Current` and `Proposed` are the two lanes, steps separated by `->`, at the level the person talks at: when they say one level higher, or no function names, redraw it there. The other lines carry what boxes cannot show.

## Where to draw

- Check the session's tools and available artifact templates. When the person has chosen artifacts or asked to use a whiteboard and the project permits hosted content, prefer the editable Whiteboards template. In Desktop use Claude’s native diagram surface. Look up the Whiteboards type in this session, inspect its description, then create from that type or reopen the board for this story. Never hard-code a template ID. Check capabilities in both Desktop and the terminal. The terminal can give them the board link to open in their browser. Draw only the agreed material, keep the same board for revisions and leave sharing alone. Keep private excerpts and raw records local.
- Read the board again before redrawing. If you cannot see their latest edit, ask what moved. Never assume a live connection or overwrite an unseen change. Record the agreed version on the story.
- Otherwise use the local interactive page (`references/where-plans-show.md`, `page`). Even with questions in a pane or chat, link the drawing at the first stop. They can choose a box, edit the step and paste their correction back. Regenerate the page after a revision. Never upload that local page or draw diagrams with typed characters.

Someone who would sooner read code gets the same comparison as code: the lines as they read today in `excerpts`, and beside each lane the lines that would change. The facts, the unknowns and the rollback are the same in either view.

## Their corrections

A correction comes as words in the chat, a sketch or a screenshot they paste, or a lane they changed on the page (`Correction to Proposed flow: ...` in the block they paste back). All count the same, and a changed box or boundary is a redesign, never a relabel:

- Read their version first, then write the lane as they gave it, step for step. Their edit stands: never redraw over it, and never put back a step they took out.
- Look into the code before answering: what their change moves, in which files and lines, and what now has to exist that did not.
- Say which earlier decisions still hold and which their change reopens, by name. A reopened one goes back into `questions`; one that holds is left alone and never asked again.
- Record what they changed as a decision decided by `human`, in their words, redraw the canvas and the page from it, and ask the next real questions it opens (`references/rounds.md`).
- Where you think the edit breaks something, say so with the evidence and ask. Their version stays on the canvas meanwhile.

A correction is never a yes, also when it arrives beside one: the page leaves the yes out of a block that carries a correction. A sketch of theirs is a contribution to the design, never approval of it.
