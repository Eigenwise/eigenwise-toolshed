# Play back, then publish

Never skip it. The playback carries no open question: one found while writing the tickets is one more round first (`references/rounds.md`). Once answered, say in a line that you are writing the tickets, then file them in two `mcp__sidequest__ticket` calls so no id is guessed: one patches the story (destination, decisions with your defaults, proof and delivery, out of scope, `awaitsYes: true`) and creates every ticket under it, `ready`, its own text with its technical plan (Play them back, `references/slicing.md`); the next sets `blockedBy` from the first reply's ids. Where the reply asks for the playback in the chat, one message, in this order, each item a line one word changes:

1. The destination.
2. What you took by default, a line each; nothing they just answered is said again.
3. The engineering choices, a line each with its reason: what it reuses, where each rule lives, what code checks and where a person or a model judges.
4. How it is proven on the real thing, and where it ends: a branch, a PR or an earlier delivery rule.
5. How it gets delivered.
6. With a `before building:` line in the `planning` view: whether you would do that step for work of this size. Never pick it with nobody here; it is done after the yes.
7. The ticket blocks the reply gave, as they are, then who does what.
8. The question: are the plan and slicing right?

In the same message, for one ticket too, start the blind pass on the ticket text (`references/blind-passes.md`); when it returns, add only what it changes; a gap only they can settle is never filled in: one more round, then the playback again.

An approval the project's rules ask for before a commit or a push comes in `land`, after the build.

That yes is the only one, and no ticket of the plan starts before it. These are not it: words that took a round's recommended answers, a correction to the picture, and a reply that corrects the plan (patch the tickets, play back what changed, ask again). "You decide" never skips the slicing or this playback, and typed at the playback it is not the yes: it hands over the design, never the go-ahead. Say what you took and ask the one question again.

A yes pressed on the board with words in its change field never reaches you as a yes: the board sends those words as a correction. A yes can carry answers: on a decision still open, words on a ticket, or a dropped ticket (`drop 2` on a line of its own). First check them: one you cannot simply apply (a decision not A, a decision answered in their own words with no letter such as `none of these`, words that change the plan, a ticket that needs a dropped one) makes the yes a correction, and nothing is published; a drop whose words contradict it is asked about once. Otherwise publish in one call: patch the story `awaitsYes: false` first; append each answer on a decision; `drop` each dropped ticket and `note` it with its own part of the yes; patch each ticket with words. Load the `run` skill and go. With the project's own step, publish behind its hold as `references/before-building.md` says; nothing starts.

After that yes, never ask a go-ahead question again. Dispatch, retries and the PR are yours, and the merge when the `land` skill says it is. A checkpoint, or the hold of a step before building, is the one planned stop.
