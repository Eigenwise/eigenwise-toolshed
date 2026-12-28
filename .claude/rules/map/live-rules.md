---
paths:
  - "plugins/live-rules/**"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Live rules

Writes and audits .claude/rules/ files, and puts path rules and prompt rules back in front of Claude after a compaction, from an in-process hook.

- Entry points: plugins/live-rules/hooks/register.tsx (six events, per-agent ledgers); skills/add-rule/SKILL.md and skills/audit-rules/SKILL.md; README.md; ARCHITECTURE.md, "Live-rules contracts".
- How it works: hooks/project-rules.ts lists, reads, caches and parses rules; hooks/grounding.ts decides what gets injected, hooks/ledger.ts is the pure state; hooks/touched-file.ts finds paths; hooks/rule-block.ts builds the injected text. scripts/path-match.mjs, prompt-entries.mjs and rule-frontmatter.mjs are shared by the hook and the audit. scripts/audit-rules.mjs is the audit CLI: exit 1 on errors, 2 on failure.
- Touches: skips the codebase map cards under .claude/rules/map/; scripts/command-line.mjs is a copy of shared/command-line.mjs.
- Watch out: ledgers live in module memory, so a reload forgets them. Only Read, Edit, Write and NotebookEdit count as touches. Rule paths are relative to the session root, not the cwd. The path matcher uses no regex on purpose, because of backtracking.
