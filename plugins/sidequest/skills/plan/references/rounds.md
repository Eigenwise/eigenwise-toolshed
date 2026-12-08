# Clarifying every open point, in rounds

Follow `references/grilling.md`, widened: in a plan every point the request leaves open is asked, not only what is theirs by its rule. Go through this list against the request and the code, and down every branch an answer opens:

- the odd inputs and edge cases;
- what happens when it fails or gets bad input;
- what it touches or plugs into;
- where it stops: what is in and what is left out;
- how it looks and reads to whoever uses it;
- what already exists that must keep working;
- how much or how fast it has to cope with.

What the request already says is never asked again, and what the code, the docs or a probe can answer is read, never asked: say it with where you found it. Never ask how it gets executed or shipped.

**With a person here on work that changes code, the design is in the same rounds**: every new name, type and shape other code or a client will see; what is left out on purpose; the seam it is tested at, and the tests by name. Where the behaviour lives, when more than one place is defensible, and any other that depends on the approach, comes in the round after the pick.

A round is the whole frontier, every question whose prerequisites are answered, written to the story as `questions` before it is shown. Each gives your recommended answer, written the way the code will read (`retries: number`; several parts as a list; code in backticks), and in `otherCosts` the other answer and what it costs, or each other answer in `options` with its label, what it gets and what it costs. The board letters them, A the recommended. They answer like 2B with words, or yes for every recommended answer of the round. Record each answer as a decision on the story, decided by `human`, and in the same call write the next round: what the answers opened. "You decide" ends it at once: the rest is taken at its recommended answer, decided by `default`.

It ends when no branch is assumed: an open point found later goes in the next round. What has one answer (the code or the request leaves no other, or a blind pass struck it) is taken and said in a line, decided by `default`; what is theirs is asked, and only their "you decide" makes it a default. A plan with nothing unclear asks nothing: say so in one line and go on in the same call.

An answer settles the questions and nothing else, however eager it reads ("ok go on"): nothing is filed or started on it, and the playback comes last. Work they add in an answer has a scope nobody agreed: it goes into the playback as its own ticket block. Work the asked-for result depends on stays in the story as a default they can turn off; only work it does not depend on goes to the inbox.
