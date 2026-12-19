---
name: outfit
description: Transform this project into a working Claude Code workspace, new or existing. Checks what is already there, installs and configures what is missing, and takes a new project on to its first build. Use for workspace setup, project bootstrap, or choosing which Toolshed plugins, rules and permissions fit.
argument-hint: "[what the project is for]"
---

# Outfit

Transform this project into a working setup, empty or years old. Check first, then ask only what you could not find out. Every write is a proposal the human approves, recorded with its prior bytes so it can be undone.

## 1. Explore before asking

Without the human. Run each command alone and exactly as written: one command per call, with no `cd`, `&&`, `;`, pipe or loop around it, so a person can allow `node` once. Read files with your file tool, never with the shell.

- Look at the project root with the script that lists it:

  ```sh
  node "${CLAUDE_PLUGIN_ROOT}/scripts/project-folder.mjs" "${CLAUDE_PROJECT_DIR}"
  ```

  It prints JSON: the root's entries, what is in `.claude/`, the manifests and instruction files found, whether it is a git repository and whether a board is there. Then read the manifests, `CLAUDE.md`, the test and build commands. An existing `.claude/` gets added to, never overwritten.
- Look for written coding guidelines: `.claude/rules/` files, a contributing or style page, linter and formatter config.
- Decide: real codebase or not, solo or team (git authors, a committed `.claude/settings.json`).
- An empty folder is a new project. Ask what it is for. Rules and permissions wait until there is code. No git repository yet: `references/new-folder.md` first.
- Mine the history:

  ```sh
  node "${CLAUDE_PLUGIN_ROOT}/scripts/mine.mjs" "${CLAUDE_PROJECT_DIR}" --all-projects --days 45 --sessions 60
  ```

  `humanSessions: 0` means no history yet. It reads every project on this machine: use `attribution` for the plugins and connectors the person really uses, and `friction.corrections` for the corrections that keep coming back, and let both shape what you propose.
- List what is installed:

  ```sh
  node "${CLAUDE_PLUGIN_ROOT}/scripts/inspect-facts.mjs" plugins --project "${CLAUDE_PROJECT_DIR}"
  ```

  It runs `claude plugin list --json` itself and keeps this project's rows.
- Look for installs made by hand:

  ```sh
  node "${CLAUDE_PLUGIN_ROOT}/scripts/found-installed.mjs" --project "${CLAUDE_PROJECT_DIR}"
  ```

  Silence means none. `references/existing-project.md` says what to do with what it prints.

## 2. Present what you found

A few lines: what the project is, what it has, and what that settled.

## 3. One section at a time

Follow `references/grilling.md`. Skip what exploration settled.

**Toolshed plugins.** Recommend only what fits; leave installed ones alone.

- `sidequest`: the work board, planning and model routing. If missing, say you will install it, unless they decline.
- `live-rules`: write and audit `.claude/rules/`. Fits conventions people keep repeating.

Install with `claude plugin install <name>@eigenwise-toolshed --scope local` in a team project until the human says the team adopts it, `--scope project` in a solo one. Never shorten the command: `@eigenwise-toolshed` is part of the name, and a bare name or another marketplace installs a different plugin. The permission prompt is the human's approval. For a same-named plugin from elsewhere, and a team's own map, rules and workflow, follow `references/existing-project.md`.

If you installed anything, ask the human to run `/reload-plugins` and to say when it is done (after a `git init` here, a restart instead: `references/new-folder.md`). That is the one stop; the next sections use those plugins.

**Routing.** After the reload stop, before rules, and only when `mcp__sidequest__board` is there (else say nothing of routing). Show its `routing` view, whose first line says whether the project follows Sidequest's table or has its own, then ask the question in `references/routing-presets.md`, keeping the table in force recommended, and its `worktrees` question when that line says not asked yet, A recommended. Nothing is written before the answers; keeping the table with no `worktrees` answer writes and records nothing. Anything else is this section's one `routing` item: record `.sidequest/board.json`, then write a change to the table as the presets reference says, the whole table, and the answer as `worktrees` inside `settings` (false for A, true for B; a top-level one is ignored and they are asked again). No board file yet and the table kept: `{ "version": 1, "settings": { "worktrees": <answer> } }` is enough.

**Pictures and plans.** Only with sidequest installed, offered with the routing question, apart: where a plan's picture is drawn (a hosted Claude whiteboard kept with their Claude account, which Sidequest never shares, or a page on this machine) and where plans and decisions are read. Neither is asked through the other. Read what is chosen from the published `sidequest.drawPicturesOn` and `sidequest.showPlansIn`, else `settings` in `.sidequest/board.json`; both missing reads as nothing chosen. A choice on file is shown as it is and not asked again. With `hostedPictures: false` there, or no whiteboard tools in this session, say nothing of a whiteboard: that switch keeps pictures local for whoever uses that board file, and for a whole team only where `.sidequest/` is committed. Write each answer in `settings`, in the same `routing` item, as `drawPicturesOn` (`whiteboard` or `page`) and `showPlansIn` (`pane`, `page`, `artifact` or `chat`).

