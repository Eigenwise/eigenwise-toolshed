# Clarifying what is theirs, in grouped rounds

Follow `references/grilling.md`. Go through this list against the request and the code, and down every branch an answer opens. It is your own checklist: what it turns up is sorted below, never read out as a questionnaire.

- the odd inputs and edge cases;
- what happens when it fails or gets bad input;
- what it touches or plugs into;
- where it stops: what is in and what is left out;
- how it looks and reads to whoever uses it;
- what already exists that must keep working;
- how much or how fast it has to cope with.

What the request already says is never asked again, and what the code, the docs or a probe can answer is read, never asked: say it with where you found it. Never ask how it gets executed or shipped.

**Open with their goal, then challenge.** The first thing they read is their goal in their own words and one example of done they can check, then the actual problem as the code shows it, then the weakest assumption in the request with the evidence: it contradicts the code, is larger than the problem needs, or has a cheaper route. Say what you would do about it. With nothing weak found, say so in a line; never invent one.

**Sort every open point into one of three**:

- **One answer.** The code or the request leaves no other, or a blind pass struck it: taken and said in a line, decided by `default`.
- **Small and undone cheaply.** A name, a default value, a wording, where a helper lives: taken at your recommended answer, decided by `default`, the answer ending with what it costs to change later. The board lists these with the questions, and the person overrides one by saying so: record that as decided by `human`, in their words. Never a choice a reviewer would argue about: unsure, ask it.
- **Theirs.** It changes what gets built, is costly to undo, spends money, reaches outside the project, or is taste or product direction: asked.

**Ask what is theirs in rounds, grouped by topic.** A round is every question whose prerequisites are answered, written to the story as `questions` before it is shown. Put related questions next to each other and start each with its topic in a word or two (`Scope: ...`, `When it fails: ...`), so a round reads as a few groups, never a flat list. A question the others hang off goes out alone and first: its answer decides which of them still exist. Keep it in proportion: a few questions a round, only what is really theirs, and stop asking once it is settled. Work of an hour never gets a meeting. Each question gives your recommended answer, written the way the code will read (`retries: number`; several parts as a list; code in backticks), and every other real answer in `options`, each with a label of a few plain words, what it gets and what it costs (one other answer can go in `otherCosts`). The board letters them, A the recommended, and gives every question a place for their own words. They answer like `2B` with words, in their own words alone, or yes for every recommended answer of the round.

**It is a discussion: wait, then work with what comes back.** Record each answer as a decision on the story, decided by `human`, in their words. An answer in their own words, or one that corrects you, is followed up before the next round: say back what you took from it, look into what it changes in the code, and say what that does to the plan. Where an answer changes the design, the next round goes deeper there. A question they left unanswered stays open: never take its recommended answer for them, ask it again with the next round. Only their yes to the round, or "you decide", takes recommended answers, and then you say which, a line each. "You decide" ends the questions at once: the rest is taken at its recommended answer, decided by `default`. It covers the design and nothing else: never a commit, a push, money or anything that leaves the project.

**With a person here on work that changes code, the design is in the same rounds**: every new name, type and shape other code or a client will see; what is left out on purpose; the seam it is tested at, and the tests by name. Where the behaviour lives, when more than one place is defensible, and any other that depends on the approach, comes in the round after the pick.

It ends when no branch is assumed: an open point found later goes in the next round. A plan with nothing unclear asks nothing: say so in one line and go on in the same call.

Work no open question touches carries on meanwhile. Never ask whether to ask, or whether to start.

When they say to skip a step (the questions, a reproduction, a review), that covers that step of the work they named and nothing beside it: record it in their words where the step's result would have gone, and keep every other step.

An answer settles the questions and nothing else, however eager it reads ("ok go on"): nothing is filed or started on it, and the playback comes last. Work they add in an answer has a scope nobody agreed: it goes into the playback as its own ticket block. Work the asked-for result depends on stays in the story as a default they can turn off; only work it does not depend on goes to the inbox.
