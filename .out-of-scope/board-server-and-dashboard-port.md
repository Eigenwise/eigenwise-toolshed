# No board server and no dashboard port

2026-11-16

**v1 had:** a board MCP server with dozens of tools over SQLite, plus a local dashboard server (`server.ts`, 1,612 lines), a Svelte app and a committed `dist/`.

**Evidence:** Since 2026-08-02 the dashboard saw 14 commits across the app and server, against 1,393 to Sidequest's source. Agents verifying dashboard changes stopped the live server. Its write API had no authentication, which is why a LAN bind was declined (#148). Listing the board overran the MCP size ceiling (#829).

**Decision:** The board is plain files. The view is a pane the host draws, with no server, no port and no build step. Four tools, compact by default.

**Would change if:** users need a view outside Claude Code, and a static render of the files cannot serve it.

**What changed (2026-12-17):** a narrow exception. A separately started, optional, loopback-only, protected companion (`plugins/companion`) and a standard MCP App. The evidence, seen on 2026-12-17 with two sessions on one board: answers pressed in one session's board pane were submitted into that session's chat although another session had planned the story, and reached the planning session only when relayed by hand. The one view outside a session is a static page that cannot take a reply, so its answers come back by copy and paste. The companion reads the plugins' files and writes none of them: an answer leaves as a handoff file that the owning main session takes in by its pickup code and records itself. The plain-file owners stay. It needs no daemon, and installing it starts nothing. Its one runtime dependency is the desktop shell, kept in its own folder and installed only by whoever wants the window.

**What stays out:** a server anyone gets without starting it, a process started by a hook or at install, a LAN bind, an unauthenticated write or any request that names a file or a command, a database, a build step, a committed bundle, and telemetry.
