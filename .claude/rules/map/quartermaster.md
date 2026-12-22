---
paths:
  - "plugins/quartermaster/**"
verified-at: f3b7ac425bdd940d9cc3e112d6a23a194e6df69d
---
# Quartermaster

Notices what the person keeps doing by hand, proposes one fix at a time, applies it on a yes, and checks later whether it helped.

- Entry points: plugins/quartermaster/hooks/register.tsx (registerCore holds hooks and tools); tools specced in hooks/tool-specs.ts; /quartermaster command and pane in hooks/views/register-views.tsx; skills in skills/{outfit,resupply,review,apply,inspect,insights,report,setup}/SKILL.md. setup is the old name of outfit.
- How it works: sensing and evidence in hooks/sensing.ts, events.ts and session-memory.ts; proposals in hooks/store.ts and hooks/proposal-tool.ts; rounds in hooks/round-*.ts; unseen lookups in hooks/side-reading*.ts and background-*.ts; transcript mining in scripts/mine.mjs and scripts/session-trails.mjs.
- Touches: sidequest (reads sidequest.showPlansIn; sidequest reads quartermaster.showRoundsIn); copies from shared/ (grilling.md, routing-presets.md, config-directory, command-line, where-shown-line).
- Watch out: a subagent may only list proposals, not run rounds. Round state lives in the target project's .claude/quartermaster/private/. prompt.submit swallows the background lookup's notifications. Edit the shared copies in shared/, then run node scripts/sync-shared.mjs.
