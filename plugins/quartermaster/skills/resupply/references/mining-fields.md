# What the mining holds and how to weigh it

`scripts/mine.mjs` reads this machine's transcripts for the project and its worktrees, and prints one object under 24 KB (`truncated: true` when it dropped the tail of the longest lists to fit). Everything comes from it. Never open a transcript.

## Fields

- `window`: the days and the session cap used (`--sessions` counts sessions, not transcript files, since copies are joined first; at most five times that many files, 200 at least, are read), and `boundBy`: `days`, `sessions`, or `files` when the file cap cut the read.
- `sessions[]`, newest first: `sessionId`, `transcripts`, `started`, `minutes`, `prompts`, `toolCalls`, `toolErrors`, `denials`, `interrupts`, `corrections`, `title` (the newest transcript's own, cut to 120), `openingAsk` (the first prompt the person typed, cut to 240), `goal` (`condition` cut to 300, and `met`), `humanDriven` (two or more prompts typed). A resumed or forked session writes a new transcript carrying the earlier records again; transcripts that share a record are one session, `transcripts` says how many, and every number counts each record once.
- A prompt is only what the person typed: a turn stamped human, or one with no stamp that does not open with another session's message line. A stamped turn is the person's whatever it says. A record with no id (a title, a goal) is counted once however many transcripts carry it. A hook error names the script file the hook ran, or the event alone when its command names none, never the interpreter. A turn from another session, a plugin, a task notification, a schedule, the host or an SDK caller is never a prompt, a correction, a sample or an opening ask.
- `purpose.goals`: how many goals were set and met, with samples and the number of sessions each was set in. `purpose.areas`: the two directory segments nearest the files the work touched, scratch and temp folders left out; in a run for one project only files inside its checkout or its worktrees count, and `--all-projects` counts every file.
- `friction`: `interrupts`; `corrections` with `count`, `byTheme` (commit/git, scope, style/voice, tooling, verification, other) and up to 12 `samples` (a cut quote, its theme, the tool call just before it, its session); `denials` split into `byTool`, `byKind` and `hookBlocks` (a hook's own block, not a rule denial); `toolErrors`; `hookErrors` (a hook that exited nonzero or timed out, named by its event and the script it ran, `SessionStart:resume session-start`, or by the event alone when the record names no script).
- `attribution`: plugins, skills and connectors the tool calls were attributed to, `skillsInvoked` (the Skill tool) and `slashCommands`.
- `habits`: `commands` by program name, with a second word only for a program that has subcommands (`git push`, `npm run`; `mysql` alone), `webSearches`, fetched `hostnames`.
- `decisions`: what the project applied (`applied`, `rolledBack`) and refused (`rejected`), from `.claude/quartermaster/`.

Counts are the script's. Quote them as printed, never rounded, and never tie a command to a session the aggregate did not.

## Weighing

- A goal is the person's own standard. It is rare: its absence means nothing.
- `title` and `openingAsk` agree more often than not. Where they differ, the title shows where the work went and the ask what was wanted.
- Sort `sessions` by `toolCalls` and `minutes`. Ten one-prompt sessions are not ten times the marathon that moved the work.
- Leave out `humanDriven: false`. Hooks and harnesses spawned those sessions, and there are often far more of them than real ones, so counting their titles reports the automation back as the person's goal.
- A session of hundreds of prompts over days, or one read from several `transcripts`, is a container: it was resumed again and again and its title names only its latest subject. Read `goal`, `purpose.areas` and the top commands for it.
- A goal that names something to finish (ship it, migrate it) shows its own progress. A goal that names a property (reliable, correct, fast enough) shows none without a way to measure it, which is finding one in the order.
- Quotes are the person's words back at them, masked the way a recorded command is. Masking misses a secret written as an ordinary word in a sentence (a password typed after "the password is"), so such a word can print: never repeat a quote you did not need, and never copy a word that looks like a credential into a proposal. Keep them short, and only where they carry the finding. A correction is a lead, not a verdict: read the quote and the call before it.
- Attribution counts show use, and absence is only a hint. Say "no recorded tool activity in the window", never "unused": a plugin that only injects context shows nothing.
