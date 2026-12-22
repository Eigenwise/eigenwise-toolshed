---
paths:
  - "shared/**"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Shared masters

Text and config used by more than one plugin. Each master is copied into the plugins that need it.

- Entry points: shared/targets.json maps each master to its copies. Read it for the current list; this card does not name every copy.
- How it works: scripts/sync-shared.mjs overwrites drifted copies byte for byte. With --check it exits 1 on drift instead of writing.
- Known masters and copies: config-directory (quartermaster, sidequest, observability); command-line (quartermaster, live-rules); where-shown-line (quartermaster, sidequest); result-contract.md and grilling.md, routing-presets.md (sidequest, quartermaster).
- Watch out: edit only the file in shared/, then run node scripts/sync-shared.mjs. Never edit a copy. sidequest's hooks/brief.ts is not a copy and must match result-contract.md by hand.
