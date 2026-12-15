# No blocking of edits for work that has no ticket

2026-12-14

**Asked:** enforce the engineering steps (look first, make a bug fail, write the acceptance check) on every path, inline work included, by refusing a premature write.

**Evidence:** the board checks those steps where their result is written down: on the ticket, at `start`, at the move to doing, at a worker spawn and at done. Inline work with no ticket leaves nothing to read, so a hook on Edit or Write would have to guess from the path whether a file is a test, a reproducer or the fix. That is the shell-parsing guard again with a path in place of a command: across #550 to #699 every guard issue was a false positive (see `shell-parsing-guards.md`). It would also run on every edit of every session, hold exactly the sessions that filed a ticket, and leave a shell `sed` untouched. Measured on five boards the same day: an agent was started on none of the 13 build tickets that had no `Done when`, and 2 of 283 finished build tickets were closed with no word on how they were checked, so the transitions already catch what the files show going wrong.

**Decision:** No hook refuses an edit. The checks stay on Sidequest's own transitions, which name the one move when they say no. For inline work the front-door skill says the steps, and that is text: it guides, it proves nothing.

**Would change if:** real sessions with the checks on the transitions still change code for a ticketed bug before its reproduction is on the ticket, repeatedly, in a way the ticket's log could show.

**2026-12-15, looked at again.** One live first turn of 13 built a loosely asked feature with no plan and no ticket (mid-tier model, a made-up project), and the untouched plugin skipped the plan skill in 1 of 8. A hook still could not tell that request from an exact one: both arrive as an edit with no ticket. The front door's wording was changed instead, and the next 16 first turns on the same request all planned and edited nothing, while an exact request was still built inline in 4 of 4. The decision stands. It would change if sessions keep building loose requests unplanned with that wording in place.
