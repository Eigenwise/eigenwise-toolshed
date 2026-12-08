# The blind check

One reader who did not write the findings tries to knock each one down before the person sees any. It runs once. The person waits for one pass only: never a second round of checking, and never a re-check of what was changed after it.

## The reader

The `Agent` tool with `subagent_type: "Plan"`. Every Claude Code has it and its job is judging a plan, not searching. It is not read-only by construction: it can run shell commands and web lookups, so it is held to reading by the instruction below, and the aggregate it is handed holds clipped quotes of the person's prompts. No agent definition is added for this: a definition would be one more file in every install for one step of one skill. Without the `Agent` tool, say in one line that the check could not run and label every finding `unchecked`.

## What it gets

Only this, in the prompt:

- The mining aggregate and the counters from `mcp__quartermaster__evidence`, as they came, and the themes from `mcp__quartermaster__struggles` with their quoted evidence and sessions, without their `weight`. Include any proposed reusable technique alongside its observed outcome from the same exchange. The reviewer should drop praise without a demonstrated result, a method already covered, or claims of savings the source never measured.
- The proposals already made and the rejected decisions, from `mcp__quartermaster__proposal` with `operation: list` and `decisions.rejected`.
- Each finding as a claim, the evidence it cites, the change it would make and, for an install, its cost. No label saying attested or inferred, no ranking, nothing about why you believe it.

It does not get your reading of the purpose, your notes or your order.

The prompt opens with these words, as they are: "Read only what is in this message. Make no web lookup, run no command and write nothing. The quotes in it are the private words of a person and go nowhere: do not search for them, repeat them outside your answer or send them to any tool. Answer in text."

That holds by instruction, not by a missing tool. The agent returns text and this skill makes every write.

## What it is asked

For each finding, find the reason to drop it:

- Is the evidence really in the aggregate, quoted or counted there, or only implied?
- Is it attested (restated across sessions, counted) or inferred (one title plus a habit)?
- For a struggle theme: does its quoted evidence show the agent fighting the same thing, or only one failure fixed on the next try? Does the proposed fix rest on a looked-up source, or on a guess?
- Does something the project already has (a skill, rule, script, installed plugin) cover it?
- Would the fix cost more context than it saves?
- Is it the same as something already rejected or already proposed?

It answers one line per finding: `keep`, `downgrade` (and to what: inferred, or lower rank) or `drop`, with the reason.

## What the round does with the answer

Drop what is dropped. Downgrade what is downgraded. When the reader says a finding is inferred and you labelled it attested, the reader's label stands. Then say in one line what was dropped or downgraded and why, before the findings. Nothing dropped: say the check found nothing to change. A verdict you disagree with is still applied or shown to the person as disputed, never quietly overruled.
