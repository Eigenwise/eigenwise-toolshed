# companion

A local workspace over the projects you pick. It shows what you are working on, what changed, what waits on you and what to do next, read from the files the other Toolshed plugins already keep. It writes none of them: an answer you give a plan is queued for the main session that owns it, which records it on the board itself.

Nothing runs unless you start it: installing it starts nothing, and it opens no port or window of its own accord. Its hooks module starts nothing: in process, it adds one tool that writes a plan's presentation.

```bash
claude plugin marketplace add Eigenwise/eigenwise-toolshed
```

```bash
claude plugin install companion@eigenwise-toolshed
```

## In a browser

```bash
node plugins/companion/scripts/companion.mjs --root <folder> [--root <folder>] [--port <number>] [--read-only] [--text]
```

From an installed copy the script sits under `scripts/` in the plugin's folder. Give a project folder or any linked worktree of it.

- It prints one address, `http://127.0.0.1:4747/` unless that port is taken, then the next free one. Open it in a browser.
- Ctrl+C stops it.
- Started again for the same folders, it prints the running address and starts no second server.
- `--read-only` takes no answers and writes nothing in the project, apart from the instance file under Safety. The page says so and offers no Send.
- `--text` is the text route: it prints the same summary once, with no server, and exits. It covers what each project is working on, what waits on you, what runs, what is blocked and the answers queued by code.

The page shows three levels, labelled in words: the project, the feature or ticket (the board's plan) and its agent tasks. A visit lands on the feature last chosen in the project last open. Under the feature's name sits its one next decision with what it asks, then its tasks in lanes: what needs you apart from what goes on without you. Tasks whose review waits for one review of the whole feature are one line, "N built, awaiting one combined review". Only a task that cannot start names what it waits on.

"All features" lists each feature on one line with its purpose, its tasks counted in words and a mark when it needs you, then the tasks with no feature, Quartermaster's proposals apart as project-wide improvements, and the other projects. Names are cut from the titles on file, never rewritten, and a tracker key shows only when one is on file. Board ids, branches and worktrees are in an opened item's details with a copy press. A decision opens one question at a time, with the project and feature named above it and above Send.

## In its own window

```bash
node plugins/companion/scripts/desktop.mjs --root <folder> [--root <folder>] [--port <number>] [--read-only]
```

This needs Electron, installed once inside `plugins/companion/desktop/`:

```bash
npm ci
```

```bash
npx --no install-electron
```

It is a large download, checked against the hash the package ships. There is no installer and no signing, so packaging waits on that decision. Nothing starts at login, and no shortcut or system setting is written. Without Electron the command says so and prints the browser command instead.

The window has a tray icon (the menu bar on a Mac). Closing the window hides it, and Quit stops only the window and its own server. A second start brings the one window forward. It keeps its first port, so a half-written answer survives a restart.

It was checked on Windows only. macOS and Linux are not verified. To check your own system, run this after installing Electron. It uses a sample project in a temporary folder, never a real board, and prints one line per step, seen or not seen:

```bash
node plugins/companion/scripts/desktop-check.mjs
```

## As an MCP server

A host starts the server only once you add it. The entry is a command and arguments, so any host that takes a stdio server can use it:

```bash
node <plugin folder>/scripts/mcp-server.mjs --root <folder> [--root <folder>] [--read-only]
```

For Claude Code: `claude mcp add companion -- node <plugin folder>/scripts/mcp-server.mjs --root <folder>`. It opens no port. Three tools:

- `workspace` returns the overview, or one plan or ticket by `id`.
- `answer` is the inline view's own and is hidden from the model. It queues or withdraws an answer with the same checks as the browser page.
- `take_answer { code }` takes exactly one queued answer, once, and returns it as text and data. It writes a receipt naming the branch and worktree the server runs in. It refuses an unknown code, one already taken, one whose plan changed since it was queued, and one addressed to a known owner in another checkout.

A host that declares MCP Apps gets `workspace` with the resource `ui://toolshed-companion/workspace.html` and draws the view inline. It carries no fonts, fetches nothing, and follows the host's theme. A client that does not declare MCP Apps gets the same tool with no view and reads the text.

## Answering a plan

Open a plan with questions or one that waits for your yes. The recommended answer is marked A and is never chosen for you. Your choices stay in this browser as a draft until sent.

A planning session may add plain wording and small pictures through the companion's `present` tool, which checks them as the page does and writes `.claude/companion/presentations/<plan id>.json`; a hand-written file is checked the same way. A choice may show a wireframe or a ranked preview of real items; step strips and lanes are not drawn. The skill has the recipe.

Send writes one file, `.claude/companion/handoffs/<code>.json` in the project's main checkout. It holds your answer, the plan's round and revision, a six-character pickup code and the owner it was shown for. To have a session take it in, say in that session: `Take the companion answer <code>.` The session needs the MCP server above, and it records the answer on the board itself.

Send never messages a conversation. After an answer is queued, the view may offer a separate, labelled press, **Take it in this conversation**, which sends that line. It appears only when this server runs in the checkout the answer is addressed to, or no owner is on file. A matching checkout is not one chat, since two chats can share it. Otherwise the view shows the code and the line to say.

What the view says about an answer is read from files, never assumed:

- **Saved in this browser**: a draft, not sent.
- **Queued**: the file is there and no session took it. You can withdraw it.
- **Taken**: a session took it in and left a receipt.
- **Recorded**: the plan's file records the same answer.
- **Answered differently elsewhere**: the plan's file records another answer. Both are shown.
- **Stale**: the plan changed since the answer was queued. Withdraw it and answer the plan as it is now.

A send is refused, with the draft kept, when the questions or the proposed tickets changed since the draft, when another answer to the same round is already queued, or when the plan is answered already. Sending the same draft twice queues it once.

## What it will not do

- It listens on 127.0.0.1 only. A request whose Host is not that address and port is refused. No CORS header is ever sent.
- Its one write, an answer, needs a JSON POST whose Origin is its own address and which carries a page key, new at each start.
- Projects are named by an id like `p1`, never a path. No request names a file or a command. The only command it runs is a fixed `git worktree list --porcelain` in each folder you gave.
- It is read-only on every plugin's files: the board under `.sidequest/`, Quartermaster's proposals, Observability's ledger rows (turn time, model and count, never a prompt or session name), Live Rules' rule names and counts, and which plugins are installed and switched on. `ARCHITECTURE.md` lists each path.
- The folders it writes are `.claude/companion/handoffs/` and, through the `present` tool, `.claude/companion/presentations/`; each keeps itself out of git. Delete them to undo. While running it also keeps one small instance file under `toolshed-companion/instances/` in the system's temporary folder, removed on stop, so a second start finds the first. The desktop window keeps its own `desktop.json` (port and page) in its data folder.
- It sends nothing anywhere and has no telemetry.
- A ticket's owner is only what is on file: its branch, the checkout holding that branch, who started it, its newest log line. Otherwise the view says not recorded.

## What was checked

At protocol level: the tests drive the MCP server over stdio with and without the MCP Apps capability, and the browser server over real requests, including stale, duplicate and wrong-origin sends.

No real MCP Apps host was tried.

```bash
node --test "plugins/companion/scripts/**/*.test.mjs"
```

## Fonts

The page serves Newsreader and Karla variable fonts from `web/fonts/`, both under the SIL Open Font License, with their licence files beside them. The desktop shell, Electron, is the one runtime dependency. It lives in its own folder and is installed only by whoever wants the window.
