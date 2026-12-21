# Toolshed: project rules

Read `SCOPE.md` (the admission bar) before changing anything. `ARCHITECTURE.md` is the contract but it is huge: read "The five rules" and "How a plugin is built" near the top, then only the contracts section of the plugin you change ("Sidequest contracts", "Quartermaster contracts", "Codebase-mapper contracts", "Live-rules contracts", "Observability contracts", "Cross-plugin contracts"). Find each by searching for its heading, never read the whole file.

## Hard rules

- **No command hooks on `PreToolUse`, `PostToolUse` or `UserPromptSubmit`.** In-process hooks modules only. Zero processes per tool call.
- **Subagents never write board or proposal state.** They return a result. The main session writes.
- **Every gating hook has a `.catch` and fails open.** A broken hook of ours must never stop someone's work.
- **A new guard, gate or config key needs an observed v2 failure behind it.** Otherwise write the note in `.out-of-scope/` and move on.
- **Nothing may depend on a rule, memory or setting in someone's home directory.** If the product needs it, it ships in the plugin or is written into the project with approval.
- **Plugins stay standalone.** No `dependencies` between them. Cooperate through files or published `$.state` keys, and handle the other being absent.
- **No named consumers.** No person, project, company or language special cases in code, tickets or docs.

## What Quartermaster is for

Quartermaster owns setup and improvement only, in every project. It assesses needs, selects or reuses tools, installs and configures them, verifies the setup and records outcomes. Ongoing conditional rules belong to Live Rules or an equivalent. Project knowledge and maps belong to Codebase Mapper. Scoring and quality gates belong to a separate quality tool or plugin, or to CI. Orchestration belongs to Sidequest or an equivalent, and telemetry to its own owner. If no suitable capability exists, make a separate package, not another Quartermaster subsystem. The user's and the project's standards still apply, but Quartermaster does not enforce them itself. Bounded setup acceptance probes and consuming an owner's results are allowed. Mandatory recurring code audits and quality blocking before an edit are outside its role.

## Code

- Pure logic in plain `.ts` files that take and return values. `register.tsx` only wires. Keep every function's cyclomatic complexity below 6.
- Names say the domain thing, never the pattern. No abbreviations.
- Comments only for a why the code can't carry.
- No `any`, no bare `@ts-ignore`, no silent `as` casts.

## Checking a change

```bash
node scripts/check.mjs
```

Runs `claude plugin validate` for every plugin, and `claude plugin test` for every plugin that has a hooks module and test files. It also runs the type check, the complexity limit, the plugins' script tests and the repo's own tests. A test step fails when any one test file in it has no passing test (all skipped, or none declared), and the failure names the file. The plugin test step is counted per file too, from the heading and the `(pass)` lines `claude plugin test` prints. A change isn't done until that's green.

Mods are early access in Claude Code, so trust the types and the validator over memory. The host's types are `.types/claude-code.d.ts` at the repository root: an untracked file, ignored by git, that you copy from `types/claude-code.d.ts` in Claude Code's plugin-authoring skill. A linked worktree copies the main checkout's file on the first check. Without it the check prints "types not measured" and passes without them. Three plugins (observability, quartermaster, sidequest) also have their own `types/index.d.ts` for their state.

The complexity limit counts 1 for the function plus 1 for each `if`, loop, `case`, `catch`, `?:`, `&&`, `||` and `??`; a nested function counts on its own. It measures `hooks/`, `scripts/` and `workflows/` of every plugin and the repository's own `scripts/` and `tests/`, in `.ts`, `.tsx`, `.mjs` and `.js` files. It does not measure declaration files or `docs/`. It reads the code with the parser of the TypeScript beside the `tsc` on the path, so without TypeScript installed the check fails (`npm install --global typescript`; `check.yml` pins the version). A file that does not parse fails too.

## Docs

- Agent-facing text (tool descriptions, skill bodies, agent definitions, refusal strings) is the contract. It changes in the same commit as the behaviour.
- Each plugin has one prose page: its `README.md`.
- `shared/` holds text used by more than one plugin. Edit it there and run `node scripts/sync-shared.mjs`. Never edit the copies.

## Voice

Plain and spoken. Lead with the useful thing. No em dashes. No marketing words.
