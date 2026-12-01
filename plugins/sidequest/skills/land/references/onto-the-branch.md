# Onto the branch, without a remote

Another session can commit on the same branch while you land, in the same checkout, and neither of you knows. Looking at the branch's head and then merging always leaves a moment between the look and the merge, so the branch moves only in one step git does as a whole, and git refuses it when the branch moved:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/advance-branch.mjs" --branch=<branch> --seen=<the sha step 2 noted> --result=<landing head sha>`

Run it alone and exactly as written, from the main checkout, after the verify passed on the landing branch. `--seen` and `--result` are full commit ids (`git rev-parse <landing branch>` gives the second). A branch name or a short id moves with the branch and protects nothing, so the script does not run with one. It only ever fast-forwards: the landing branch has to hold the head you noted.

- **Checked out somewhere** (the main checkout, usually): git's own fast-forward runs in that checkout. Its uncommitted changes stay, and git refuses when they would be overwritten.
- **Checked out nowhere**: git writes the branch only while it is still at the head you noted.

It first looks for a rebase, merge, cherry-pick, revert or bisect in progress in any checkout of the repository that concerns the branch, and moves nothing while there is one.

Exit 0 prints the sha the branch is at now: that is the one you record.

Every run ends with one line of JSON: `outcome` (`advanced`, `moved`, `behind`, `git-could-not` or `not-run`), `branch`, `seen`, `now`, `result` and, when git or a checkout said something, `message`. Read the exit code and that line, not the wording above it.

## What each exit means

Nothing is changed by any exit but 0.

### Exit 1, first line `<branch> moved under the landing:`

The branch is at another head than the one you noted. The script prints both heads and the commits that arrived on it. The same exit says the result does not hold the head the branch is at (`outcome` `behind`), and that one has no arrived commits to list.

1. Say it to the person in one line: both heads and those commits, as printed.
2. Merge the new head into the landing branch, in the landing's worktree: `git merge --no-ff <new head>`.
3. Verify again, as step 4 says. Red: `When something goes wrong` in the land page, with the new head as the base. The branch stays where the other session left it.
4. Note `landing from <branch> at <new head>` on each ticket, and run the script once more with `--seen=<new head>` and the landing branch's new head as `--result`.

A second refusal stops the landing: the landing branch stays as it is, verified, and you say so with both heads. What comes next is the person's.

### Exit 3, first line `git could not move <branch>, which is still at <sha>.`

The branch did not move. There is no new head to merge. Never run the script again as if the branch had moved: it will say the same until the checkout is looked at. The second line says why, and `message` carries it:

- git refused: a lock held on the index or on the branch's ref, a merge or cherry-pick in progress, or uncommitted changes that the move would overwrite. Those changes are someone's work in progress: name the files and stop there.
- a checkout is in the middle of a rebase, merge, cherry-pick, revert or bisect that concerns the branch: the line names the folder and what it is doing.
- the branch is checked out in a folder that no longer exists: prune the worktree record (`git worktree prune`) or tell the person which folder it was.

Say which in one line with the folder or file named, leave the landing branch as it is, verified, and stop. Once the person says the checkout is clear, run the script as before with the same `--seen`.

### Exit 2: the script did not run

A part is missing, the branch is not a local one, or `--seen` or `--result` is not a full commit id of a commit here. Read the line and correct the call.

Never force, reset, rebase or cherry-pick that branch, never pull or merge into it, and never drop the commits that arrived.

## With a remote

Nothing here changes the local branch. The landing pushes its own branch, never forced, and the pull request is merged on the host, which merges onto the base as it is at that moment and shows what is in it.
