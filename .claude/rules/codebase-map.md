# Codebase map

This repo is a Claude Code plugin marketplace. Five plugins live under plugins/, each standalone. Shared master files live under shared/ and are copied into the plugins. Repo tooling, CI and a docs site sit beside them.

## Areas

- sidequest: work board, planning, model routing. Card: map/sidequest.md
- quartermaster: improvement proposals, outfit and resupply rounds. Card: map/quartermaster.md
- codebase-mapper: builds and checks this map. Card: map/codebase-mapper.md
- live-rules: writes and audits .claude/rules/ files. Card: map/live-rules.md
- observability: local cost ledger and /usage-page. Card: map/observability.md
- shared: master files copied into plugins. Card: map/shared.md
- tooling: checks, sync, budgets, tests, CI, marketplace manifest. Card: map/tooling.md
- docs: Astro/Starlight site. Card: map/docs.md

## Key flows

- Plugin change: plugins/<name>/ -> node scripts/check.mjs -> CI (.github/workflows/check.yml)
- Shared file: shared/ -> node scripts/sync-shared.mjs -> copies in plugins
- Sidequest work: ticket -> start -> routed agent -> finish -> land
- Quartermaster: sensed friction -> proposal -> the person's yes -> change -> check

## Commands

- Check: node scripts/check.mjs (needs tsc on PATH; CI pins TypeScript 5.9.3)
- Sync copies: node scripts/sync-shared.mjs (add --check to only verify)
- Budgets: node scripts/budgets.mjs
- Repo tests: node --test "tests/*.test.mjs"
- Docs build: npm run build inside docs/

Working in an area that has a card in `.claude/rules/map/`, or editing that card by hand: check the card against `git diff <verified-at> -- <its paths>` yourself, never asking the person; correct only a line that no longer holds and set `verified-at` to `git rev-parse HEAD` in the same commit as your change, under 2.5 KB; a card that still holds is recorded with the codebase-mapper plugin's `record_check` tool and nothing is committed for it; never make a commit only to move `verified-at`, which need not name the commit it sits in; never stamp a card nobody checked.
