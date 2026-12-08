# live-rules

Write and check project rules, and keep them in front of Claude. Claude Code loads `.claude/rules/` on its own. This plugin is the authoring and audit side, plus a small in-process hook that puts path and prompt rules back after a compaction and brings in a rule when a prompt has its word. The hook starts no process.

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
| The hook | Puts path and prompt rules back right after a compaction, loads a prompt rule when a prompt has its word, and tells Claude when a rule it already has was edited. |

## How rules load

Checked against the Claude Code 2.1.325 binary, with the loading seen again in real sessions on 2.1.339:

- A file in `.claude/rules/` with no `paths` key loads at session start and again after a compaction. The host does all of that itself.
- A `paths` key makes it conditional. The host loads it on the first touch of a matching file, and again on the first matching touch after a compaction. After a compaction the host often restores a loaded rule file itself, but not always. The hook makes it certain.
- The value is a list, or one comma separated string, and braces expand (`src/**/*.{ts,tsx}`).
- Matching uses gitignore rules, relative to the folder that holds `.claude`, in any case. A pattern with no slash matches at any depth, a leading `/` anchors it, and a directory name covers everything under it. `*` and `**` match names that start with a dot: `*.yml` loads for `.github/ci.yml`. A trailing `/` means a folder, `#` starts a comment, and `!` takes a match back, the last matching pattern in the list winning.
- A trailing `/**` is dropped. An empty list, or a list of only `**`, means always loaded.
- Nothing in the host reacts to a word in a prompt, and an edit to a rule it already loaded is not loaded again.
- Plugins cannot ship rules. A rule is a project file: commit it, and it works for a teammate without this plugin.

## What the hook adds

One in-process hooks module on `tool.call`, `prompt.submit`, `session.compact`, `session.load` and `session.end`. Every hook passes the event on unchanged if anything in it fails.

- **Right after a compaction.** Every path or prompt rule that was in front of Claude in that conversation loop is put back at the first tool result or prompt after the compaction, whichever comes first, in one block with the rule's current text. It does not wait for a matching file to be touched. If that first tool call touches a matching file itself and does not fail, the host loads that rule then and the block leaves it out. A rule that cannot be read then stays owed; a deleted one is let go. A later matching touch makes the host load its copy again, the accepted cost.
- **A prompt rule.** When a prompt has one of the rule's words, the rule rides along with the prompt. Once per compaction: a second matching prompt adds nothing.
- **An edited rule.** When a file is touched whose path rule changed since it was loaded, the new text comes with the tool result, once.
- **The first touch of a matching file adds nothing**: the host loads the rule then. Always-loaded rules and the codebase map are left to the host and the map's plugin.

Each conversation loop keeps its own record: the main conversation, and each subagent by its id. A rewind or a branch clears what each loop has in front of it; a resume or `/clear` empties every record. Rules come from the session's project root, which a shell `cd` does not move. At each prompt the two rule folders are listed, and a rule file is read only when it is new or its time or size moved, so an edited rule applies from the next prompt. A tool call lists nothing unless rules are owed or Claude just wrote a rule file, and a call that failed counts as no touch. While nothing is owed and no prompt rule matches, Claude reads nothing extra. The record lives in the module, so a plugin reload starts it empty.

## Prompt rules

A prompt rule is a project file in `.claude/prompt-rules/`. Claude Code does not read this folder, so a prompt rule works only where this plugin is installed.

```markdown
---
prompt:
  - release
  - "cut a release"
  - /\bv\d+\.\d+/
---
# Releases go through the release script

- Run `npm run release`, never tag by hand.
```

- An entry is a word or phrase, matched in any case on whole words (`ship` does not fire on "relationship"), or a regular expression between slashes.
- `prompt` is a list, or one comma separated string; use the list for an expression with a comma. Subfolders are fine.

## add-rule

Asks one thing it cannot infer: where the rule applies. Always, a glob or a directory becomes `.claude/rules/<name>.md`; a word in the prompt becomes `.claude/prompt-rules/<name>.md`; a procedure to run on request becomes a project skill. Project scope unless you ask for user scope (the hook reads project rules only). It ends by auditing the new file.

## The audit script

From a checkout of this repository (the skills run the installed copy for you):

```
node plugins/live-rules/scripts/audit-rules.mjs [--rules <dir>] [--root <project>] [--file <rule>] [--table]
```

Dependency-free Node. The defaults are `.claude/rules` and the project two levels above it. The prompt rules are read from `prompt-rules` beside the rules folder. Output is JSON, or a table with `--table`. Findings:

| Code | Meaning |
| --- | --- |
| `parse-error` | Frontmatter cannot be read (indented continuation lines and `>` or `|` block values are fine). The only finding that makes the exit code 1. |
| `ignored-field` | A key Claude Code does not read in a rule, such as `globs` or `priority`. It is ignored, so the rule may load everywhere. A `prompt` or `keywords` key is told to move to `.claude/prompt-rules/`. |
| `no-match` | A `paths` glob matches no file. Files come from `git ls-files` (tracked, plus untracked files git does not ignore). Outside git it walks the directory. |
| `over-budget` | Body above 1.5 KB for an always-loaded rule, 2 KB for a path-scoped or prompt rule. |
| `possible-duplicate` | Same paths and a shared heading as an earlier rule. |
| `no-prompt-entry` | A prompt rule with no usable `prompt` entry (none, empty, or only expressions that do not compile), so no prompt ever brings it in. |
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

A subagent in a worktree of its own is matched against the session's project root, so a file it touches in its worktree covers no path rule; what is owed after its compaction still goes back. A forked subagent that inherits the conversation starts with an empty record. After a rewind, a prompt rule the kept part of the conversation still shows comes in once more on its word.

After a compaction a rule the host also restored can be in context twice: the hook cannot tell which file a restore holds.

The hook notices a compaction through the `session.compact` event. An organisation that switches that event off loses the put-back after a compaction; the rest still works.
