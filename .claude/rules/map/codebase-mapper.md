---
paths:
  - "plugins/codebase-mapper/**"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Codebase mapper

Keeps a codebase map as native Claude Code rules (an index plus one card per area) and tracks which cards' code changed since their last check.

- Entry points: plugins/codebase-mapper/hooks/register.tsx (wired in hooks/hooks.json); scripts/map-status.mjs; skills/map/SKILL.md and skills/refresh/SKILL.md; ARCHITECTURE.md, "Codebase-mapper contracts".
- How it works: hooks/checkout-head.ts reads HEAD from .git without a process; hooks/check-record.ts writes .claude/codebase-mapper/checked.json; areas-changed-later.ts and first-prompt-line.ts give one-off context lines; person-line.ts is the status line; refresh-turn.ts recomputes after a refresh.
- Touches: live-rules skips the map folder; quartermaster offers this plugin and names map cards in its resupply references; listed in .claude-plugin/marketplace.json and docs/scripts/reference-notes.json.
- Watch out: UPKEEP_SENTENCE_MARKER in areas-changed-later.ts must stay a substring of the index sentence written in both SKILL.md files. The record_check tool registers only if .claude/rules/map exists at session start, and subagents are denied it. Cards over 2560 bytes are flagged oversize. Dependency and test files do not count, so card claims about them can drift unseen.
