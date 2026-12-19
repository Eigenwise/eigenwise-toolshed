# companion

A local workspace over the projects you pick. It shows what you are working on, what changed, what waits on you and what to do next, read from the files the other Toolshed plugins already keep. It writes none of them: an answer you give a plan is queued for the main session that owns it, which records it on the board itself.

Nothing runs unless you start it: installing it starts nothing, and it opens no port or window of its own accord. Its hooks module starts nothing: in process, it adds one tool that writes a plan's presentation. At a plan's first round that tool's reply says where the companion stands for the project and what to say to have it opened; only when the project has turned that on does it name one command the session runs through its normal permission, and when the project keeps it closed it says nothing.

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
- `--read-only` takes no answers and writes nothing in the project, apart from the instance file under Safety. The page says so and offers no Submit answer.
- `--text` is the text route: it prints the same summary once, with no server, and exits. It opens with the overview's count, then per project what waits on you, what runs, what is blocked and the answers queued by code.
- `--status` prints one JSON line: whether a live companion serves the folder (a worktree counts as its main checkout), its address, kind, read-only or not, the pages open and the switch below as `on`, `off` or `unset`. A writable companion wins over a read-only viewer; with only a viewer it reports that one, read-only. An older companion that does not count its pages shows `pagesOpen: null`; `--open` starts the current one beside it. It exits 0 only while one does.
- `--open [--plan <id>]` is what you ask for when you want the companion: it starts the server in the background when no writable one serves the folder and opens that plan's page once, whatever the switch says. Beside a read-only viewer it starts a writable companion on the next free port and leaves the viewer alone; with `--read-only` it reuses the viewer. With a page up, on CI, over SSH or with no display it opens nothing.
- The switch is `openAtPlanning` in `.claude/companion/settings.json`, kept out of git. Unset (no file or key), a plan's first round only says where the companion stands and what to say to have it opened. `--open-at-planning` writes `true`: the first round then names the `--open` command. `--keep-closed` writes `false`: the first round says nothing. Delete the file to go back to unset.

Overview shows each project with one row per open feature and one signal: Waiting for you, Stopped, or No action needed. The heading counts features with a decision or review of yours pending; a retry, an agent's review, blocked work and proposed tasks never count. An unreadable board says unavailable. Quartermaster's proposals are one quiet line in their project.

The page opens on the overview: each project a panel, each open feature a row that says Waiting for you, Stopped or No action needed. A waiting row opens its question. Every screen has Overview, the projects and a Back that names where it goes, and nothing else above it. Back restores the view as you left it, unsent words included; a background change moves nothing. Once you have been somewhere, a visit lands on the view last open in the project last open. A feature has one header (its project, name, state and how many tasks are done) and tabs: Question when something is asked, Plan and Work breakdown. The work breakdown lists its next decision, then its tasks, what needs you apart, each with its state in words, purpose, blockers and latest check or review; the log is one press deeper. Tasks reviewed with their feature are one line, "N built, awaiting one combined review". A feature's reading opens on its outcome, open point, settled decisions and proof; the rest is folded.

"All features" lists each feature on one line with its purpose, its tasks counted in words and a mark when it needs you, then the tasks with no feature, Quartermaster's proposals apart as project-wide improvements, and the other projects. Names are cut from the titles on file, never rewritten. Board ids, branches and worktrees sit in an opened item's details with a copy press. A question shows the choices compared on one side and your answer on the other.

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
- `answer` is the inline view's own and is hidden from the model. It queues an answer or a discussion, or withdraws one, with the same checks as the browser page.
- `take_answer { code }` takes exactly one queued answer or discussion, once, and returns it as text and data. It writes a receipt naming the branch and worktree the server runs in. It refuses an unknown code, one already taken, one whose plan changed since it was queued, and one addressed to a known owner in another checkout.

A host that declares MCP Apps gets `workspace` with the resource `ui://toolshed-companion/workspace.html` and draws the view inline. It carries no fonts, fetches nothing, and follows the host's theme. A client that does not declare MCP Apps gets the same tool with no view and reads the text.

## Answering a plan

Open a plan with questions or one that waits for your yes. It says why you are asked and shows every choice with what it gets and costs. The recommended answer is marked A and is never chosen for you; your own words are an answer by themselves. The draft stays in this browser until sent, and what Submit answer sends is listed above it, with the feature and project it is for. Discuss, no decision, beside it, sends your words as a discussion and answers nothing.

A planning session may add plain wording and small pictures through the companion's `present` tool, which checks them as the page does and writes `.claude/companion/presentations/<plan id>.json`; a hand-written file is checked the same way. A choice may show a wireframe or a ranked preview of real items; step strips and lanes are not drawn. The skill has the recipe.

Submit answer writes one file, `.claude/companion/handoffs/<code>.json` in the project's main checkout. It holds your answer, the plan's round and revision, a six-character pickup code and the owner it was shown for. To have a session take it in, say in that session: `Take the companion answer <code>.` The session needs the MCP server above, and it records the answer on the board itself.

Submit answer never messages a conversation. After an answer is queued, the view may offer a separate, labelled press, **Take it in this conversation**, which sends that line. It appears only when this server runs in the checkout the answer is addressed to, or no owner is on file. A matching checkout is not one chat, since two chats can share it. Otherwise the view shows the code and the line to say.

What the view says about an answer is read from files, never assumed:

- **Saved in this browser**: a draft, not sent.
- **Queued, not yet picked up**: the file is there and no session took it. You can withdraw it.
- **Picked up**: a session took it in and left a receipt.
- **Recorded**: the plan's file records the same answer.
- **Answered differently elsewhere**: the plan's file records another answer. Both are shown.
- **Stale**: the plan changed since the answer was queued. Withdraw it and answer the plan as it is now.

A send is refused, with the draft kept, when the questions, the proposed tickets or the plan's owner changed since the draft, when another answer to the same round is already queued, or when the plan is answered already. Sending the same draft twice queues it once.

**Discuss this without answering**, under each question, sends your question to the plan's session as a discussion under its own code, taken with the same line. It answers nothing and the question stays open. In the inline view it is handed to this conversation where the take press would be offered; otherwise, or when the host refuses, your words stay and the view says it was not delivered, with the code and the line.

## What it will not do

- It listens on 127.0.0.1 only. A request whose Host is not that address and port is refused. No CORS header is ever sent.
- Its one write, an answer or a discussion, needs a JSON POST whose Origin is its own address and which carries a page key, new at each start.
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

The page serves the Karla variable font from `web/fonts/`, under the SIL Open Font License, with its licence file beside it. The desktop shell, Electron, is the one runtime dependency. It lives in its own folder and is installed only by whoever wants the window.
