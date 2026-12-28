---
paths:
  - "plugins/observability/**"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Observability

An opt-in, local ledger with one JSON row per main turn (cost, tokens, tools, agents), a usage page and a text report. Nothing leaves the machine.

- Entry points: plugins/observability/hooks/register.tsx; skills/usage-report/SKILL.md; ARCHITECTURE.md, "Observability contracts"; /usage-page in hooks/board-command.ts.
- How it works: hooks/session-ledger.ts writes the turn rows; hooks/ledger.ts has the row shape and folds; hooks/ledger-files.ts has paths and parsing; hooks/track-command.ts and hooks/recording-switch.ts handle /track; hooks/spawns.ts joins Sidequest runs; scripts/board-page.mjs builds the HTML page; scripts/summarize.mjs is the report CLI.
- Touches: docs/screens/usage-page.mts imports ledger.ts and ledger-files.ts; reads sidequest.runs; config-directory copies come from shared/.
- Watch out: edit shared/config-directory.* and run node scripts/sync-shared.mjs, never the copies. scripts/summarize.mjs duplicates pathHash and projectSlug from hooks/ledger.ts, so change both. The store key track:<root> must not change, or every project switches off. A turn rewrites its session file and rolls it at 3 MiB.
