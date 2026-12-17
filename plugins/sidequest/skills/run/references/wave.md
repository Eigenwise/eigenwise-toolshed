# Running a wave

With five or more frontier tickets and workflows available, run the saved wave workflow and say so in one line. It runs each ticket and then a review of it as a pipeline, except for a ticket whose entry says `review` false (a `small-edit` one, an `untrusted-code` one, one of a story whose whole change is reviewed at landing). Call `start` for each ticket with `forWave: true`. The answer prints no brief and no Agent call. It gives the ticket's entry as one line of JSON, with the file that holds its brief, the review route as another, and the ticket's What as written: read it, and a ticket whose own text holds it back is left out of the wave and parked with those words, as the run skill says. Paste the entries as they are, never type or change them. An entry with `worktree` false is a ticket on a board whose folder has no git, or in a project whose `.claude/worktrees` is a link: its brief tells the worker to make its own worktree or names the one Sidequest made, so the entry asks for no isolation and you add none:

```
Workflow({ name: "sidequest:wave", args: {
  tickets: [<the entry line of each ticket>],
  reviewRoute: <the reviewRoute line>
} })
```
