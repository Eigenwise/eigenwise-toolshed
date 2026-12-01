# codebase-mapper

A map of your codebase that Claude Code loads by itself. The map is plain rules files in your project, so a teammate who never installed this plugin still gets it.

```bash
claude plugin marketplace add Eigenwise/eigenwise-toolshed
```

```bash
claude plugin install codebase-mapper@eigenwise-toolshed
```

## What you get

```
.claude/rules/codebase-map.md     the index: what the system is, the areas, the key flows
.claude/rules/map/<area>.md       one card per area
.claude/rules/guides/<name>.md    only when an older map held hand-written guidance: copied, never rewritten
```

The index has no `paths` frontmatter, so it is always loaded, and it comes back after a compaction. It stays under 40 lines, the last one saying how to edit a card by hand.

A card has `paths` frontmatter with the globs of its area. Claude Code loads it the first time a file in that area is touched. Cards stay under 2.5 KB. Each one records `verified-at: <commit sha>`, the commit it was last checked against.

No process runs per tool call; one background process runs at session start, after a refresh at each main turn end until the agents it started have reported (40 at most), and once more at a main turn end after a commit or a branch switch, and only where the card folder `.claude/rules/map` exists. The session hears from the hooks once, beside your first prompt after the check finished, and only when areas changed since their last check. `CLAUDE.md` is never touched.

## Skills

**`map`** creates the map. It investigates first, reading the repo itself or, for a large one, sending read-only scouts in parallel (routed to the cheap tier when Sidequest is installed, plain Explore agents otherwise). Then it proposes the areas and key flows in one message, with a recommended answer, and you confirm or correct. Only then does it write the index and cards and show you the diff. For a new project it asks two or three questions and writes a lean starting map.

**`refresh`** keeps it honest. It runs the status script and, for each card whose area changed, shows the diff since the card's stamp, compares the card's claims with it, edits the lines that no longer hold and moves `verified-at`. A card that cannot be checked that way (no usable stamp, or a diff too large to read) is re-derived from the code. It shows the diff. Both skills leave the files in your working tree and never commit. Subagents never write the map.

## What changed since a card was last checked

`scripts/map-status.mjs` needs only Node and git. For each card it counts the commits under that card's globs since a starting commit, with the files each one changed there:

```
git log --no-merges --name-only <starting commit>..HEAD -- <globs>
```

A commit that changes only dependency manifests, lockfiles or tests inside the area is not counted, even when it changes a manifest's scripts or entry point. The list is built in, with no setting: the common package managers' files (`package.json`, `yarn.lock`, `go.sum` and the like), anything under a `test`, `tests`, `__tests__`, `__snapshots__`, `spec` or `testdata` folder, and code files named like `*.test.ts`, `*_test.go` or `test_*.py`. The cost: a card that names library versions or describes the test layout can drift unseen, and a card whose whole area is such files never reads as changed.

A card has changes since its last check by every commit under its globs since its stamp that did not also change the card file, so a card changed together with its area stays fresh however it lands, by merge, squash or rebase. A refresh moves `verified-at` to HEAD, and the stamp vouches for everything before it, even before the stamp is committed. Fixing a card's wording or renaming it vouches for nothing. When the stamp is a commit that is not on this history (a branch commit that was squashed or rebased away), the check counts from the last commit that moved the stamp, so two clones agree. A commit id this clone does not hold is counted the same way, with a `reason`. A card with no stamp, or a stamp that cannot be a commit id, cannot be checked: it says why in `reason` and nothing is counted, even when an earlier commit of the card held one. One case stays hidden: a stamp from a branch commit that was squashed away, plus a teammate's change to the area made while that branch was open, reads fresh.

Because each card has its own commit and its own globs, checking one card never vouches for another.

