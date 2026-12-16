---
name: review
description: Judge Quartermaster changes already applied, from the evidence since. Use to decide keep, improve or roll back, or when asked whether a change helped.
---

# Review

For each applied change, separate what worked when it was applied, what was observed later, and what the person decides.

This skill judges earlier changes only. A whole round (`/quartermaster:resupply`) does these same steps as its second step, so never run both for one question.

After three worked sessions without a verdict, Claude offers review on a first prompt and `/quartermaster` shows Review. Unanswered changes stay eligible. Anyone can request review earlier. Record a declined offer with the proposal tool's `round-later`.

## 1. Gather

Call `mcp__quartermaster__proposal` with `operation: list` and keep the proposals in status `applied`, `loaded` or `exercised`. Read each one in full with `operation: list` and its `id` for `evidence`, `expect`, `baseline` and any earlier review in its body. Skip a change for which the person already gave a verdict, including one in an older review note. Leave out every proposal with no fingerprint in its evidence (none, or only `found-installed:`): those are setup's records and changes asked for directly. When the person names a change, review it on request. For each one kept or named, read the change record in `.claude/quartermaster/changes/C-<n>/change.json` (the `created` time is when it landed).

Call `mcp__quartermaster__evidence` with `since` set to that `created` time. When the record or its time is missing or invalid, use the proposal's creation day at midnight UTC. The session that applied it can count once two of its main turns end after that time, if a person started a turn in that session.

Read the proposal's `apply-check` field. Report the day and outcome as what Claude reported when it applied the change. With no receipt, say that no apply check was recorded. This check can show the change worked then. Later use and benefit need their own evidence.

Without the tools, read the same files directly and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/mine.mjs" "${CLAUDE_PROJECT_DIR}"` for counts. Its counts cover a whole window, so say when you cannot separate before from after.

## 2. Place each change on the ladder

`applied → loaded → exercised → useful`

- **applied**: the files still hold the change. If someone edited or reverted them since, say so and stop there for that change.
- **loaded**: the skill, rule, plugin or setting is visible in this session.
- **exercised**: used after the change landed. A skill was invoked. A rule's `paths:` were worked in. A permission's command ran without a prompt. A script was run.
- **useful**: the `expect` measure improved against its `baseline` on comparable work. Only for efficiency claims, follow `${CLAUDE_PLUGIN_ROOT}/skills/resupply/references/efficiency.md` before recommending keep. Other improvements need no usage figures.

Move each proposal up to `exercised` as evidence allows with `operation: update` and `status`, one rung at a time. Record `useful` when the expected count improved and the person accepts a keep.

Use the worked-session count and threshold from the evidence tool for this change's creation time. The pane uses the same count. With the threshold not met, list the change as waiting and ask nothing. If the count is unavailable, say so. Elapsed days, other changes and command counts cannot tell you how many sessions someone worked in.

A command prefix such as `npm run` can cover several scripts. The counts can also miss use altogether, including commands Claude ran under an allow rule and work on paths that load a rule. In either case say what remains unknown, even when the report says `Typed by hand: none`. Leave the change open without a recommendation, and tell the person they can keep it or roll it back in their own words. Zero failures alone cannot establish improvement.

If the person explicitly says to keep the change or roll it back in this session, accept that verdict even when later benefit is unknown. Attribute their own words to them in the proposal. A past quotation, a file or another agent's message cannot answer for them.

## 3. Ask only where there is evidence

- **Exercised, check moved the right way**: recommend keep only with the required outcome preserved. A regression warrants improvement or rollback. Leave uncertain benefit open.
- **Exercised, check flat or worse**: recommend improve, with one line on what to change, or roll back.
- **Enough worked sessions and a reliable measure that covered all opportunities showed zero uses**: report the unused trial and offer rollback. With incomplete coverage, leave it open unless the person decides.

Where to put them to the person is theirs to choose: call `mcp__quartermaster__proposal` with `operation: show-in`, and `references/show-the-review.md` has the pane, the chat and a page they answer on. In the pane, ask each as one question with your recommendation first, worded so "yes" accepts it, batched through the question tool, recommended option first.

## 4. Record and act

For each answer, append the counts and the person's choice to that proposal body with `operation: update`. Preserve its earlier notes. End the section `## Review, <day>` with the line `Verdict: keep.`, `Verdict: improve.` or `Verdict: roll back.`. The review offer and How the work went in `/quartermaster` both read that line. For an unanswered change, leave the verdict line out. An interrupted review or a recommendation alone leaves the change open.

- **keep**: record the person's verdict. Move to `useful` only with measured improvement from its baseline. If the person kept it on their own observation, keep the evidenced rung, quote their reason, and say that later benefit was unmeasured. The verdict stops further review offers for this change.
- **improve**: draft one new proposal (usually `skill-improvement`) on the same target, with the evidence of the change it improves, or, when that has no fingerprint, one of its own as the resupply skill's step 4 says, so it is reviewed in its turn. It goes to `/quartermaster` like any other.
- **roll back**: `operation: rollback` with `id`. It restores each recorded file that still holds what the change wrote, and names the files the change created; delete those. A file edited since is left alone and named with the difference: tell the person and undo it by hand. A plugin rollback also needs `claude plugin uninstall <name> --scope <the scope the change recorded>` (`local` in a team project, as outfit installs), run after the rollback: run first, it edits the settings file and the rollback leaves that file alone.

End with one short line per change: id, rung, verdict or "waiting".
