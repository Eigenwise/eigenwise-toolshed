---
name: review
description: Judge Quartermaster changes already applied, from the evidence since. Use to decide keep, improve or roll back, or when asked whether a change helped.
---

# Review

For each applied change, read whether anything used it since, then put a verdict to the human only where the evidence says something. A change nobody used is a failed trial. Retiring it is a normal outcome.

Quartermaster offers a change for review after three worked sessions if its proposal still has no verdict. Claude hears the offer beside a first prompt, and `/quartermaster` shows a Review button. When someone answers for one change and leaves another open, the unanswered one stays eligible for the next offer. A person can also ask for a review at any time. When the person says no to the offer, record it with the proposal tool's `round-later`.

## 1. Gather

Call `mcp__quartermaster__proposal` with `operation: list` and keep the proposals in status `applied`, `loaded` or `exercised`. Read each one in full with `operation: list` and its `id` for `evidence`, `expect`, `baseline` and any earlier review in its body. Skip a change for which the person already gave a verdict, including one in an older review note. Leave out every proposal with no fingerprint in its evidence (none, or only `found-installed:`): those are setup's records and changes asked for directly. When the person names a change, review it on request. For each one kept or named, read the change record in `.claude/quartermaster/changes/C-<n>/change.json` (the `created` time is when it landed).

Call `mcp__quartermaster__evidence` with `since` set to that `created` time for the counts after it landed: skills exercised, command prefixes typed by hand, failures, denials.

Without the tools, read the same files directly and run `node "${CLAUDE_PLUGIN_ROOT}/scripts/mine.mjs" "${CLAUDE_PROJECT_DIR}"` for counts. Its counts cover a whole window, so say when you cannot separate before from after.

## 2. Place each change on the ladder

`applied → loaded → exercised → useful`

- **applied**: the files still hold the change. If someone edited or reverted them since, say so and stop there for that change.
- **loaded**: the skill, rule, plugin or setting is visible in this session.
- **exercised**: used after the change landed. A skill was invoked. A rule's `paths:` were worked in. A permission's command ran without a prompt. A script was run.
- **useful**: the `expect` count moved the right way from its `baseline`, per session or per day.

Move each proposal up to `exercised` as evidence allows with `operation: update` and `status`, one rung at a time. Record `useful` in step 4 when the person accepts a keep.

Fewer than three sessions since the change is too early. List it as waiting and ask nothing.

## 3. Ask only where there is evidence

- **Exercised, check moved the right way**: recommend keep.
- **Exercised, check flat or worse**: recommend improve, with one line on what to change, or roll back.
- **Never exercised after enough sessions**: report a failed trial and offer rollback.

Where to put them to the person is theirs to choose: call `mcp__quartermaster__proposal` with `operation: show-in`, and `references/show-the-review.md` has the pane, the chat and a page they answer on. In the pane, ask each as one question with your recommendation first, worded so "yes" accepts it, batched through the question tool, recommended option first.

## 4. Record and act

For each answer, append the counts and the person's choice to that proposal body with `operation: update`. Preserve its earlier notes. End the section `## Review, <day>` with the line `Verdict: keep.`, `Verdict: improve.` or `Verdict: roll back.`. The review offer and How the work went in `/quartermaster` both read that line. For an unanswered change, leave the verdict line out. An interrupted review or a recommendation alone leaves the change open.

- **keep**: move it to `useful` if it is not there yet.
- **improve**: draft one new proposal (usually `skill-improvement`) on the same target, with the evidence of the change it improves, or, when that has no fingerprint, one of its own as the resupply skill's step 4 says, so it is reviewed in its turn. It goes to `/quartermaster` like any other.
- **roll back**: `operation: rollback` with `id`. It restores each recorded file that still holds what the change wrote, and names the files the change created; delete those. A file edited since is left alone and named with the difference: tell the person and undo it by hand. A plugin rollback also needs `claude plugin uninstall <name> --scope <the scope the change recorded>` (`local` in a team project, as outfit installs), run after the rollback: run first, it edits the settings file and the rollback leaves that file alone.

End with one short line per change: id, rung, verdict or "waiting".
