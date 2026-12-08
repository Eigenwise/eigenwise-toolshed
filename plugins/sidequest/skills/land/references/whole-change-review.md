# One review of the whole change

A story built in more than one build ticket gets one review of its whole change, by one reviewer, once, on the landing branch before the verify. Its build tickets were not reviewed one by one: the board noted `review skipped: reviewed with its story` on each when it finished, which is not a pass, and the reply to the last one's finish says this review is due (`All 3 build tickets of PL-S2 are back`), once per story. A checkpoint before that lands without it. When a sibling was parked, dropped or is at `needs-you`, no reply comes: a ticket this landing holds with that skip as its last review note gets this review anyway, on what the landing holds. A story of one build ticket, or a ticket with no story, keeps its own one review and gets nothing more.

## Start it

One `sidequest:scout` in the foreground, so it comes back in this same turn. Its prompt starts with `[route:review]` and nothing before it: a ticket id first would file the run as that ticket's review. Give it the landing branch and the branch it ends up on, the folder where it is checked out (read and run, never write), the story file in `.sidequest/stories/` to read first (where it is going, the decisions, what is out of scope), and the three things to read for in one brief:

1. **Simple.** Anything the decisions did not ask for, anything written twice that could be one, anything harder to read than it has to be. Each finding names the simpler shape.
2. **Correct.** Try to break it: the edges, empty or odd input, two pieces that work alone and not together, what happens when a step fails. Run what can run without writing files.
3. **This project's ways.** First the rules the repository wrote down (rules files whose `paths` match, instruction files, a contributing or style page, linter config), then how nearby code already does the same kind of thing: names, where things live, a helper it should have reused.

It reports only findings it checked and is sure of, with file and line, what is wrong, the smallest fix, and one mark:

- `fault`: wrong behaviour, a crash or lost data, a claim in it that never ran, or a break of a rule the project wrote down (name the file that states it).
- `judgement call`: taste, a trade-off, a nicer structure, a rule nobody wrote down.

## Read it

One list, most severe first. Read each finding against the code before you keep it, and drop one the code shows wrong. The marks above decide, not the reviewer: a fault that is only taste is a judgement call, and a judgement call that breaks a written rule is a fault. Then note `whole-change review: <n> faults, <m> judgement calls` on each build ticket of the story: the board reads it, so a landing after the fixes does not run it again.

## Faults

Fixed with no question, before the verify, the way `run` step 5 handles a failed review: a `review fail:` note on the ticket whose change holds it. A ticket that ran again after a fault is reviewed on its own, as `run` step 5 says: the board writes no second story skip for it, and neither does a ticket added after this review ran. Small and clear, fix it yourself on the landing branch; otherwise the ticket goes back to `ready`, runs again on its branch, and once it passes, its branch is merged into the landing branch again. Either fix is read again as `run` step 5 says, and a ticket's second failure stops it there too.

## Judgement calls

None: nothing is shown and the landing goes on. Every one is the person's: none is taken by default, whatever the rule on other choices says. Write them all on the story as its `questions`, in one write that keeps any question still open there (the write replaces the list). Each question is the finding in one line with where it is, the pick you recommend as `recommended` and the other two as `options`, each with what it gets and costs. Recommend fix now for what would cost the next person who reads or changes the code, leave for taste alone. The picks:

- **Fix now**: fixed on the landing branch before it goes out, as a fault is, then the verify runs again.
- **Later**: an `inbox` ticket with the finding, outside the story, so a landed story does not stay on show.
- **Leave**: nothing changes. The decision on the story is the record.

Show what the write's reply says to show. Steps 4 and 5 run while they read. The tickets stay in `review` until the picks are in, which keeps the questions on the board. Each pick goes on the story as a decision, which takes its question off.
