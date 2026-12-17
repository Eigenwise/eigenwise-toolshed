# Routing presets

A project follows Sidequest's table below unless `.sidequest/board.json` changes a kind or the tier a kind runs on, or adds a kind; then the table is the project's own. The first line of the board's `routing` view says which. A board file that only repeats this table still follows it.

| Tier | Model | Effort | Categories |
| --- | --- | --- | --- |
| light | sonnet | low | read-code, small-edit |
| standard | sonnet | medium | implement |
| deep | opus | high | architecture, debug, investigate, review, ui, untrusted-code |
| top | fable | high | (none by default; reached by stepping up) |

No kind routes to the top tier by default. A stuck ticket reaches it by stepping up: `start` with `stepUp: true` runs that one attempt on the next heavier tier, so a deep ticket steps up to top.

`scout` categories (read-code, investigate, review) never write files. `worker` categories (small-edit, implement, architecture, debug, ui) do. `untrusted-code` reads only, with no shell. Earlier names still route as the current ones: `explore` as read-code, `research` as investigate, `quick` as small-edit, `build` as implement, `hard` as architecture, `outside-code` as untrusted-code. Tier models are `haiku`, `sonnet`, `opus` or `fable`.

A kind is a kind of work that needs another model, effort or agent role. A part of the codebase (a package, a service, the plugins) is never a kind: that work is `implement`.

A description is written for the agent that picks a kind. Its first sentence is what the pane shows, so it says what the kind is for in a few words. The rest says when to use it and where its edge in difficulty lies with the nearest kind (`small-edit` below `implement` below `architecture`, `read-code` below `investigate`).

## The preset question

Recommend the first. Each preset changes the tiers below; every tier it does not name keeps its default.

- **Keep Sidequest's table (Recommended):** the table above. It writes nothing.
- **Thrifty:** light on haiku/low, top on opus/high.
- **Max quality:** standard on opus/medium, deep and top on fable/high.

## Writing it

A tier counts only with a string `model` and a string `effort`; Sidequest drops any other tier and uses its default. A category's `tier` must name a tier.

Keeping the table writes no `tiers` and no `categories` and leaves any already in the file alone. Any change, a preset included, writes the whole table, both keys in full, with only the tiers and kinds the change names replaced, keeps every other key in the board file, and says in one line whose table it now is, as the first line of the `routing` view says. On a change with no board file yet, write the full file below. A full file looks like this:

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
    "read-code":      { "tier": "light",    "role": "scout",  "description": "Look up existing code. Find where something lives or how it works and report it; changes nothing. A reproduction, a measurement or the web is investigate." },
    "small-edit":     { "tier": "light",    "role": "worker", "description": "A few lines, one spot. The ticket names the place and nothing is left to decide. More than one place, or any choice, is implement." },
    "implement":      { "tier": "standard", "role": "worker", "description": "A feature or known fix. The approach is clear; its tests and docs are part of it. The default. An open approach, several areas or anything costly to undo is architecture." },
    "architecture":   { "tier": "deep",     "role": "worker", "description": "Approach open, or risky. The approach is not settled, the change spans several areas or contracts, or it is costly to undo: stored data, deletes or migrations." },
    "debug":          { "tier": "deep",     "role": "worker", "description": "Bug, cause not known. Find the root cause, then fix it. A cause already seen is implement." },
    "investigate":    { "tier": "deep",     "role": "scout",  "description": "Real digging, no edits. Reproduce a problem, measure, or research in the running thing or outside the code. A lookup in the code is read-code." },
    "review":         { "tier": "deep",     "role": "scout",  "description": "Check finished work. An independent read against its ticket before it lands." },
    "ui":             { "tier": "deep",     "role": "worker", "description": "Interface look and feel. Screens, layout and wording on screen where design quality is the bar. Plain front-end logic is implement." },
    "untrusted-code": { "tier": "deep",     "role": "outside-code-reviewer", "description": "Check before it runs. A security pass on code from outside the team, or on a change to dependencies, build, install or CI." }
  },
  "settings": { "verify": "", "planReviewPasses": 1, "unrouted": "implement" }
}
```

Going back to Sidequest's table removes `tiers` and `categories` from the board file.
