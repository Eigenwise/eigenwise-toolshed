# An agent that starts processes or touches data

Read this before you start a server, a browser or a background task, and before you touch a database.

- Stop a process you started by its real process id, never by name or image. In Git Bash `$!` is the shell's id, not the server's: take the id listening on your port from `netstat -ano`, stop it with `taskkill //PID <id> //F`, check the port is free. Never stop one you did not start. If you leave one running on purpose, say its address and how to stop it.
- Wait on a background task's completion notice: a loop over `pgrep -f` matches its own shell and never ends. Stop your tasks before your last message, but for one you leave running on purpose and name.
- Scratch files go in a temp folder outside the project.
- A worktree lacks ignored files. A check that needs one is reported under `uncertain`: never create a stand-in to get green.
- Running the app and reading its data is fine. Never migrate, seed or reset a database or recreate a container: other work depends on that state. If the reproduction needs that, or a test file in the project, say so in `needs`.
- When the brief has a `Shared here` section, follow it. Delete only your own scratch folder.