**Rules.** Propose a rule in `.claude/rules/` only for a convention the code or history shows. Give it `paths:` frontmatter so it loads only where it applies. Derive it from this project, never from a template. With live-rules installed, hand the writing to its skill.

Written guidelines found: say so in one line and offer nothing. None found: offer one item, writing them down from what the code already does (naming, error handling, test layout, comments) as short checkable sentences, nothing the code does not do. Show the draft; on a yes store them as rules files with `paths`. They load with no plugin: without `live-rules`, say once in one line what it would add (an audit, and rules written from a "from now on" remark) and never require it. In a team repository follow `references/existing-project.md`.

**Permission allow rules.** Only for a command the history shows approved by hand again and again and never denied. Approvals under an auto or bypass mode prove nothing. Personal rules go in `.claude/settings.local.json`, team rules in `.claude/settings.json`. Never propose a rule that:

- runs arbitrary code: an interpreter or wrapper anywhere in it (`node`, `python`, `bash`, `sh`, `pwsh`, `powershell`, `cmd`, `npx`, `uvx`, `env`, `sudo`, `xargs`, `eval`, `exec`, `ssh`, `source`, `nohup`, `timeout`, `watch` and kin)
- is a bare executable (`Bash(curl:*)` also allows `curl -T ~/.ssh/id_rsa`) or a bare multi-purpose tool (`git`, `docker`, `npm`, `gh`, `kubectl`, `cargo`, `dotnet`, `terraform`, `aws`)
- covers a destructive sibling: `git push`, `reset`, `clean`, `branch`, `rm`, `checkout` or `restore`, any `docker`, `podman` or `kubectl` subcommand, `npm publish`, `unpublish` or `version`
- comes from a command that was ever destructive, even once (`rm`, `del`, `Remove-Item`, `kill`, `drop`, `truncate`, `--force`, `reset --hard`, `find -delete`)
- starts with a shell keyword (`for`, `while`, `if`, `case`, `function`) or `(` or `{`
- was cut from a compound command (`;`, `&`, `|`, `<`, `>`, a newline, a trailing backslash)
- has a variable, a command substitution (`$(`, `${`, a backtick) or a glob in its argument
- names a path-invoked or quoted executable, a plugin cache path or a session scratchpad
- keeps a second word that is a file, path or generated id instead of a subcommand
- is a PowerShell rule

When nothing passes, say so.

## 4. Write, one record for each section's approved items

Everything the human approved in one section is one proposal, never one per item. Through `mcp__quartermaster__proposal`:

1. `operation: create` with the section's `kind` (`plugin`, `routing`, `rule`, `permission` or `docs`), a `target` naming every item (`sidequest and live-rules`), `evidence` left empty, `expect`, `baseline` and a `body` holding each item's exact diff or command and its undo (for a plugin, `claude plugin uninstall <name>@eigenwise-toolshed --scope <scope>`), ending with the undo order below.
2. `operation: decide`, `decision: approve`, because the human just said yes to it here.
3. `operation: record-change` with `id` and `files`, every file any of its items touches, once, BEFORE the first write. A plugin install touches `.claude/settings.json`, or `settings.local.json` at local scope.
4. Make exactly those changes, one after the other, then `operation: update` with `status: applied` in the same turn, and run its check. For the plugins that is before you ask for the reload: the files at `applied` are taken as what the change wrote.

An item approved after its section's proposal is applied gets a new proposal: an applied one takes no more files. When an install is turned down at its permission prompt, take that plugin out of the `target` and the `body` with `operation: update` before `applied`.

A plugin found already installed gets no record. A record with no evidence is no improvement, and review never judges it.

**Undo order:** `operation: rollback` first, then the uninstall commands. The rollback restores every recorded file that still holds what the change wrote; an uninstall run first edits the settings file, and the rollback then leaves that file alone.

If the tool is missing (mod not loaded), keep the same records by hand in the layout the `apply` skill describes.

Nothing is written into the home directory unless the human asks by name.

## 5. Activate and verify

Check: the `plugins` listing above, run again, shows each piece enabled at the scope you installed it at, the files you wrote are there, and any promised check passes. Report what you confirmed and what you could not. Close with the one command to remember from here on, in one line: `/quartermaster:resupply` runs a whole improvement round after some sessions of work, from what got in the way to writing what they say yes to. Only a new, empty project then loads Sidequest's `sidequest:plan` skill. An existing project is done here.
