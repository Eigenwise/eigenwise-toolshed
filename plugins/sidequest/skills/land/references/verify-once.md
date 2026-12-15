# The full verify runs once per candidate

The project's whole suite is the slow part of landing, so it runs through one script that remembers what it saw:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/verify-once.mjs" --command="<the verify command>" [--stage=<name>] [--environment=<NAME>]... [--also=<path>]... [--ignore=<path>]... [--again]
```

Run it from the checkout you verify in, with the command written for the shell you run it from: it is handed to that shell (bash under Git Bash and on Unix, otherwise the system's own). A candidate is the exact tree in that folder (committed, uncommitted and untracked files git does not ignore), the command, the stage (`final` unless you name another) and the platform. Give `--environment=<NAME>` for a variable that changes what the suite tests, and `--also=<path>` for a file git ignores that the suite reads: a change in either is a new candidate. Its records sit in the repository's own git folder, shared by every worktree and session and never committed. Deleting them only costs a run.

It ends one of these ways, and prints which:

- `passed` or `failed`: it ran, and the exit code is the command's own. Read it unpiped.
- `covered`: this same candidate was already seen green, so nothing ran. Note `verify pass:` with when it was seen; a second landing, a checkpoint nothing changed for and another session all end here.
- `joined`: another session was already running this candidate. No second process started, and the result is that run's, with its exit code.
- `still-running` (exit code 4): that other run has not ended after three hours. Not a result. If it is gone, delete its claim file as the answer says and run again.
- `not measured` (exit code 2): no git repository, or a submodule holds uncommitted changes of its own, which the tree cannot name. Commit them there first.
- `stale` (exit code 3): the tree changed while it ran, and the answer names what changed. Never a pass. When someone's edits changed it, bring every pending change in first, then run it once more, so several changes cost one run. When the command itself wrote those files (a report, rebuilt output), they belong in `.gitignore`, or pass `--ignore=<path>` for each: they are then no part of the candidate.
- `failed-before`: it failed on this same candidate before. Read that failure and find the cause first; `--again` runs it once more when the cause was outside the tree (a service that was down, a flaky test the project's own rule says to retry).

What never counts as the final proof: a result for another tree or an older branch, another stage, a run that matched no test or skipped the suite (rule 2 of the skill), or part of the command. The project's own CI and its clean-environment checks still run where the project asks for them: this script replaces none of them.

When the only thing that shows a bug is the whole suite, capture it once with `--stage=baseline` on the tree before the fix, then look for a narrower check that fails the same way and build against that.
