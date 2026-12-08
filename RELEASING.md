# Releasing

The Toolshed lives on `main` of `Eigenwise/eigenwise-toolshed`, under the marketplace name `eigenwise-toolshed`. The `v1` branch holds the earlier version and is not maintained.

Work happens on short branches in a private working checkout and is checked there. A release is a pull request to `main` that bumps a version: its branch holds the published tree as one commit on top of `main`.

## Where the version lives

In `plugins/<name>/.claude-plugin/plugin.json`, and nowhere else. The marketplace file carries no version, and `tests/structure.test.mjs` fails if one appears. Claude Code keeps users on their cached copy until that version string changes, so a change that should reach people needs a bump.

## What a release is

A pull request to `main` that bumps the version in `plugin.json`. Its message is the changelog: what changed for someone using the plugin, in plain words. There are no fragment files, no changelog file to edit, no release branch, no sync-back branch and no second run of CI.

Bump by hand. Patch for a fix, minor for something new, major when a user has to change something they did.

`research/`, `.sidequest/`, `maintainer/` and `OVERVIEW.md` are working notes, this project's own board, the maintainer's own release tools and the status page, and they stay in the private working repository. The published tree is built from the working tree without those four, and the pull request carries that tree. A search of that tree for private names and paths runs before the pull request is opened and has to print nothing.

`maintainer/release-to-main.sh` builds that tree and stops before any push. It takes the private commit, a label and a file with the commit message, which is the changelog. A label is used once. It works in two clones that are made once and kept: a clone of the public repository whose push address is disabled, and a clone of the private working repository whose `main` is pointed at the private commit that is level with the public `main`. `REHEARSAL_SCRATCH` names the folder that holds the first, `REHEARSAL_REPO` the second. If they are gone, make them again the same way. The script checks that the private commit is built on that `main`, builds the release as one commit on top of the public `main`, runs the search, the repository tests and `claude plugin validate`, and prints the tree's hash.

Then, from a clone that can push: fetch the `release-<label>` branch from the first clone, check that its parent is the public `main` and its tree has the printed hash, push it, and open the pull request with the message as title and body. After the merge, check that the merged tree has the same hash, tag each bumped plugin (below), and refresh the marketplace with `claude plugin marketplace update eigenwise-toolshed`. `maintainer/update-installed-plugins.mjs <log file>` then updates every install on the machine, and `--dry` shows first what it would do.

## Tags

After a release, tag each bumped plugin from a clean checkout of `main`:

```bash
claude plugin tag plugins/<name> --push
```

The command checks that `plugin.json` and the marketplace entry agree, then creates the `<name>--v<version>` tag. Use `--dry-run` first if unsure.

## Dogfooding needs no release

A marketplace added from a local folder loads plugins in place. Add this checkout as a marketplace, enable the plugin, edit a file, reload plugins in the session. The edit is live. Cut a release only when other people should get the change.

## Before a release

A change to a pane view is looked at with `maintainer/see-the-pane` in a running session before its release note is written, and the note says so when it was not.

```bash
node scripts/check.mjs
```

It validates and tests every plugin, runs the repository tests, checks that shared files are in sync, and prints the budget table. CI repeats the node tests and the sync check and runs this check with Claude Code pinned to `CLAUDE_CODE_VERSION` in `check.yml`. A push runs Linux only, and a newer push cancels the run of an older one. Windows runs when asked for, once per batch and before a release, with `gh workflow run check.yml`. On a Windows machine `node scripts/check-as-the-runner.mjs` runs the same check under the Windows runner's two conditions that a local run misses (the temp folder reached through another spelling than git answers with, and git converting line endings), so it can be repeated with or without CI. Until its CI run has finished a batch is "checked locally, not confirmed on CI". Types are measured only where `.types/claude-code.d.ts` exists (copy it from the `types/` folder of Claude Code's plugin-authoring skill, and a linked worktree takes the main checkout's copy by itself); without it the check says `types not measured` and still passes, so CI never measures types. A separate `host canary` workflow runs it on the newest Claude Code and is never a required check: when it goes red, fix the mod, then raise the pin.

The check also waits for a `clean-room` job, and `check-complete` is the one required check on `main`. `node scripts/clean-room.mjs [source]` installs every plugin of this tree from the marketplace into an empty Claude config, then runs `claude plugin validate` and `claude plugin test` on the installed copies. CI points it at the checkout on every event, because that is the code under test. Pass `Eigenwise/eigenwise-toolshed` as the source to try what a user gets.
