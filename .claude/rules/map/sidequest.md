---
paths:
  - "plugins/sidequest/**"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Sidequest

A file-based work board in .sidequest/ that plans with the person and routes each kind of work to a model.

- Entry points: plugins/sidequest/hooks/register.tsx (register and registerCore at the bottom); tools board, ticket, start, finish specced in hooks/tool-specs.ts; skills in skills/*/SKILL.md; agents in agents/*.md.
- How it works: board I/O in hooks/store.ts; ticket and story format in hooks/tickets.ts; routing and board.json settings in hooks/routing.ts and hooks/board-config.ts; agent returns in hooks/agent-returns.ts; the pane and /board in views/register-views.tsx.
- Touches: quartermaster reads sidequest.showPlansIn; sidequest reads quartermaster.showRoundsIn; observability reads sidequest.runs; copies from shared/ (config-directory, where-shown-line, result-contract.md, grilling.md, routing-presets.md).
- Watch out: hooks/brief.ts must match shared/result-contract.md word for word; it is not a synced copy. When stored fields change, bump the shape tag in register.tsx, permission-waits.ts and register-returns.ts. The board is found from the project root, not the shell cwd. Workers and scouts cannot call ticket, start or finish.