A card with commits also carries what the fast check needs, so nobody has to guess: `since` (the commit to compare from), `diffStatCommand` and `diffCommand` (`git diff [--stat] <since>..HEAD -- <its paths>`, with the card's patterns written as git pathspecs). Both are null for a card with more than 12 patterns. The `status` value stays `stale` in the JSON for a card with changes and for one that cannot be checked; `changed` and `unusable` count the two, and the line says each in its own words.

The check runs from the folder that holds `.claude`, found by walking up from the working directory (or `--root`) to the git top level, so a project in a subfolder of a larger repository is judged by its own commits.

It also reports cards whose globs match no file, cards with a `./` pattern (the host never loads it, and nothing is counted for it), cards over 2.5 KB (`oversize`, the same on every checkout whatever its line endings), and cards whose index file `.claude/rules/codebase-map.md` is gone (`indexMissing`). The one-line summary names each of these, so a map with any of them never reads as up to date.

```
node plugins/codebase-mapper/scripts/map-status.mjs            # JSON
node plugins/codebase-mapper/scripts/map-status.mjs --line     # Codebase map: 2 of 7 areas changed since their last check. /codebase-mapper:refresh checks them.
node plugins/codebase-mapper/scripts/map-status.mjs --root <dir>
```

The check hands each pattern to git as a glob pathspec, so negation is not read. Braces are: Claude Code expands them, and the check does the same before git sees the pattern, so `src/**/*.{ts,tsx}` is checked as `src/**/*.ts` and `src/**/*.tsx`. Braces with no comma inside stay as written, and so does a pattern that would become more than 256 patterns. Claude Code reads a card's paths from the folder that holds its `.claude` folder, and the status check reads them the same way: a name with no slash (`README.md`, `*.md`) loads at any depth, and a leading slash (`/README.md`) means that top folder only.

## The session line

The plugin's hooks run in-process from one module: at session start, at each prompt, at every skill's start (acting only on this plugin's refresh) and at each main turn's end. At session start, where the card folder exists, it starts the status script in the background, never waiting for it, so the session opens at normal speed. If any area changed since its last check or any card is over 2.5 KB, it pins one line under the prompt, for example `Codebase map: 2 of 7 areas changed since their last check. /codebase-mapper:refresh checks them.`; the other findings wait for `refresh`. When areas changed, the session reads one line naming up to three of them (the script lists the rest) beside the first prompt you type after the script finished, so it can offer a refresh before working there. A prompt before that goes in without it, later prompts and a session that draws nowhere (`claude -p`) get nothing, a `/codebase-mapper:` command drops it, and nothing writes a file. The line under the prompt is computed when the host starts the session's process (a launch, a resume from the command line, a plugin reload; resuming or clearing a conversation inside a running session computes nothing), and after a refresh at main turn ends: while an agent the refresh started still works or has just finished, then at the first quiet one and one more, 40 at most; only the newest computation sets it, and with nothing to say, or when the script fails, it is cleared. The session's line is a snapshot of the session start and is not told again, also not after a cleared conversation. A commit or a branch switch is seen at the next main turn end: the hook reads the checkout's current commit from the files under `.git` (a linked worktree's `.git` file and a detached head included; nothing is done when they cannot be read), and only when it differs from the commit the line was last computed for does it run the status script once and update or clear the line. A turn with the same commit starts no process. Nothing is read on a tool call.

## In a team

The map is committed like code. Everyone who clones the repository gets it, with or without this plugin, because Claude Code loads rules files by itself.

- **Who keeps a card up.** Whoever changes an area checks that area's card in the same change, the way they would update a test: compare the card with their own diff (`git diff <verified-at> -- <its paths>`), edit any line that no longer holds, and move `verified-at` to `HEAD`. With the plugin `refresh` does the same for cards that changed under someone else. The card is loaded while they work there, so an agent sees it next to the code. A stamp is never moved on a card nobody checked.
- **When.** In the change that makes the card untrue. A card changed in the same commit as its area reads fresh once that commit lands, by merge, squash or rebase.
- **Nothing forces it.** No hook holds up a commit or a turn over a changed card. The session line only says how many cards changed since their last check, and only to people who have the plugin. A card nobody kept up stays a few commits behind until someone works in that area again.
- **Conflicts.** Different areas never conflict: each card is its own file. Two people who refresh the same card do, at least on its `verified-at` line. The way out is to take either side and refresh that card.

## What it does not do

No acknowledgment line, no Stop hook, no per-turn documentation check, no hash manifest, no automatic refresh. The map changes only when you ask for a refresh and say yes to the diff.

## Moving from an older map

Where `.claude/.codebase-info/` exists and this map does not, the first session in that project says once that the older map is not used and that `/codebase-mapper:map` builds a new one from it. When Quartermaster is installed it says it instead.

Older versions kept the map in `.claude/.codebase-info/` and injected it with hooks. Run `map` in that project. It reads the old documents as source material, checks what it uses against the code, and writes the new index and cards. It then asks whether to delete `.claude/.codebase-info/`, and removes it only on a yes. Not everything in an old map describes code. A style guide, a how-to or an evaluation guide that someone wrote by hand never goes on a card, because `refresh` rewrites a card from the code and would erase it. `map` copies each such document to `.claude/rules/guides/<name>.md`, in its own words, with `paths` for the files it is about, and `refresh` never touches that folder. Lessons and incident notes go to your memory when the map is your own, and into a guide when git tracks the map, so the team keeps them. `map` ends by listing every old document and where it went.

Where git tracks the old folder, the map is the team's, so move it for everyone in one commit: the new index and cards and the old folder removed. The plugin key in the committed settings needs no edit: keep it for `map` and `refresh`, or take it out. The cards are plain rules files, so they load with the plugin off or never installed. Until that commit merges, a teammate on this version has no map, and one person's own copy drifts from the team's. After the merge a teammate needs to install nothing. A branch that still edits a file in the old folder gets a conflict when it merges the move, and puts that fact on the card instead.

## Check it

From a checkout of this repository. An installed copy has the same script in its install folder, and the skills run it for you.

```
claude plugin validate plugins/codebase-mapper
claude plugin test plugins/codebase-mapper
node --test plugins/codebase-mapper/scripts/map-status.test.mjs
```
