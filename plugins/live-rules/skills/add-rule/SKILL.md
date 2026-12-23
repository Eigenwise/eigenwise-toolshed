---
name: add-rule
description: Turn "from now on, when X, do Y" into a rule file, prompt rule or project skill. Use when the user states a standing instruction, convention or guardrail.
---

# Add a rule

Claude Code loads `.claude/rules/*.md` by itself. You write the file and check it. This plugin's in-process hook tells Claude when each prompt rule applies and puts rules back after a compaction.

## 1. Pick the shape

Infer as much as you can from the request. Ask only for what you cannot tell, and only one question: where should it apply?

| Applies | You write | How it loads |
| --- | --- | --- |
| Always | `.claude/rules/<name>.md`, no `paths` | At session start, and again after compaction |
| Files matching a glob | `.claude/rules/<name>.md` with `paths` | On the first touch of a matching file, and again on the first such touch after a compaction |
| A directory | `.claude/rules/<name>.md` with `paths: ["<dir>/**"]` | Same |
| A moment or a kind of work, whatever the files ("before a release", "when I ask for X") | `.claude/prompt-rules/<name>.md` with a `when` line | This plugin shows Claude the line in every conversation, and Claude reads the file when it applies |
| A procedure to run on request | `.claude/skills/<name>/SKILL.md` | The description is the trigger. The body loads when it is used |

A prompt rule works only where this plugin is installed, unlike a native rule, so say that in your report when you write one. A teammate without the plugin gets nothing from it.

After a compaction: the host reloads an always-loaded rule at once, and a path rule on the first matching touch after it. This plugin's hook puts every path and prompt rule that was in front of Claude back right after the compaction, at the next tool result or prompt, without waiting for that touch. So a path rule is fine for something that has to hold through a long session, as long as the plugin is installed. Keep always-loaded rules few and short: they cost context on every turn, and a `CLAUDE.md` past about 200 lines is followed less well.

Project scope is the default. Use `~/.claude/rules/` or `~/.claude/skills/` only when the user says user scope or "everywhere". Say which one you used. Prompt rules are project scope only: the hook does not read a `prompt-rules` folder in the home directory.

If the instruction is a hard check (it must never be skipped), tell the user a rule only advises and a hook or CI check enforces. Write the rule anyway, and say so in one line.

## 2. Write the file

One concern per file. A name that says the rule: `commit-message-style.md`, not `rules1.md`. The first line of the body is an H1 that states the rule. Then a few short imperative lines. Aim well under 1.5 KB for an always-loaded rule and 2 KB for a path-scoped one.

Path-scoped rule:

```markdown
---
paths:
  - "src/**/*.tsx"
---
# Components are function components

- Use hooks. No class components.
- Keep the test next to the component.
```

Always-loaded rule: same, with no frontmatter at all.

Prompt rule, in `.claude/prompt-rules/<name>.md`:

```markdown
---
when: before anything is released
---
# Releases go through the release script

- Run the release script. Never tag by hand.
```

The `when` line:

- One short plain sentence part that says when the rule applies: "before anything is released", "when a mail to customers is written". Every conversation carries it.
- Name the moment, not the words somebody might say. Claude goes by meaning, in any language, also when the work gets there by itself.
- Narrow enough to stay away from other work. "When code changes" brings the rule into everything: that is an always-loaded rule.

Skill: frontmatter `name` and a `description` under 200 characters that starts with when to use it ("Use when the user asks to cut a release"). The body is the procedure.

Rules for the `paths` list:

- Quote each glob.
- A pattern with no slash matches at any depth (`*.sql`). A pattern with a slash is anchored to the folder that holds the rule's `.claude` folder (`src/*.ts`). A leading `/` is how to mean "this folder only": `/README.md` is the one next to `.claude`, while `README.md` also loads for `docs/README.md`.
- Brace lists work: `src/**/*.{ts,tsx}`.
- A trailing `/**` is dropped and `src/**` means the directory `src`. A list of only `**` means always loaded, so leave `paths` out instead.
- To pull in another file, put `@relative/path.md` on its own line in the body. The path is relative to the rule file.

Do not edit `CLAUDE.md` for this. Do not write a rule that restates what the code or a linter already shows.

## 3. Audit it

Run the audit on the file you wrote and show the output:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/audit-rules.mjs" --rules .claude/rules --file .claude/rules/<name>.md --table
```

For a prompt rule, pass `--file .claude/prompt-rules/<name>.md` with the same `--rules .claude/rules`: the audit reads the prompt rules beside the rules folder.

The audit needs Node. Without it, skip this step and say so. For a user-scope rule use `--rules ~/.claude/rules`. Glob matching is skipped there because no project applies.

A warning about a glob that matches nothing usually means the path is wrong. Fix it and run again. If the user wants a rule for files that do not exist yet, say so and leave it.

For a skill there is nothing to audit. Check that the description reads as a trigger.

## 4. Report

Say in two lines: the file path, and when it loads. A new rule file takes effect in the next session, or when Claude next touches a matching file. A new prompt rule takes effect in the next conversation, or after a compaction. Tell the user to commit it if they want the team to have it, and for a prompt rule that teammates need this plugin installed.
