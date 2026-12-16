# Proposal fields

`mcp__quartermaster__proposal`, `operation: create`:

- `kind`: `skill`, `skill-improvement`, `rule`, `permission`, `setting`, `plugin`, `routing`, `script`, `retire`, `upstream` or `docs`
- `target`: the one file, setting, plugin or command it changes, on one line
- `evidence`: the candidate fingerprints behind it. With no candidate behind it (a missing measurement, an area explored from scratch every time, a rule to retire), one fingerprint of your own that names what it rests on, in plain words with no backticks, commas or brackets, like `measure:build time`. A proposal with no fingerprint never counts as an improvement and is never judged by review.
- `expect`: a countable check on one line, such as "`npm run build:x` typed by hand per 5 sessions" or "`release-notes` skill invocations in the next 5 sessions"
- `baseline`: that count today, a number
- `body`: what, why, the exact diff or command, and the one-step rollback. For efficiency include the source, workload, denominator, settings, quality evidence and what would disprove the improvement (`efficiency.md`).

Without the tool, write `.claude/quartermaster/proposals/P-<4 digits>.md` with that frontmatter plus `id`, `status: draft`, `authority: ask` and `created`, and the body below it.

## Struggle and install proposals

A proposal drafted from a struggle theme carries one evidence fingerprint `struggle:` followed by the theme's `about` as it came, with its commas, brackets and line breaks left out and nothing shortened, so `/quartermaster` shows that theme as proposed. A researched install's body lists the candidates, the one chosen and why, its cost, or `unresearched`.
