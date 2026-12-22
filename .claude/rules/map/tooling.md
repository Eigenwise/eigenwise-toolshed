---
paths:
  - "scripts/**"
  - "tests/**"
  - ".github/**"
  - ".claude-plugin/**"
  - "package.json"
  - "tsconfig.base.json"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Repo tooling

Checks, sync, budgets, repo tests, CI and the marketplace manifest.

- Entry points: scripts/check.mjs (validate, plugin tests, tsc per plugin, complexity, node tests, sync check); scripts/sync-shared.mjs; scripts/budgets.mjs; scripts/clean-room.mjs; tests/structure.test.mjs; .github/workflows/check.yml, docs.yml and host-canary.yml; .claude-plugin/marketplace.json.
- Watch out: scripts/check.mjs needs tsc on PATH and the untracked, git-ignored .types/claude-code.d.ts. Without them it fails or skips types. CI pins TypeScript 5.9.3 and Claude Code 2.1.339. tests/structure.test.mjs forbids em dashes, marketplace versions, plugin dependencies and command hooks on PreToolUse, PostToolUse and UserPromptSubmit. scripts/speed-check.mjs starts real claude sessions, which costs usage. RELEASING.md names a maintainer/ folder that is not in this checkout.
