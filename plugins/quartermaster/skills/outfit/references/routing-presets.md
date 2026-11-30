# Routing presets

Which model runs each category of work is set in `.sidequest/board.json`. Without that file, or without a key in it, the defaults below run.

| Tier | Model | Effort | Categories |
| --- | --- | --- | --- |
| light | sonnet | low | explore, quick |
| standard | sonnet | medium | build |
| deep | opus | high | research, hard, debug, review, outside-code |
| top | fable | high | (none by default) |

`scout` categories (explore, research, review) never write files. `worker` categories (quick, build, hard, debug) do. `outside-code` reads only, with no shell. Tier models are `haiku`, `sonnet`, `opus` or `fable`.

## The preset question

Recommend the first. Each preset is the tiers below; every tier it does not name keeps its default.

- **Balanced (Recommended):** the table above. It changes no tier.
- **Thrifty:** light on haiku/low, top on opus/high.
- **Max quality:** standard on opus/medium, deep and top on fable/high.

## Writing it

A tier counts only with a string `model` and a string `effort`; Sidequest drops any other tier and uses its default. A category's `tier` must name a tier.

With a board file, change only the tiers the preset names and keep every other key. With none, `{ "version": 1, "tiers": { ... } }` with those tiers is enough: Sidequest fills in the rest. A full file looks like this:

```json
{
  "version": 1,
  "nextTicket": 1,
  "nextStory": 1,
  "tiers": {
    "light":    { "model": "sonnet", "effort": "low" },
    "standard": { "model": "sonnet", "effort": "medium" },
    "deep":     { "model": "opus",   "effort": "high" },
    "top":      { "model": "fable",  "effort": "high" }
  },
  "categories": {
    "explore":  { "tier": "light",    "role": "scout",  "description": "Find and explain how existing code works." },
    "research": { "tier": "deep",     "role": "scout",  "description": "Real digging: a reproduction, a measurement, or research outside the code." },
    "quick":    { "tier": "light",    "role": "worker", "description": "Small change at a known location." },
    "build":    { "tier": "standard", "role": "worker", "description": "Ordinary feature or fix. The default." },
    "hard":     { "tier": "deep",     "role": "worker", "description": "Design-heavy or cross-cutting change." },
    "debug":    { "tier": "deep",     "role": "worker", "description": "Find the root cause of a failure, then fix it." },
    "review":   { "tier": "deep",     "role": "scout",  "description": "Independent review of finished work." },
    "outside-code": { "tier": "deep", "role": "outside-code-reviewer", "description": "Security pass before code runs that comes from outside the team, or touches dependencies, build, install or CI." }
  },
  "settings": { "verify": "", "planReviewPasses": 1, "worktrees": true, "unrouted": "build" }
}
```

Deleting the board file, or putting the old tiers back, undoes the preset.
