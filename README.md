# Toolshed

[![GitHub Sponsors](https://img.shields.io/badge/sponsor-%E2%9D%A4-EA4AAA?style=flat-square&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Eigenwise)
[![Ko-fi](https://img.shields.io/badge/ko--fi-buy%20me%20a%20coffee-FF5E5B?style=flat-square&logo=kofi&logoColor=white)](https://ko-fi.com/eigenwise)

> **This version is being deprecated.** The Toolshed is being rebuilt as one experience. The Companion application and the Sidequest version 8 changes that came with it were reverted in favour of that rebuild. What you install here is Sidequest as it worked before them, with a plan's questions in the side pane, and Codebase Mapper is listed again. These plugins keep working as they are. New work goes into the rebuild.

A set of Claude Code plugins that set up your workspace, plan the work with you, and route each kind of work to the right model. Files in your project are the source of truth: tickets, proposals and routing tables are markdown and JSON you can open and edit. You decide what gets built, once, after the agent has read the code and come back with what it found. Changes to your setup only happen with your yes, one at a time, and each one can be rolled back.

> **Free and MIT-licensed.** If the Toolshed saves you time, [sponsoring on GitHub](https://github.com/sponsors/Eigenwise) or [buying me a coffee](https://ko-fi.com/eigenwise) helps me keep building and maintaining it. More in [Support](#support).

The docs are at [eigenwise.github.io/eigenwise-toolshed](https://eigenwise.github.io/eigenwise-toolshed/).

## What's in it

| Plugin | In one line |
| --- | --- |
| **quartermaster** | Sets up a workspace, reads where your sessions went badly for you (what you had to correct or ask for every time, what you keep doing by hand), proposes one fix at a time, applies it when you say yes, and checks later whether it helped. |
| **sidequest** | A work board. Give it a problem and it reads the code, pushes back, asks what only you can answer, then splits the work across agents routed to the right model per kind of work. |
| **codebase-mapper** | A map of your codebase as native path-scoped rules, so the right card loads when Claude touches that area. |
| **live-rules** | Write and audit `.claude/rules/` files without guessing the format. |
| **observability** | A local record of what each turn cost: one line per finished turn, per project, on your machine. Off until you switch it on. |
| **worktree-settings** | On Windows, gives a new git worktree the plugins, approvals, variables and hooks you keep for yourself in a project. What you allow in one worktree counts in the whole project. |

Each one works alone. Install only Sidequest and you get the board, the planning and model routing with zero setup.

There is no separate quality plugin. The review that runs on finished work checks it against what your project already wrote down (rules files, a contributing or style page, linter config). Where a project has nothing written down, `outfit` offers to write it from what the code already does.

## Install

You need Claude Code 2.1.325 or newer (2.1.333 for Live Rules, 2.1.337 for Quartermaster), git, and Node on the PATH.

```bash
claude plugin marketplace add Eigenwise/eigenwise-toolshed
```

```bash
claude plugin install quartermaster@eigenwise-toolshed
```

You can also install only `sidequest@eigenwise-toolshed`. Nothing needs Quartermaster. `worktree-settings` is switched on per project, and needs git 2.54 or newer for the first chat: [its README](plugins/worktree-settings/README.md) has the steps.

## First thing to try

Run `/quartermaster:outfit` in a project, new or existing.

- It looks at what's already there first: the code, your `.claude/` folder, the plugins you have, your session history.
- It proposes only what's missing, one item at a time, and writes nothing without your yes. If you don't have Sidequest, it says it will install it, then asks you to reload plugins once.
- In an empty folder it carries on into Sidequest's `plan` skill, which takes you to a running skeleton of what you want to build.

After that, describe a problem. Sidequest sizes it. Small and exact, it just does it. Bigger or fuzzy, it reproduces the bug or reads the code first and comes back with findings, options, pushback and a short round of questions. `/board` shows the board beside the chat. When the work is done in a repository with a remote, the session pushes a branch and opens a pull request, and where other people commit too, it leaves the merge to you.

After some sessions of work, `/quartermaster:resupply` runs one whole improvement round: what got in the way, whether earlier changes helped, what to change next, and it writes what you say yes to. `/quartermaster` opens Quartermaster's inbox of proposals, each with Approve, Reject, Never this kind, Already handled and Later, and the round when one is open.

## How it works

- **Files are the truth.** The board is `.sidequest/` in your project, one markdown file per ticket. Panes and the band above the prompt only show those files.
- **No servers.** Each plugin is one in-process hooks module. No port, no process per tool call.
- **Routing is one hook and a table.** A spawn whose prompt starts with a ticket id or carries a tag like `[route:architecture]` runs on the model and effort its category maps to. Untagged fan-out runs on the `implement` category. A spawn that names its own model, a fork, and an agent type that names its own model keep theirs. `/sidequest:setup` changes the table with a preset.
- **You decide what gets built**, once, after the agent has done its homework. Nobody asks you for a go-ahead after that.

## Coming from v1

- v1 lives on the [`v1` branch](https://github.com/Eigenwise/eigenwise-toolshed/tree/v1) and is not maintained. To stay on it, add the marketplace as `Eigenwise/eigenwise-toolshed#v1` and update your plugins.
- To move a v1 project, add the marketplace as `Eigenwise/eigenwise-toolshed#quartermaster--v2.13.0`, the last release with `/quartermaster:upgrade`, and update your plugins. Run the upgrade once in the project, then add the marketplace again without the pin and update.
- A project still wired to v1's `model-gateway` has to be unwired that way before you update. Updated first, its sessions cannot reach a model.

## Status

Found something wrong? Open an issue on [Eigenwise/eigenwise-toolshed](https://github.com/Eigenwise/eigenwise-toolshed/issues).

## Support

The Toolshed is free and MIT-licensed. If it saves you time, [a coffee](https://ko-fi.com/eigenwise) or [a GitHub sponsorship](https://github.com/sponsors/Eigenwise) helps me keep building and maintaining it.

| Ko-fi | GitHub Sponsors |
|:-----:|:---------------:|
| <a href="https://ko-fi.com/eigenwise"><img height="32" alt="Support me on Ko-fi" src="https://ko-fi.com/img/githubbutton_sm.svg"></a> | <a href="https://github.com/sponsors/Eigenwise"><img height="32" alt="Sponsor on GitHub" src="https://img.shields.io/badge/Sponsor-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white"></a> |

## Longer pages

- Each plugin's own README: [quartermaster](plugins/quartermaster/README.md), [sidequest](plugins/sidequest/README.md), [codebase-mapper](plugins/codebase-mapper/README.md), [live-rules](plugins/live-rules/README.md), [observability](plugins/observability/README.md), [worktree-settings](plugins/worktree-settings/README.md).
- [ARCHITECTURE.md](ARCHITECTURE.md): the design contract.
- [SCOPE.md](SCOPE.md): the bar a new mechanism has to clear. `.out-of-scope/` lists what was decided against, with reasons.

## Developing

```bash
node scripts/check.mjs
```

That validates every plugin, runs every mod's tests and prints the budget table. To try a change live, add your checkout as a local marketplace:

```bash
claude plugin marketplace add <path to your checkout>
```

Plugins from a local folder load in place, so an edit shows up after `/reload-plugins`.

## License

MIT.
