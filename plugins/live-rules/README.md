# live-rules

Write and check project rules, and keep them in front of Claude. Claude Code loads `.claude/rules/` on its own. This plugin is the authoring and audit side, plus a small in-process hook that tells Claude when each prompt rule applies and puts path and prompt rules back after a compaction. The hook starts no process.

```bash
claude plugin marketplace add Eigenwise/eigenwise-toolshed
```

```bash
claude plugin install live-rules@eigenwise-toolshed
```

It needs Claude Code 2.1.333 or newer.

## What you get

| Part | Does |
| --- | --- |
| `add-rule` | Turns "from now on, when X, do Y" into the right file, then audits it. |
| `audit-rules` | Runs the audit script and explains each finding with its one fix. |
| The hook | Shows Claude one line per prompt rule that says when it applies, puts path and prompt rules back right after a compaction, and tells Claude when a rule it already has was edited. |

## How rules load

The loading behavior was checked on Claude Code 2.1.325 and 2.1.339. The shell-read and compaction checks ran on 2.1.333 and 2.1.340. Claude Code documents the loading under [path-specific rules](https://code.claude.com/docs/en/memory#path-specific-rules).

- A file in `.claude/rules/` with no `paths` key loads at session start and again after a compaction. The host does all of that itself.
- A `paths` key makes a rule conditional. Claude Code loads it on a matching file access, including `cat src/order.ts`. After compaction the host sometimes restores it. Live Rules makes restoration certain for the rules it recorded.
- The value is a list, or one comma separated string, and braces expand (`src/**/*.{ts,tsx}`).
- Matching uses gitignore rules, relative to the folder that holds `.claude`, in any case. A pattern with no slash matches at any depth, a leading `/` anchors it, and a directory name covers everything under it. `*` and `**` match names that start with a dot: `*.yml` loads for `.github/ci.yml`. A trailing `/` means a folder, `#` starts a comment, and `!` takes a match back, the last matching pattern in the list winning.
- A trailing `/**` is dropped. An empty list, or a list of only `**`, means always loaded.
- An edit to a rule it already loaded is not loaded again.
- Plugins cannot ship rules. A rule is a project file: commit it, and it works for a teammate without this plugin.

## What the hook adds

The in-process module handles `prompt.context`, `tool.call`, `prompt.attachment`, `prompt.submit`, `session.compact`, `session.load` and `session.end`. It records the scoped rule Claude Code attached. If another plugin rewrites or removes a shell-read attachment, Live Rules leaves that attachment to it. Printing a path with `echo` records nothing. Every hook passes the event through on failure.

- **After compaction.** Each recorded path or prompt rule goes back in one block with its current text at the next prompt or tool result, whichever comes first. It does not wait for a matching file. The block omits a scoped rule Claude Code reattached after compaction completed, or one covered by a successful first `Read`, `Edit`, `Write` or `NotebookEdit`. A first shell read can carry both copies. Unreadable rules get another try. Deleted rules drop out.
- **Prompt rules.** Each conversation starts with one line per prompt rule that says when it applies, and gets the lines again after a compaction. Claude reads the file when one applies. Each subagent gets the lines for its own conversation. No message is compared with words, and a project without prompt rules gets nothing.
- **An edited rule.** When a file is touched whose path rule changed since it was loaded, the new text comes with the tool result, once. A prompt rule Claude has read comes with its new text at the next prompt.
- **The first touch of a matching file adds nothing**: the host loads the rule then. Always-loaded rules and the codebase map are left to the host and the map's plugin.

The main conversation and each subagent keep separate records. A rewind or branch clears the current view. A resume, `/clear` or plugin reload clears the records. Rule paths use the project's root even after a shell `cd`. The plugin lists the rule folders at each prompt and native rule attachment, and rereads only new or changed files. A tool call refreshes the list when rules are owed or Claude Code wrote a rule file. A failed call counts as no touch. While nothing is owed or edited, a prompt or tool call adds nothing for Claude to read.

## Prompt rules

A prompt rule is a project file in `.claude/prompt-rules/`. Claude Code does not read this folder, so a prompt rule works only where this plugin is installed.

```markdown
---
when: before anything is released
---
# Releases go through the release script

- Run `npm run release`, never tag by hand.
```

- `when` is one short line that says when the rule applies. Claude judges it by meaning, so "ship it", a typo, another language, or a task that gets to a release by itself all count.
- A file with only a `prompt` list, from before 3.4.0, keeps working: Claude gets its words, or its `/expression/` as written, as what the rule is about. A `when` line says it better, and wins when both are there.
- A new or changed line reaches Claude in the next conversation or after a compaction. Subfolders are fine.

## add-rule

Asks one thing it cannot infer: where the rule applies. Always, a glob or a directory becomes `.claude/rules/<name>.md`; a moment or a kind of work ("before a release") becomes `.claude/prompt-rules/<name>.md`; a procedure to run on request becomes a project skill. Project scope unless you ask for user scope (the hook reads project rules only). It ends by auditing the new file.

## The audit script

From a checkout of this repository (the skills run the installed copy for you):

```
node plugins/live-rules/scripts/audit-rules.mjs [--rules <dir>] [--root <project>] [--file <rule>] [--table]
```

Dependency-free Node. The defaults are `.claude/rules` and the project two levels above it. The prompt rules are read from `prompt-rules` beside the rules folder. Output is JSON, or a table with `--table`. Findings:

| Code | Meaning |
| --- | --- |
| `parse-error` | Frontmatter cannot be read (indented continuation lines and `>` or `|` block values are fine). The only finding that makes the exit code 1. |
| `ignored-field` | A key Claude Code does not read in a rule, such as `globs` or `priority`. It is ignored, so the rule may load everywhere. A `when`, `prompt` or `keywords` key is told to move to `.claude/prompt-rules/`. |
| `no-match` | A `paths` glob matches no file. Files come from `git ls-files` (tracked, plus untracked files git does not ignore). Outside git it walks the directory. |
| `over-budget` | Body above 1.5 KB for an always-loaded rule, 2 KB for a path-scoped or prompt rule. |
| `possible-duplicate` | Same paths and a shared heading as an earlier rule. |
| `no-when` | A prompt rule with no `when` line and no `prompt` words, so Claude is never told about it. |
| `words-only` | A prompt rule with only a `prompt` list of words. It works; a `when` line says better when it applies. |
| `unclear-name` | A rule file whose name says nothing about the rule: only digits and separators, or a placeholder word (`rule`, `note`, `untitled`, `new`, `misc`, `todo`, `temp`, `tmp`, `draft`, `test`) with at most digits after it (`001.md`, `01_.md`, `rule2.md`, `notes.md`). |

The codebase map (`codebase-map.md` and `map/`) is skipped, with one line saying so: it has its own check. Files under `guides/` are audited.

It also reports the total always-loaded bytes, what every session pays; prompt rules are not in it. Glob matching is skipped for the rules folder in your home directory.

## Tests

```
node --test "scripts/*.test.mjs"
```

```
claude plugin test .
```

No network, no model calls. Give `node --test` the glob, not a bare folder.

## Limits

The hook and the audit share one glob matcher, `scripts/path-match.mjs`, written to answer as the `ignore` package does, which the host uses: comments, negation, escapes, folder-only patterns, bracket classes and dot names included. It is checked against that package over generated patterns, but it is not the package, so a rare case can still differ. Braces that would make more than 256 patterns stay as written. A `no-match` warning on a rule for files that do not exist yet is expected.

A subagent in a worktree of its own is matched against the session's project root, so a file it touches in its worktree covers no path rule; what is owed after its compaction still goes back. A forked subagent that inherits the conversation starts with an empty record.

After a compaction a rule the host also restored can be in context twice: the hook cannot tell which file a restore holds.

The hook notices a compaction through the `session.compact` event. An organisation that switches that event off loses the put-back after a compaction; the rest still works.

## Support

Live Rules is free and MIT-licensed. If it saves you time, [a coffee](https://ko-fi.com/eigenwise) or [a GitHub sponsorship](https://github.com/sponsors/Eigenwise) helps me keep building and maintaining it.
