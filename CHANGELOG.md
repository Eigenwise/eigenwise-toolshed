# Changelog

One section per release window. Each window is a single commit on `main` that moves every
changed plugin at once, tagged `v<marketplace version>`, with matching per-plugin changelogs
under `plugins/<name>/CHANGELOG.md`.

Releases before v3.208.0 predate this file and are not backfilled; `git log` is the record for
those. Entries are generated from `.release/unreleased/*.md` by `scripts/release/cut.mjs`, so
nothing here is hand-written.

## v3.627.0 (2026-11-30)

### sidequest 6.10.3 → 6.10.4

#### Fixes

- The integration quality gate no longer says measured for a change it did not measure (GH-896)
  A change with only Python files, with a quality gate configured, got a receipt saying measured with nothing in it, and the closeout read Quality: measured, passed. A change with Python and JavaScript files got measured for the JavaScript and nothing said the Python was left out. Now, with coverageCommand set in .claude/quality-gate/crap.json, the gate gets every file type it can score, Python included. Without it, a change whose source files the gate could not read gets not measured, and the receipt and the closeout name the files and say how to measure them.

## v3.626.0 (2026-11-25)

### quartermaster 1.1.2 → 1.1.3

#### Fixes

- Toolshed v1 is deprecated: the session briefing and the update skill say so and point to v2 (GH-886) [`0e07c69`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0e07c699c9ff2d99dd493d3bd7f5b3ae8190dc9a)
  Sidequest: the session-start block carries one line saying v1 is deprecated as of 25 November 2026 and where the move to v2 is described, and it no longer offers to file a GitHub issue for a v1 defect. Quartermaster: update-toolshed says v1 is deprecated before it updates and points at UPGRADING.md on the v2 branch. The README, the docs landing page and the marketplace description carry the same notice.

### sidequest 6.10.2 → 6.10.3

#### Fixes

- Toolshed v1 is deprecated: the session briefing and the update skill say so and point to v2 (GH-886) [`0e07c69`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0e07c699c9ff2d99dd493d3bd7f5b3ae8190dc9a)
  Sidequest: the session-start block carries one line saying v1 is deprecated as of 25 November 2026 and where the move to v2 is described, and it no longer offers to file a GitHub issue for a v1 defect. Quartermaster: update-toolshed says v1 is deprecated before it updates and points at UPGRADING.md on the v2 branch. The README, the docs landing page and the marketplace description carry the same notice.

## v3.625.0 (2026-11-17)

### sidequest 6.10.1 → 6.10.2

#### Fixes

- The orchestrator sends reproduction and investigation to routed executors instead of doing them itself (GH-857) [`5e3a462`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5e3a46217d02cbf5d14de4939fa840191c84dc35)
  Sidequest: the session-start block and the user-story reproduce step now say that a reproduction, a measurement or an investigation goes to a routed executor, and that the user is told what is running and what came back.

## v3.624.0 (2026-11-17)

### sidequest 6.10.0 → 6.10.1

#### Fixes

- A busy board list pages instead of silently dropping rows past the MCP result ceiling (GH-829) [`89d577d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/89d577dd2a2d32839fa86769c0fb83ba05a85296)
  Sidequest: the list tool now costs each row the way it is emitted, so a page that would exceed the result ceiling hands the extra rows to the next cursor. Before, a page of many multi-line rows was cut after the cursor was computed and a cursor walk skipped those tickets.
- integrate refuses deliveryMethod, deliveryRevision or resolvedPaths without deliveryCommit instead of running a default merge (GH-833) [`89d577d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/89d577dd2a2d32839fa86769c0fb83ba05a85296)
  Sidequest: integrate (MCP and CLI) refuses with delivery_commit_required before anything is merged, and names the accepted call: deliveryCommit as the pinned candidate, deliveryMethod manual, and the landed commit as deliveryRevision.
- groomClose says how to record a squashed candidate: deliveryCommit stays the pinned candidate, the landed commit goes in deliveryRevision (GH-834) [`89d577d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/89d577dd2a2d32839fa86769c0fb83ba05a85296)
  Sidequest: groomClose (MCP and CLI) refuses delivery fields given without deliveryCommit instead of dropping them and closing as plain grooming. The delivery_not_reachable and delivery_content_missing refusals now name the pinned candidate and the deliveryRevision route, which already worked for a candidate squashed into one commit.
- The executor briefing never orders a merge of a candidate that is only linked related (GH-838) [`89d577d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/89d577dd2a2d32839fa86769c0fb83ba05a85296)
  Sidequest: for a related link the briefing names the candidate and whether its review was rejected, and leaves the merge to the ticket description. A repair ticket now states in its description that it repairs the rejected candidate. The ticket's own earlier candidate and a source declared builds-on at dispatch are still merged.
- A builds-on dispatch works when the source commit moves a submodule pointer (GH-843) [`89d577d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/89d577dd2a2d32839fa86769c0fb83ba05a85296)
  Sidequest: work provenance reads a submodule pointer as the commit it points at on both the committed and the working side, instead of failing on git show and on reading a directory. An unchanged pointer is inherited and a moved pointer is owned work, as for a file.
- The git guards read PowerShell: a directory change moves the repository, and here-string text is not a command (GH-852) [`9c25e0e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/9c25e0e4a84ca2c40a0de3b9b0935ae804733bbf)
  Sidequest: a push after Set-Location, sl, Push-Location, pushd or chdir into another repository is judged in that repository, where it used to be refused for this session's publish lock. Git text inside a PowerShell literal here-string, such as a commit or pull request body, no longer counts as a git command. The Sidequest skill also names one shape for a status report: Done, Running, Needs you, Next.

## v3.623.0 (2026-11-17)

### model-gateway 0.56.2 → 0.56.3

#### Fixes

- Terminate downstream streams when passthrough or Grok upstreams close mid-response (GH-820)
  Destroy the downstream HTTP response when a non-Codex passthrough SSE upstream (`upRes.pipe(clientRes)`) or Grok SSE upstream (`forwardGrok`) aborts or closes before completing its response body after `HTTP 200` headers were sent, instead of leaving `clientRes` open indefinitely.
- Intake agrees the approach with the engineer before any ticket is filed: investigate, reproduce, options, discussion, then build (GH-847) [`87f62a9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/87f62a918beb0fd968819f614c269a09d9849389)
  Sidequest: the user-story flow now reproduces a reported problem, lays out the options with where they land in the code and what they cost, and discusses them with the user in rounds before a contract is played back for a yes. After that yes, execution never asks for a go-ahead. Model Gateway: a readiness gate the host could not run (app shutting down, node missing, truncated stdin) no longer blocks the prompt with no message; the gate still blocks by its own exit 2 when the gateway is not ready. Quartermaster: the SessionStart nudge no longer promises a Stop-time offer that holds a pause open. Quality Gate: the band draws again on Claude Code 2.1.326, which refuses a band row whose Box holds the engine's own node and carries a width.

### observability 1.1.0 → 1.1.1

#### Fixes

- Observability's /observability:track command works again: the skill that shadowed it is gone (GH-807) [`4d6c284`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4d6c284c130e72df0bfcb26f30b1ada5a144494b)

### quality-gate 1.5.0 → 1.5.1

#### Fixes

- Intake agrees the approach with the engineer before any ticket is filed: investigate, reproduce, options, discussion, then build (GH-847) [`87f62a9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/87f62a918beb0fd968819f614c269a09d9849389)
  Sidequest: the user-story flow now reproduces a reported problem, lays out the options with where they land in the code and what they cost, and discusses them with the user in rounds before a contract is played back for a yes. After that yes, execution never asks for a go-ahead. Model Gateway: a readiness gate the host could not run (app shutting down, node missing, truncated stdin) no longer blocks the prompt with no message; the gate still blocks by its own exit 2 when the gateway is not ready. Quartermaster: the SessionStart nudge no longer promises a Stop-time offer that holds a pause open. Quality Gate: the band draws again on Claude Code 2.1.326, which refuses a band row whose Box holds the engine's own node and carries a width.

### quartermaster 1.1.1 → 1.1.2

#### Fixes

- Intake agrees the approach with the engineer before any ticket is filed: investigate, reproduce, options, discussion, then build (GH-847) [`87f62a9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/87f62a918beb0fd968819f614c269a09d9849389)
  Sidequest: the user-story flow now reproduces a reported problem, lays out the options with where they land in the code and what they cost, and discusses them with the user in rounds before a contract is played back for a yes. After that yes, execution never asks for a go-ahead. Model Gateway: a readiness gate the host could not run (app shutting down, node missing, truncated stdin) no longer blocks the prompt with no message; the gate still blocks by its own exit 2 when the gateway is not ready. Quartermaster: the SessionStart nudge no longer promises a Stop-time offer that holds a pause open. Quality Gate: the band draws again on Claude Code 2.1.326, which refuses a band row whose Box holds the engine's own node and carries a width.

### sidequest 6.9.1 → 6.10.0

#### Features

- Intake agrees the approach with the engineer before any ticket is filed: investigate, reproduce, options, discussion, then build (GH-847) [`87f62a9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/87f62a918beb0fd968819f614c269a09d9849389)
  Sidequest: the user-story flow now reproduces a reported problem, lays out the options with where they land in the code and what they cost, and discusses them with the user in rounds before a contract is played back for a yes. After that yes, execution never asks for a go-ahead. Model Gateway: a readiness gate the host could not run (app shutting down, node missing, truncated stdin) no longer blocks the prompt with no message; the gate still blocks by its own exit 2 when the gateway is not ready. Quartermaster: the SessionStart nudge no longer promises a Stop-time offer that holds a pause open. Quality Gate: the band draws again on Claude Code 2.1.326, which refuses a band row whose Box holds the engine's own node and carries a width.

#### Fixes

- The board commit tool commits a tracked file under an ignored directory (GH-837) [`4c078f0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4c078f0ed6a7b80f0ee28c90c740f07d8490a023)
- The board commit tool can commit a resolved merge (GH-839) [`4c078f0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4c078f0ed6a7b80f0ee28c90c740f07d8490a023)
- A git guard no longer refuses read-only git after a cd it cannot resolve (GH-842) [`4d6c284`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4d6c284c130e72df0bfcb26f30b1ada5a144494b)

## v3.622.0 (2026-11-12)

### model-gateway 0.56.1 → 0.56.2

#### Fixes

- Remove owned alias pins when unwiring and repair orphan gateway settings (SQ-4105)
  Unwiring clears owned discovery flags and alias pins together while preserving user pins. Ensure repairs orphan settings and registers wired projects missing from pin sync; doctor reports both without changing them.
- Show the current Fable in /model behind the gateway (SQ-4106)
  Behind the gateway, Claude Code's /model "Fable" row ran Fable 5.1, because Claude Code lists Anthropic's cached bootstrap rows there instead of its own Fable row. Wired projects now get a "Fable" row on the current Fable through `ANTHROPIC_CUSTOM_MODEL_OPTION`, the older server row is relabelled "Fable 5.1 (previous)", and the Codex/Grok rows stay. `doctor` and `ensure` (once per Claude Code version) check the Fable, Opus and Sonnet rows against Claude Code's own.

## v3.621.0 (2026-11-10)

### model-gateway 0.56.0 → 0.56.1

#### Fixes

- Populate Anthropic picker models from normal inference requests (SQ-4102)
  Refresh the Anthropic catalog in the background on normal authenticated inference requests and write successful refreshes into Claude Code's picker cache. Keep previous rows on upstream failure and report the refresh error in doctor.

### quartermaster 1.1.0 → 1.1.1

#### Fixes

- Correction detection no longer hard-codes Dutch phrases; it matches the English openers and phrases it had before 1.1.0 (SQ-4104)

### sidequest 6.9.0 → 6.9.1

#### Fixes

- Keep package test preloads in importing-test batches (SQ-4099)
  Importing-test batches now preserve Node flags from a plugin's test script, including home-isolation preloads, while keeping the gate's selected files and concurrency. The integration summary records the runner commands.

## v3.620.0 (2026-11-10)

### model-gateway 0.55.4 → 0.56.0

#### Features

- Discover Anthropic models and advance alias pins from the catalog (SQ-4098)
  Model Gateway merges authenticated Anthropic model discovery with Codex and Grok models, keeps a one-hour disk cache, and advances default Claude alias pins from the cached catalog. Explicit overrides remain in place and diagnostics flag overrides that lag the catalog.

## v3.619.0 (2026-11-10)

### Repository

- Add the newcomer lifecycle, routing explainer and guidance notes to the Sidequest getting-started page (SQ-4043)

### model-gateway 0.55.3 → 0.55.4

#### Fixes

- Model Gateway setup authenticates the GitHub release lookup with GH_TOKEN, GITHUB_TOKEN or gh auth token, names the anonymous rate limit on 403/429, and drops Authorization on cross-origin redirects (GH-718) [`0059765`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0059765f3af32eca3bbbf0e441bc57b04c1717d9)
- Forward CODEX_GATEWAY_REQUEST_COMPRESSION to the supervised Codex proxy (GH-782)
  When `CODEX_GATEWAY_REQUEST_COMPRESSION` is set in the supervisor environment, `spawnSupervisedProxy` forwards it as `CCP_CODEX_REQUEST_COMPRESSION` unless `CCP_CODEX_REQUEST_COMPRESSION` is already explicitly set.

### quality-gate 1.4.0 → 1.5.0

#### Features

- Ship the project quality policy through Quality Gate (SQ-4057)
  Quality Gate owns project policy defaults and validation. Quartermaster proposes and writes them after approval, and its doctor detects project executor references without configuration. Sidequest uses the same installed owner for executor briefings and integration evidence, including standing-per-boundary measurement debt.

### quartermaster 1.0.3 → 1.1.0

#### Features

- Ship the project quality policy through Quality Gate (SQ-4057)
  Quality Gate owns project policy defaults and validation. Quartermaster proposes and writes them after approval, and its doctor detects project executor references without configuration. Sidequest uses the same installed owner for executor briefings and integration evidence, including standing-per-boundary measurement debt.

#### Fixes

- Permission learning respects rejections, ignores auto-mode approvals, and reads quoted arguments as data (SQ-3441)
  The auto-allowlist no longer re-adds a rule recorded as rejected in the decision ledger, or a rule for a tool whose plugin was uninstalled; both are reported as `skipped` (GH-469). Only approvals the user gave at a prompt count, read from each tool result's `permissionDecision.source` or, on older transcripts, the session's permission mode; auto-mode classifier, bypass and config approvals no longer do (GH-481). No rule is learned for a bare executable such as `Bash(curl:*)`, or for a file, path, quoted string or generated name in the subcommand slot, so one session's worktree or scratchpad argument repeated three times earns nothing (GH-457). Words inside a quoted argument are data, so `grep -F "drop ..."` no longer vetoes a fingerprint, while escaped quotes and unbalanced quotes still fail closed (GH-397). A quoted or path-invoked executable is refused with a reason instead of rendering `Bash(Blender":*)` (GH-521).
- Run update checks in the current project (SQ-3442)
  `update-toolshed --check` and `--dry-run` now run the Model Gateway doctor in the current registered project, or report the registered project checked when the current project is unknown.
- Include linked-worktree sessions in Quartermaster mining (SQ-3512)
  Quartermaster mining now includes sessions from currently registered Git worktrees and validates their recorded cwd. Auto-compaction prompts no longer count as user corrections. Decision verification's stored per-project tallies are unchanged.
- Keep SessionStart health probes off the synchronous path (SQ-4069)
  SessionStart reuses cached health observations and refreshes expensive probes asynchronously. Loaded-versus-installed plugin checks still run locally on every start.
- Learn permission rules in the background and apply them at the next start (SQ-4080)
  Fix GH-720: SessionStart applies cached permission learning before handing transcript scanning to the background, avoiding the synchronous startup scan. Learned rules land at the next session start, with current opt-in, rejection and installed-plugin checks.
- Quiet team-clone freshness checks and deduplicate update notices (SQ-4083)
  Shared plugin settings get install-only advice. Optional auto-update no longer triggers a startup action warning. Update notices share per-session state across startup, prompts, and Stop. Failed background fetches stay silent, proxy-configured environments skip them, and freshness checks and the updater honor CLAUDE_CONFIG_DIR. Document the hourly public manifest request and its privacy boundary.
- Keep workspace setup personal permissions and optional rules consistent (SQ-4084)
  Learned permissions stay in per-user settings.local.json. Setup seeds self-improvement rules only with Live Rules, syncs manifests through its installed script, and keeps the SessionStart charter active without a matching install. Remove the unused workspace installer and stale setup guidance. Doctor snippets use substituted plugin paths and warn about agent teams only when enabled in user settings.
- Clarify Stop-time resupply replies (SQ-4085)
- Keep plugins installed in other projects available during setup (SQ-4086)
  Catalog searches and mining now count project/local installs only for the matching project. The installed inventory includes scope, projectPath, and appliesToProject for each installation.
- Find and run npm-installed Claude Code on Windows (SQ-4087)
  The updater discovers Windows npm shims automatically and runs batch installs through an explicitly quoted cmd.exe invocation. Native Claude executables stay preferred.
- Detect Dutch user corrections (SQ-4089)
  Quartermaster now recognizes common Dutch correction phrases and reports English and Dutch correction detection in its resupply guidance.
- Count linked-worktree session tallies toward the main project (SQ-4093)
  Human-driven linked-worktree sessions now contribute to the main project's verification, nudges, and resupply offers. Existing worktree tally files are read without rewriting them, and verify reports their contribution in its window. Fixes GH-502.

### sidequest 6.8.1 → 6.9.0

#### Features

- Record story intake and configure review cycles (SQ-4046)
  Add the story intake record, `story_intake` MCP tool and `story intake` CLI actions. Boards can configure intake mode and one to three review cycles; existing boards default to off. Add the shared dispatch policy function for the follow-on gate wiring.
- Add a reusable independent intake review brief (SQ-4049)
  Review-audit tickets labeled `intake-review` now get an evidence-first briefing with five review parts, up to four revised human questions and a five-line verdict. The intake reference includes a ticket description template; ordinary reviews stay unchanged.
- Ship the project quality policy through Quality Gate (SQ-4057)
  Quality Gate owns project policy defaults and validation. Quartermaster proposes and writes them after approval, and its doctor detects project executor references without configuration. Sidequest uses the same installed owner for executor briefings and integration evidence, including standing-per-boundary measurement debt.

#### Fixes

- Negative-control test names recognize Rust tests and ignore comment lines (GH-681)
  The negative-control gate no longer treats a comment that quotes `it ('x')` as a test, recognizes Rust `#[test]` and `#[tokio::test]` functions as test definitions, and stops charging an edit to a Rust helper after a test to the test above it (GH-681).
- Retire never-claimed preparations with a reason (SQ-3830)
  The preparing session can retire its never-claimed dispatch with a reason of at least 20 characters. Use MCP dispatch with retireOnly and reason, or release --retire-prepared --reason. Foreign-session deadlines and claimed-attempt guards stay unchanged.
- Keep executor attempt duration separate from integration time (SQ-3993)
  Integration updates the submitted executor attempt instead of appending another copy. Submit remains the executor end time, and integratedAt records delivery separately. Pulse collapses historical duplicate attempts without rewriting stored history.
- Reclaim delivered executor worktrees without duplicate attempts (SQ-4024)
  Delivery cleanup recognizes the integration stamp on the submitted attempt. MCP and CLI integration reclaim terminal isolated worktrees immediately while preserving one attempt and its original submit time.
- Keep dispatch retirement descriptors within the MCP budget (SQ-4025)
  Keep preparer retirement visible in served MCP descriptors, refresh the descriptor golden, and retain the existing tools/list byte budget.
- Share recorded-delivery gates on an unchanged clean head (SQ-4032)
  Recorded deliveries at the same clean head share the import-walk gate and identical verifier commands. Different commands and working directories still run separately. A new commit or dirty checkout invalidates sharing.
- Keep orchestrator sessions out of verifier children (SQ-4078)
  Integration, recorded-delivery, wave and capture verifiers clear ambient session identity before launching children. Planning-depth fixtures use an explicit dispatch session.
- SQ-4057 follow-up: integration quality uses shipped defaults without a project policy file (SQ-4092)
  Installed Quality Gate uses its shipped defaults when no project policy file exists. Integration receipts record the policy source, and executor briefings and doctor report the same effective policy.

## v3.618.0 (2026-10-31)

### quartermaster 1.0.2 → 1.0.3

#### Fixes

- Read Sidequest lifecycle friction during resupply (SQ-3992)
  Resupply mining now includes read-only Sidequest lifecycle counts for amended verifiers, failed and timed-out verification, checkpoint releases, and rejected submissions. Missing boards are skipped; proposals still need approval one item at a time.

### sidequest 6.8.0 → 6.8.1

#### Fixes

- Preserve executor admission errors and retry transient timeouts (SQ-3897)
  Executor admission retries a 10-second decision timeout once. Refusals name the failing step, retain a bounded cause, and explain how to retry without replacing the dispatch token. The shared guard log keeps the full error message.
- Run wave verifiers from each ticket's verification directory (SQ-3994)
  Wave gates now respect each ticket's verifyCwd, record the resolved cwd per result, and report verify_cwd_missing when the directory is absent. Identical commands with different verification directories run separately.
- Account for live executor captures in integration phase budgets (SQ-3995)
  Integration records live ordinary captures on its board and stretches full-suite phase budgets within the existing cap. Phase budget failures include `phase_budget_exceeded`.
- Explain worktree ticket-lock timeout refusals (SQ-3997)
  Worktree creation lock refusals now report elapsed waiting time and the recorded holder PID when available, followed by retry guidance.
- Compare test bodies for negative-control requirements (SQ-3999)
  Appending tests no longer requires a negative control for an unchanged neighbor. Captured controls accept claim-holder unaffected notes and retain their reasons and body-identity classification.
- Reduce MCP descriptor context cost (SQ-4002)
  Compact the orchestrator-only composition admission and work provenance descriptors, keeping enum and const constraints and moving full shapes into invocation references. The served listing saves 1,518 bytes without changing server validation. Document the context-cost origin of the descriptor budget and growth reserve.
- Read-only Git classifier accepts archive, hash-object and trivial merge-tree (SQ-4004)
  Isolated executors can now run `git archive` (without -o/--output/--remote), `git hash-object` (without -w) and `git merge-tree --trivial-merge` against the shared checkout for review snapshots. The refusal for any other Git subcommand names read-only-git.ts as the allowlist and says why default merge-tree stays refused.
- Shared-tree artifact dispatches engage on boards with always-in-scope paths (SQ-4011)
  A marked shared-tree artifact dispatch now decides artifact mode from the ticket's own declared files, so a board whose always-in-scope entries add docs/ or the release fragment still gets the writable artifact executor instead of the read-only one. In artifact mode the write scope is the artifact path alone.
- Use short project-scoped dispatch token handles (SQ-4013)
  Dispatch briefing commands use readable ticket prepare handles instead of UUID paths. Missing-file errors list matching handles, and legacy token-file commands remain supported.
- Admit shared-source build outputs and check them before integration (SQ-4014)
  Sidequest admits committed package build roots for source tickets and names the build command in executor briefings. Commit and integration gates reject stale generated output before verifiers run, including supplied and waived verification.
- Builds no longer truncate outputs that running code is loading (SQ-4018)
  The Sidequest build now leaves byte-identical outputs untouched and swaps changed ones in by rename, so a CLI or hook loading `lib/` during a rebuild can no longer read an empty module and die with errors like `worktreeLease.canonicalPath is not a function`. The LCOV producer test now builds a fixture copy instead of the live plugin, and a CLI failure caused by a TypeError (or any error with `SIDEQUEST_DEBUG` set) prints its stack.

## v3.617.0 (2026-10-29)

### sidequest 6.7.0 → 6.8.0

#### Features

- Working-tree deliveries refuse commit and submit and name done; board_config workingTreeDeliveryCategories stamps the flag at add time (SQ-3948)

#### Fixes

- integrate records a delivery that landed on a pull request branch with deliveryBranch and pullRequests, gating it in that branch's checkout and showing it as git:<branch> (SQ-3946)
- done names the tree its empty-diff refusal read and can diff the worktree the work was done in (SQ-3947)
- Refuse a subagent's CLI direct claim, and a direct claim's --session that isn't the shell's own (SQ-3954)
- Tickets carry acceptance examples the briefing asks executors to demonstrate, and the completion view shows each one as real-flow, visual, stale, failed or not demonstrated from demonstrations.json (SQ-3966)
- Record prepared release versions on delivered tickets (SQ-3969)
  Release preparation records the marketplace version, plugin versions and release commit on done tickets. Completion only reports released when that record matches the current delivery. Missing boards warn without blocking the cut.
- Keep control captures separate from resumed verification (SQ-3975)
  Executor guidance now teaches captured negative controls and identifies plain markers as agent-reported. Resumed checkpoints retain ordinary verification results when a newer control capture exists.
- Accept factual failed verification evidence before scoped edits (SQ-3982)
  Claim holders can record failed_suite, failed_check, toolchain_missing, could_not_run, and timeout verification evidence on a clean declared scope. Successful completion still requires scoped work or an explicit no-op declaration.
- Preserve test names in LCOV captures (SQ-3983)
  The LCOV coverage runner now logs spec test output alongside its LCOV report. Its concurrency and timeout can be configured with environment variables.
- Split suite selection into package-script and direct-test decisions (SQ-3984)
  Split suite resolution into smaller decisions while preserving npm script precedence, fallback commands, module runners, and Windows shards. Cover plugins with no runnable suite.
- Allow safe Git chains that create their target directory first (SQ-3985)
- Wait for a ticket lock file Windows is still deleting instead of refusing busy at once (SQ-3986)
- Apply working-tree delivery declarations to live shared-checkout dispatches (SQ-3987)

## v3.616.0 (2026-10-27)

### quality-gate 1.3.3 → 1.4.0

#### Features

- Translate LCOV through Source Map v3 so generated code gets measured coverage (SQ-3955)
  Quality Gate's `crap` now moves LCOV recorded against generated code onto the original sources through a flat Source Map v3 with sourcesContent, for any language. It checks source identity against disk, generated and map identity across the coverage command (or `<lcov>.sources.json`), the committed blob for tracked generated files, and every segment's bounds. Unmapped lines stay UNVERIFIED, and receipts list `sourceMapTranslations` and `sourceMapRefusals`. Sidequest's build gains `--sourcemap=external` (sibling maps, byte-identical `.js`) and a `coverage:lcov` script.

#### Fixes

- Measure integration quality through configured LCOV (SQ-3956)
  Integration quality can select a project's coverage command or a changed plugin's coverage:lcov script and retains source-map translation evidence. Quality Gate accepts lcovBase for reporters that write paths relative to a package directory. Missing integration rows are checked against the AST complexity inventory.

### quartermaster 1.0.1 → 1.0.2

#### Fixes

- Align Toolshed Doctor with local Observability recording (SQ-3958)
  Toolshed Doctor checks the installed Observability registry row, recording status, local ledger and generated board without changing recording or history. Setup uses the current recording commands, and cross-plugin tests check consumer references against the shipped Observability files and registered commands.
- Defer compaction policy reporting to Model Gateway (SQ-3959)
  Quartermaster doctor reads installed Model Gateway compaction policy with the gateway's own defaults and report formatter. Explicit user and project windows stay unchanged. Setup and doctor no longer recommend a fixed global compaction window.

### sidequest 6.6.1 → 6.7.0

#### Features

- Read a ticket's completion account (stage, blocker, checked facts, evidence) through the new `completion` MCP read and `sidequest completion` CLI command (SQ-3960)
  New `completion {ref, text?}` MCP read and `sidequest completion <ref> [--json|--text]` CLI command. Both
  derive a ticket's stage, blocker and facts only from lifecycle records (claim, submission, delivery,
  verify capture, quality rows, review mirror, negative-control marker, integration progress) and render
  Result, Checked, Still uncertain and Your action in under 200 words. A pending submission reads
  `submitted`, never `integrated`; with no board release record, a delivery stops at `integrated`. A
  negative-control marker without a capture reads `agent-reported`; quality `none` reads "not measured".
  Agent text is HTML-escaped, and evidence paths outside the project, board verification and dispatch
  evidence directories are dropped. The story form answers `not_supported` until SQ-3963.

  `MCP_TOOLS_LIST_MAX_BYTES` goes from 29700 to 29950 for the one new tool (measured 27408 payload bytes,
  2.5KB reserve kept).

#### Fixes

- Stop the Windows termination-error test from awaiting a job owner exit that already happened, which cancelled the rest of test-full-runner under load (SQ-3667)
- Refuse a subagent's direct claim so it can't pass as the main thread and review its own candidate (SQ-3934)
- Run claude-code/testing tests through the plugin runner at integration (SQ-3940)
  The integration import walk no longer hands tests that import `claude-code` or `claude-code/testing` (or live under a hooks module root) to `node --test`, where they failed at import and rolled back correct hooks-module deliveries. It runs them through the plugin's module runner instead, records the result in `verify.pluginRunnerResults`, and records `unverified` rather than failing when the `claude` CLI isn't on PATH.
- Show sweep preparation in session budget notices (SQ-3943)
  Session sweep budget notices preserve the preparing phase and its recovery-retention or candidate-listing reason before classification starts.
- Allow multiline quoted Git commit messages through guards (SQ-3945)
  Keep quoted multiline commit messages together and check malformed Git segments by operation instead of refusing every parse failure. Destructive checkout checks and publication locks remain enforced.
- Accept project-local absolute verification directories (SQ-3949)
  Accept the project root as an unset verifyCwd and store absolute directories inside the project as relative paths. Outside-project errors now start with guidance to omit verifyCwd for the project root.
- Clarify added dispatch write scope (SQ-3953)
  Dispatch results now name added write scope explicitly, separating scope additions from file writes.
- Translate LCOV through Source Map v3 so generated code gets measured coverage (SQ-3955)
  Quality Gate's `crap` now moves LCOV recorded against generated code onto the original sources through a flat Source Map v3 with sourcesContent, for any language. It checks source identity against disk, generated and map identity across the coverage command (or `<lcov>.sources.json`), the committed blob for tracked generated files, and every segment's bounds. Unmapped lines stay UNVERIFIED, and receipts list `sourceMapTranslations` and `sourceMapRefusals`. Sidequest's build gains `--sourcemap=external` (sibling maps, byte-identical `.js`) and a `coverage:lcov` script.
- Measure integration quality through configured LCOV (SQ-3956)
  Integration quality can select a project's coverage command or a changed plugin's coverage:lcov script and retains source-map translation evidence. Quality Gate accepts lcovBase for reporters that write paths relative to a package directory. Missing integration rows are checked against the AST complexity inventory.
- Add bounded catch-up lines to changes reads (SQ-3961)
  Changes reads accept view:catchup (CLI --catchup), with up to 40 lifecycle-derived stage and action lines using the existing exclusive cursor.
- Save candidate-bound executor completion summaries (SQ-3962)
  Submit and done accept four-section summaries. Completion reads keep recorded facts and user blockers authoritative, preserve stale summaries, and report summary storage failures without undoing closeout.
- Read story completion from child lifecycle records (SQ-3963)
  The completion MCP read accepts a story ref, and the CLI accepts completion US-n. Story outcomes keep partial delivery, blockers, rejected children, evidence counts and ticket-linked decisions visible in under 250 words.
- Dashboard shows the completion view on a ticket and on a story, with every doubt as a visible chip (SQ-3964)
- Bind a negative control to a captured failing run with verify-capture --control; plain markers now read agent-reported (SQ-3965)
- Preserve literal text in completion CLI and MCP output (SQ-3970)
  Completion text preserves quotes, ampersands and angle brackets instead of printing HTML entities. Control characters are stripped. Dashboard text-node rendering keeps HTML escaping at the display boundary.
- Fix dashboard story board filtering (SQ-3974)
  Filter dashboard stories using their project slug so selecting a board keeps its stories visible.

## v3.615.0 (2026-10-26)

### quality-gate 1.3.2 → 1.3.3

#### Fixes

- Remove duplicate quality-gate status prefix (SQ-3935)

### sidequest 6.6.0 → 6.6.1

#### Fixes

- Schema initialization keeps waiting while other writers keep committing (SQ-3849)
  - Opening a store whose schema still needs writing (a cold store, or one missing a table) now uses the same busy policy as a write transaction: while other writers keep committing, it keeps waiting up to the 15s moving-queue ceiling instead of giving up after three stalled two-second waits. Racing cold openers could starve each other into "stayed locked while initializing database schema ... after 3 attempts".
  - The db lock tests no longer race real processes for their outcome: the timed-out lock is held until the test kills it, and the moving-queue tests script the busy burst in-process. The hooks smoke test no longer treats a starved runner stretching a hook past 10s as a hook failure.
- Make worktree sweep sizing opt-in and project-local (SQ-3874)
  Worktree sweeps clean up before optional --sizes reporting, never walk sibling board storage, and save named candidate results under sweep-reports.
- Keep experiment round pins separate from candidate refs (SQ-3895)
  Experiment rounds now use refs/sidequest-rounds/<ref>/r<N>, allowing candidate refs for the same ticket. Briefings migrate legacy round pins without losing their commits and stop on conflicting destinations.
- GH-607 follow-up: sweep reports its recovery and listing steps as a preparing phase (SQ-3942)
  GH-607 follow-up: the worktree sweep's early recovery-retention and candidate-listing reports now use their own `preparing` progress phase, so `classifying` again means one row per classified candidate, and a test hook watching classification no longer fires before the sweep has listed anything.

## v3.614.0 (2026-10-25)

### model-gateway 0.55.2 → 0.55.3

#### Fixes

- Stop the sibling-ensure test from flaking on Windows pid reuse (SQ-3912)
  Test-only fix. The sibling-ensure test used to confirm the older supervisor was gone by checking its pid number, and Windows can hand that number to another process once the supervisor exits. The test now waits for its own child's exit event instead. Nothing changes for users at runtime.

### quality-gate 1.3.1 → 1.3.2

#### Fixes

- Keep edited test callbacks paired after insertions (SQ-3909)
  Anonymous JS/TS callbacks keep their baseline partner by call expression and test title when earlier tests are inserted. Paired JSON rows report the matching rule. Unchanged bodies remain outside scoring scope.

### sidequest 6.5.0 → 6.6.0

#### Features

- Isolated worktree binding settles at claim; crossed claims are refused; cross-board batches refuse at prepare (SQ-3867)
  - `dispatch` now refuses an isolated dispatch while the same session holds a prepared or launched (unclaimed) isolated dispatch on another board, from either side, and names the competing board and ticket. Before, only launched siblings counted and only the foreign-repository side refused, so a batch prepared on two boards and spawned in one message could cut a board-B worktree from board A's repository (GH-665).
  - The briefing no longer warns "board server cwd ... is a leftover linked worktree" when the executor reads it from its own isolated worktree (GH-640).
  - An unclaimed isolated briefing no longer prints the creation-order worktree guess as its Path, Expected worktree root or verify-capture `--worktree`. It says the binding settles at claim, and every isolated claim result now carries the settled `worktree` (GH-640).
  - A claim from a linked checkout its lease does not record, where no swap can settle the crossing, is denied by the claim hook with `worktree_lease_crossed` naming the expected and observed paths. Before, the claim succeeded and only the first write was refused (GH-648).
- Trial-merge overlapping candidates and run each wave verifier (SQ-3911)
  Pending candidates with disjoint edits in a shared file can integrate independently. Wave gates run different executable verifiers on the composed tree and retain each result.
- Reviews of main-thread direct-claim candidates can finalize (GH-654) (SQ-3922)
  A main-thread direct claim now records a main-attestation identity (its host session) for the candidate it submits, so a bound independent review of that candidate can be finalized with `verdict` and the candidate integrates. Before this a direct claim either inherited the previous executor's runtime fields or recorded none, and the review dead-ended at `agent_identity_missing` after spending its whole budget. Binding a review now refuses up front when the submitting attempt recorded no identity at all, while the candidate can still be reworked, and the integration refusal no longer tells you to re-dispatch a submitted ticket; it names the fresh-ticket route that works.

#### Fixes

- Dashboard design doc describes the list-row ticket API (SQ-3883)
  The dashboard design doc now documents the list-row `/api/tickets` response, the per-ticket detail read, and the handoff-pid behaviour.
- Preserve full candidate lineage in manual delivery (SQ-3917)
  Manual closure of a reachable candidate now records paths from its full submitted range. Supersession accepts byte-identical inherited paths without replacement evidence and reports them in `identicalPaths`. Missing-lineage refusals distinguish identical paths from content that still needs review.
- Show external-deliverable declarations in pulse and briefings (SQ-3918)
  The GH-662 external-note attestation refusal reported on 5.8.0 no longer reproduces on develop. Regression coverage preserves the successful clean-scope closeout. Pulse and executor briefings now expose externalDeliverable, and attestation refusals show expected and received first segments in the same form.
- Keep quality debt filing from blocking delivery (SQ-3919)
  Scope quality debt to changed files with unverified rows, excluding release fragments and board-added docs. Record a receipt note when debt cannot be filed and keep the delivery result intact.
- Name claimed-dispatch abandon backstop and dead-executor recovery (SQ-3920)
  Keep the 24-hour abandon rule for dispatched and verifying claims. Pulse and list now name the staleness rule beside its threshold. Correct orchestration guidance and document launching-session release for a confirmed dead executor whose terminal record is missing.
- A timed-out merged-tree gate ends its whole test tree on every board (SQ-3927)
  Only environment-bound verifiers ran under the owned process tree. Every other gate (pinned verifier, wave gate, quality gate, importing-test batches) ran on a bare `spawnSync`, and on Windows its deadline killed just `sh.exe`, so `npm`, `node --test` and the current test file kept running long after the gate reported `timeout`. Two of those trees were found still alive 50 minutes past their deadlines. Every command verifier now runs under the owned tree (a process group on POSIX, the job owner's job on Windows), so the tree ends before the result is reported. On Windows the timeout evidence also names the job members the deadline ended, or the ones that survived it.
- The cross-board dispatch refusal names the call that retires an unspawned prepared sibling (SQ-3936)
  - When `dispatch` refuses because this session still holds a prepared isolated dispatch on another board (GH-665), the refusal now says that sibling keeps counting until the prepared-dispatch TTL sweep expires it, and names the exact `dispatch({ ref, project, recoveryEvidence, retireOnly: true })` call that retires it at once from the session that prepared it. Before, the only stated remedy was to wait for it to claim or end, so a dispatch you chose not to spawn blocked every other board for hours. The crossed-claim refusal now leads with its code and instruction so the PreToolUse budget never cuts them off; the two paths come last.
- Keep candidate_overlap when a trial merge cannot run and run each shared wave verifier once (SQ-3937)
  A trial merge that can't run, or a candidate with no Git commit, keeps the changed-path overlap and refuses `candidate_overlap` instead of a separate `candidate_overlap_trial_failed` code. Wave participants that pin the same verifier share one run on the composed tree.
- Keep pulse staleness rules in the compact liveness contract (SQ-3938)
  Pulse gained `claim.staleRule` (`abandon` or `idle`) alongside `staleAfterMs`. Keep it in compact responses so callers can interpret the threshold without another read. Update the CLI/MCP shape regression and compact-pulse guidance together.
- A verifier whose shell never starts reports the spawn error again (SQ-3939)
  After every gate moved under the owned process tree (SQ-3927), a verifier pointed at a missing working directory stopped the owner itself from starting, and the capture said only "The verification owner ended without reporting". The owner now starts in the board's own directory and hands the working directory to the shell, so a shell that cannot start is reported by the owner as an error record and the capture carries the spawn error text (ENOENT) again. On Windows a job owner that never spawned no longer claims "Survivor state unknown", since it never made a job.

## v3.613.0 (2026-10-25)

### sidequest 6.4.0 → 6.5.0

#### Features

- Never record a passed integration verify that ran nothing (SQ-3898)
  GH-643: on a board with no project verifier, a ticket whose dispatch pinned the legacy placeholder integrated with `verify: { kind: "custom", status: "passed", evidence: "legacy project verifier was not recorded" }`, no command and no log. The merged-tree gate now runs the ticket's own runnable verify (`executorVerify`, else the submitted verify) and records its command, exit code and log path. With no verifier at all, submit records `status: "unverified"` and integrate refuses `verification_unverified` before anything merges, unless `skipVerify` carries a structured `verificationWaiver`, which delivers it as `skipped` with the waiver recorded.
- Configure capture deadlines and keep logs in durable storage (SQ-3900)
  Verification capture uses the board integrationVerifyTimeoutMs deadline (25 minutes by default, up to 60 minutes). Capture logs go directly to durable verification storage instead of accumulating in the temporary directory.
- Request changes on a submitted candidate, and build follow-ups on pending ones (SQ-3902)
  After submit, the orchestrator had no supported way to ask for changes, and a follow-up built on a pending candidate was refused `duplicate_submission` (GH-636).

  - `rework` called from the main thread without `by` is now the orchestrator requesting changes. It needs no candidate ownership, refuses while a live claim holds the ticket, and records `authority: "orchestrator"` with the session id and reason on the rejected candidate. An explicit `by` is still judged as the candidate owner.
  - New `dispatch.workProvenance` kind `builds-on` names pending submitted candidates. The follow-up's range may carry each one whole, its changed paths and release fragment are admitted (so the fragment can be moved into the follow-up's), and delivering the follow-up closes the source as superseded, reported as `supersededSources`. Its negative-control rule is the undeclared one.
  - The `not_owner`, `duplicate_submission`, `candidate_review_locked`, and `missing_release_fragment` refusals now name the supported next step.

#### Fixes

- SQ-3902 follow-up: publishing reference keeps the rework phrase (SQ-3916) [`e44e421`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e44e421ef3c4)
  Keep the literal owner rework command wording in the publishing reference so the guidance regression stays green. Preserve the inherited SQ-3902 authority and ownership rules.
- Explain pushes targeting directories that do not exist yet (SQ-3921)
  Git publication guards now name missing directories and tell callers to run the push or tag separately after creating the directory. Directory-creating shell chains stay refused before Git starts.
- Use documented full gates for large import selections (SQ-3925)
  Large importing-test selections use test:full or npm test and honour the board deadline. Configure integrationTestFileThreshold to change the default 40-file cutoff. Guidance Markdown selects the guidance suites, and batch receipts record shape, deadline and elapsed time. The MCP tools/list budget rises by 100 bytes for the new board_config field.

## v3.612.0 (2026-10-25)

### quality-gate 1.3.0 → 1.3.1

#### Fixes

- Prove logical branch evaluations in loop tests (GH-642) [`bb99781`](https://github.com/Eigenwise/eigenwise-toolshed/commit/bb99781778824c6ae4ffb2f1ef03b901ecc569ca)
  Keep ambiguous or incomplete loop-test evidence UNVERIFIED.

### sidequest 6.3.0 → 6.4.0

#### Features

- Control integration quality and avoid whole-run capture debt (SQ-3870)
  Add enforce, report, and off integration quality modes. Record whole-run capture gaps without debt tickets and remove raw coverage captures after measurement.
- Keep the board answering while integrate runs its merged-tree gate (SQ-3884)
  MCP `integrate` used to run the whole merged-tree gate synchronously inside the board server, so pulse, comment and dispatch on every board waited behind it and Claude Code aborted the call after 30 minutes of silence. The server now delivers in a detached child process with its own mutation queue, sends MCP progress notifications per gate phase and file and at least every 30 s, and the delivery records its own state. `pulse <ref>` shows an `integration` block (running, delivered, rolled_back, rollback_failed or refused, phase, current gate file, log path), which survives a client that gave up or a server that was killed mid-gate.

#### Fixes

- Reclaim executor worktrees created from linked checkouts (SQ-3868)
  Fixes GH-624. WorktreeCreate uses the main checkout to choose the executor group folder. Sweeps also find registered agent worktrees in older group folders and apply the existing cleanup safety checks.
- Batch importing integration tests and exclude timing benchmarks (SQ-3880)
  Run importing tests once per plugin, use a normal-suite fallback above 40 files, and report timing and benchmark exclusions without listing every passing file.
- Stop worktree provisioning from emptying the main checkout's node_modules (SQ-3881)
  Worktree provisioning no longer links a scoped plugin's node_modules to the registered checkout. Worktree setup ran `npm ci` through that link, which emptied the main checkout's install on every sidequest-scoped dispatch, and quality-gate's realpath tests saw a path outside the plugin root. A scoped plugin now gets a real install from setup, or an install deferred to the executor's first step. Integration checkouts unlink configured dependency links before `git worktree remove`, which on Windows deletes through a junction.
- GH-624 follow-up: the linked-checkout worktree test expects the main-checkout group folder (SQ-3890) [`588fa85`](https://github.com/Eigenwise/eigenwise-toolshed/commit/588fa859fd2f8611bc163bb93b07663bc2f488e3)
  The test now expects worktrees of a linked checkout under the main repository's group folder.
- GH-621 follow-up: publishing reference keeps the configured-gate hold sentence (SQ-3892) [`7fc62b0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7fc62b00d8)
  Restore the configured-gate hold sentence and refresh the integration quality MCP descriptor golden.
- Keep foreign checkouts and aliased quarantine parks out of ordinary sweeps (SQ-3894)
  Worktree sweeps compare canonical quarantine paths and verify each registered checkout belongs to the repository before admitting it. Finished agent worktrees in older group folders remain reclaimable.
- Fix recovery arguments and preserve clean delivery retry history (SQ-3896)
  Live-claim recovery guidance names accepted dispatch arguments. Integration retries archive previous attempts and keep stale rollback fields out of a successful delivery record. Pulse and CLI output retain the attempt history.
- Allow read-only Git queries in executor guards (SQ-3899)
  Allow Git inspection commands such as merge-base, grep, reference queries and constrained config, tag, stash, reflog and remote reads. Keep mutations refused and point refusals to the shared allowlist.
- SQ-3880 follow-up: receipt assertion includes excludedFiles (SQ-3910) [`5f01b41`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5f01b417a)
  Update submission receipt assertions for benchmark exclusions, compact failure results, and elapsed timing.

## v3.611.0 (2026-10-24)

### model-gateway 0.55.1 → 0.55.2

#### Fixes

- Reap birth-identified stale gateway workers without interrupting healthy streams (GH-577) [`f36e415`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f36e4150778d054e56cca8db2ff191bfb0015620)
  Keep healthy-start orphan cleanup, but require an install-scoped worker birth record, exact live PID/start identity, an older version, a conclusively lost birth parent, and ancestry outside the serving supervisor. Request only single-target termination without escalation. Preserve healthy workers, streams, foreign processes and unknown ownership.
- Keep the readiness gate working when a session's directory was deleted (GH-618) [`5e0109e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5e0109e14)
  A worktree removed under a live session no longer blocks every prompt with a chdir ENOENT; the gate keeps the directory it inherited from the host.

### quality-gate 1.2.1 → 1.3.0

#### Features

- Configurable coverage command timeouts (SQ-3873)
  Fixes GH-599. Coverage commands run without a time limit by default. Set `coverageTimeoutMs` in current or legacy CRAP config, or override it with `--coverage-timeout-ms`. Zero means unlimited. Timeouts kill the coverage process tree on Windows and POSIX and report the duration plus both controls.

#### Fixes

- Pass coverage-independent CRAP bounds with unverified coverage (SQ-3871)
  A cc 1 body now passes when coverage is UNVERIFIED because its maximum CRAP is 2, below the strict threshold of 6. Reports keep the coverage reason and show the bound. cc 2 to 5 still need coverage; cc 6 and above still fail. The same rule applies to measure JSON without bypassing branch checks.
- Match TypeScript executable lines to Vitest v8 LCOV (SQ-3872)
  Use initializer and inner expression lines for split variable declarations and parenthesized arrow bodies. Skip uninitialized declarations so complete Vitest v8 coverage stays measured (GH-627).

### sidequest 6.2.0 → 6.3.0

#### Features

- Dashboard ticket list serves card rows, not whole tickets (SQ-3863)
  Fixes GH-629. `GET /api/tickets` now returns card rows (a 280-character `summary`, `commentCount`, a slim `category`, no dispatch, submission, comment or verification history), takes `?status=todo,doing` alongside `?project=` and `?archived=1`, and builds in 25-ticket pages that yield to the event loop, so `/api/health` keeps answering while a big home lists. The new `GET /api/tickets/:id?project=slug` returns the whole ticket, and the dashboard reads it when a ticket dialog opens. The dashboard polls only the selected board and takes per-board counts from `/api/projects`. On a seeded 11-board, 2,255-ticket home the all-project list went from 35.8 MB to 1.5 MB and health latency during the build from 1.5 to 2 s down to 25 to 54 ms. Board search now matches the title, ref, labels and the description summary, not text deep in a long description.

#### Fixes

- Accept single-quoted literals in verify commands (SQ-3864)
  Verify commands now accept single-quoted jq bindings, named captures and grep patterns. Placeholder and environment-variable checks still apply outside single quotes, including variables inside double quotes. Repeated unset variable names produce one message.
- Keep candidate overlap checks within the recorded integration branch (SQ-3865)
  Wave assembly ignores overlapping pending candidates targeting another integration branch. Same-branch candidates still refuse with `candidate_overlap`.
- Fix compound Git guard checks and report guard failures (SQ-3869)
  Resolve chained relative `cd` commands before checking each Git segment. Keep destructive and publication checks active across the whole compound command, and name unsupported directory expressions in parse refusals.

  Guard errors now name the guard, tool, and error in the debug log and a transient toast. Refusing guards block unchecked calls; advisory guards continue with a visible diagnostic.
- Resolve research spawns from subdirectories and linked worktrees (SQ-3876)
  Ticketless research uses the shared project-root resolver and ignores --project inside task commands. Unresolved projects get a project-resolution refusal instead of a misleading prefix error.

## v3.610.0 (2026-10-22)

### quality-gate 1.2.0 → 1.2.1

#### Fixes

- Enforce the measurement complexity floor and redirect receipts (SQ-3851)
  Native V8 measurement fails new and complexity-raised bodies at complexity 6 or more even when coverage is unverified. Both scoring commands accept `--receipts-dir` and `QUALITY_GATE_RECEIPTS_DIR` to keep receipts outside the measured project.

### sidequest 6.1.2 → 6.2.0

#### Features

- Integration records native quality receipts before delivery (SQ-3837)
  Integration captures the pinned verifier with the configured Quality Gate, measures each candidate range, refuses measured failures, and records local receipts and candidate measurement debt.

#### Fixes

- Base isolated read-only dispatches at the integration branch (SQ-3834)
  Isolated read-only dispatches follow the same integration-branch base policy as write dispatches. Dispatch results, spawn prompts, and briefings name the resolved base commit and branch.
- Allow read-only Git inspection of the shared checkout (SQ-3835)
  Read-only and isolated executors can inspect shared checkout status, worktree listings and other allowed Git reads. The shell and isolation guards share the same read-only predicate, including parsing global Git flags. Mutations still refuse.
- Restore inherited repairs and provision scoped plugin dependencies (SQ-3836)
  Related repairs restore candidate ancestry with a merge and automatically record unchanged inherited tests without extra control markers. Worktree provisioning installs scoped plugins' locked dependencies. Executor guidance follows the board's recorded verification concurrency policy.
- Keep an oracle review's verdict reachable and route every verdict refusal to one shape (SQ-3840)
  `groomClose` now refuses a bound review that is still awaiting its oracle verdict (`oracle_verdict_pending`), so closing it first can't drop the outcome. Verdict refusals no longer point at each other: naming the reviewed source as `ref` refuses `review_ref_required` with the review's next shape, a review closed with its oracle round unanswered refuses `oracle_round_closed` with the reopen-then-verdict recovery, and finalize shape errors print the exact `finalize` fields with the review's own source and candidate filled in.
- Keep integration on the ticket's recorded branch (SQ-3843)
  Singleton and wave delivery now keep the recorded integration branch when the registered checkout is on a release or topic branch. A separate worktree handles delivery without switching that checkout. Target overrides refuse, and apply worktrees retain their staged changes.
- Preserve recorded delivery targets during integration closure (SQ-3848)
  Integration closure keeps validated delivery targets when the board default changes. Frozen dispatch targets still take priority, and abandonment keeps its validated fallback when the frozen branch disappeared. Target checks avoid Git under the SQLite write lock. Detailed publishing and read-only guidance now lives in references so the main skill stays within its loading budget.
- Align readonly dispatch regression fixtures with current contracts (SQ-3850)
  Update the MCP descriptor golden from live descriptors and check that readonly isolated dispatches default to the integration branch while honoring configured bases.
- Keep scoped dependency installs outside the worktree hook budget (SQ-3853)
  Worktree provisioning links scoped plugin dependencies with matching lockfiles and records ownership for cleanup. Missing dependencies are deferred to the executor with the install command in its briefing. Setup retains its configured timeout.
- Gate deliveries with importing plugin tests (SQ-3854)
  Integration records the plugin test files that import changed modules and runs files outside the pinned verifier in serial, bounded batches. A failing importing test blocks delivery.
- Include the shared read-only git predicate in isolated module tests (SQ-3856)
  Copy the shared read-only git predicate into the guards module test fixture so CI can load the guards and exercise git and MCP permissions.
- Keep dispatch base summaries within the Windows context budget (SQ-3857)
  Dispatch results and spawn prompts use a 12-character base SHA with the branch name. Executor briefings retain the full SHA.
- Preserve full-suite capture environment during integration quality checks (SQ-3858)
  Integration quality capture keeps the full-suite slot environment and runs measurement after verification. Worktree isolation regressions now expect the shortened dispatch base while keeping the full commit in briefings.
- Keep dispatch context in the briefing and diagnose payload growth (SQ-3859)
  Move executor task details into the token-gated briefing. Normalize benchmark home and checkout paths for Windows CI, and name result fields and prompt sentences in byte-budget failures.

## v3.609.0 (2026-10-21)

### model-gateway 0.55.0 → 0.55.1

#### Fixes

- Trust observed child closure in gateway test cleanup (SQ-3821)
  Keep gateway test teardown from treating an observed closed child as alive. Ignore Windows EPERM responses for remaining fixture PID probes while preserving live-process rejection.
- Skip recovery CLI loading for healthy prompt gates (SQ-3845)
  Healthy readiness gates check the recorded router and its serving version directly, avoiding CLI loading and the lifecycle lock. Recovery and blocking behavior stay unchanged when the check fails.
- Keep oversized upload rejection readable before closing the connection (SQ-3846)
  Flush the shim's HTTP 413 response before closing an oversized upload, with a 250 ms drain grace. Keep the 64 MiB limit and never forward rejected bodies to a worker.

### quality-gate 1.1.0 → 1.2.0

#### Features

- Report unexecuted changed-hunk branches in native V8 measurement (SQ-3841)
  Quality Gate's `measure` command reports untaken changed-hunk branches and fails new or complexity-raised bodies for them. Legacy rows stay informational. Child capture gaps and ambiguous loop outcomes stay named UNVERIFIED.

### sidequest 6.1.1 → 6.1.2

#### Fixes

- Stop board writers failing as "locked" while the queue is still moving (SQ-3844)
  Registering an already-current board no longer takes the SQLite write lock, so every CLI and hook call stops queueing behind other writers just to find nothing changed. A write transaction now keeps waiting while other writers keep committing (up to 15s) and only reports "stayed locked" after three busy waits in a row with no other writer committing, which is what a stuck holder looks like. A burst of 12 concurrent `add` calls on Windows CI had failed after 7s because SQLite's busy handler lets newer writers jump ahead of an old one.

## v3.608.0 (2026-10-21)

### model-gateway 0.54.5 → 0.55.0

#### Features

- Recover wired gateway sessions after reboot without model access (SQ-3839)
  Add process-identity lifecycle coordination and persistent intentional-stop state for gateway recovery. Wired projects install SessionStart and UserPromptSubmit recovery hooks with the gateway wiring, and a settings-free `recover` command restarts a dead router before the first model request. Preserve intentional stop until explicit resume creates the supervisor and records a real PID; a spawn without one is a failed launch. Gate prompts on router health only, so Codex authentication and upstream failures stay per-request and never block a healthy router's prompts. Quiet SessionStart keeps the one-line Codex sign-in nudge when readiness is not ready and stays silent for a healthy session.

## v3.607.0 (2026-10-21)

### sidequest 6.1.0 → 6.1.1

#### Fixes

- Honor explicit isolated dispatches on shared-tree boards (SQ-3806)
  Explicit `sharedTree:false` overrides the board default and refuses when isolation is unavailable. Redispatches retain that request until `sharedTree:true` clears it.
- Treat heredoc and here-string input as shell data (SQ-3808)
  Read-only and evidence shell guards no longer mistake heredoc body text for output redirects. Real repository write targets stay protected.
- Test fixtures stop requesting isolation on non-Git projects; skill text trimmed under its budget (SQ-3815)
  Fixtures that only ever ran in the shared tree no longer pass `sharedTree:false`, which now refuses when isolation is unavailable. The dispatch-isolation detail lives in `references/routing-details.md`; SKILL.md points there and stays under its session-load budget.

## v3.606.0 (2026-10-20)

### sidequest 6.0.2 → 6.1.0

#### Features

- Add evidence collection categories with external write roots (SQ-3777)
  Evidence collection keeps repository writes forbidden and closes through done without a commit. A distinct evidence executor family admits Write and Edit under evidence roots, leaving existing read-only definitions unchanged.

#### Fixes

- Worktree sweep stops deferring pruning on parks it can't repair, and SessionEnd stops sweeping (SQ-3438)
  GH-429, GH-539: a retained park whose Git registration is already gone, or that belongs to another repository (quarantine is shared across projects), no longer counts as an unreconciled park. The sweep records why on that quarantine entry and runs `git worktree prune` as usual, so prunable registrations stop piling up. When pruning really is deferred, the sweep now reports it once with the count of unreconciled parks and prunable registrations, instead of one notice per park on every run.

  GH-400: SessionEnd no longer starts a sweep. It unregisters the ended session and records that the project is owed a sweep, all inside the host's ~1.5 s exit budget, and the next SessionStart maintenance runs the sweep under its worker deadline and clears the record. A sweep cancelled at exit can no longer leave its session registered as live.
- Deliver integration branches in their owning linked worktree (SQ-3502)
  Resolve the branch-owning checkout for integrate and manual delivery recording, including merged-tree verification. Leave the registered checkout untouched when the integration branch lives in a linked worktree. Keep qualified dispatch refs and frozen submission ranges unchanged. Fixes GH-499.
- Preserve investigation cursors and evidence across checkpoint handoffs (SQ-3778)
  Checkpoint accepts a resume cursor and relative evidence paths, and continuation briefings replay them.

  The MCP tools/list ceiling rises from 29100 to 29400 bytes for the two new checkpoint properties; the 2500-byte headroom floor is unchanged.
- Deny read-only executor MCP write calls by default (SQ-3779)
- Carry story and parent evidence into dependent briefings (SQ-3780)
  Briefings list completed dependency evidence directories and done summaries, pending parents, and existing story evidence roots with the sha256 manifest dedupe convention. Ready output is unchanged.

  Concurrent children can race when appending to manifest.sha256.json. TODO SQ-3787: serialize manifest updates without losing another child's entry.

  A briefing rendered without a project slug (as the briefing unit tests do) skips the story evidence root instead of querying the store with an unbound parameter.
- Document fan-out investigations (SQ-3781)
  Orchestration, user-story and the Sidequest guide now explain the research.evidence category, evidence roots, investigationDataRoots, checkpoint cursors and the read-only MCP write guard.
- Refresh evidence executor and category shape expectations (SQ-3789)
  Refresh executor counts, generated category fixtures, dispatch snapshot fields, and category-edit expectations for evidence collection. Explain the evidence category route and clean up lifecycle fixture state.

## v3.605.0 (2026-10-20)

### model-gateway 0.54.4 → 0.54.5

#### Fixes

- Model Gateway tests run against a throwaway home and refuse settings writes outside the temp directory (GH-319)
- Model Gateway contains aborted request-body reads instead of crashing the shim (GH-578)

### quality-gate 1.0.0 → 1.1.0

#### Features

- Score Lizard languages and reject unsupported source-only scopes (SQ-3770)
  Rust and other Lizard languages accept CSV or local Lizard complexity. Unsupported source-only changes exit 2; LCOV inventory trust requirements stay unchanged.

#### Fixes

- quality-gate fails a cc 6+ body even when its coverage is unverified (GH-574)
  CRAP is never below complexity, so a new or complexity-raised body at cc 6 or more now reports FAIL and exit 1 whatever its coverage capture says, instead of UNVERIFIED and exit 2. The row keeps the coverage reason after the complexity advice. Informational and legacy rows are unchanged. Found while re-gating the GH-574 Rust fixture: cc 7 with an adapter that cannot inventory executable lines came back as a measurement question.
- Score nested callbacks from complete LCOV with explicit line-hit limits (SQ-3771)
  JS/TS callbacks and Python lambdas now share LCOV DA hits with proven ancestors when their owned-line inventories are contained, including equal inventories in the GH-573 repro. Each body uses its own executable lines. Rows explain that shared line execution is an upper bound for callback execution, since LCOV cannot prove independent callback hits. Sibling overlaps remain UNVERIFIED. Python has the same parent/lambda shape, so both adapters use the shared-root fix.

### quartermaster 1.0.0 → 1.0.1

#### Fixes

- Quartermaster vetoes glob-argument commands instead of writing a dead allowlist rule (GH-323) [`d74eb6d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d74eb6db429f857a8fded3e27f7713fee586c579)
- Score Lizard languages and reject unsupported source-only scopes (SQ-3770)
  Rust and other Lizard languages accept CSV or local Lizard complexity. Unsupported source-only changes exit 2; LCOV inventory trust requirements stay unchanged.

## v3.604.0 (2026-10-20)

### sidequest 6.0.1 → 6.0.2

#### Fixes

- Shard Sidequest Windows CI across three runners (SQ-3767)
  Run the Sidequest Windows CI suite in three parallel file shards, keeping local and Linux runs unchanged.
- publish lock and unlock accept --by, matching the identity the integrate refusal names (SQ-3769) [`5b9b98b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5b9b98ba17106935efb977ef1b81a01c0f4070e3)

## v3.603.0 (2026-10-19)

### observability 1.0.0 → 1.1.0

#### Features

- Show session tests and CC from Quality Gate (SQ-3763) [`f8966ee`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f8966eee2d8532b9e8c53d14d512699c94c7915f)

#### Fixes

- Observability module test expects the hashed ledger filename (SQ-3762) [`f9e4e47`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f9e4e475761d547507cd678e163dabffa9026d64)

### sidequest 6.0.0 → 6.0.1

#### Fixes

- Run hooks-module tests in the CI plugin matrix (SQ-3765)
  Resolve module-test commands alongside normal plugin suites and run them in the Test workflow on both platforms, using the isolated guards runner for Sidequest.

## v3.602.0 (2026-10-18)

### sidequest 5.13.0 → 6.0.0

#### Breaking changes

- sidequest's executor admission guard runs from the hooks module; force-exec-bypass is no longer a command hook (SQ-3751)
  The executor admission guard (force-exec-bypass) left `hooks/hooks.json`. The hooks module `hooks/guards/executor-admission.ts` hooks `tool.call` for Agent, SendMessage, Bash, PowerShell, the edit tools and the board's dispatch, update, scopeRequest, remove and verdict tools. It reads the dispatch snapshot (cached for 2 s) and lets through every call the snapshot shows the guard would pass, so an executor's ordinary shell, edit and board calls start no process. It runs `hooks/force-exec-bypass.js` once, through `$.process.run`, only for an Agent spawn or a call the guard could refuse: a subagent's main-thread-only board mutation, `sidequest dispatch` from a subagent, a shell write by a read-only executor, a helper's write, a finished executor's call, or a message to a closed executor. Refusal and correction text is unchanged because that same code still produces it.

  An Agent spawn fails closed: when the decision cannot run, the spawn is refused with "sidequest: executor admission guard could not run; spawn refused". Every other guarded call fails open with the status line "sidequest: executor guard skipped".

  Two PreToolUse command hooks stay on purpose. bind-runtime-identity needs the subagent's own cwd and permission mode, which `tool.call` does not carry, and it writes the store. guard-worktree-isolation writes the store through the lease kernel. quota-fallback stays a PostToolUseFailure command hook. No Bash or PowerShell command hook is left.

  On the 50-call mix (15 Bash, 5 PowerShell, 15 reads, 10 edits, 3 board calls, 1 Agent, 1 Skill) run as an executor, the executor guard went from 31 node processes to 1 (the Agent spawn's decision). PreToolUse command hooks together went from 44 node processes to 13 (bind-runtime-identity 3, guard-worktree-isolation 10). The 30 git children all come from guard-worktree-isolation and didn't change.

#### Features

- sidequest runs its git guards in the hooks module, and the destructive-git guard fails closed (SQ-3750)
  Three Bash/PowerShell command hooks are gone from `hooks/hooks.json`: `guard-destructive-git`, `guard-shared-checkout-git` and `guard-shared-tree-commit`. They now run in `hooks/guards/register.ts` on `tool.call`, sharing one shell-command reader (`hooks/guards/git-command.ts`), so every git guard resolves Git Bash `/c/...` paths and quoted `-C` directories the same way. The shared-checkout and shared-tree-commit guards are one guard now; both deny texts are unchanged.

  git only starts once the command text names a destructive, tagging, pushing or mutating git invocation. Each directory's repository is asked once per session (`git rev-parse --show-toplevel --git-common-dir`, cached in `$.state` `sidequest.repoRoot`). A 50-call executor turn with ordinary reads, edits, `git add` and `git commit` now starts one git process, where it used to start three node processes per Bash call plus a `rev-parse` each. The publish lock is read straight from the git common dir.

  The destructive-git guard is the one module guard that fails closed: if its check throws, it refuses with `sidequest: destructive git guard could not run; refusing <command>`. The shared-checkout guard still fails open.

  `guard-worktree-isolation` stays a command hook on executor edits: it runs the worktree lease kernel and can bind a runtime identity in the store, which the dispatch snapshot does not carry.

#### Fixes

- sidequest's module admission guard no longer treats a missing snapshot row as a pass (SQ-3760)
  The hooks-module executor admission guard from SQ-3751 trusts the dispatch snapshot (cached for 2 s) only while its own `at` is under 60 s old, and a missing, stale or rowless snapshot proves nothing, because the decision reads every project's live store. So `hooks/force-exec-bypass.js` now runs for every helper write, every SendMessage, and any executor call the snapshot does not bind to a live dispatch, as well as the calls SQ-3751 listed. An executor bound to a live dispatch in a fresh snapshot still starts no process for its ordinary shell and edit calls; after a minute with no dispatch change on the board, each of its guarded calls runs the decision again until the next store write.

  The main-thread-only board fields (`remove` force, `dispatch` workProvenance, `update` closeout fields, `scopeRequest` grant, `verdict` finalize or correct) are refused from the call itself when it comes from a subagent or a claimed teammate, before any engine call, so an `$.agent.list()` or process failure can't admit them. The guard finds its caller the way the other module guards do: a subagent by its agent id, a teammate by the session that claimed its ticket, so a read-only teammate's shell write reaches the read-only check as its executor.

## v3.601.0 (2026-10-18)

### observability 0.8.2 → 1.0.0

#### Breaking changes

- observability records each turn through a Claude Code hooks module into a per-project JSONL ledger (SQ-3733)
  The recorder is now a hooks module (`hooks/register.ts`). Once `/observability:track on` was run in a project, every main-thread turn appends one row to `~/.claude/observability/ledger/<project>.jsonl` with the engine's own cost, tokens per model, tool calls, subagent spawns, context fill and rate limits. `/observability:board` builds `~/.claude/observability/board.html` from the last 90 days of every ledger and opens it. The command hooks are gone from `hooks/hooks.json`.
- Observability becomes a local turn ledger and usage board (SQ-3735)
  Removed the OpenTelemetry Collector, SQLite observer, Docker/Grafana dashboards, remote sinks, price estimates, and statusline. The replacement records exact engine usage in per-project JSONL ledgers and opens a self-contained local board with `/observability:board`. Recording stays off until `/observability:track on` in each project.

  Old SQLite data is not migrated or deleted. It remains at `%LOCALAPPDATA%\Eigenwise\Workbench\observability.db`, or `~/.local/share/Eigenwise/Workbench/observability.db` when `LOCALAPPDATA` was not set.

#### Fixes

- Self-contained observability board page (SQ-3734)
  The board page generator renders cost, agent time, tokens and sessions with deltas, plan-usage gauges, a per-project stream, model mix, tools, tickets, a searchable sessions table and a 12-week activity honeycomb from the ledger rows. One local HTML file, no network.

### quality-gate 0.4.1 → 1.0.0

#### Breaking changes

- quality-gate starts without config and installs its parser on first use (SQ-3746)
  Quality Gate installs TypeScript 7 on first use, with a shared lock and a bounded install. `crap` defaults to tracked JS/TS/Python and complexity-only checks when coverage is absent. Config stays optional. `turn --json` reports edited bodies and reuse signals; `inventory --bytes` supplies a bounded definition list. `provision` installs only the parser for session startup.

#### Features

- quality-gate owns the quality persona and its switches (SQ-3741)
  Quality Gate injects its single persona into session and teammate prompts, with persistent on/off and shortcut-marker switches and a best-effort reuse inventory. Quartermaster stops seeding duplicate quality guidance. Sidequest executor templates defer to the persona and use the shortcut marker.
- measure edited functions once at turn end per working directory (SQ-3742)
  Record edits and test results by working directory, then publish turn-end complexity and reuse signals. Coverage setup notices appear once per session; measurement failures leave the previous report intact.
- measured review skill and shared Sidequest findings format (SQ-3748)
  Add `/quality-gate:review [diff|repo|debt]` with existing-coverage-only measurement, caller inspection, concrete four-part findings and honest measurement limits. Sidequest read-only reviews use the same CRAP table and Must/Should/Nice format.
- show session cost and turn quality above the prompt (SQ-3749)
  Stack a one-line quality band above existing drawings with session cost, changed-function complexity and test freshness. Yield to surveys and the persona off switch; show the coverage reminder on the first unverified report.

### quartermaster 0.12.2 → 1.0.0

#### Breaking changes

- quality-gate owns the quality persona and its switches (SQ-3741)
  Quality Gate injects its single persona into session and teammate prompts, with persistent on/off and shortcut-marker switches and a best-effort reuse inventory. Quartermaster stops seeding duplicate quality guidance. Sidequest executor templates defer to the persona and use the shortcut marker.

#### Fixes

- update-toolshed removes a settings statusLine that still points at the retired Toolshed statusline shim (SQ-3738)
  The Toolshed statusline left with observability 1.0, so the updater no longer repoints a stale `workbench-statusline.js` pin at a shim. It deletes that `statusLine` entry and says so; Claude Code then draws its own status line. A status line that is not the Toolshed shim is left alone.
- delete the retired CRAP core and CI checker (SQ-3747)
  Quartermaster's `crap-core.cjs` scoring module and `check-ci.js` are gone with their tests; quality scoring belongs to quality-gate, and CI watching is outside Quartermaster's role. The repository CRAP script now imports `crapScore` from quality-gate and the suite-resolution rule from the sidequest build instead of carrying copies.

### sidequest 5.12.1 → 5.13.0

#### Features

- Read-only research runs on its category route without a ticket (SQ-3739)
  `route_recipe` now returns a `research` spawn next to `agent`: `subagentType`, `model` on a Claude route, and a `promptPrefix` that carries the route marker plus a "no ticket" line. Spawn it and the Agent hook admits the read-only executor without a dispatch, as long as the prefix matches a live route of an enabled category. So codebase research can run on one model and UX research on another, with no ticket ceremony. Stale or unknown markers, writable executors, and generic agents carrying a marker are still refused. The read-only executor definitions skip the briefing and ticket lifecycle for these runs and answer with findings. `research` is null for discovered-model routes.
- sidequest runs its pure-text PreToolUse guards in one hooks module, reading a per-project dispatch snapshot (SQ-3743)
  Nine PreToolUse command hooks are gone from `hooks/hooks.json`: home-delete, Bash Windows paths, heredoc in an isolated worktree, PowerShell cmd shims, the repeated-command warning, the inline-work nudge, denied tools, TaskOutput and peer-message. They now run inside the hooks module `hooks/guards/register.ts` on `tool.call`, so a tool call no longer starts a node process per guard. Deny and warning text is unchanged. A guard that throws skips itself and lets the call through.

  The board writes `<sidequest home>/projects/<slug>/dispatch-snapshot.json` after every dispatch write (prepare, bind, claim, release, submit, done, remove) and after routing, category and board-config changes. The module reads that file to tell who is calling, instead of loading the store. Each row carries the executor's resolved `deniedTools`.

  The quota fallback stays a command hook: it only runs on a failed Agent call and its work is board writes. The git guards and the executor admission guard move in later releases.
- Track external issue references and import GitHub tickets (SQ-3744)
  Normalize external issue links across ticket authoring, compact reads and executor briefings, and carry fragment refs into changelog bullets.
- Add opt-in GitHub delivery and published-release updates (SQ-3752)

#### Fixes

- quality-gate owns the quality persona and its switches (SQ-3741)
  Quality Gate injects its single persona into session and teammate prompts, with persistent on/off and shortcut-marker switches and a best-effort reuse inventory. Quartermaster stops seeding duplicate quality guidance. Sidequest executor templates defer to the persona and use the shortcut marker.
- measured review skill and shared Sidequest findings format (SQ-3748)
  Add `/quality-gate:review [diff|repo|debt]` with existing-coverage-only measurement, caller inspection, concrete four-part findings and honest measurement limits. Sidequest read-only reviews use the same CRAP table and Must/Should/Nice format.

## v3.600.0 (2026-10-17)

### quality-gate 0.4.0 → 0.4.1

#### Fixes

- quality-gate crap measures JS/TS functions from LCOV again, using a statement-line inventory from the TypeScript AST, so a JS/TS project can pass after quartermaster crap was retired (GitHub #563) (SQ-3724)

### sidequest 5.12.0 → 5.12.1

#### Fixes

- Stop two Windows CI test flakes that waited on a clock (SQ-3668)
  The session-end sweep test now waits for the detached sweep worker to release its lock before removing the fixture project, so a loaded Windows runner no longer hits EBUSY there. The full-suite capture slot test gives the capture process a 30-second wall-clock budget to start instead of 100 polls (about 2 seconds). Test-only change.
- A wave whose siblings froze remote:origin/main and local:main now assembles as one target instead of refusing integration_target_mismatch; genuinely different branches still refuse and name each ticket's target (GitHub #567) (SQ-3725)
- Read-only shell guards ignore quoted sed scripts when checking in-place write targets, and split shell operators only outside quotes (GitHub #566, #200) (SQ-3726)
- groomClose keeps the scope answer submit gave for paths a merge brought in (GH-559) (SQ-3727)
  Recording a manual delivery with groomClose no longer refuses `outside_scope` for paths a merge of the integration branch brought into the candidate. Submit folds those paths out because their bytes equal the upstream it recorded, but once the candidate landed it was an ancestor of the current upstream, so the stored-range check folded nothing and refused paths submit had admitted. The stored-range check now also folds against the upstream commit the submission recorded. A path the candidate itself changed outside scope is still refused, and if the recorded upstream commit does not resolve in the repository the refusal says so and tells you to fetch it and retry. Fixes GH-559.
- Ignore archived submissions in the Stop reminder (GH-557) (SQ-3728)
  Archived tickets with pending submissions no longer appear as pending integration in the Stop reminder. Fixes GH-557.
- Allow abandoning candidates whose frozen integration branch was deleted (GH-556) (SQ-3729)
  When the frozen integration target no longer resolves, groomClose with abandonSubmission checks the current board target or the remote default branch before recording discard. A candidate already reachable there refuses and names the surviving ref. Delivery keeps its frozen-target requirement. Fixes GH-556.
- Clarify plugin release fragment closeout (SQ-3730)
  Tell executors to write their implicit plugin release fragment before submitting.

## v3.599.0 (2026-10-17)

### model-gateway 0.54.3 → 0.54.4

#### Fixes

- Block browser requests and oversized uploads at the gateway supervisor (SQ-3717)
  The supervisor now rejects Origin headers and foreign Host headers before relaying requests, preventing web pages from spending the local account's inference quota. Normal loopback requests and the RC-compatibility listener still work without an Origin header. Relayed bodies above 64 MiB return HTTP 413 before reaching a worker.

### quality-gate 0.3.1 → 0.4.0

#### Features

- Add informational DUPLICATE? and CALLERS OPEN reuse signals to quality-gate crap text and JSON reports, including --cc-only, without changing scoring or receipts (SQ-3719)

#### Fixes

- quality-gate crap reuses one TypeScript parser process per run and waits for it to exit, and with --base parses only the files changed since the base (GitHub #554) (SQ-3711)
- quality-gate expands $VAR, ${VAR} and %VAR% in coverageCommand before running it, so a POSIX-style command writes into QUALITY_GATE_COVERAGE_DIR on Windows too (GitHub #543); a command report already wins over config lcov (GitHub #519). quartermaster crap is retired: it runs the installed quality-gate crap with the same arguments, or prints the quality-gate install command and exits 2 (SQ-3712)

### quartermaster 0.12.1 → 0.12.2

#### Fixes

- quality-gate expands $VAR, ${VAR} and %VAR% in coverageCommand before running it, so a POSIX-style command writes into QUALITY_GATE_COVERAGE_DIR on Windows too (GitHub #543); a command report already wins over config lcov (GitHub #519). quartermaster crap is retired: it runs the installed quality-gate crap with the same arguments, or prints the quality-gate install command and exits 2 (SQ-3712)
- Learning permission allow rules preserves deny rules and the default mode, leaves sandbox allow arrays untouched, and avoids duplicate rules on later runs (SQ-3718)

### sidequest 5.11.2 → 5.12.0

#### Features

- Move a Sidequest board after its repository folder moves, preserving numbering, history and pending submissions (GH-551) (SQ-3713)

#### Fixes

- The negative-control gate demands markers only for the tests a candidate changed itself, not the tests a merge brought in (GH-160)
  A candidate that merged another branch, such as upstream develop into a fork PR tip or main into a ticket branch, was refused with `negative_control_test_required` for every test the merge carried in, because the gate diffed the whole range from the dispatch base (GH-160). Both the `[sidequest:verify-complete]` comment gate and `submit` now treat a commit as foreign only when a ref of the ticket's integration target reaches it, or a remote's copy of the board's integration branch (`refs/remotes/<remote>/<integrationBranch>`) that does not contain HEAD reaches it, and walk every other commit as the candidate's own, whichever parent it sits on. A branch that is only local, or that was merely pushed, is still the candidate's own. A merge the candidate made answers only for lines that no parent had, meaning its conflict resolution and hand edits. So keeping both sides of a union, or an upstream file the merge kept, demands nothing new. A test that only such a resolution changed still needs its `[sidequest:negative-control-test]` line, even when no other commit touched it. A test a later commit renamed or deleted is no longer demanded under its old name.

  A shared tree commits on its integration branch, so there the whole range stays the candidate's, as before. A range with no commit from the integration branch keeps the paths and test names it had before. The one addition is a file that only a merge resolution changed. Submit attributes from the dispatch base whatever range base it is given. The recovery text now says that a merge answers only for the tests its conflict resolution changed, not the tests it brought in from the integration branch or from a remote's copy of it.
- groomClose manual delivery no longer forces the integration branch onto the checkout (GH-312)
  `groomClose` with `deliveryMethod: "manual"` (or CLI `groom-close --delivery-method
  manual`) no longer requires the ticket's integration branch to be checked out in the
  registered project checkout before it will record a delivery. It now admits the
  checkout's `HEAD` once it already matches the branch's own current tip - by name, or a
  detached scratch checkout at the same commit - so recording a batch of manual
  deliveries no longer forces the orchestrator to check out each branch in its shared
  main tree in turn. `groomClose` (MCP) and `sidequest groom-close` (CLI) also accept an
  explicit `worktree` path, validated as a genuine worktree of the same repository, to
  gate the branch check and re-run the merged-tree verifier there instead of the
  registered checkout. A working-tree content proof for a candidate the branch does not
  contain still needs that branch itself checked out: a detached checkout is refused
  with `working_tree_requires_target_branch`, and must deliver a branch-reachable commit
  or name a `deliveryRevision` instead. Fixes #312.
- MCP add accepts dependsOn and either storyId form; glob file scopes no longer false-positive on the glob segment itself (GH-317)
  Three Sidequest MCP tool friction points, found filing tickets on a real
  board:

  - `add` now accepts `dependsOn: string[]` (a bare string is coerced to a
    single-element array). Each ref becomes a depends-on link to the new
    ticket in the same call, so a dependent ticket no longer needs a
    follow-up `link` call. A ref repeated in the list is linked once.
  - `storyId` (on `add` and `update`) now accepts either the `US-n` story ref
    or the internal story id (`st_...`) that `story` returns, instead of
    refusing the id form.
  - `update --files` (and `add --file`) no longer warns that a declared glob
    scope "does not exist in the repo" for the glob segment itself — a glob
    is a valid scope for files an executor will create, and the old check
    couldn't tell that apart from a typo. The directory before the first `*`
    is still checked, so a typo'd directory (`src/typo/**`) is still flagged.
    A plain (non-glob) path that doesn't exist is still flagged too.
- a live-claim update --files replace that drops declared scope is refused, and a granted scope request no longer prints an empty refusal (GH-403)
  `update` with `files` still replaces the declared list, but on a live claim it now refuses a replacement that would drop a path the claim holds, including a path a `scopeRequest` grant added since the dispatch. The error names the dropped paths and points at `addFiles` (add without dropping), `removeFiles` (drop a path the checkout has not written) or releasing the claim first. A replacement that keeps every declared path, whether a superset, the same list or a reorder, and any replace on an unclaimed ticket behave as before.

  `scopeRequest` no longer returns `Scope expansion refused: .` with an empty path list beside a granted state when the board auto-approved the whole request. The refusal text now appears only when an addition is actually refused, and names only those paths.
- Finalize explicit outcomes for completed independent bound reviews (SQ-2945)
  Record explicit candidate outcomes for completed bound reviews without restarting the reviewer. Fixes #553 and #542.
- Let a re-dispatch cite its own earlier generation (GH-549) (SQ-3707)
  A re-dispatch whose `workProvenance` names its own ticket can now comment and submit. Before, the board read the ticket's own live claim as an active producer and refused every submit and comment with "producer is still active". The cited generation is now read from the archive the re-dispatch keeps, so admission and submit judge the same record. A foreign producer with a live claim is still refused. Fixes GH-549.
- A reopened ticket whose delivered checkpoint already landed on the integration branch can be redispatched again (GH-548) (SQ-3708)
- A suite verify with verifyCwd changes directory once and keeps the author's environment prefix (SQ-3709)
  A ticket with `verifyKind: suite` and `verifyCwd` could never pass: the generated suite command opens with `cd plugins/<name> &&`, and the capture wrapper and the integrate gate also ran it from `verifyCwd`, so the relative `cd` failed (GH-552). The generated command now owns its directory: when the pinned requirement is a generated suite, the wrapper, the integrate gate and the briefing run it from the checkout root, and `verifyCwd` applies only to a verify line the author wrote. Pinned suite strings on existing boards don't change.

  The generated command also dropped the author's line silently, including an environment prefix like `NODE_PATH=lib` that the tests needed. A leading `NAME=value` prefix is now kept on every generated step, add and update warn with both strings when a `suite` verify will replace the recorded line, and the verify validation reads the first word after an environment prefix, so `FOO=1 npm test` is accepted. The configurable capture timeout from the same report is tracked separately.
- Charge a comment above a new test to that test, not the one above it (GH-547) (SQ-3710)
  Changed-test detection no longer asks for negative-control evidence for a test the diff never touched. Blank and comment lines that open a run of added lines now belong to the test the run goes on to define. Before, they went to the nearest earlier test, so inserting a commented test below an existing one made the completion gate demand a control for the existing test too. A comment added inside an existing test's body still charges that test. Fixes GH-547.
- Explore, Plan and claude-code-guide can cite ticket refs in a read-only lookup (SQ-3714)
  The Agent hook refused any generic spawn whose prompt, description or name mentioned an `SQ-` ref, so a read-only Explore doing duplicate triage got told to "use a native read-only agent", which it already was. Explore, Plan and claude-code-guide now get through when they only cite refs as context. They're still refused when the prompt has write intent (for example "edit SQ-1234") or carries a `[sidequest-route` marker. General-purpose and custom types still need a dispatch when they cite a ref, and when the ref is the only trigger the refusal now says so and names Explore, Plan and claude-code-guide as the read-only way to do it.
- Merge attribution diffs only in-scope paths and ignores merges develop made internally (SQ-3715)
  Follow-up to GH-160. The negative-control gate ran one `git diff-tree --cc` per path a candidate's merge touched before it filtered by declared scope, so merging a few weeks of develop spawned hundreds of git processes on every `[sidequest:verify-complete]` comment and `submit`. It now diffs only the in-scope changed paths. The merge-resolution scan also walked develop's own internal merges, so a candidate whose only act was merging develop could report an in-scope path a develop merge hand-edited and skip the `empty_declared_scope` refusal. It now reads only merges on the candidate's first-parent line.
- Brief quality-gate config correctly (SQ-3720)
  Executor briefings now read the quality-gate config first and explain the legacy complexity policy.

## v3.598.0 (2026-10-14)

### quality-gate 0.3.0 → 0.3.1

#### Fixes

- Quality Gate reads Python sources as UTF-8 under isolated mode (SQ-3698)
  The Python source adapter runs with `-I`, which drops `PYTHONIOENCODING`, so on Windows the request was decoded with the ANSI code page: every non-ASCII character in a measured file was mangled and a C1 control character made `ast.parse` fail with `UnicodeEncodeError: surrogates not allowed`. The adapter now runs with `-X utf8`, so such files are scored normally.

### sidequest 5.11.1 → 5.11.2

#### Fixes

- Fix WorktreeCreate recovery guidance (SQ-3695)
  Outcome predicate refusals now recommend plain re-dispatch first, reserving recovery evidence for runtimes that actually died.
- Keep SessionStart worktree sweeps single-flight and deadline-owned (GH-526) (SQ-3697)
  Overlapping SessionStart hooks for the same project now share one detached maintenance sweep. Its worker has a finite deadline that ends its authentically owned process tree. Dead ownership can be reclaimed without releasing a successor, and uncertain descendant cleanup keeps automatic sweeps paused. Equivalent Windows project spellings share the same flight.

## v3.597.0 (2026-10-13)

### sidequest 5.11.0 → 5.11.1

#### Fixes

- A SessionStart no longer retires a launch whose WorktreeCreate is still running, which failed healthy first spawns with `dispatch_binding_unavailable` and refused their retry (GH-532) (SQ-3680)
- Keep Git failure causes in worktree sweep evidence (GH-523) (SQ-3682)
  Worktree sweeps retain Git exit, spawn, and timeout diagnostics in status_unknown entries while keeping those trees untouched. A cross-platform regression checks the existing four-tree classification pool against 16 worktrees, including all concurrent Git children.

## v3.596.0 (2026-10-13)

### Repository

- crap.mjs removes its toolshed-crap-* coverage directory when a suite fails (GH-464)
  A failing suite used to leave the whole V8 coverage directory behind in the temp directory.

### quality-gate 0.2.0 → 0.3.0

#### Features

- Isolate undecodable sources and select files from the CLI (SQ-3679)
  Undecodable and malformed Python files report per-file UNVERIFIED rows without stopping other measurements. Repeat --source to narrow configured sources for one run.
- Restore the not-worse complexity ratchet (SQ-3689)
  Equal or lower complexity legacy edits are informational, while new and raised bodies stay below 6.

#### Fixes

- Prefer fresh command LCOV over configured fallback (SQ-3593)
  Fresh isolated command coverage takes precedence over configured LCOV. Explicit CLI overrides and source/hash/freshness checks stay in place.

### sidequest 5.10.0 → 5.11.0

#### Features

- Resume retained checkpoints on replacement dispatch (SQ-3651)
  Replacement dispatches lead with retained checkpoint and verification facts so executors resume work without re-deriving the full thread. Briefings point at shared lifecycle rules instead of repeating them.
- Work provenance derives baseCommit and sanctionedCommits for older generations (SQ-3675)
  Generations written before 5.10.0 kept only route, token and timestamps, and every generation whose executor committed with raw git never got `sanctionedCommits`, because the board `commit` tool was the only writer. A `workProvenance` source naming one of those generations was always refused by fact name. Now a missing `baseCommit` is derived from the generation's first git verification capture (its single merge base with the integration branch) and missing `sanctionedCommits` from the commits between that base and each of the generation's capture candidates. Each derived fact is frozen with `derivedFrom` (the capture ids) and listed in the admission hold message. When the base is ambiguous (the candidate is already on the integration branch, or there's no single merge base) or the generation has no usable capture, the refusal still names the missing fact and says why.

  Going forward, an isolated dispatch records the commits its own checkout made since its base as `sanctionedCommits` when it turns terminal, so raw-git generations carry the fact without derivation. `declaredFiles` and `verificationRequirement` are still never inferred.
- Let a provenance-declared dispatch submit and integrate like any other (SQ-3676)

#### Fixes

- Verify wrapper no longer aborts on unquoted [param] paths under zsh, and pinned verify strings warn about unquoted globs (GH-171)
  The verify-capture wrapper writes setopt nonomatch nobadpattern into the generated script when the selected POSIX shell is zsh (including a SHELL symlink under another name that resolves to zsh), so an unquoted dynamic-route path like [id] passes through literally instead of aborting the pinned command with "no matches found" or, for an unbalanced bracket, "bad pattern". A pinned verify string with an unquoted path containing glob metacharacters ([ ] * ?) now also gets a warning (not a refusal) at add/update and in the executor briefing, and the advice is split by token kind. A literal bracket path is quoted for tools that take literal paths (e.g. tsc, pytest), and quoted and escaped as [[]id] for runners that glob their own arguments (e.g. node --test), where a quoted bare [id] is read as a character class and runs 0 tests while still exiting 0. An intended * or ? glob is quoted for runners that glob their own arguments and left unquoted for tools that expect the shell to expand it, where quoting is a hard error.
- update gains addFiles/removeFiles and orchestrators can grant a refused scope request without a redispatch (GH-173)
- Read a negative-control marker field by field (GH-181)
  A negative-control marker whose `target=` value contained a semicolon, such as two paths joined with `;` or prose like `a; b`, stopped the parse at that semicolon, and the completion gate refused it with the message it gives a marker that names no evidence at all. Each field is now read up to the delimiter that introduces the next one, so a semicolon inside `target=` is data, and a marker that genuinely cannot be parsed is quoted back with the field it stopped at instead of reading as though nothing was posted.

  The same check attributed a hunk inside an `it.each` or `test.each` table to the nearest preceding plain `it(`, which demanded negative-control evidence for a test the diff never touched. A table-driven test is now recognised by the name that follows its table, so the hunk reports that test.
- Add sidequest sync-check so the briefing's worktree sync check needs no raw git command or trailing echo (GH-422)
  Executors read the briefing's raw merge-base check through a trailing echo of the exit status, and an isolated worktree's Bash guard refuses that compound command. The briefing now prints one `sync-check` command that reports `ok` or `FAILED <reason>` on one line and exits 0 or 1. The trailing-echo relaxation lives in Claude Code's own Bash guard, outside this repository, so this change does not include it.
- Board calls fail less on argument shape: add takes update's ticket fields, rework defaults by and stores over-long text as a comment, link accepts dependsOn (GH-424)
- Worktree sweep removes a finished ticket's tree that holds gitignored build output, reads git status four trees at a time, and runs detached at SessionEnd (GH-439)
  Fixes GH-439. The sweep judged untracked and ignored files before it asked the ticket, so every finished executor tree (node_modules, .next, coverage, tsconfig.tsbuildinfo) waited 7 days as untracked_recent and 14 more in quarantine, and one done tree took about 10 seconds to classify. The new ticket_closed_settled reason removes the tree of a done, archived, removed, or released ticket at any age when its HEAD is on the integration branch, in refs/sidequest/<ref> (never for a released ticket), or at its dispatch base. A tracked change still keeps the tree. An untracked file that is not ignored, a gitignored nested repository, or an ignored link that resolves outside the tree still sends it to the older reasons. The integrate, groomClose, done, release, and remove tools now reclaim the ticket's own tree at close, except while the closing executor's claim is live. Git status runs four trees at a time with a 60-second limit per tree, and the sweep counts the reads that timed out. Bounded sweeps take closed-ticket trees first. SessionEnd starts a detached sweep under a lock and returns at once. `worktrees sweep` ends with the count per reason and the wall time.
- Board MCP server keeps a live, slow client whose heartbeat answer arrives late (GH-446) [`90903a2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/90903a2ee61f0070569daa0fcef8fce8321f006e)
- The context-restored briefing retires a terminal ticket's still-running executor (GH-513)
  Fixes GH-513. After a context restore, the orchestrator briefing told the orchestrator to believe the board over background-task reminders and not investigate them. It now keeps the board as the authority for ticket state, but sends a terminal ticket's still-running executor to the existing retire step (TaskStop once). This stops a finished executor from keeping a background task alive for days.
- Same-message spawns no longer die on `already_bound` when their WorktreeCreate hooks race (GH-406) (SQ-3433)
  Agent spawns sent in one message run their WorktreeCreate hooks at the same time. Every hook read the same board snapshot and went for the same first free reservation. The losers refused with `worktree lease refused creation: already_bound` even though a sibling reservation was still free. Their spawns died, and the executor that did start was left with no checkout binding for its own ticket. A hook that loses that race now takes the next free reservation. The hook payload still names no ticket (only `agent-<agentId>`, which no reservation knows yet), so creation can still cross two siblings. The claim-time exchange then gives each executor its own checkout, as before.
- A prepared dispatch keeps its route when the provider drops out before the claim (SQ-3559)
  A Codex dispatch prepared while the gateway was ready briefed its executor the Codex route and effort, but if Codex readiness dropped before the claim, every ticket read swapped in the category fallback. The claim then failed as `effort_mismatch` against the fallback's effort (seen as Sol·xhigh briefed, sonnet·high refused), and a claim at the fallback effort was wrongly admitted. The active prepared route now governs the ticket's model and effort for the whole attempt, whatever the provider's readiness. Token, executor and real effort mismatch checks are unchanged, and a new dispatch while the provider is down still takes the category fallback.
- Accept typed executor refusal evidence and resolve pinned submission verifiers (SQ-3647)
- Keep read-only shell literals and scratch writes out of repository write detection (SQ-3650)
- Work provenance skips inherited trial-branch commits (SQ-3674)
  A work provenance declaration no longer refuses a producer that fast-forwarded a whole branch as its first step. Commits reachable from a branch holding none of the generation's own commits count as inherited, so only the commits authored inside the generation are judged for ownership and scope. The inherited tips are frozen on the source origin, so the branch moving later doesn't break re-checks. A foreign commit after the inherited tip is still refused.
- Reconcile independent submissions after delivery rollback (SQ-3685)
  Delivery rollback preserves sibling submission captures. Independent candidates whose recorded base remains on the target can integrate after full range revalidation and a fresh merged-tree gate. Candidates based on missing work stay refused, naming the missing dependency ticket and commit.
- Agent-guidance survival test follows the briefing lifecycle pointer (SQ-3688)
  The agent-guidance suite asserts the executor briefing points at the lifecycle reference and that the executor template still carries the continuation-checkpoint guidance, matching the shorter briefing SQ-3651 shipped.

## v3.595.0 (2026-10-12)

### model-gateway 0.54.2 → 0.54.3

#### Fixes

- Re-arm context sentry after failed compaction (SQ-3567)
  Re-arm the shared context sentry after completed ordinary high-usage turns, preserve compaction bypass and headroom, and keep incomplete requests from restarting the refusal attempt.
- Keep Codex JSON compaction and incomplete turns latched (SQ-3573)

### quality-gate 0.1.0 → 0.2.0

#### Features

- Quality Gate adds a project CRAP command with AST-backed JS and TS scoring (SQ-3510)
  `quality-gate crap` reads project config, measures the named tree (including linked worktrees), joins same-byte LCOV coverage to runtime AST functions and writes hash-bound receipts. New and raised-complexity functions must score strictly below 6; legacy rows stay informational, scores are compared before rounding and empty scopes say why there is nothing to score. PHP/Vue keep lizard with unbound rows informational-unverified. Python is informational-unverified pending its separate real-source adapter. The old Quartermaster config is a fallback with a migration notice; Quartermaster itself is unchanged.
- Quality Gate scores Python from a versioned source adapter (SQ-3532)
  Python CRAP rows now come from the shipped `python-ast-1` stdlib adapter, with qualified oracle reasons, independent nested methods and callbacks, and same-byte LCOV proof. Qualified oracles drop only the assert-statement surcharge; predicate and message decisions still count. Missing proof remains unverified, and the existing strict below-6 base ratchet applies.

#### Fixes

- The CRAP gate enforces only new complexity and reports touched legacy functions as informational (SQ-3523)
  The quality-gate core classifies every changed function against the base: `new` (no partner at the base), `modified-raised` (its cyclomatic complexity rose) or `legacy-unchanged` (equal or lower). Only `new` and `modified-raised` rows must score below 6 or count as unverified; a `legacy-unchanged` row is printed as `LEGACY` with its number and never fails or touches the exit code, so a pass-through edit inside a big legacy function is no longer a refactor demand. The repository gate (`scripts/quality/crap.mjs`) prints the three classes as separate sections with their counts in the summary line, and gap pairing now prefers an equal name before falling back to order, so a helper inserted above an edited function does not take its partner. The Quartermaster `crap-gate` reference and the Sidequest `verify-discipline` skill tell executors to block only on new complexity the change introduced.
- Bind V8 coverage to exact executed function bodies (SQ-3537) [`2d096f9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2d096f9d86b68fa80f716c820f46d2ccc1a81a18)
  Capture precise coverage and executed bytes in one inspector session. Export getters and duplicate names cannot cover unrelated bodies; unsupported or stale compiler correspondence stays UNVERIFIED.
- Refuse incomplete executable-line coverage (SQ-3539)
- Score every physically modified owned body (SQ-3540)
  The strict CRAP gate now checks every new or physically modified owned body, including comments, formatting and equal or lowered complexity. Untouched legacy bodies and independently edited nested bodies keep separate scope. Python preserves physical source boundaries, and PHP/Vue report overlapping Lizard ownership as unverified.
- Support an explicit native Python oracle policy (SQ-3541)
  Quality Gate can explicitly select python-radon-6.0.1-oracle-1 while preserving python-ast-1 defaults. Ordinary bodies follow pinned native decisions; qualified oracles retain predicate/message decisions without the assert surcharge. Exact reason-bearing oracle allowlists are supported without class-wide or inherited exemptions. Consumer adoption and permissions remain separate.
- Preserve independent Python child ownership (SQ-3552)
  Python physical fingerprints now exclude independent child spans in source order. Child-only edits inside lambda-decorated nested classes and dictionaries leave their enclosing function unchanged.
- Measure explicitly new external JavaScript helpers (SQ-3557)
  Quality Gate accepts repeatable `measure --new-external-file` declarations for supported JavaScript files outside the project. Declared external bodies are enforced as new without a Git baseline; repository files still require `--base`. Exact native source coverage and strict path validation remain required.
- Isolate nested Python class decisions (SQ-3558)
  Keep nested class assertions and decisions out of enclosing bodies under the native Python policy. Preserve default behavior and independent methods and lambdas. CLI help now describes exact helper selection and keeps unselected helpers ordinary.
- Bind native compiler block ends through their closing token (SQ-3563)
  Compiled TypeScript coverage blocks that end on re-indented whitespace before a closing brace used to stay UNVERIFIED. The block end now binds through the compiler-mapped closing token when that token's own byte matches the source. Boundaries without an exact byte match still stay UNVERIFIED.
- Bind native typed-return functions through exact declaration starts (SQ-3575)
  Native TypeScript return annotations can erase the body-opening map segment. Runtime ownership now accepts an exact declaration start plus the existing exact end and unique-twin checks, while preserving body-start support for erased modifiers. Missing anchors and later unmapped coverage boundaries stay UNVERIFIED.
- Quality Gate guidance narrows the isolated Bash capture limit (SQ-3599)
  The capture instructions now name only the inspected case: in Claude Code 2.1.295, a direct worktree-isolated Bash startup assignment NODE_OPTIONS=--import=<url> followed by a Node-family command is refused by the host guard. Stop after that actual refusal and leave the measurement UNVERIFIED. Supported capture keeps the canonical lib/core.mjs file URL in NODE_OPTIONS plus QUALITY_GATE_V8_CAPTURE. Prose and help text only.
- Measure native CommonJS typed returns exactly (SQ-3610)
  Quality Gate now binds native TypeScript CommonJS exported typed-return declarations through exact compiler and AST declaration starts. Nested bodies keep independent coverage, and missing, shifted or ambiguous ownership stays UNVERIFIED.
- Bind native logical and finally boundaries exactly (SQ-3613)
  Quality Gate now measures native TypeScript multiline logical operators and finally keywords through unique owned AST syntax and exact compiler-mapped operand or block anchors. Missing, shifted, ambiguous, wrong-owner or mismatched-source boundaries stay UNVERIFIED. Owned UTF-16 coverage denominators stay unchanged.
- Quality Gate coverage test resolves esbuild from its own package (SQ-3654)
  The coverage test declares esbuild as a Quality Gate devDependency and resolves it from the plugin itself, so the plugin suite passes from its own lockfile install instead of borrowing Sidequest's node_modules.
- Quality Gate crap test resolves its fixture root through realpath (SQ-3657)
  The crap CLI test resolves its temporary fixture root through the native realpath, so a runner whose temp directory is an 8.3 short name compares the same path the gate reports.

### quartermaster 0.12.0 → 0.12.1

#### Fixes

- The CRAP gate enforces only new complexity and reports touched legacy functions as informational (SQ-3523)
  The quality-gate core classifies every changed function against the base: `new` (no partner at the base), `modified-raised` (its cyclomatic complexity rose) or `legacy-unchanged` (equal or lower). Only `new` and `modified-raised` rows must score below 6 or count as unverified; a `legacy-unchanged` row is printed as `LEGACY` with its number and never fails or touches the exit code, so a pass-through edit inside a big legacy function is no longer a refactor demand. The repository gate (`scripts/quality/crap.mjs`) prints the three classes as separate sections with their counts in the summary line, and gap pairing now prefers an equal name before falling back to order, so a helper inserted above an edited function does not take its partner. The Quartermaster `crap-gate` reference and the Sidequest `verify-discipline` skill tell executors to block only on new complexity the change introduced.
- Quartermaster never installs per-turn blocking quality hooks (SQ-3635)
  The CRAP gate reference, setup, and resupply skills now say plainly that the gate is an on-demand command or CI step, and that Quartermaster never writes UserPromptSubmit, Stop, or PreToolUse hooks that block a turn on a receipt. Resupply routes an existing receipt-demanding hook to a removal recommendation, and scoring never demands files that arrived through a merge, rebase, or pull.
- Resupply offers no longer force another turn (SQ-3642)
  Quartermaster's Stop hook now shows a non-blocking resupply offer to the user after the reply instead of making Claude continue. Once-per-session offers, cooldowns and decline bookkeeping stay unchanged.

### sidequest 5.9.0 → 5.10.0

#### Features

- A failed environment-lane run bounces the ticket back to todo once with its log (SQ-3426)
  When a candidate whose pinned verifier is environment-bound (`verifyEnvironment: shared`) fails its post-merge verify, or its `--no-ff` merge conflicts, CLI `integrate` rolls the delivery back and sends the ticket to `todo` through the existing rework path: the result reason is `environment_lane_reworked`, the ticket gets an integration comment with the command, log path, failures and output tail, and the rework record (source `environment-lane`) carries the exact pinned commit, the rolled-back merged head and the log so the next dispatch briefing shows the failure under "Pending rework". Only the orchestrator dispatches; nothing is spawned. A second lane failure of the same ticket stays parked with `environment_lane_second_failure` naming both logs, and a candidate bound to a review is parked with today's failure reason, never auto-reworked. Default-board failures are unchanged.
- Explain deferred environment verification in executor guidance and setup docs (SQ-3427)
  Environment-bound executor briefings skip the pinned verifier until delivery. Generated agents, orchestration and publishing references now describe deferred submit evidence, background CLI integration, delivery modes and the one-bounce rule. The getting-started guide includes shared Docker/browser setup and per-worktree environment opt-in.
- Dispatch freezes a trusted work kind and source origin so inherited and refactor work completes without inventing a red (SQ-3630)
  The main thread can now freeze a work kind (new behavior, behavior-preserving refactor, inherited or read-only) and the producer generations a dispatch inherits. Completion validates the executor's owned delta against those frozen facts: inherited tests and declared refactors no longer need a fresh red, new owned behavior still does, and forged producer authority, late declarations and changed source or test bytes refuse. Measured coverage stays reported as unverified where the host cannot capture it.
- Allow small fixes and read-only investigations without board ceremony (SQ-3636)
  Bounded fixes default to one owner and may stay inline. Read-only investigation dispatch keeps write scope restricted, and clean no-commit executors can close with a report. The inline-work reminder is one advisory after 25 substantive actions, with reads and verification excluded.
- Allow native read-only agents without a ticket (SQ-3643)
  Native read-only investigations can run without ticket ceremony. Ticket work, write-intent agents, and resumed denied writes still require dispatch.
- Require negative controls for new behavior and pin annotation oracles (SQ-3644)
  Dispatch can freeze docs, annotation-only and fixture-only work alongside refactors and inherited work. Successful completion records why no negative control was required. New behavior keeps its assertion-failure marker requirement. Authors can pin a typecheck command as the annotation oracle.

#### Fixes

- Git guards no longer treat an executor's own evidence clone as the shared checkout (SQ-3518)
  The destructive-git guard classified any repository with a `.git` directory as the shared checkout, so a reviewer's `git clone --no-checkout` under its ticket's verification directory (where every tracked file reads as deleted) had its `git restore --worktree -- .` refused as 896 doomed changes (SQ-3436). The guard now protects only project roots registered on the board; a clone the executor made itself, under the verification directory or anywhere else, is admitted. A dirty repository the board never registered is admitted too.

  The isolated-executor git guard now also refuses mutating git commands aimed at another executor's agent worktree, not only the registered root, and both refusals say what counts as the shared checkout and that an evidence clone does not.
- The CRAP gate enforces only new complexity and reports touched legacy functions as informational (SQ-3523)
  The quality-gate core classifies every changed function against the base: `new` (no partner at the base), `modified-raised` (its cyclomatic complexity rose) or `legacy-unchanged` (equal or lower). Only `new` and `modified-raised` rows must score below 6 or count as unverified; a `legacy-unchanged` row is printed as `LEGACY` with its number and never fails or touches the exit code, so a pass-through edit inside a big legacy function is no longer a refactor demand. The repository gate (`scripts/quality/crap.mjs`) prints the three classes as separate sections with their counts in the summary line, and gap pairing now prefers an equal name before falling back to order, so a helper inserted above an edited function does not take its partner. The Quartermaster `crap-gate` reference and the Sidequest `verify-discipline` skill tell executors to block only on new complexity the change introduced.
- The destructive-git refusal keeps its recovery command under a long shared-checkout path (SQ-3534)
  The refusal the destructive-git guard writes for a dirty shared checkout is projected into the 768-byte PreToolUse budget and truncated from the end, where the `sidequest recover-shared` command sits. It printed the repository path twice, so on the Windows CI runner's 94-character temp path the recovery step disappeared (PR #510). The path now appears once, inside the recovery command, and the test builds its fixture at that path length.
- Verify guidance explains the advisory checkpoint for GREEN or held preparation (SQ-3629)
  The verify-discipline skill and the getting-started page now say when to use the existing advisory `checkpoint` for factual GREEN or held preparation, and that it is not a final receipt, admission or delivery. Success completion stays gated by `[sidequest:verify-complete]`.
- Attribute shared-tree closeout only to owned paths (SQ-3637)
  Working-tree closeout records outside-scope dirt as ignoredDirtyPaths and reports completed sibling drift as a warning. Own committed paths, empty deliverables, and failed own-candidate verification still refuse. Executor briefings and closeout references describe the same ownership rules.
- Use medium effort for routine routing defaults (SQ-3638)
  Set coding.hard, debugging, spike-investigation, and review-audit starter routes and fallbacks to medium effort without changing models or board-local overrides.
- Grant tracked build outputs with source scope and name release fragment owners (SQ-3646)
- Executor definitions stop recommending Quartermaster to add a quality gate (SQ-3648)
  Executor definitions no longer tell executors to say "Quartermaster setup can add one" when no quality gate is configured. They now run the repository's documented quality command (for Toolshed, `npm run quality:crap` in the plugin, which calls the Quality Gate) on the touched bodies, and when it cannot produce a measurement they report "complexity/coverage UNVERIFIED: <exact reason from the tool>" and continue.
- Resolve work provenance from the exact archived producer generation (SQ-3649)
  Work provenance can select a released historical producer generation by its exact preparedAt. New archived attempts retain their native base, declared scope, owned commits and verification requirement. Legacy attempts missing required facts refuse by generation and fact name, without borrowing evidence from a later dispatch.
- Reference docs stop recommending Quartermaster to add a quality gate (SQ-3652)
  The sidequest orchestration and publishing references and the verify-discipline skill no longer tell executors to recommend Quartermaster setup when a project has no quality gate. They now match the executor template: run the repository's documented quality command, and report UNVERIFIED with the tool's exact reason when it cannot measure.
- Hook manifest test covers the dispatch work-provenance rule (SQ-3653)
  The hook manifest test now expects the live-claim mutation matcher to route dispatch as well as update, remove and verdict, matching the work-provenance rule that dispatch gained.
- The executor-spawn hook's main dispatcher is split into small decision functions (SQ-3656)
  Internal refactor of the `force-exec-bypass` PreToolUse hook: its 167-line `main` (cyclomatic complexity 75) is now a short sequence over named phases for the pre-Agent guards, executor admission, spawn correction and model stamping, each under complexity 6. Every refusal, update and check order is unchanged.
- claim-liveness no-op completion assertion follows the SQ-3636 closeout contract (SQ-3658)
  The claim-liveness suite now expects a dispatched executor with no commit and a clean declared scope to close with done carrying its report, matching the closeout contract SQ-3636 shipped.
- Sync MCP compatibility tests to work provenance and clean reports (SQ-3660)
  Sync dispatch and compatibility assertions to the frozen work-provenance schema and clean no-commit report closeout. Register the redispatch fixture checkout before testing it. Raise the tools/list ceiling by 550 bytes per session for the provenance schema, preserving the 2500-byte headroom requirement.
- Lifecycle, guidance and category tests follow the landed contracts (SQ-3661)
  Sync the lifecycle and guidance assertions to bounded inline work and clean no-commit closeout, keep actual repository changes on the submission path, and regenerate the category snapshot from the seeded defaults. The failed environment-lane delivery test now checks the documented return to todo and preserved rejected candidate.
- Executor guidance and the invocation contracts reference follow the narrowed negative-control grammar and the typecheck oracle (SQ-3662)
  The executor template, the bundled agent definitions and the agent-guidance suite now state the negative-control marker with `failure-kind=assertion`, matching the recovery guidance SQ-3644 narrowed, and the invocation contracts reference explains the `typecheck` verification kind.
- MCP suites and payload ceiling follow the typecheck oracle and completion refusal wording (SQ-3664)
  The tools/list ceiling rises by 44 bytes for the typecheck verification kind, keeping the 2.5KB reserve; the descriptor golden and the completion refusal assertion follow the wording SQ-3644 shipped.
- Negative-control thread suite and SKILL.md byte budget follow the landed wave (SQ-3665)
  The sidequest skill lists all six work-provenance kinds and states the native read-only agent allowance more tightly, staying inside its session-load budget, and the negative-control thread suite expects the per-test marker grammar the refusal now gives.
- The sidequest skill keeps its pinned steering sentences while staying inside its byte budget (SQ-3666)
  The claim-liveness steering bullet is restored byte-exact; the skill recovers the bytes from unpinned guideline prose and stays inside its session-load budget.

## v3.594.0 (2026-10-08)

### Repository

- Release-engine test fixtures turn off git auto maintenance (SQ-3481)
  The real-repo fixture in scripts/release/test/realrepo.mjs sets `maintenance.auto false` on both the bare origin and the work repo. Every receive-pack and commit was starting a detached `git maintenance run --auto` that could still be writing into the temp directory when the test's cleanup removed it, which failed atomic.test.mjs's after hook with ENOTEMPTY on origin.git in CI.

### model-gateway 0.54.1 → 0.54.2

#### Fixes

- Thread-negotiation tests no longer race the shim and proxy for one port (SQ-3489)
  The thread-negotiation fixture used to pick its shim and proxy ports by binding and releasing them. When both picks came back equal on Linux, the fake proxy answered the Grok continuation refusal test with 200. The proxy now holds its own port 0 bind, and the shim reports its own ephemeral port. A failed refusal assertion also prints the response body now. Test-only change, no runtime behavior affected.

### quality-gate 0.0.0 → 0.1.0

#### Features

- Add the quality-gate plugin and move the repository AST scoring core into it (SQ-3509) [`7d38d4c`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7d38d4cdfbb9ff83e9692000f7230632c6627492)
  The quality-gate package owns JavaScript and TypeScript complexity, stable function identities and V8 coverage matching. The repository gate calls that library and produces the same report on frozen develop inputs. This first release exposes only the `measure` entry; the project-scoring command, configuration and hooks follow in Q2 and Q3 of US-80.

### sidequest 5.8.0 → 5.9.0

#### Features

- Environment-bound deliveries run through CLI integrate with owned cleanup and a named lock (SQ-3425)
  MCP `integrate` refuses a submission whose pinned verifier is environment-bound (`verifyEnvironment: shared`) with `environment_lane_requires_cli`: the refusal names the integration timeout and the CLI command to background, since the board server's synchronous verifier would stall every executor's board calls for that long. For those verifiers only, the delivery gate runs the shell under `scripts/owned-process-tree.js`, so a timeout ends docker clients, browsers and drivers under it (process group on POSIX, a kill-on-close Job Object on Windows); the log carries a `__SIDEQUEST_VERIFY_TIMEOUT__` marker. The delivery lock now records the ticket, pinned commit, command, log path and start time, and `delivery_in_progress` names them; a lock left by a dead process is still reclaimed. Default-board deliveries are unchanged.

#### Fixes

- Environment-lane timeouts never pass as success, and the delivery lock holder lands whole (SQ-3477)
  On Windows, an environment-bound verifier's deadline is now enforced by the job owner's job instead of a `taskkill /T` sweep, so a detached descendant still holding the output open ends with the root, and the run records the `__SIDEQUEST_VERIFY_TIMEOUT__` marker and exit 124. The recorded timeout carries that 124 instead of 2. The lane also finds `scripts/owned-process-tree.js` from the package root when the store loads from source. The delivery lock holder record is written in the same exclusive create as the lock itself, so a reader never sees an empty lock. The MCP integrate refusal for the environment lane now wraps the tool handler, and wave delivery runs through named step functions; neither changes behavior. A verifier that starts work with `setsid` escapes the POSIX process group and needs its own teardown.
- The delivery lock survives a reader, and an unclean owned tree never passes (SQ-3480)
  This replaces the SQ-3477 note about the lock holder: the delivery lock no longer publishes its holder by renaming a side file over the lock, which failed with EPERM on Windows whenever `pulse` or a second integrate had the lock open and aborted the delivery. The holder now lands in the write that creates the lock. An environment-lane verifier that exits 0 while its owned tree reports a cleanup error (a job member still alive, or no account of the job's members) is now recorded as `could_not_run` with that error and the `__SIDEQUEST_VERIFY_CLEANUP_ERROR__` log marker, and the delivery rolls back, instead of passing.
- An environment-lane verify passes only when its owner reports it finished, and a suite failure beats a cleanup error (SQ-3484)
  The owned tree behind an environment-lane verifier now reports a final done record after its exit, timeout and cleanup records. A run without it (the owner crashed after the verifier exited) is recorded as `could_not_run` with "The verification owner ended without reporting." and the delivery rolls back; before, the verifier's own exit 0 passed it. A verifier that exits non-zero while the tree also reports a cleanup error is now `failed_suite` with the verifier's exit code, and the cleanup error is added to its evidence instead of replacing the suite failure with `could_not_run`.
- An environment-lane verifier can no longer forge its owner's report (SQ-3488)
  The owned tree behind an environment-lane verifier used to report its exit, timeout, cleanup error and done lines into the same log the verifier writes, so a verifier printing `__SIDEQUEST_VERIFY_DONE__` could pass a run whose owner had crashed. The owner now reports on a private file the board creates for each run, every record carrying a per-run nonce, and the verifier's stdout and stderr are only suite output. A missing or unreadable report is `could_not_run` and the delivery rolls back, as a missing done line was before; the verdicts are otherwise unchanged.
- A Windows verifier can no longer forge its job owner's account of the job (SQ-3490)
  The Windows job owner used to read its report path from `SIDEQUEST_JOB_OWNER_REPORT`, which the verifier inherited, so a verifier could write `members 0 end` into that report and pass a run whose owner died before accounting for its job. The owner now gets the report path and a per-run nonce only as its own arguments, stamps every report line with the nonce, and removes `SIDEQUEST_JOB_OWNER_REPORT` from the environment the verifier inherits. A report line without the nonce is ignored, so a forged or foreign record leaves survivor state unknown and the run fails as before.
- Claim and WorktreeCreate writes no longer run git or wait on lock files inside the board's write lock (SQ-3499)
  Claim, WorktreeCreate completion and WorktreeCreate recovery now read git (HEAD, the checkout identity, `git status`, the filesystem snapshot hash) before their write transaction begins, and the claim's session-registry write runs after commit. The `.meta.lock` file is gone: every project-row write was already one BEGIN IMMEDIATE transaction, and waiting on that file inside a caller's transaction held every board's writers. Under parallel dispatch these were the writes that pushed other sessions past their busy budget into `database is locked`.

  The test harness now sets `SIDEQUEST_GUARD_ALL_WRITES=1`, so any write transaction that starts a child process or waits on a lock file fails the suite. The paths that still do are listed in `db.WRITES_STILL_SPAWNING` with their follow-up tickets; production behaviour on those paths is unchanged until the list is empty and the guard becomes the default.

## v3.593.0 (2026-10-07)

### Repository

- crap.mjs takes cyclomatic complexity from the TypeScript AST instead of Lizard (SQ-3091)
  scripts/quality/crap.mjs counts complexity from the same TypeScript AST it uses to find functions (1 + if, loop, case, catch, conditional, &&, ||, ??; nested functions excluded) and no longer runs lizard, so a Lizard parse failure can no longer leave a function UNVERIFIED. scripts/quality/README.md documents the convention.
- Let collectFunctions take a supplied TypeScript parser transport (SQ-3417)
  scripts/quality/crap.mjs accepts { transport: 'async' } or CRAP_PARSER_TRANSPORT=async so CRAP measurement runs under node --permission with read-only filesystem access.
- crap.mjs scores every changed JavaScript/TypeScript file, including plugin scripts and tests (SQ-3453)
  scripts/quality/crap.mjs now takes its file list from the changed range instead of plugins/*/lib and plugins/*/src, so plugin scripts, repository scripts and test files (test callbacks included) get rows with coverage from the suites behind them: scripts/quality, scripts/release and docs/scripts run their documented node --test suites. A changed .cs, .py, .sh, .ps1, .svelte, .tsx or .jsx file prints one UNVERIFIED "no analyzer" row instead of being skipped silently, a file no suite loaded is UNVERIFIED with the NODE_V8_COVERAGE child-process hint instead of scoring 0%, and coverage of tsx-loaded .ts files is mapped back through the source map Node caches beside the coverage. scripts/quality/README.md documents the suites and the unverified reasons.
- crap.mjs pairs a file's own coverage records with its functions by position (SQ-3461)
  scripts/quality/crap.mjs no longer scores a nested callback that ran at 0%. Coverage recorded on the scored file itself (a tsx-loaded test, a plain script) is paired by position: a V8 record belongs to the innermost function holding its remapped start. Pairing by V8's function name and by an exact start offset missed assigned hooks (V8 names them ""), class constructors (named after the class), single-parameter arrows (esbuild drops the parentheses) and tsx's `__name`-wrapped arrows. On SQ-3449's write-lock-git.test.ts this moves ten 0% rows to their executed coverage.
- crap.mjs regression for tsx-loaded async arrows (SQ-3465)
  Internal: scripts/quality/crap.test.mjs now covers async arrows in a tsx-loaded test file. That includes one assigned to a local, one set as a property of a returned object, its sync twin, and an async arrow that never runs, which must score 0 and not inherit its enclosing callback's coverage. The 0% `cleanup` row in SQ-3456's process-owner.test.ts came from that candidate's older crap.mjs, which never remapped tsx offsets. The current script scores it at 96.8%, so crap.mjs itself doesn't change.
- crap.mjs no longer re-scores every later callback when a test is inserted or deleted (SQ-3467)
  scripts/quality/crap.mjs used to decide "changed" by a per-parent ordinal identity, so inserting one test shifted every later anonymous callback onto a different base function and the gate scored them all. It now pairs base and head functions parent by parent: a function whose own text appears once on each side pairs first, the rest pair in order between those anchors. Against the SQ-3458 candidate, plugins/sidequest/test/mcp.test.ts now contributes only the 5 functions in its one inserted hunk, down from about 110.

### model-gateway 0.54.0 → 0.54.1

#### Fixes

- Remove duplicate gateway route-marker parser (SQ-3419)
- Gateway catalog test no longer reads the real gateway home (SQ-3435)
  The model-gateway test suite's in-process catalog test now runs against a throwaway home with a scrubbed environment, so a developer's saved compact-at setting or an exported `CODEX_GATEWAY_COMPACT_TRIGGER` no longer changes its result. Test-only change, no runtime behavior affected.
- Context-overflow errors name their phase, size, limit and recovery, and the sentry tracks each agent separately (SQ-3446)

### quartermaster 0.11.10 → 0.12.0

#### Features

- quartermaster crap: every lizard row is bound to its own definition, misread spans are corrected, and the gate fails closed on a changed line no row measures; adds --cc-only and the stale-base warning (SQ-3459)
  Closes GitHub issues #357, #471, #476, #477, #482, #433 and #423; supersedes PRs #478, #358, #434 and #425.

  The CRAP gate no longer skips a `function`, method or constructor whose parameter list holds a call,
  such as `load(path = resolve(), opts)`. lizard reports no row at all for that function, and can lose
  plain functions after it in the same file, so the gate never checked them, and a file holding only
  such functions exited 2 with "lizard reported zero functions". The gate now reads each definition
  lizard left out from the source and scores it by its own branch count, labelled `source=source-scan`.
  An edit to it counts as a change against the base revision, and it passes or fails on coverage like
  any other function.

  The CRAP gate no longer trusts the span lizard 1.24.0 reports for a JavaScript-family function. It
  reads where each function really starts and ends from the source and corrects three misreads:

  - A template literal nested in another one's `${...}` (#471) made lizard run a row past the function's
    end, charging an edit in a later function to the wrong one at the wrong complexity, or drop every
    function after it, so a new over-ceiling function passed as `0 of 0`. The gate now clamps that row to
    the real body, recounts its branches, and reads the functions lizard lost from the source
    (`source=source-scan`).
  - lizard's TypeScript reader could end a `.tsx` component inside its JSX (#476), so an edit near the
    bottom of the component sat outside every row and passed. The gate now widens the row to the
    component's real end.
  - For an arrow whose `=>` ends a line (#477), lizard started and ended the row on the body's first
    line, so the gate exited 2 for a line with no coverage data, and an edit lower in the arrow sat in no
    row. The gate now starts the row at the arrow and ends it with the arrow's body.

  User-visible change: a change the gate used to pass can now exit 2. When a changed or new line lies
  inside a function the source scan finds but no row of that function's own measures, even after these
  corrections, the gate exits 2 with "changed lines are unmeasured at `<file>:<line>`" instead of passing
  code nothing measured. A parent's row never stands in for a nested function lizard dropped, and the
  gate now ends an honest row where the body ends, so a change to the next function's signature line no
  longer counts as a change to the function above it. A regex literal holding an unbalanced `(` or `{`
  shifts every later lizard row up a line; the gate widens such a row back onto its signature where it
  can, and exits 2 for an edit below one it cannot place.

  A change could also fail on functions it never touched (#482). A `<` comparison such as
  `s.pages < maxPages` makes lizard read a type argument, so the same unchanged text got different bounds
  on the base and candidate sides. An untouched function then had no base copy to pair with and failed as
  new code. In a JavaScript-family file, the gate now counts a function as changed or new only when a
  changed line falls inside its span. A changed line is an added or edited line, or for a deletion, the
  line just above it.

  The unverified-measurement guard counts function-like tokens in code only (#433): in a JavaScript-family
  file, `function`, `=>` or `name(...) {` inside a comment or string text is no definition, while a
  template's `${...}` expression is code. Other languages keep the raw-text count.

  `crap --cc-only` checks the cc 6 ceiling without coverage (#423): lizard only, no coverage command, no
  lcov, the same changed-function selection and exit codes. A full-gate failure whose cc alone reaches the
  ceiling says so (`cc 6 or more fails at any coverage`), and a local base behind its upstream warns on
  stderr without failing the gate.

#### Fixes

- Recommend native Claude Code mods through resupply (SQ-3408)
- Quality gates are discovered per project (SQ-3451)
  Sidequest briefings discover the project quality gate instead of imposing a shipped CRAP threshold. Projects without a gate run their pinned verifier and continue. Quartermaster setup and resupply offer the gate as an opt-in proposal, with its command and measurement costs.
- CRAP gate's regex-literal test passes on lizard 1.24.0 and 1.24.1 (SQ-3468)
  The real-lizard test for a function below a regex literal holding `(` assumed every lizard misreads it. CI has no `lizard` on PATH and gets PyPI's latest (1.24.1) through `pipx run`, which reads the function on its real lines, so the test failed there. It now asks the resolved lizard for the row first and expects exit 1 with the row at line 10 when the row is right, or exit 2 naming line 12 as unmeasured when it sits one line high. A new injected-CSV test pins that fail-closed path for any lizard version. Only tests changed.

### sidequest 5.7.1 → 5.8.0

#### Features

- Let a board declare verifyEnvironment and pin a shared verifier into isolated dispatches (SQ-3423)
- Submit and the wave gate admit a deferred verification on a shared verify environment (SQ-3424)
  On a board with `verifyEnvironment: shared`, an isolated dispatch's command verifier runs once, in the shared checkout, when integrate delivers the candidate. Submit no longer needs an executor verify-capture for it and records the verification as `deferred` (visible state, never read as accepted); wave assembly records `gate_deferred` without provisioning a checkout; delivery takes that gate only with an accepted merged-tree verification. The verify-capture wrapper refuses to run an environment-bound verifier (`verification_capture_environment_lane`) and tells the executor to run focused checks, commit, and submit. Any other requirement is refused exactly as before.
- Run verify-capture under a Windows Job Object the owner joins before it spawns (SQ-3456)
  On Windows the pinned verify, test:full and build:check now run inside a kill-on-close Job Object built on first use from scripts/windows-job-owner.cs with the csc.exe that ships with Windows. The owner joins its own job before it creates the command, so the command and every reparented or detached descendant are job members from creation and the owner's death ends them all; there is no instant in which a verify process exists outside the job. A deadline or cancellation asks the owner to exit, it reports the job's own live member list, and the capture names the processes the job ended and any that refused. A capture whose owner left no job account says "survivor state unknown" instead of "none survived".

#### Fixes

- Full-suite capture test no longer fails when the sibling-count variable is inherited (GH-455)
  The verify-capture test that checks scoped commands stay outside the full-suite slot now starts those captures without `SIDEQUEST_FULL_SUITE_SIBLING_CAPTURE_COUNT`. Before, any capture of `npm run test:full` exported the variable to the test process, so the test failed and submit refused the ticket. Only the test changed.
- Negative-control test names ignore RegExp .test() calls with a string literal argument (GH-473)
- Wait for owned leaf exit after caller cancellation (SQ-3396)
- Board MCP calls after /clear or /resume use the session's current id, so executors bind again (GH-467) (SQ-3432)
  The board server kept the session id it was started with, so after `/clear` every MCP `dispatch` recorded the old id, the hooks (which see the new id) could not bind the executor, and every executor write was refused. The server now reads the current id from the record Claude Code rewrites for its own process on every session switch, and falls back to the startup environment when that record is missing. No `/reload-plugins` is needed after `/clear` anymore. The isolation refusal for an unmatched worktree now says the dispatch was likely recorded under an older session id instead of reading like an executor fault.
- Keep slow Git and nested lock waits outside global SQLite writes (SQ-3449)
  Dispatch preparation and claim release now run their Git checks under the ticket file lock only, then write in a short transaction that refuses if the ticket changed meanwhile, so one slow checkout no longer holds every project's board writes. Multi-ticket operations take all their file locks in one order before the single write lock, and a retired checkout is removed only after the new dispatch commits. Those two writes run guarded: starting a child process or waiting on any lock file inside them fails with `WriteLockHeldError` instead of holding the lock, and a release with a session id now drops its session-registry entry after its write commits. A crossed-creation exchange checks both reservations before writing either, a composition adopted while a dispatch waited for its locks refuses that dispatch instead of being consumed without its source locks, and a retired checkout that gained a commit or whose branch moved after the reclaim decision is kept. When the checkout is removed but its branch deletion fails, the warning says the branch was kept.
- Quality gates are discovered per project (SQ-3451)
  Sidequest briefings discover the project quality gate instead of imposing a shipped CRAP threshold. Projects without a gate run their pinned verifier and continue. Quartermaster setup and resupply offer the gate as an opt-in proposal, with its command and measurement costs.
- Keep the live dispatch verification sync under CRAP 6 by splitting it along its steps (SQ-3457)
  Internal: syncLiveDispatchVerification now reads, applies and records through named step functions so the SQ-3423 environment pin lands with every touched body below CRAP 6. No behavior change.
- The worktree-isolation refusal builds its summary per cause, keeping the GH-467 fix under the CRAP gate (SQ-3458)
  No change to what an executor reads. The unknown-dispatch refusal in the worktree-isolation guard now picks its summary sentence (unbound claim, shared checkout, unmatched linked worktree) in one named builder instead of nested ternaries, so the GH-467 wording for a dispatch recorded under an older session id lands with every touched function below CRAP 6.
- A cut-off Windows job account reads as survivor state unknown, and the capture names the broker boundary (SQ-3469)
  The Windows job owner now writes its member account as `members <count> <pid>... end`, and the supervisor accepts only a record whose count matches its ids and that reaches `end`. An owner killed mid-write, or a report read before the owner finished, used to leave a bare `members` line that read as an empty job and a capture claiming "none survived"; any cut-off or malformed account now reports "survivor state unknown". A failed Windows capture's reason, the docs and the owner's comments say the job ends every descendant that inherited it, and that a process created through a broker (a service, COM activation, a daemon such as dockerd) is outside the job and not tracked.
- Hold the checkout's HEAD lock while a retired worktree is reclaimed (SQ-3472)
  Reclaiming a retired checkout now takes that checkout's own `HEAD.lock` before its last HEAD and branch reads and holds it through `git worktree remove`. Every commit in the checkout, on a branch or detached, needs that lock to move HEAD, and so do checkout and switch. A commit that already wrote its index when the reclaim started now fails at its ref update with Git's usual "HEAD.lock: File exists" error, its staged change stays, and the removal refuses the dirty checkout instead of deleting it. When the lock is already held, the reclaim keeps the checkout and its branch and reports `commit_in_progress`. This replaces the earlier `index.lock` guard, which a commit releases before it moves the ref.
- The verifier's process owner loads from the source tree as well as the built one (SQ-3473)
  The verification port found `scripts/owned-process-tree.js` with a fixed `../..` from its own directory, which is right for the built `lib/ports` but points at a missing `src/scripts` when the source runs under tsx. Anything that pulled the store in from source (the worktree sweep, `worktrees sweep --all-projects`) died at load with MODULE_NOT_FOUND. It now walks up to the plugin's `package.json` and loads the script from there, so source, the build and an installed copy all resolve the same file. The installed-copy compatibility test now keeps `scripts/` the way the marketplace install does, so it exercises the owner and the Windows job source it compiles.

## v3.592.0 (2026-10-04)

### Repository

- Avoid unrelated full plugin suites for release metadata (SQ-3315) [`3b35b4f`](https://github.com/Eigenwise/eigenwise-toolshed/commit/3b35b4fc437fcc3646017602f940462b10bf0d64)

## v3.591.0 (2026-10-04)

### sidequest 5.7.0 → 5.7.1

#### Fixes

- Add a first saved-task checkpoint guide (SQ-3347) [`2451aac`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2451aac4d1947eed6d5669022df6d667f459e9fd)
  Explain saving one real task and retrieving its recorded discussion in a new session; link the walkthrough from Sidequest's README. Documentation only, no new runtime or adoption claim.

## v3.590.0 (2026-10-04)

### Repository

- Sync the held-executor guidance regression assertion (SQ-3296)

### model-gateway 0.53.2 → 0.54.0

#### Features

- Configure direct Codex and Grok compaction maxima (SQ-3292)
  Add opt-in positive whole-token compaction maxima for Codex and Grok without the legacy 85000 reserve. Keep caps, provider ceilings, existing defaults, and native Claude window synchronization. Report effective limits, ignored legacy environment values, and the crossing-turn billing caveat. Claude direct maxima remain unsupported until native semantics are proved.

#### Fixes

- Correct legacy Codex billing warning (SQ-3297)
  Warn that crossing turns and compaction requests can exceed the 272k double-billing boundary even with a legacy cap. Preserve compaction thresholds, caps, defaults, and explicit maximum behavior.

### sidequest 5.6.1 → 5.7.0

#### Features

- Fresh exact-composition admission (SQ-3282)
  Add current main-attested adoption of an exact composition while preserving its original base, complete source ranges, fresh native checkout and independent review requirements.
- Keep prefixed full-suite captures inside the shared slot (SQ-3293)
  Serialize npm prefix and workspace full-suite commands, including quality:crap scheduling. Preserve exact capture identity and caller coverage propagation; quality authority and pinned verifiers stay unchanged.

#### Fixes

- Use authentic original-ID fallback for held executors (SQ-3284)
- Remove duplicate verification and command-resource waits (SQ-3291)
- Repair checkpoint-policy assertion and shorten repeated Sidequest guidance (SQ-3305) [`5f72bb9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5f72bb906123ec16ab5947af7e1f9a8f618a59f6)
- Composition roots refuse live-claim recovery (SQ-3317)
  Live-claim recovery (`dispatch` with `claimHolder`) on a claimed exact-composition root now refuses with `admission_consumed` before writing anything. It used to re-mint the dispatch nonce the consumed admission names, which left the root's next claim, capture and submit refused as `stale_generation` with no way to redispatch.
- Add adaptive preflight and bounded live advice (SQ-3321)
  Keep small fixes lightweight, check feasibility before expensive work, and allow authorized readonly advice while preserving terminal immutable review and genuine verification evidence.
- Isolate composition fixtures from provider routing defaults (SQ-3330)
- MCP tools/list budget admits the composition admission schema (SQ-3331)
  The MCP `tools/list` payload cap goes from 25400 to 27075 bytes, which is exactly the 1675 bytes `update.admitComposition` adds. The full callable schema stays served, and the 2500-byte reserve doesn't change. The served payload is 24509 bytes, so the headroom is 2566. The descriptor golden now includes the schema too.

## v3.589.0 (2026-10-03)

### codebase-mapper 2.15.9 → 2.15.10

#### Fixes

- Explain task continuity and optional donations across Toolshed (SQ-3304) [`b702891`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b702891f)
  Make durable Sidequest tickets across context compaction and new sessions explicit in READMEs, guides and listing metadata. Clarify free MIT-licensed code, optional donations and separate provider costs in every plugin README.
- Keep README features and costs scoped to their components (SQ-3311) [`764a7ce`](https://github.com/Eigenwise/eigenwise-toolshed/commit/764a7ce35577910ef4976d08de9756173f0512e5)

### live-rules 2.11.1 → 2.11.2

#### Fixes

- Explain task continuity and optional donations across Toolshed (SQ-3304) [`b702891`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b702891f)
  Make durable Sidequest tickets across context compaction and new sessions explicit in READMEs, guides and listing metadata. Clarify free MIT-licensed code, optional donations and separate provider costs in every plugin README.
- Keep README features and costs scoped to their components (SQ-3311) [`764a7ce`](https://github.com/Eigenwise/eigenwise-toolshed/commit/764a7ce35577910ef4976d08de9756173f0512e5)

### model-gateway 0.53.1 → 0.53.2

#### Fixes

- Explain task continuity and optional donations across Toolshed (SQ-3304) [`b702891`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b702891f)
  Make durable Sidequest tickets across context compaction and new sessions explicit in READMEs, guides and listing metadata. Clarify free MIT-licensed code, optional donations and separate provider costs in every plugin README.
- Keep README features and costs scoped to their components (SQ-3311) [`764a7ce`](https://github.com/Eigenwise/eigenwise-toolshed/commit/764a7ce35577910ef4976d08de9756173f0512e5)

### observability 0.8.1 → 0.8.2

#### Fixes

- Explain task continuity and optional donations across Toolshed (SQ-3304) [`b702891`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b702891f)
  Make durable Sidequest tickets across context compaction and new sessions explicit in READMEs, guides and listing metadata. Clarify free MIT-licensed code, optional donations and separate provider costs in every plugin README.
- Keep README features and costs scoped to their components (SQ-3311) [`764a7ce`](https://github.com/Eigenwise/eigenwise-toolshed/commit/764a7ce35577910ef4976d08de9756173f0512e5)

### quartermaster 0.11.9 → 0.11.10

#### Fixes

- Explain task continuity and optional donations across Toolshed (SQ-3304) [`b702891`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b702891f)
  Make durable Sidequest tickets across context compaction and new sessions explicit in READMEs, guides and listing metadata. Clarify free MIT-licensed code, optional donations and separate provider costs in every plugin README.
- Make directory-alias verification portable on Windows (SQ-3306) [`736c299`](https://github.com/Eigenwise/eigenwise-toolshed/commit/736c299c)
  Use a directory junction for the Windows realpath fixture while preserving its alias-resolution assertions. The full Quartermaster suite can run without directory-symlink privilege.
- Keep README features and costs scoped to their components (SQ-3311) [`764a7ce`](https://github.com/Eigenwise/eigenwise-toolshed/commit/764a7ce35577910ef4976d08de9756173f0512e5)

### sidequest 5.6.0 → 5.6.1

#### Fixes

- Explain task continuity and optional donations across Toolshed (SQ-3304) [`b702891`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b702891f)
  Make durable Sidequest tickets across context compaction and new sessions explicit in READMEs, guides and listing metadata. Clarify free MIT-licensed code, optional donations and separate provider costs in every plugin README.
- Keep README features and costs scoped to their components (SQ-3311) [`764a7ce`](https://github.com/Eigenwise/eigenwise-toolshed/commit/764a7ce35577910ef4976d08de9756173f0512e5)

## v3.588.0 (2026-10-03)

### codebase-mapper 2.15.8 → 2.15.9

#### Fixes

- Add Codebase Mapper directory icon and data-handling disclosure (SQ-3300) [`d7b1a78`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d7b1a785baa6fa7034dd30c62fdbe9f5d68609f8)

## v3.587.0 (2026-10-02)

### Repository

- crap.mjs captures coverage from every plugin suite the diff touches (SQ-3201)
  Gateway, observability and quartermaster functions were scored 0% because only the sidequest and quartermaster suites ran. The summary line now names the suites it ran.

### model-gateway 0.53.0 → 0.53.1

#### Fixes

- A Claude CLI alias that lags the shipped pin no longer pulls wired projects back to the older model (SQ-3205)
  After 0.53.0 the first pin refresh rewrote every registered project from `claude-sonnet-5-5[1m]` back to `claude-sonnet-5[1m]`, because the CLI's detected sonnet alias always beat the shipped default. A detected pin now only wins when it's at least as new as the shipped default and isn't a retired shipped value. Otherwise the shipped default is the effective pin, and a project still on the older value gets rewritten forward. A saved `pin --<alias>` override still wins over both. `pin` and `doctor` print the lagging detection next to the shipped pin, and the old "alias lags, run pin --..." notice is gone since there's nothing to run anymore.
- Prepare native budget compatibility checks (SQ-3248)
  Add an isolated, parent-run native budget compatibility probe with bounded numeric observations and per-case results. Synthetic tests cover fixture traffic, refusal handling and cleanup. Missing native evidence stays unverified; no production budgeting or model settings change.
- Complete native fixture usage and Agent alias observations (SQ-3253)
  Correct synthetic Messages usage and cumulative streaming totals. Observe the legacy Task init alias, choose Agent or Task only from the incoming advertised schema, and retain allowlisted tool-error counters. Missing native Agent and compaction evidence stays unverified; production budgets and native guards are unchanged.
- Observe native task launch and resumed context safely (SQ-3256)
  Native budget verification now records structural task and permission signals, counts fixture requests before parsing, and resumes its own synthetic session for context diagnostics. Exact compaction thresholds and pricing guarantees remain unverified. Production budgeting is unchanged.

### sidequest 5.5.0 → 5.6.0

#### Features

- Correct erroneous finalized review approvals (SQ-3252)
  Add trusted main-thread MCP `verdict.correct` for an evidenced accepted-to-rejected correction of a finalized readonly bound review. Preserve the original verdict and completion, append correction history atomically, and reject both exact binding halves. Permit write-free exact retries and retained repair submission while keeping independent repair review and delivery gates.

#### Fixes

- Read-only PowerShell content writes resolve only their path (SQ-3202)
  The read-only shell guard now takes the write target of Set-Content, Add-Content, Out-File and New-Item from -Path, -LiteralPath or -FilePath (else the first operand), so -Value text, -ItemType and -Encoding values no longer count as checkout writes. Fixture text naming git can be written to the ticket's verification directory again; writes inside the checkout stay refused, and the refusal and read-only agent definitions now name the verification directory carve-out.
- Clarify candidate-addressed oracle outcomes (SQ-3254)
  Clarify that `outcome=rejected` rejects a bound candidate that must not ship, while `accepted` approves it and verdict text cannot override the enum. Keep the fresh reviewed and integrated repair flow unchanged.
- Repair correction descriptor and matcher regressions (SQ-3263)
  Omit empty optional MCP descriptor descriptions to restore the existing payload reserve while keeping schemas and caller guidance unchanged. Refresh the served descriptor golden and check update, remove and verdict correction hook routing across combined matchers.

## v3.586.0 (2026-10-01)

### model-gateway 0.52.2 → 0.53.0

#### Features

- Ship Sonnet 5.5 as the gateway's Sonnet pin and rewrite every registered project at SessionStart (SQ-3182)
  Model Gateway's shipped Sonnet fallback is now `claude-sonnet-5-5[1m]`, and `claude-sonnet-5[1m]` counts as a value it wrote, so it gets replaced. Every pin refresh (SessionStart, `setup`, `env --write-project`) now checks all registered wired projects and rewrites gateway-owned pins that disagree with the effective pin. Before this it only did that when the refresh itself moved a pin, so a new shipped default never left the project you opened. Observability prices `claude-sonnet-5-5` at the Sonnet 5 rate.
- Per-backend context window setting, with Codex capped at 272k because OpenAI bills input above it at 2x (SQ-3183)
  Model Gateway has a new `context-window` command that saves one window per backend in `~/.claude/model-gateway/context-window.json`. Defaults: Claude `full` (1M through the `[1m]` alias pins), Codex `272000`, Grok `full`. OpenAI bills input above 272k tokens at 2x, so the Codex cap is enforced by the gateway's sentry: it forces compaction past cap minus 85000 (187000 for the default), which keeps every request, compaction included, at or under the cap. `/v1/models` advertises `min(backend window, cap)` and keeps the `[1m]` ids. A Claude cap is written as `autoCompactWindow` into each project wired at project scope and is refused when no project is wired that way. `CODEX_GATEWAY_CONTEXT_WINDOW` still works as the lowest-precedence Codex fallback. `status` and `doctor` print the effective window per backend with the 2x note, and the catalog rows carry `contextWindow` and `contextWindowNote`.

  Sidequest passes each discovered model's `contextWindow` and `contextWindowNote` through to the `models` tool output, and the dashboard's model pickers label discovered models with their window and show the billing note under the availability fallback.

#### Fixes

- GPT-6.1 Sol replaces GPT-5.6 Sol and GPT-6 Sol in routing, and gets a measured gateway window row (SQ-3184)
  Sidequest's shipped Codex fallbacks for `experiment`, `coding.hard` and `spike-investigation` now name `codex-gpt-6-1-sol` (seed revision 9). On the next store load, every stored routing profile row and board category still on `codex-gpt-5-6-sol` or `codex-gpt-6-sol` (and their `-fast` forms) moves to GPT-6.1 Sol, and so does `codex-gpt-6-astra` outside a category whose id contains `frontier`. Rows pointing at anything else are left as the user set them. GPT-6.1 Sol is the default Codex model; GPT-6 Astra is reserved for frontier or high-stakes tickets.

  Model Gateway has a `gpt-6.1-sol` window policy row, measured on 2026-09-30 at 920,012 input tokens accepted and 935,012 refused, and lists it in the fallback Codex catalog used when the proxy has no `/v1/models`.

### observability 0.8.0 → 0.8.1

#### Fixes

- Ship Sonnet 5.5 as the gateway's Sonnet pin and rewrite every registered project at SessionStart (SQ-3182)
  Model Gateway's shipped Sonnet fallback is now `claude-sonnet-5-5[1m]`, and `claude-sonnet-5[1m]` counts as a value it wrote, so it gets replaced. Every pin refresh (SessionStart, `setup`, `env --write-project`) now checks all registered wired projects and rewrites gateway-owned pins that disagree with the effective pin. Before this it only did that when the refresh itself moved a pin, so a new shipped default never left the project you opened. Observability prices `claude-sonnet-5-5` at the Sonnet 5 rate.

### sidequest 5.4.3 → 5.5.0

#### Features

- GPT-6.1 Sol replaces GPT-5.6 Sol and GPT-6 Sol in routing, and gets a measured gateway window row (SQ-3184)
  Sidequest's shipped Codex fallbacks for `experiment`, `coding.hard` and `spike-investigation` now name `codex-gpt-6-1-sol` (seed revision 9). On the next store load, every stored routing profile row and board category still on `codex-gpt-5-6-sol` or `codex-gpt-6-sol` (and their `-fast` forms) moves to GPT-6.1 Sol, and so does `codex-gpt-6-astra` outside a category whose id contains `frontier`. Rows pointing at anything else are left as the user set them. GPT-6.1 Sol is the default Codex model; GPT-6 Astra is reserved for frontier or high-stakes tickets.

  Model Gateway has a `gpt-6.1-sol` window policy row, measured on 2026-09-30 at 920,012 input tokens accepted and 935,012 refused, and lists it in the fallback Codex catalog used when the proxy has no `/v1/models`.

#### Fixes

- Sweep-report tests recalibrate their wait bound at each wait, not once at collection (SQ-3175)
  The hooks test suite's shared `waitForPath` helper scaled its default bound against a `node -e ''` baseline measured once when the test file loaded. A Windows CI runner that got busy later, after collection, could outrun that stale baseline and hit the 5000ms floor even though a single hook run legitimately cost longer under load, failing the sweep-report wait with no code change involved. The baseline is now re-measured fresh at each call to `waitForPath` that doesn't pass an explicit budget, so the bound tracks load at the moment of the wait instead of at file load. The 5000ms floor and the explicit-budget timeout control are unchanged.
- rework's help, refusal guidance, and not_owner refusal now say --by <submitter id> (SQ-3176)
  `rework` only ever accepted the submitter's own `by` identity, but the CLI help, the parked-submission refusal guidance, and the release-path pending_submission message all told you to pass `--by <reviewer>`, so following the documented form always failed. They now say `--by <submitter id>` and point at `sidequest pulse`'s `submittedBy` field. The `rework` not_owner refusal also said "<ref> has no claim to release", copied from the unrelated release path even though nothing was being released; it now says `rework requires by = the submitter "<id>" (pulse -> submittedBy); got "<by>".` The generic release wording is unchanged for actual release refusals.
- GH-377: a direct claim can submit with a capture of the ticket's current verify (SQ-3177)
  A ticket taken with `claim --direct` after an earlier dispatch had no submit path. The verify-capture wrapper, capture recording, and submit all read the terminal dispatch's pinned verify, so after `update {verify}` the wrapper refused the new command and submit compared against the old one. A direct claim now uses the ticket's current verify everywhere. When no matching capture exists, the `verification_capture_required` refusal names the direct claim instead of `dispatch attempt <none>` and prints the exact `verify-capture.js --project ... --ticket ...` line to run. A capture recorded by the earlier dispatch attempt still doesn't admit the direct claim.
- Archiving a board moves its refs/sidequest/SQ-n candidates aside, and the board no longer repoints a candidate ref another board owns (GH-378) (SQ-3178)
  A new board for the same repository, for example after the repository moved, numbers its tickets from SQ-1 again, so its candidates overwrote the archived board's `refs/sidequest/SQ-n` or could build on a stale one. `archive-board` / `archive_board` now moves every candidate ref whose commit the board's tickets recorded (submission, checkpoint, board commits, rejected submissions) to `refs/sidequest-archived/<board>/`, in one atomic `update-ref` transaction, and reports the moves as `candidateRefs`. Archiving an already archived board runs the move again, so a board archived before this fix can be cleaned up the same way. `unarchive-board` moves them back unless another board now holds the live name, and lists those as `keptArchived`. Every board write to `refs/sidequest/*` is compare-and-set against a tip the ticket recorded: a foreign tip is refused with the commit named and the command to move it aside, and submit's `tip_mismatch` remedy no longer tells an executor to repoint a ref another board owns. A same-ticket re-pin over its own earlier candidate still works.
- Boards are only created for real project folders (SQ-3179)
  Any hook or tool call used to mint a board for whatever folder it ran in, so Codex scratch dirs, temp run dirs, the local CRAP gate dir and even Sidequest's own storage folder showed up as boards. A call that names no project now creates a board only for a git repository root (or reuses a board that's already registered). Naming an absolute path still registers a plain non-git folder like a notes vault. Neither path creates a board for a missing folder, anything in the system temp dir, or anything under `~/.claude` including the Sidequest home. The refusal starts `not a project root:`, names the path and the rule, and on MCP lists the registered boards to pass as `project` instead. The dashboard API returns that refusal as a 400. A throwaway `SIDEQUEST_HOME` that itself lives in the temp dir (tests, isolated verification) still accepts temp fixture folders. The `projects` listing (MCP, CLI `projects --json`, dashboard API) now marks a board whose folder is gone with `missingPath: true`. Nothing gets archived or deleted automatically.
- Per-backend context window setting, with Codex capped at 272k because OpenAI bills input above it at 2x (SQ-3183)
  Model Gateway has a new `context-window` command that saves one window per backend in `~/.claude/model-gateway/context-window.json`. Defaults: Claude `full` (1M through the `[1m]` alias pins), Codex `272000`, Grok `full`. OpenAI bills input above 272k tokens at 2x, so the Codex cap is enforced by the gateway's sentry: it forces compaction past cap minus 85000 (187000 for the default), which keeps every request, compaction included, at or under the cap. `/v1/models` advertises `min(backend window, cap)` and keeps the `[1m]` ids. A Claude cap is written as `autoCompactWindow` into each project wired at project scope and is refused when no project is wired that way. `CODEX_GATEWAY_CONTEXT_WINDOW` still works as the lowest-precedence Codex fallback. `status` and `doctor` print the effective window per backend with the 2x note, and the catalog rows carry `contextWindow` and `contextWindowNote`.

  Sidequest passes each discovered model's `contextWindow` and `contextWindowNote` through to the `models` tool output, and the dashboard's model pickers label discovered models with their window and show the billing note under the availability fallback.
- Sidequest reaches for the board without being asked (SQ-3185)
  The three nudges now tell Claude to act instead of offering. The inline-work nudge says to file the ticket with `add` and dispatch now, and only a one- or two-file edit at a known location stays inline; it used to say "offer dispatch", which contradicted SessionStart. It counts PowerShell like Bash, no longer counts test and build runs (`npm test`, `node --test`, `node -e`, `npm run build`, `tsc`) as edits, and a board call quiets it only until the next user prompt instead of for the whole session. The Explore fan-out cap still stays lifted for the session after one board call. The prompt reminder dropped its "use informed inline judgment" ending and now fires on the first prompt that looks like a work request rather than on prompt one, so a greeting no longer uses it up. In a git repository root with no board, that prompt gets one line saying the first `add` creates the board and dispatch works through the default profile; temp folders, the Sidequest home, `~/.claude` and non-git folders stay silent, using the same rule board creation uses. SessionStart puts the standing-authorization sentence first in the orchestrator block. The `sidequest` skill description now leads with "default for multi-file or multi-step work, even where there is no board yet", and the inline carve-out moved to the skill body.
- integrate merges around dirty files the delivery never touches (GH-340) (SQ-3186)
  A registered checkout with a service rewriting JSON or log files in the tree was never clean, so every `integrate` refused `integration_target_dirty` over files the delivery didn't change, and the work had to land by hand. Integrate now works out every path the delivery writes (the candidate's range against the target with rename detection off, so a rename's source counts too) before the dirty check. Unstaged edits and untracked files outside that set no longer block: the merge goes ahead and the delivery record lists them in `ignoredDirtyPaths`. A dirty path the delivery writes, and any staged or unmerged state, still refuses, and the refusal now names only those paths and says how many others were ignorable. Single-ticket and wave delivery share the one check. A rollback after a conflict or a failed post-merge gate keeps the ignored edits: the post-merge rollback uses `git reset --merge` instead of `--hard` whenever it has edits to keep.
- An unscoped write dispatch gets the whole tree instead of silently getting docs/ (GH-341) (SQ-3187)
  A write ticket with no declared files, dispatched with `allowUnscoped: true`, used to bind only the board's `alwaysInScope` paths. On a repo with a `docs/` folder that meant the executor could commit `docs/` and nothing else, its scope requests refused, and the finished work had no clean way to close. `allowUnscoped` now gives the executor the whole tree as its write scope, with `alwaysInScope` paths riding beside it. The MCP and CLI dispatch results carry `writeScope` and the executor briefing's declared-files line says the same thing, for example `write scope: unscoped (whole tree), always-in-scope: docs/`. A scope request inside that dispatch reads as covered. A whole-tree commit in the shared checkout would take every dirty path in it, so an unscoped dispatch that would run there now refuses at dispatch and says to declare the paths. The landed-without-submission guidance now covers a handback the orchestrator cherry-picked: close it with `groomClose --deliveryCommit <the cherry-pick> --deliveryMethod manual`.
- Executor closeout guidance never names its own launch, and a reduced Agent-schema dispatch carries no launch name to a TaskStop instruction (GH-339) (SQ-3188)
  The executor persona's terminal-closeout guidance already scoped `TaskStop` to tasks the executor itself spawned, but left that implicit. It now says so explicitly: `TaskStop` never targets the executor's own launch, whether or not the host reports a name for it, and retiring a finished executor's own launch stays the orchestrator's job. A regression test locks in that a reduced Agent-schema dispatch's briefing (and a normal dispatch's briefing) never mentions `TaskStop` alongside a launch name.
- A snapshot board moves to git once the repo exists, and the snapshot walk skips .git and build output (SQ-3189)
  GH-334. A board first registered before `git init` (or before a parent folder became a repo) kept the filesystem-snapshot adapter forever, so dispatch in a clean 19-file repo refused with "path cap reached 501 paths" and told you to initialize the git repo you already had. `ensureProject` and every dispatch now re-derive the adapter: when the board is on filesystem-snapshot and a `.git` exists at or above its path, it switches to git (never the other way). The dispatch that makes or first sees the switch adds a `Dispatch information: this board switched its source revision adapter from filesystem-snapshot to git ...` warning and records `sourceRevisionAdapterSwitch` on the ticket's dispatch.

  The snapshot walk itself no longer counts or hashes `.git`, `node_modules`, `.next`, `dist`, `build`, `target`, `.venv`, `vendor`, or whatever the root `.gitignore` excludes (nested `.gitignore` files and `!` re-includes aren't read). A tree without any of those keeps its existing digest. Path and byte cap refusals now say what the walk skipped and which top-level folders held the paths it counted, e.g. `This walk skipped .git, node_modules; the most paths it counted were under src (6), docs (3), . (1).`
- Regression tests pin GH-156, integrate on matching baselines and fragment-only candidates (SQ-3190)
  GH-156's `wave_invalidated` refusal with identical baselines no longer reproduces. The fix shipped in sidequest 5.3.4 (SQ-16, PR #185). The real refusal was `surface_overlap` on the ticket's own release fragment, and the old message hid that behind the matching baselines. New tests now cover both reported shapes through `integrate`: a candidate whose parent is the checked-out target head on a per-ticket integration branch, and a candidate that changes only its own release fragment.
- A read-only ticket can close with done over the artifact its category's artifactRoots authorize (GH-332) (SQ-3191)
  A read-only `codebase-exploration` ticket dispatched into its own worktree couldn't close after writing the one file its category allows under `.claude/.codebase-info`. `done` refused with `done_scope_violation` because the closeout check never read the category's `artifactRoots`, so every declared-scope change counted against it. Now `done` skips paths under those roots for a read-only dispatch. Any other declared-scope change still refuses with the same reason, and the message and the new `artifactRoots` field name the roots that were allowed. The shared-tree artifact handoff that update-codebase-map uses already closed cleanly and is now pinned by a test.
- hooks.json never routed force-exec-bypass for board remove, so an executor's forced remove wasn't denied at the hook boundary (SQ-3203)
  `LIVE_CLAIM_MUTATION_RULES` (in `force-exec-bypass.ts`) has always denied a subagent's `mcp__plugin_sidequest_board__remove {force: true}` on its own live claim, but `hooks.json`'s PreToolUse matchers only ran that hook for `board__update`, `board__dispatch`, `Agent`, `SendMessage`, `Bash|PowerShell`, and `Edit|Write|MultiEdit|NotebookEdit` — never for `board__remove`. Claude Code ran only `inline-work-nudge`, `guard-denied-tools`, and `bind-runtime-identity` for `remove`, so the rule was dead code at the hook boundary and an executor could force-remove its own ticket unblocked. The matcher now covers `mcp__plugin_sidequest_board__(update|remove)`. A new hooks.test.ts regression reads the live-claim mutation rule tool names straight out of the source and asserts each one has a PreToolUse matcher that runs `force-exec-bypass.js`, so a future rule can't be added without its route again.
- test:files now typechecks before running, so a tsc error in a named test file fails the pinned verify instead of only test:full and the release cut (SQ-3204)
  `npm run test:files` ran the TS loader (`tsx`) over the named test files without ever invoking `tsc`, so a type error in a test file a ticket's pinned verify named still passed. Only `npm run test:full` (and the release cut, which runs it) caught the error, costing a full cut re-run. `test:files` now runs `npm run typecheck` first (a whole-plugin `tsc -p tsconfig.json --noEmit`, under a second with the installed TypeScript 7 native compiler), so a delivered candidate can no longer carry a tsc error in a file its verify named.

## v3.585.0 (2026-09-30)

### model-gateway 0.52.1 → 0.52.2

#### Fixes

- /healthz answers at once instead of waiting on codex auth status, and a stale gateway.sock is reclaimed (#367) (SQ-3166)
  On macOS `codex auth status` can take several seconds when it reads the Keychain, and `/healthz` waited for it before answering. Every probe of `/healthz` gives up sooner (1 s for the supervisor, 2 to 3 s for status and `catalog --refresh`), so a running shim read as down: `start` reported "not healthy after 42s", `catalog --refresh` refused to write, and Sidequest lost the Codex models once its catalog expired. Each timed-out probe also started its own auth check, so several ran at once.

  `/healthz` now answers right away with the last known Codex readiness. The proxy and auth checks run in the background, one at a time, and a result is reused for 15 seconds. The readiness block says how old it is: `checkedAt`, `ageMs`, and `stale` (true once it's past 15 seconds, while the next check runs). Before the first check finishes the state is `checking`. `upstreamBlocked` and `upstreamUnavailable` are still read fresh on every call. `doctor`, `ensure`, and `catalog --refresh` keep running their own full check.

  A `gateway.sock` left behind by a shim that died without closing made the next bind fail with `EADDRINUSE`. The shim now connects to it first. If nothing answers and the path is a socket, it removes the file, logs that, and binds. A live listener or a file that isn't a socket is left alone.
- Windows setup judges the supervisor stop by whether the PID is gone, so a non-zero taskkill no longer leaves the gateway down (SQ-3170)
  `taskkill /T /F` exits non-zero when any process in the tree slips away mid-kill, even after the
  target died. `setup`, `stop` and the shim drain used to read that as a failed stop, so `setup` quit
  with "the stop request failed" and never started the new shim. Every stop now counts as done once the
  target PID is gone, and the failure reason says the PID is still running instead of guessing at
  elevation.
- The gateway launcher, doctor's install scope and Quartermaster's gateway check find a model-gateway installed from any marketplace (#380) (SQ-3174)
  Three readers of `installed_plugins.json` only looked at `model-gateway@eigenwise-toolshed`, so a model-gateway installed from a fork's marketplace was invisible to them. The stable launcher at `~/.claude/model-gateway/model-gateway.js` exited with "no installed Model Gateway CLI was found", `doctor` couldn't report the install scope, and Quartermaster's SessionStart check skipped the gateway health check entirely.

  All three now read every `model-gateway@<marketplace>` entry. The launcher still runs the newest version (then the most recently updated), and Quartermaster checks the newest install when there is more than one.

### observability 0.7.35 → 0.8.0

#### Features

- Project telemetry works again on Claude Code 2.1.282+: an opt-in --user-export step turns export on in user settings, and the audit and SessionStart report the real state (GH-372) (SQ-3171)
  Claude Code 2.1.282 stopped reading the export-enabling telemetry variables from project and local settings, so the per-directory wiring exported nothing while `--audit` said `wired`. `OTEL_RESOURCE_ATTRIBUTES` is still read there, so `project.id` attribution is unchanged. `project-telemetry.js --user-export` adds the missing export variables to user settings without replacing existing keys, and the skill asks before running it. `--audit` now reports `wired`, `NO-EXPORT` or `UNWIRED` per directory from the installed version, the effective export variables and recent `claude_code` rows, and SessionStart warns when export is off.

#### Fixes

- A consent-denied hook spool row no longer stops the spool from draining (GH-368) (SQ-3167)
  One consent-denied row used to pin `hook-spool.jsonl.draining` for good: the drain wrote the row back
  into `.draining`, and a new drain only rotates the main spool when `.draining` is gone, so every later
  drain re-read that one row while the main spool grew without bound and `/health` still reported
  success. A denied row now goes back into the main spool behind new content and `.draining` is always
  removed, so the next drain rotates and processes everything that arrived since. Denied rows are still
  kept for a later opt-in (SQ-2753), but only for an hour after they were observed. A row from a session
  with no project mapping can never be accepted, and without a bound it would be retried forever. An
  install already stuck in this state clears itself on the first drain after the update.

### quartermaster 0.11.8 → 0.11.9

#### Fixes

- The gateway launcher, doctor's install scope and Quartermaster's gateway check find a model-gateway installed from any marketplace (#380) (SQ-3174)
  Three readers of `installed_plugins.json` only looked at `model-gateway@eigenwise-toolshed`, so a model-gateway installed from a fork's marketplace was invisible to them. The stable launcher at `~/.claude/model-gateway/model-gateway.js` exited with "no installed Model Gateway CLI was found", `doctor` couldn't report the install scope, and Quartermaster's SessionStart check skipped the gateway health check entirely.

  All three now read every `model-gateway@<marketplace>` entry. The launcher still runs the newest version (then the most recently updated), and Quartermaster checks the newest install when there is more than one.

### sidequest 5.4.2 → 5.4.3

#### Fixes

- worktrees sweep reclaims a finished worktree whose only symlinks resolve inside it, and names what it refused (GH-221)
  The dependency-link scan now judges a symlink no dispatch record names by where it resolves: one whose target stays inside the worktree is removed with the tree, so the node_modules/.bin entries an executor's install wrote no longer keep every finished worktree on disk. A link that escapes the tree and an unreadable entry still refuse, and the refusal now names the offending path and why after the reason code.

  The sweep's at-risk classifier now judges an ignored file under node_modules by where its path components resolve: a symlink segment whose target stays inside the worktree is a plain component, so the node_modules/.bin links an executor's install wrote no longer make a finished worktree read as dirty and park it as untracked_quarantined for the 14-day retention instead of reclaiming it as ticket_done. A link under node_modules that escapes the tree, a dangling or unreadable entry, a directory entry reached directly rather than through a link, and a nested repository still count as data and still travel into quarantine.
- The sweep's delete-time re-read trusts an absolute in-tree link that still names the path the tree was renamed from (GH-352)
  An executing sweep renames a finished worktree into quarantine and reads it again before deleting it. An unrecorded absolute in-tree link under `node_modules/.bin` (an absolute directory or file symlink; a Windows junction dangles after the rename and git lists nothing through it) still names the path the tree was renamed from, so the re-read counted it as escaping the tree and parked every such tree as `late_content_quarantined` instead of deleting it. The re-read now takes the vacated source path the same way the link-release check already does, so a link that resolves there is read at the same place in the moved tree. A link that resolves anywhere else still parks the tree.

  The release also no longer unlinks a recorded dependency path by name alone. A recorded path that is no longer a link is content no read judged, so the tree is parked with `dependency_link_changed` and that content is left in place.
- Generated model executors only exist for model and effort pairs a route actually uses (#369) (SQ-3168)
  The fix for #361 wrote ten user-scope agent files for every discovered model whose provider Model Gateway doesn't serve: all five efforts plus a readonly twin, whether or not anything routed there. They show up in the Agent list of every Claude Code session on the machine, so a 14-model catalog meant 140 definitions where maybe 10 could ever run.

  Session start now writes a `sidequest-exec-model-<slug>-<effort>` file only for a pair some category route, category fallback, or the global fallback uses, across the routing profiles and board-local rows of every board on the machine. The `-readonly-model-` twin is only written for readonly categories. Everything else Sidequest generated is removed, so changing a route swaps the files at the next session start. A dispatch still writes the one file it spawns right before the spawn, which covers ticket route and readonly overrides and route changes made mid-session. It no longer prunes, because a parallel dispatch's file may still be waiting for its Agent call.
- verify-capture loads the pinned command from the ticket, so executors no longer retype a base64 blob (#373) (SQ-3172)
  The executor briefing printed the pinned verifier as `verify-capture.js --base64 <blob> --project ... --ticket ...`, and the executor model had to retype that blob into its shell call. One wrong character decoded to a different command, which then failed or got refused at submit with `verification_capture_command_mismatch`, even though the executor ran what it was told.

  With `--project` and `--ticket`, the wrapper now loads the pinned verify command from the ticket, the same pin submit compares against, and the briefing line carries only `--project`, `--ticket` and `--worktree`. `--base64` still works: alone it runs as before, and beside `--project/--ticket` a blob that matches the pin changes nothing while one that differs runs nothing and prints the pinned and passed commands side by side. A ticket with no pinned command, an unknown ticket, and an unregistered project are refused by name before anything runs. The recorded capture still comes from the command that actually ran, so a capture of an old command that finishes after the ticket's verify was amended is still refused.
- A copied node_modules builds under Turbopack and is deleted with its worktree (GH-370) (SQ-3173)
  Next.js 16 builds with Turbopack, which refuses a worktree's linked `node_modules` because the link
  points out of the project root. `worktreeDependencyPaths` already offered `{ "path": "node_modules",
  "mode": "copy" }`, but that copy rewrote every relative link inside it into an absolute path back into
  your checkout, so the build hit the same refusal one level down. A copy now keeps those links relative,
  and on macOS it's an APFS clone (`cp -c`), falling back to a plain copy where cloning isn't available.

  The copy is now recorded with its mode beside the dependency links, and the worktree sweep counts a
  recorded node_modules copy, links inside it included, as install content: it's deleted with the
  worktree instead of parking the tree in quarantine. A recorded copy that was replaced by a link is
  still quarantined.

## v3.584.0 (2026-09-30)

### quartermaster 0.11.7 → 0.11.8

#### Fixes

- CRAP gate measures a function lizard cuts off at its parameter list over its real body and complexity (GH-315)
  The CRAP gate no longer exits 2 "coverage unverified" for a function whose parameter list holds
  parentheses of its own, such as a React component with a function-typed prop
  (`onSelect: (card: Card) => void`) or a function with a default arrow parameter. lizard's JavaScript,
  TypeScript and TSX readers end such a function inside its own signature, where coverage has no line
  data, and leave every branch in its body out of its complexity. The gate now reads the source, measures
  coverage over the function's real body, and scores the larger of lizard's complexity and the body's own
  branch count, so an uncovered branchy function fails instead of passing at complexity 1. An edit to
  that body counts as a change against the base revision. When the gate cannot find where the body ends,
  the function is still reported as unverified.

### sidequest 5.4.1 → 5.4.2

#### Fixes

- A reworked ticket's dispatch briefing states the pending rework (GH-349)
  After `rework` and a fresh `dispatch`, the replacement executor's briefing listed the rejected candidate only under "Rejected submission history", framed as past history. An executor that then read an earlier "candidate accepted" comment on the thread took the relaunch for a duplicate and released it as a contradiction or oracle question, so each rework cost a wasted dispatch. Orchestrators worked around it by restating the rework as a plain comment before dispatching.

  The briefing now opens that section with "## Pending rework" whenever the newest rejection is an unsuperseded rework and no new candidate is pending. It names the rejected candidate and its quarantine ref, the rework reason, and the review, and it tells the executor that this rejection overrides any earlier acceptance on the thread, so it should do the repair and submit a fresh candidate. The section sits above the comment thread. Once a later submit supersedes the rejection, the section is gone and only the history remains.

## v3.583.0 (2026-09-29)

### model-gateway 0.52.0 → 0.52.1

#### Fixes

- model-gateway tests: sibling-retire test waits for the older supervisor's process exit instead of asserting it instantly, so windows-latest stops flaking on exit lag (SQ-3151)
  Test-only change, nothing shipped to users behaves differently.

  `gateway-process-isolation.test.js`'s "sibling ensure retires dead records without deleting replacement worker and proxy records" test asserted the older sibling supervisor's process was already gone the instant `ensure` exited, with no wait. On a slow Windows runner the older supervisor's own exit can lag `ensure`'s exit, so the assertion flaked (observed on PR #348, run 36586141780). The test now waits up to 5s (the file's existing `waitForProcessesToExit` helper) for the older shim to actually exit before checking, keeping the same assertion and message. No product timeouts changed.
- model-gateway setup warns instead of failing when a restarted supervisor is still starting after the wait (SQ-3160)
  On a heavily loaded machine, `setup` (and so the `update-toolshed` gateway step) could print `could not restart shim supervisor: not healthy after 42s` and fail, while the supervisor it had just launched kept running and was serving the new version a minute later (GH-360). A timeout with no shim failure file and the supervisor process still alive is now "still starting": setup prints `warning: shim supervisor still starting after 42s; supervisor pid N is running; check ... status in a minute.`, skips the steps that need a healthy shim, and exits 0, so the updater no longer counts it as a failure. The lifecycle log records `setup-recovery-finished` with `outcome: starting` and the supervisor pid. A supervisor that died during the wait, or a shim that wrote a failure reason, still fails setup as before.

### sidequest 5.4.0 → 5.4.1

#### Fixes

- Wave assembly accepts participants whose non-executable verifiers only agree on kind (SQ-3143)
  A wave whose participants all pin the same non-executable verifier kind (document, link, manual, attestation, review) now assembles even when each ticket's verify text differs. Three disjoint notes that each pin their own document check used to refuse `wave_verifier_mismatch` and had to be integrated one at a time; the wave gate never runs those kinds, and each participant's check already passed at submission. A mix of executable and non-executable kinds, or executable kinds with different commands, still refuses. The refusal now names each participant's kind and says that non-executable kinds only need to agree on kind.
- integrate delivers onto a branch fast-forwarded past the one recorded at dispatch (SQ-3144)
  Dispatch freezes the integration branch it saw. Fast-forward main to develop and stay on main, and `integrate` refused every ticket with `branch_not_checked_out` until you checked develop out again. Now the recorded branch is still the default, but when the checked-out branch is that branch or descends from it, delivery goes onto the checked-out branch. You can also pass `integrationBranch` (CLI `--integration-branch`) to deliver onto the checked-out branch on purpose. The integration record's `targetBranch` is the branch that actually got the delivery, and the integration closure validates against it. Any other checkout still refuses, and the refusal names both branches and the `integrationBranch` way out. In remote mode a followed branch with no `origin/<branch>` is treated as local.
- The board commit tool commits a staged git mv rename or git rm under a glob scope (SQ-3153)
  With a glob in the ticket's files (say `plugins/x/*.js`), `git mv` or `git rm` inside it made the board's `commit` fail with `fatal: pathspec '<old path>' did not match any files` (GH-350). The glob expanded to every path `git status` listed, the old side of the rename included, and that went straight into `git add --all`. Exact paths already skipped anything that is neither on disk nor in the index; glob matches now go through the same filter, so the already-staged deletion is left alone and `git commit --only` still records it. A declared path that never existed still refuses with `no_existing_scope`.
- Unread notifications are bounded and written after the ticket change commits (SQ-3154)
  Closes GitHub #351. The notification inbox is one store row, and only read entries were ever pruned, so a large board grew it to 9.46 MB with 6,062 unread entries. Every ticket event parsed and rewrote that row inside the ticket's write transaction, which held the SQLite write lock for 320-470 ms and made concurrent writers fail with "database stayed locked".

  Unread notifications are now bounded on every write: entries older than `SIDEQUEST_NOTIFICATIONS_MAX_AGE_DAYS` (default 30) are dropped and only the newest `SIDEQUEST_NOTIFICATIONS_MAX_UNREAD` (default 200) are kept. A reminder that has not fired yet counts as newest, so it is never dropped before it fires. A ticket event's notification is written after the ticket transaction commits, still under `.notifications.lock`; if that write fails, the ticket change stays committed and the notification is lost with a stderr warning. An existing oversized row is pruned once, the first time a store opens with this version, keeping the newest entries.
- Discovered providers outside the Codex/Grok shim dispatch again, through a pinned executor definition (SQ-3159)
  Since 5.4.0 a discovered catalog entry whose provider isn't `codex` or `grok` came back from `dispatch` and `route_recipe` with its full id as the Agent `model`, and Claude Code refused it before any executor started, because the Agent tool only takes `sonnet`, `opus`, `haiku`, or `fable` (GH-361, reported by DanielHeinz7). Those entries now spawn `sidequest-exec-model-<slug>-<effort>` (or `sidequest-exec-readonly-model-<slug>-<effort>` for a readonly category) with the model left out. Sidequest writes those definitions into the user agents folder with `model: <full id>` and `effort:` in frontmatter, at SessionStart and again at dispatch, one ladder per current catalog entry, and removes a ladder when its entry leaves the catalog. A same-named file without Sidequest's marker is left alone. `route_recipe` returns `agent.model: null` plus `agent.subagentType` for these routes, and the launch hook strips any Agent model passed for them. Checked on the wire against Claude Code 2.1.284: the subagent request carried the pinned id and the frontmatter effort. A catalog entry that calls its provider `claude` also takes this path, since its id isn't one of the four aliases either.

## v3.582.0 (2026-09-29)

### model-gateway 0.51.7 → 0.52.0

#### Features

- Codex categories fall back to their own Claude fallback when Codex can't run, discovered non-gateway models dispatch as themselves, a transient Codex failure holds dispatch for 30 s, and a refused catalog refresh says why (SQ-3123)
  One fix per report (GH-217, GH-263, GH-175, GH-227). GH-132 already passed on this base: extra discovery dirs add sources and the installed gateway catalog keeps refreshing, as fixed in 5.2.1.

  A category whose route can't run right now (ChatGPT sign-in missing, gateway readiness unavailable, the model gone from the catalog) now dispatches on the category's own `fallback`, even when that fallback is a Claude model. The dispatch result's `fallbackReason` and the executor briefing both name the fallback and the reason the primary couldn't run, including the gateway's login or setup command. The global fallback still never crosses providers, so a category with no fallback of its own is refused as before. A per-ticket route override that crosses providers is still refused.

  A discovered catalog entry whose provider isn't one the model-gateway shim serves (anything other than `codex` or `grok`) now dispatches with its own id as the agent's model on the Claude executor ladder, instead of going through the shared `claude-codex-auto` executor and route marker that only the shim can resolve.

  model-gateway now holds Codex for 30 s after a terminal upstream failure (was 60 s), and the refusal names the failure's status, when it happened, and when the hold ends. Sidequest re-asks an unready gateway catalog every 30 s instead of pinning a fresh-but-unready refresh for the whole 5-minute catalog window, so a transient failure no longer blocks dispatch for minutes after Codex recovered.

  `model-gateway catalog --refresh` now says why it didn't write: `/healthz` answering with an error status is reported with that status, and a dropped or timed-out connection with its error, instead of always "not answering". Sidequest keeps the refresh's stderr reason and appends it to a Codex dispatch refusal as `Last gateway catalog refresh: ...`.

#### Fixes

- Model Gateway keeps Claude alias pins current in projects where the gateway was turned off (GH-253)
- model-gateway tests: fixture teardown stops every process it spawned into a home, so Windows CI stops hanging for 300s after a teardown error (SQ-3075)
  Test-only change, nothing shipped to users behaves differently.

  The gateway test fixture tracked one process per test home, so a `status` or `catalog` run after `serve-shim` replaced the supervisor in that slot. Teardown then killed only the worker named in `shim.pid`, the untracked supervisor respawned it into the home being deleted, and on Windows the removal failed with `no tracked fixture PID survived ... ENOTEMPTY`. A throwing `after` hook skips the hooks after it, so the supervisor's own stop never ran and its IPC channel held the test file open until the 300s budget. The fixture now tracks and stops every process spawned against a home before removing it.

  A fixture child with no IPC stop path used to sit through the full 5s cleanup wait before being killed, on every test that spawned one. It is now stopped right away (`taskkill /T /F` on Windows so the worker goes with its supervisor, SIGTERM elsewhere), which cut those tests from about 5.9s to 1.1s locally. The outer-environment isolation test kills its supervisors as a tree too, so an orphaned PowerShell ownership probe no longer holds its temp file when the home is removed (EBUSY on `__PSScriptPolicyTest_*.ps1`).
- model-gateway tests: a copied test environment still gets its processes tracked, and a failed home removal no longer holds the test file open for 300s (SQ-3142)
  Test-only change, nothing shipped to users behaves differently.

  SQ-3075's fixture tracked processes by the environment object, so a test that spread it into a copy (`{ ...environment, CODEX_GATEWAY_MODELS_REFRESH_MS: '150' }`) spawned an untracked supervisor. Teardown removed the home while that supervisor was still running, and its exit writes recreated `logs/lifecycle.jsonl` or `shim-supervisor-failure.txt` between rmSync's delete pass and its rmdir retries. On Windows CI that showed up as `no tracked fixture PID survived ... ENOTEMPTY`. Locally the home just leaked on every run. The fixture now finds the environment by its owned home as well.

  The environment's removal error is now thrown from an `after` hook appended at the end. node:test stops at the first `after` hook that throws, so the old in-place throw skipped the test's own stub-server `close`, and the server kept the file alive until the 300s `--test-timeout`.

### quartermaster 0.11.6 → 0.11.7

#### Fixes

- Quartermaster CRAP gate reports phantom complexity in .tsx: lizard loses a self-closing JSX tag after brace attributes plus a hyphenated attribute and attributes later functions to that component (GH-239)
  lizard 1.24.0's TSX reader abandons an opening tag as soon as an attribute is not `name="text"` or `name={expr}` — a hyphenated attribute like `data-testid`, a valueless one like `required`, a spread, even tag text holding `(`, `)`, `;` or `=` — and re-emits the `{` of every brace attribute it had already matched. Those unbalanced braces kept the enclosing component open to the end of the file, so a React component was charged with a complexity nothing in it branches on and the functions it swallowed were never gated at all. The gate now measures `.tsx` and `.jsx` through lizard's TypeScript reader, from a byte-for-byte copy of the file under a `.ts` or `.js` name, on both sides of the ratchet. Nothing in the source is rewritten, so line numbers, coverage ranges and baseline identity still come from the real file, and every offender line for those files names the measurement behind it.

### sidequest 5.3.4 → 5.4.0

#### Features

- Verify commands with Windows backslash paths run verbatim, a ticket can name its verify directory, and an unresolvable verify is refused up front (SQ-3118)
  Three verify-capture reports, one per case (GH-189, GH-290, GH-259).

  On Windows, a verify command that named a backslash path (`cd C:\repo\app && ...`, `cd plugins\app && ...`) ran through Git for Windows `sh.exe`, which read each backslash as an escape and stripped it, so the `cd` failed and the capture recorded `failed_suite` for a suite that never ran. Those commands now run through Command Prompt, which takes them verbatim. Commands with forward-slash paths, and commands whose backslash paths are quoted (`"C:\tools\node.exe" -e "..."`, which `sh.exe` keeps intact), still run through `sh.exe`, and the capture records which shell ran.

  A ticket can now set `verifyCwd` (MCP `add`/`update`, CLI `--verify-cwd`), a directory relative to the project root. The verify-capture wrapper runs the command from that directory of the checkout, the integrate gate does the same, the executor briefing names it, and dispatch's npm script and path checks resolve from it. Unset, the command runs from the project root as before. A `verifyCwd` that's absolute or climbs out with `..` is refused.

  A verify whose command the shell can't find (exit 127) already recorded `toolchain_missing`, never `passed`; a shell that never started now includes the spawn error in its `could_not_run` reason. At `add`/`update`, a verify's first word also counts as runnable when it resolves on `PATH` or is a shell builtin like `test`, `echo`, `true`, or `exit`, and anything else is still refused with guidance.
- Read-only executors stop claiming bypassPermissions and get a shell write guard, and boards can deny tools per category (SQ-3120)
  Read-only executors (and the diagnostic probe) no longer declare `permissionMode: bypassPermissions`, and a read-only spawn no longer carries `mode: bypassPermissions`. Claude Code already ignored the frontmatter line in plugin agent files, so they run in the session's own permission mode; the declaration just made the read-only label look like a bypass (GH-282). Read-only executors keep Bash for running suites, but a new guard refuses the shell write forms inside the checkout they run in, or its main checkout: redirects such as `echo x > file`, file commands like `rm`, `mv`, `touch`, `tee`, `sed -i`, and mutating git. The refusal says to keep scratch files and evidence outside the checkout and to hand repository edits back through the ticket. It is a lexical guard, so an interpreter or script can still write.

  `board_config` and `category_edit` take a `deniedTools` list (a tool name, or an `mcp__server` prefix for a whole server). Every executor on that board, or on tickets in that category, is refused those tools when it calls them, write executors included, which closes the gap where there was no way to keep write executors off the Agent tool (GH-222). Read-only executors also get the board's `readOnlyDeniedTools` this way; the packaged read-only definitions never received it. The denial is enforced at call time, so it does not remove the tool's schema from the executor's context.

  The executor brief now says that Claude Code itself, not Sidequest, refuses a Bash command in an isolated worktree when it cannot show the command is not git, so executors split compound commands and hand nested `claude -p` work to the orchestrator instead of retrying (GH-287, GH-200).
- Codex categories fall back to their own Claude fallback when Codex can't run, discovered non-gateway models dispatch as themselves, a transient Codex failure holds dispatch for 30 s, and a refused catalog refresh says why (SQ-3123)
  One fix per report (GH-217, GH-263, GH-175, GH-227). GH-132 already passed on this base: extra discovery dirs add sources and the installed gateway catalog keeps refreshing, as fixed in 5.2.1.

  A category whose route can't run right now (ChatGPT sign-in missing, gateway readiness unavailable, the model gone from the catalog) now dispatches on the category's own `fallback`, even when that fallback is a Claude model. The dispatch result's `fallbackReason` and the executor briefing both name the fallback and the reason the primary couldn't run, including the gateway's login or setup command. The global fallback still never crosses providers, so a category with no fallback of its own is refused as before. A per-ticket route override that crosses providers is still refused.

  A discovered catalog entry whose provider isn't one the model-gateway shim serves (anything other than `codex` or `grok`) now dispatches with its own id as the agent's model on the Claude executor ladder, instead of going through the shared `claude-codex-auto` executor and route marker that only the shim can resolve.

  model-gateway now holds Codex for 30 s after a terminal upstream failure (was 60 s), and the refusal names the failure's status, when it happened, and when the hold ends. Sidequest re-asks an unready gateway catalog every 30 s instead of pinning a fresh-but-unready refresh for the whole 5-minute catalog window, so a transient failure no longer blocks dispatch for minutes after Codex recovered.

  `model-gateway catalog --refresh` now says why it didn't write: `/healthz` answering with an error status is reported with that status, and a dropped or timed-out connection with its error, instead of always "not answering". Sidequest keeps the refresh's stderr reason and appends it to a Codex dispatch refusal as `Last gateway catalog refresh: ...`.

#### Fixes

- Manual delivery records a rebased or squash-merged candidate through deliveryRevision (GH-144) [`6c9b8ad`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6c9b8ad5f9f29a7e3a52289ac5681225c2183aa6)
  A non-reachable pinned delivery can name the landed revision with deliveryRevision. Every submitted path is proven at that revision's tree instead of the integration working tree: identical content, a candidate deletion the revision also carries, or the candidate's own change reverse-applying onto it. A candidate that was rebased, squash-merged, or conflict-resolved before landing can therefore be recorded. Anything left over refuses delivery_content_diverged until resolvedPaths attests exactly those paths, and the record keeps the per-path proof. Without deliveryRevision the working-tree comparison is unchanged.
- A dispatch binds to a sibling's live worktree when two WorktreeCreate callbacks from one session race, and every completion gate then reads the wrong tree (GH-235)
  A crossed creation-order binding is exchanged even after the sibling has claimed its ticket: a claim names no checkout, so a holder that never bound an agent id is still exchangeable, and the first claim in a wave no longer freezes a crossing. A start callback for a checkout a live claim occupies is refused rather than re-attributed, with the checkout name (agent-<agentId>) as the only arrival the board can confirm as the owner re-entering. commit, submit and verify-capture share one refusal that names the mismatch and the other live claim instead of sending an executor into a tree another agent is working in.

  Retiring or superseding a dispatch attempt never removes a checkout that another ticket's claimed holder references; that protection ships from develop's SQ-3132 fix (`cross_bound_worktree`), which this change merges past rather than duplicates. The crossing refusal now prescribes the live-claim rebind (commit and pin in your own checkout, then dispatch with claimHolder, worktree and recoveryEvidence) and prints the release fallback with --by and -s todo so it runs as printed.
- Keep sibling executors launched together bound to their own tickets and checkouts (GH-298)
  Closes GitHub #298. Executors spawned in one Agent message could be bound to each other's reservations. SubagentStart guesses which reservation a runtime belongs to, and WorktreeCreate attributes each new checkout in creation order, so a crossed executor was refused every write with "has no write lease for this linked worktree", was told to stop when its sibling closed, or lost its ticket when its sibling died.

  - The claim settles the guess. The dispatch token and the hook-reported agent id exchange a guessed agent id between the claimed reservation and the sibling that holds the caller's id. When the checkout the claiming executor runs in is the exact instance an unclaimed sibling recorded, the two checkout records are exchanged, and the claim result names the corrected worktree. A claimed, token-confirmed, or terminal sibling record is never moved.
  - A sibling that dies before it claims no longer ends the live executor's ticket. While a sibling launched in the same session is unclaimed and could still settle the guess, the stop is held on the stopped runtime's agent id. It moves with that id through the claim-time exchange. Once no unsettled sibling is left, the reservation that holds it ends `stopped_before_claim`.
  - Live-claim recovery (`dispatch` with `recoveryEvidence`, `claimHolder`, and `worktree`) rebinds a crossed claim to the checkout it names. It is refused while another live ticket holds that checkout and the checkout's HEAD is not this claim's own commit, or while the checkout carries another ticket's commits. Two claims that crossed before anything settled them are swapped instead when both still hold WorktreeCreate records of one session and baseline and neither checkout carries another ticket's commits. A refusal names the fallback: release with kind `handback`, and the redispatch gets a fresh checkout.
  - A release made from inside the executor's checkout keys the retained continuation to that checkout. A continuation resumes a retained checkout only when its HEAD is this ticket's own board commit, checkpoint, submission, or pinned candidate, and no commit in the range belongs to another ticket. Otherwise the next dispatch gets a fresh checkout and names the reason.
- The Agent guard names what it actually found, survives a session id change, and SessionStart briefs only an orchestrator (SQ-3119)
  Four misdiagnoses, one per report (GH-158, GH-310, GH-257, GH-225).

  The generic-Agent denial told users the Board MCP server was not running whenever it found no liveness marker under the current session id. The server wrote that marker once, keyed by the session id it started with, and not at all when it started without one. So `/clear`, a resume, or compaction left a live server looking dead, and users were sent to `/mcp` for a server that was answering. The server now records itself by pid and project, and the guard treats a live server for this project as this session's board even after the session id changed. When it does refuse, it says which case it saw: the recorded server exited (with its pid and marker path), no server recorded itself for this session or project, or the marker directory couldn't be read, in which case it says the state is unknown instead of claiming the board is down.

  A project with no Sidequest install now gets that as the reason, with the `claude plugin install sidequest@eigenwise-toolshed --scope project` fix, instead of a reconnect that can't help.

  SessionStart used to inject the orchestrator block into every session unless the launcher set `SIDEQUEST_NUDGE=off`. It now decides the role itself: a session whose project has a registered board is the orchestrator, a session launched as a Sidequest executor (`agent_type` or `SIDEQUEST_AGENT`) is not, and a project with no board is a plain session. Only the orchestrator gets the block; the others still get drained sweep and reload notices. `SIDEQUEST_NUDGE=off` still silences everything. The Bash guards were already silent for a plain session, and a regression test now keeps them that way.
- Executors are told their own worktree from their bound agent id, and an executor stop records its dispatch state for project reapers (SQ-3121)
  The foreign-worktree diagnostics warning worked out "your own checkout" from the hook's cwd, and SubagentStart can report the parent session's checkout there. Native subagents share their parent's session id, so every executor in a fan-out got the same session-keyed answer: its own worktree counted as foreign, and "Nothing under <root> is yours" was false for it (GH-155). The warning now looks up the dispatch bound to the agent id, drops that worktree from the foreign count, and names it first ("Your own worktree is agent-...") so it survives SubagentStart's 512-byte cut. The orchestrator's warning is unchanged. Claude Code still delivers the diagnostics themselves per session; there is still no hook seam to stop that.

  A dev stack an executor starts in its worktree records the orchestrator's pid as its owner, so a reaper keyed on that pid kept it up until the whole session exited (GH-150). A new SubagentStop hook writes `sidequest-dispatch.json` into the stopping executor's own worktree git directory (`git rev-parse --git-path sidequest-dispatch.json`) with its ref, session, agent id, outcome, `terminalAt` and `stoppedAt`. It's matched on session and agent id, so a sibling's stop never writes into another worktree. A project reaper can tear the stack down once `terminalAt` is set.
- worktreeDependencyPaths now copies tracked paths and files, links sibling checkouts, and dispatch refuses a stray worktree argument (SQ-3122)
  Copy mode used to fail on any path git had already checked out, so a tracked `env/` holding committed `*.example` files next to gitignored real ones could never be provisioned, and a single file was refused as "must be a directory" (GH-157). Copy now takes a file or a directory, merges into what the checkout created, and copies the working-tree version. Link mode still fills only a path the checkout leaves absent, and its refusal now points at copy for a tracked path or a file.

  A relative dependency on a sibling checkout could not be configured at all, because every path leaving the repo was refused (GH-258). `{ "path": "../<name>", "mode": "link" }` is now accepted and lands beside the worktree in the shared worktree root; copy outside the repo, absolute paths, and anything deeper than one level out are refused with the reason. The wave gate applies the same rules to its checkout and never overwrites a file the candidates carry.

  Dispatch's `worktree` argument only means something for live-claim recovery, yet a fresh dispatch silently dropped it, so a `workingTreeDelivery` ticket aimed at a linked worktree got a lease on the registered checkout and its executor could not write anywhere (GH-162). Prepare now refuses that argument outside recovery and says where the ticket will run instead.
- Recovery honours an explicit base, list and pulse show the staleness threshold, and the delete guard resolves home paths (SQ-3127)
  A recovery dispatch that named an older base through `integrationBranch` still got the retained checkout built on newer main. Selection ran before the base was known, and the old base's ancestry passed against the newer checkout, so the override never reached the executor (GH-125). Now a retained checkout with committed checkpoints on a different base falls back to a fresh checkout at the named base and replays the checkpoints there (`released_worktree_base_differs_from_explicit_integration_base`). A checkout holding uncommitted work is still retained, because that work exists nowhere else. Its continuation records a `retainReason` naming the explicit base, the dispatch warning shows it, and the briefing tells the executor to commit the work and rebase it onto the named base instead of changing nothing. When the named base is the checkout's own base, `retainReason` says so.

  `list` printed `claim.stale: false` next to `claimIdleMs` for a claim quiet well past that threshold, while `pulse` showed the board-quiet time (GH-228). Both views already used the same verdict. The catch is that a dispatched or verifying claim is judged against the unobserved-death backstop (`claimAbandonMs`), not `claimIdleMs`. List rows and pulse claims now both come from one function and carry `stale` plus `staleAfterMs`, the threshold that claim is actually judged against.

  The home-delete guard blocked every recursive delete of a `~/` path, so `rm -r ~/repos/project/build` was refused while the same target spelled as an absolute path was allowed (GH-86). A leading `~`, `$HOME`, `$env:USERPROFILE` or `%USERPROFILE%` now resolves to the home directory before the protected-root check, so only the profile, `.claude`, or a parent of either is refused. A home reference anywhere else in a target still blocks.
- A crossed launch let a recovery-evidence supersede remove the live sibling's checkout, and a failed WorktreeCreate failed the live executor's ticket (SQ-3139)
  When two executors launched from one session cross in creation order, each reservation can hold the other's checkout until a token claim settles it. Retiring an attempt while a sibling from that session is still unclaimed now keeps the checkout and clears only the retired binding. It no longer removes the tree the live sibling runs in. The dispatch warning names the unclaimed sibling.

  A WorktreeCreate that fails before its checkout exists no longer marks a guessed reservation failed while a sibling is unclaimed. The reservation loses the binding and stays live, so the executor that actually runs under that ticket can still claim it. The hook's stderr names the sibling.

  The claim also settles the checkout in both shapes. A ticket whose binding was released takes the guessed sibling's completed lease. A ticket whose sibling was superseded adopts the parked retired creation record, but only when the checkout instance it runs in is the exact one creation recorded. Before this, the claim stayed leased to the dead sibling's checkout.
- The deliveryRevision preflight in recorded delivery moves into its own function (SQ-3141)
  Internal change, no behavior difference. The reachable-candidate resolvedPaths refusal and the deliveryRevision per-path proof that recordDeliveredSubmission ran inline now live in deliveryRevisionPreflight, with the same refusals in the same order. recordDeliveredSubmission drops from cyclomatic complexity 75 to 70.
- A claim into a crossed checkout emptied the record GH-305's cleanup guard reads, and a parked checkout adoption dropped the tree a third sibling runs in (SQ-3147)
  A claim now trades checkouts with a live sibling's record only when its own ticket already holds a checkout, or lost its binding to a failed WorktreeCreate. A ticket that never held a binding keeps the old behavior, where the sibling's own agent report settles the crossing. Before this, the claim also emptied the stalled ticket's record, so a later failed WorktreeCreate for that path was refused `dispatch_binding_unavailable` instead of keeping the claimed sibling's tree.

  When three or more executors from one session cross and one is retired, a claim that adopts the parked checkout now parks the checkout it gives up. The next sibling's claim takes it on the exact checkout-instance match. Before this, that record was dropped and the third claim stayed leased to the retired executor's tree.

  A failed WorktreeCreate is held open only for an unclaimed worktree-isolated sibling on the same board. A shared-tree reservation or one on another board can never be the crossed one, and the lone attempt is recorded failed again.
- The full-suite phase budget no longer caps 4-core CI runners at the 8-core budget (SQ-3150)
  `npm run test:full` scales its phase budget by core count, but the cap sat at the 8-core value, so a 4-core `windows-latest` runner got the same 1200 s as an 8-core machine and blew it on runner variance with every test passing. The cap is now 2400 s, which is what the 4-core scale produces and still fits under the job's 60 minute timeout.

## v3.581.0 (2026-09-28)

### live-rules 2.11.0 → 2.11.1

#### Fixes

- live-rules sync reports the real filesystem error instead of misreporting it as lock contention (GH-307) (SQ-3129)

### model-gateway 0.51.6 → 0.51.7

#### Fixes

- status, doctor and ensure agree on the shim's state, and ensure stops fighting its own shim (SQ-3124)
  `status`, `doctor` and `ensure` now read the shim through one shared probe and print the same state:
  `running-ours`, `running-foreign`, `starting` or `stopped` (#275). `ensure` against a shim that is ours
  and already at the installed version is a no-op success instead of a second supervisor failing on
  `EADDRINUSE` (#230), and a supervisor that is still starting gets the startup window to answer before
  anything replaces it.

  The supervisor no longer starts a second proxy while the first is still warming up: a proxy it started
  gets 30 seconds to answer `/v1/models` before recovery replaces it, and a replacement stops the old
  child first (#251).

  On Windows, port-owner detection reads `netstat`'s foreign-address and PID columns instead of the
  localized `LISTENING` text, so a German or French UI no longer hides the owner and upgrades replace the
  running shim (#296). The advised command path already falls back to the CLI until SessionStart writes
  the stable launcher (#77).

  Quartermaster's session-start gateway audit reads the new shim line: `running-ours` counts as a running
  shim, and a `running-foreign` listener no longer passes for one.
- model-gateway: a Codex 429 block expires at its Retry-After instead of lasting until setup (#190), an empty Codex turn ends cleanly instead of a retried 503 (#192), and /v1/models no longer stalls behind the auth-status check in /healthz (#238) (SQ-3125)
  The 429 expiry falls back to claude-code-proxy's usage-limit reset header, then 60 seconds, and readiness shows it as `upstreamBlocked.expiresAt`; 401 and 403 still wait for `setup` or a successful request. An empty Codex turn is the proxy's 503 "Codex completed without producing output", now answered as an empty `end_turn`. The /v1/models stall came from a synchronous `claude-code-proxy codex auth status` spawn inside the worker on every /healthz, which froze all in-flight requests; the model list also refreshes on a timer now instead of once per stale request.
- Model Gateway keeps its built-in fallback model list out of Claude Code's discovery cache, and updating Toolshed no longer wires the directory the updater runs from (SQ-3126)
  GH-297: the discovery cache is written only from a list the proxy answered. While the proxy is
  unreachable the shim serves `models.json` or its built-in list from memory, keeps the previous cache,
  retries the proxy on its next refresh tick, and `status` reports `fallback catalog (proxy unreachable)`.

  GH-292: the stable updater runs `setup --preserve-wiring`. It refreshes Claude alias pins only in
  projects already recorded as wired, and only when a pin changed, so an update that changes no version
  touches no settings file. Wiring a project stays a deliberate `setup` or `env --write-project` inside it.

### quartermaster 0.11.5 → 0.11.6

#### Fixes

- Auto-allowlist vetoes loop keywords, shell fragments, variable-only cd, and version-pinned paths (GH-165) [`e222dd0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e222dd0e6676e9cbf9ca5e1f7fffffdc8b7a3e08)
- CRAP ratchet pairs each function one-to-one with its baseline copy by source text, so an inserted anonymous function no longer shifts its neighbours onto the wrong row (GH-167)
- CRAP gate measures the worktree it runs in and isolates coverage output per run (GH-169)
- CRAP ratchet pairs a function to its baseline by source text, so an insertion cannot flag its untouched neighbours (GH-182)
  Inserting one function shifted the position of every later function sharing its name, so the ratchet compared untouched namesakes against the wrong baseline row: one came back as a regression and the one pushed past the baseline's ordinals came back as a new function over the ceiling. Every function now pairs with its baseline copy by exact source text first, then by name and position among its namesakes, and pairing is one-to-one: a baseline function is claimed by at most one of today's functions, and a function that claims nothing answers to the ceiling on its own. A byte-identical copy of an over-ceiling function is therefore new code over the ceiling, and so is a third `run` in a file that already had two.
- CRAP gate's unmeasured-files check now honours the config's exclude patterns (GH-270)
  The CRAP gate's unmeasured-files check now skips files covered by the configured `exclude`
  patterns instead of treating every excluded, function-bearing file as an unverified measurement.
  A changed file that matches an exclude pattern no longer forces the gate to exit with a spurious
  "lizard reported zero functions" error.
- status, doctor and ensure agree on the shim's state, and ensure stops fighting its own shim (SQ-3124)
  `status`, `doctor` and `ensure` now read the shim through one shared probe and print the same state:
  `running-ours`, `running-foreign`, `starting` or `stopped` (#275). `ensure` against a shim that is ours
  and already at the installed version is a no-op success instead of a second supervisor failing on
  `EADDRINUSE` (#230), and a supervisor that is still starting gets the startup window to answer before
  anything replaces it.

  The supervisor no longer starts a second proxy while the first is still warming up: a proxy it started
  gets 30 seconds to answer `/v1/models` before recovery replaces it, and a replacement stops the old
  child first (#251).

  On Windows, port-owner detection reads `netstat`'s foreign-address and PID columns instead of the
  localized `LISTENING` text, so a German or French UI no longer hides the owner and upgrades replace the
  running shim (#296). The advised command path already falls back to the CLI until SessionStart writes
  the stable launcher (#77).

  Quartermaster's session-start gateway audit reads the new shim line: `running-ours` counts as a running
  shim, and a `running-foreign` listener no longer passes for one.
- Model Gateway keeps its built-in fallback model list out of Claude Code's discovery cache, and updating Toolshed no longer wires the directory the updater runs from (SQ-3126)
  GH-297: the discovery cache is written only from a list the proxy answered. While the proxy is
  unreachable the shim serves `models.json` or its built-in list from memory, keeps the previous cache,
  retries the proxy on its next refresh tick, and `status` reports `fallback catalog (proxy unreachable)`.

  GH-292: the stable updater runs `setup --preserve-wiring`. It refreshes Claude alias pins only in
  projects already recorded as wired, and only when a pin changed, so an update that changes no version
  touches no settings file. Wiring a project stays a deliberate `setup` or `env --write-project` inside it.
- Quartermaster: fix crap base/ratchet docs, add decisions update/remove, name real doctor failures, and stop counting hook blocks as denials (SQ-3128)
  Four small fixes: the crap gate's config key is documented and read as base, with ratchet kept as a deprecated alias (GH-267). decisions gained update and remove verbs so a status change no longer needs a stale duplicate row (GH-265). The model-gateway health notice now names doctor's own first failing check instead of always blaming Grok auth (GH-141). mine/verify now detect a PreToolUse hook's own stderr wrapper, classify it as hook_block, and exclude it from denial friction and allowlist candidates while still showing its count separately (GH-302 item 2).

### sidequest 5.3.3 → 5.3.4

#### Fixes

- Write tool no longer refuses the board-owned verification evidence directory when the Sidequest home sits inside a git checkout (GH-163)
  An executor told to leave screenshots and probe output in its board-owned verification evidence directory was refused by the worktree isolation guard with "no write lease for the observed worktree" whenever the Sidequest home sat inside an unrelated Git checkout, such as a dotfiles repository holding ~/.claude. The guard resolved the checkout enclosing the target and asked a repository write lease about it, and no dispatch holds a lease for that repository. Bash writes to the same path were never gated, so the refusal only pushed executors toward shell workarounds. The guard now recognises the caller's own board-owned verification directory and lets that write through, whichever checkout encloses it. Every other path keeps its lease semantics, including the rest of the Sidequest home, whose database and dispatch tokens stay guarded.
- integrate no longer refuses a candidate that changed its implicitly admitted release fragment (GH-180)
  Wave assembly derived its declared surfaces from a fresh read of ticket.files, so the release fragment the commit gate and the stored-range validator both admit implicitly read as surface_overlap at integrate time. The wave surface now comes from the scope snapshot recorded at submit time, falling back to the same ticketCommitScope derivation when no snapshot exists, and a wave_invalidated refusal names each candidate's reason and offending paths instead of printing baselines that match.
- A closed sibling's terminal guard no longer refuses an executor whose own dispatch is still open (GH-183)
  The terminal-executor guard denied every tool call, including Bash, to a live executor whenever a sibling dispatch of the same session closed and that sibling's dispatch record carried the live agent's runtime identity. One runtime identity can reach two sibling dispatches: a bind records an agent id on any sibling whose own id is still unset, and the identity fallbacks also match a recorded agent name by prefix. The guard now stands down while the same identity holds a live claim on a non-terminal dispatch, so a read-only executor keeps the Bash write path it needs and is no longer told to abandon an open ticket. A finished executor with no live claim is refused exactly as before.
- groomClose records the manual recovery its own expected_upstream_diverged refusal prescribes (GH-233)
  When a ticket's integration branch was squash-merged and deleted before its executor submitted, `integrate` refused with `expected_upstream_diverged` and prescribed a recovery — merge the verified candidate onto the current target by hand, re-gate it, then record delivery with `groomClose` and `deliveryCommit` — that the same check then refused, leaving a shipped candidate closable only through `abandonSubmission`, which records delivered work as discarded. The expected-upstream ancestry assertion guards the merge `integrate` performs; a recorded reset, working-tree or manual delivery proves its own landing by naming the immutable pinned candidate and matching its content, so it no longer inherits that assertion. The stored range is re-validated rather than waived, so the recorded commits, changed paths, no-op state and admitted scope all still have to hold, and a delivery that claims the ordinary reachable route still answers to the recorded expected upstream. MCP `integrate` forwards `deliveryMethod` at both of its internal admission checks, the waiver opens only for a pinned candidate that is unreachable from the current upstream, a mistyped `deliveryMethod` is refused by name before the diverged-upstream check runs, and the refusal names the recovery that works.
- Fix temp-cleanup test failure on Node 24 (ERR_FS_EISDIR) (GH-240)
  The temp-cleanup test suite's junction-removal cleanup used `fs.rmSync` on a
  symlink-to-directory, which Node >= 24 refuses without `recursive`. Switched
  to `fs.unlinkSync`, which removes the link entry on every supported Node
  version and platform, matching how the shipped cleanup code already handles
  the same case.
- pulse names the submitter of a pending submission (GH-313)
  `submitTicket` clears the claim once a candidate is submitted, so the only
  identity `rework --by` can check against is `ticket.submission.by`, but
  neither the default (compact) nor the `full:true` `pulse` MCP response
  carried it. Recovering the submitter after a rejected submission meant
  reading the executor's own comments (GH-313). `pulse`'s `dispatch` object
  now includes `submittedBy` in both its compact and full projections,
  sourced from the existing submission record.
- A dispatch that dies before its first claim now has one recovery that works, from the session that spawned it (SQ-3110)
  An executor that died before its first claim (an API error at launch, a refused claim, a failed or cancelled
  WorktreeCreate, an Agent call that returned with no claim) left the ticket locked for 15 minutes or an hour, and
  the refusals pointed at a `release` with no claim holder, a TaskStop for a runtime that was already gone, or a
  `recoveryEvidence` call that refused inside the deadline. Now the session that prepared the dispatch is the
  authority: its `recoveryEvidence` on `dispatch` (with or without `retireOnly`) or `groomClose` retires the unclaimed
  attempt at once, because it holds the host's failure report. Any other session still waits for the printed
  deadline, and that refusal now names the preparing session. Every refusal that meets an unclaimed attempt
  (`groomClose`, hand delivery, `release`, `update --status done`) names that one recovery instead of a release.
  (GH-69, GH-191, GH-285, GH-289, SQ-3071)

  The same evidence call on an attempt a stop hook already made terminal no longer refuses as "not an active
  attempt": it prepares the replacement, and `retireOnly` reports it retired. A terminal reduced-schema attempt no
  longer blocks a direct claim with `reduced_runtime_unverified`. (GH-69, GH-191)

  `integrate` and `done` refusals for work that landed without a submission (an executor released as
  technical_blocker and the orchestrator committed its change) now name `groomClose --deliveryCommit <sha>
  --deliveryMethod manual`. (GH-295)

  SubagentStop and SessionStart no longer tell the orchestrator to TaskStop an executor that already ended its own
  run. TaskStop stays host cleanup for an executor `pulse` still shows alive after its ticket went terminal. (GH-203)
- Dispatch from a session rooted in a plain parent folder, and executor comments without `project`, now reach the ticket's own board (SQ-3111)
  Several paths took the project from the orchestrating session's cwd instead of the dispatched ticket's registered project (GH-84, GH-161, GH-274, GH-269, GH-237).

  - The WorktreeCreate hook ran `git rev-parse --show-toplevel` in the session cwd before anything else, so a session rooted in a plain folder holding the registered repos crashed with "not a git repository" after the launch was already recorded (GH-274, GH-269). It now follows the session's reservation to the ticket's repository when the cwd is not inside one, and names the missing reservation when there is none.
  - Prepare now refuses an isolated dispatch from a non-git runtime while the session holds launched isolated dispatches on another board, the one case the hook cannot resolve, instead of letting it crash at WorktreeCreate. A git runtime already got this refusal; its remedy (let the other board's dispatches finish) was checked against the fixture (GH-84).
  - An isolated executor's `comment`, `release`, `done`, `plan` or `scopeRequest` without `project` was matched against the MCP server's cwd, which is the orchestrating session's checkout, so it landed on the session board's same-numbered ticket. A call that names no `worktree` is now matched to the live claim named by `by`; a call that names a worktree is still held to it (GH-161). The executor briefing also tells executors to pass `project` on every board call, since reads like `pulse` carry nothing that can prove a binding.
  - The filesystem-snapshot cap refusal for a registered non-git board now says the cap is fixed with no board setting, and that a folder holding git repos one level down should have each repo registered as its own board rather than be `git init`ed (GH-237). The cap itself is unchanged.
- Board commit works in large repositories, and a slow commit hook no longer stalls the board MCP server (SQ-3112)
  The board `commit` tool failed with `spawnSync git ENOBUFS` in any repository whose `git ls-files` output passed Node's 1 MiB default capture limit, about 17k tracked paths, while plain git in the same checkout worked (GH-179, GH-216, GH-218). The board's git reads now go through one runner with a 256 MiB cap, so the store, the scoped commit, worktree cleanup, verify capture, and the destructive-git guard all read large listings. The guard used to read an overflowing `git status` as a clean tree.

  A board `commit` also ran `git commit` synchronously on the MCP server's only thread, so a pre-commit hook that took minutes held every other call from the orchestrator and its executors for that long, reads included (GH-314). `git add` and `git commit` now run asynchronously, and a commit queues per ticket instead of board-wide, so other tickets' writes don't wait behind it. On a fixture with a 3 s pre-commit hook, a `pulse` issued during the commit answered in 4.7 s before this change and 1.1 s after. What's left is the scope reads the commit makes before its hooks start, and that part doesn't depend on hook time.
- groomClose and integrate record squash-merged, renamed, and conflict-resolved deliveries that really landed (SQ-3113)
  Four delivery records that refused work which had landed now go through.

  - A squash-merged candidate (GH-226): a `deliveryCommit` naming the squash commit records when its patch equals the candidate's whole submitted range, so a multi-commit candidate squashed into one commit no longer refuses `delivery_content_missing`. A plain `groomClose` on a squash-merged candidate now names that route next to `--abandon-submission`, instead of offering abandonment as the only way out. A squash that also carries another ticket's changes still refuses.
  - A pinned multi-commit candidate whose release fragment is not in its tip commit (GH-244): the delivery-time fragment check reads the whole submitted range, the same range `submit` accepted, rather than the tip commit's own diff.
  - A reviewed interaction that renames a submitted path (GH-159): `deliveryInteractionCommit` compares with rename detection, and a renamed submitted path counts as inside the candidate under both names. Paths the candidate never submitted still refuse `delivery_interaction_outside_candidate`.
  - The replay and merge conflict hint (GH-178): it now names the hand delivery that records, merging the pinned candidate commit itself (never a cherry-pick) and then `integrate --delivery-commit <candidate>`, instead of pointing at a cherry-pick route the content check always refused.
- Four integrate dead ends now have a way out (GH-220, GH-277, GH-308, GH-215) (SQ-3114)
  A failed post-merge suite rolled the target back but left any candidate submitted during that suite recording the rolled-back merge as its expected upstream, so every later integrate of it was refused as diverged (GH-308). The rollback now rewrites those records to the pre-merge head in the same step, for single and wave delivery.

  A repair of a review-rejected candidate that renamed the rejected ticket's release fragment passed submit and then failed integrate with `outside_scope` on that fragment, because the scope snapshot integrate re-checks against left it out (GH-277). Submit now records the rejected source's fragment in the snapshot, so both checks agree. This is separate from the rework eligibility chain in SQ-3092.

  A conflict integrate can't merge now names the one recording route: merge the candidate by hand, resolve, commit, re-gate, then `groomClose` with the merge commit as `deliveryCommit` and `deliveryMethod: "manual"`. The candidate being a parent of that merge is the content proof (GH-220). That route already worked; the refusal pointed somewhere else.

  A write-scoped bound review that ends on its candidate without touching its declared scope now closes with `done` instead of looping between `done` asking for a submission and `submit` refusing the candidate's range (GH-215). A review that did change scoped files still commits and submits.
- submit and commit judge scope against the ticket's own baseline, and a refused commit is undone (SQ-3115)
  Fixes GH-139, GH-195 and GH-229.

  Submit now bounds every candidate's range by the dispatch baseline the board recorded, isolated worktrees included. The merge-base only takes over when upstream work was synced into the candidate after dispatch. Before this, an isolated candidate always used the merge-base, so a sibling that upstream had replayed under a new hash (cherry-pick integration) or a stale remote showed up as outside_scope. A shared-tree candidate kept its older dispatch baseline even after another session pushed, so that pushed work counted against it too.

  Paths whose bytes at the candidate already match the integration branch no longer count as the candidate's work, at submit and when integrate revalidates the stored range. A candidate that is already on the integration branch folds nothing.

  Submitting the recorded dispatch baseline itself is a no-op now. It used to fall back to the baseline's parent and flag whatever the pre-dispatch commit touched.

  The board `commit` tool undoes a commit that ends up with paths outside the ticket's scope, usually because a commit hook staged extra files, and the refusal says nothing was committed. It used to leave the commit on HEAD while reporting outside_scope, plus index residue.
- Dispatch lists the scope it adds, scope requests answer the same way across a story, and a declared file outside the repo is writable (SQ-3116)
  Three scope defects, one per report (GH-194, GH-286, GH-300).

  A dispatch enforces more than the ticket's files: its release fragment, tracked build outputs, and the board's `alwaysInScope` paths (`docs/` by default). Those extra paths were invisible, so a dirty file under `docs/` blocked an unrelated submit with nothing saying the board had added `docs/`. The dispatch result and the stored dispatch now carry `boardAddedFiles`, and the executor briefing lists board-wide paths under their own heading. An `alwaysInScope` path that already holds a declared file is no longer added, so a ticket declaring `docs/tools.md` gets that file instead of all of `docs/`.

  Package-surface auto-approval for `scopeRequest` read only the requesting ticket's own files, so two tickets in one story asking for the same file got opposite answers: in the reported case the tickets' declared files put them in different surfaces (`lib` and `app` of the same package). The surfaces now come from every ticket in the story, so identical same-story requests get identical answers, and a refusal comment says why each path missed (protected path, test directory, no package root, or which surface matched nothing).

  A ticket could declare an absolute path outside the repo for non-repo output, and then the write guard refused a helper writing that exact path, because it only matched repo-relative paths. The guard now matches a declared out-of-repo path as declared. `scopeRequest` still refuses paths outside the repo.
- The assembled-wave gate verifies the composed candidates in a clean plugin environment (SQ-3117)
  A multi-ticket assembled-wave gate ran the pinned verify command in the registered project checkout, which still sat at the wave baseline with none of the candidates merged (GH-246, GH-273). A wave whose composed tree broke the suite gated green as long as the baseline passed, and a suite that needed the candidates' files died. Every verifier spawned by the board also inherited the MCP server's `CLAUDE_PLUGIN_ROOT` and `CLAUDE_PLUGIN_DATA`, so a project test resolving its own paths through them read the Sidequest plugin install instead (GH-247).

  The gate now builds a temporary detached checkout of the wave baseline, merges every candidate into it, provisions it like any gate worktree, runs the pinned command with cwd at its root, and records the verified tree as `verification.verifiedTree` before removing the checkout. Candidates that don't merge cleanly refuse with `assembled_wave_compose_failed` and reject nobody. Verifiers get the board's environment with `CLAUDE_PLUGIN_*` removed; `PATH`, `HOME` and `SIDEQUEST_*` stay. Singleton waves still verify in the candidate's own worktree or reuse its clean capture.
- Recovery dispatch no longer removes a sibling's live worktree, and a failed WorktreeCreate no longer strands its attempt as bound (SQ-3132)
  `dispatch --recovery-evidence` on a stranded attempt used to run `git worktree remove` on whatever path the
  attempt recorded. In a wave that path could be a sibling's checkout, cross-bound down to the sibling's agent id,
  and the remove deleted the tree under the sibling's live claim. The retry now checks for another ticket whose live
  claim or dispatch records that path or whose agent id names it. When one does, the checkout stays, only the retired
  attempt's binding is cleared, and dispatch warns with the sibling's ref and says the binding was a cross-bind.

  A WorktreeCreate hook that fails after binding but before creating its checkout (lease refusal, an occupied
  destination, a failed `git worktree add`) now records the attempt `failed` with the hook error and drops its binding,
  so a plain `dispatch` prepares the replacement without recovery evidence.

## v3.580.0 (2026-09-28)

### observability 0.7.34 → 0.7.35

#### Fixes

- Observability SessionStart no longer replaces a live observer whose record reads a millisecond ahead of the clock on Windows (SQ-3130)

### quartermaster 0.11.4 → 0.11.5

#### Fixes

- Quartermaster CLI loads again from the plugin cache: the CRAP module now ships inside the plugin (GH-261, GH-262, GH-301, GH-302, GH-309) (SQ-3095)

## v3.579.0 (2026-09-23)

### sidequest 5.3.2 → 5.3.3

#### Fixes

- Fix a Windows-only EBUSY flake in the sidequest sweep test cleanup (SQ-2907)
  Fixed a Windows-only flake in `hooks.test.ts` where cleanup after the
  "session-start reclaims a clean old worktree without lease identity" test
  could throw `EBUSY: resource busy or locked, rmdir` under load. The test
  polled the detached sweep worker's report file and then immediately
  removed the fixture repo, but the report appearing doesn't mean the
  worker's process (and any git subprocess handles under the repo) had
  released on Windows yet. The cleanup now ends the session first, like the
  sibling live-worktree test, and retries the removal with a bounded
  backoff. Test-only change; no runtime behavior change.

## v3.578.0 (2026-09-23)

### model-gateway 0.51.5 → 0.51.6

#### Fixes

- fake-Claude probe tests no longer inherit the production 5s probe timeout (SQ-3086)
  `context-window.test.js`'s fake-Claude probe tests spawned a child that used the production `CODEX_GATEWAY_PIN_PROBE_TIMEOUT_MS` (5s) instead of a generous ceiling, so a cold `node` start under a loaded release cut could exceed 5s and return a false null pin. Test-only change; no runtime behavior change.

## v3.577.0 (2026-09-23)

### Repository

- CRAP gate reports measurable source functions (SQ-3077)
  The CRAP gate skips generated Sidequest bundles, reports unmeasurable functions instead of aborting, and warns on a vacuous clean-tree pass.

### model-gateway 0.51.4 → 0.51.5

#### Fixes

- doctor/status fall back to a working command path when the SessionStart launcher is missing (SQ-2887)
  `doctor`, `status`, and related messages named the stable launcher script unconditionally, even right after an in-session plugin upgrade when SessionStart has not yet written it, so the advised command failed with `MODULE_NOT_FOUND`. They now fall back to the CLI's own real path when the launcher does not exist.
- Grok sessions compact before the backend context limit (SQ-3046)
  Grok `[1m]` aliases now use the synthetic context sentry before their 500k backend limit.

### sidequest 5.3.1 → 5.3.2

#### Fixes

- Fix a Windows-only EBUSY flake in the sidequest test suite (SQ-2874)
  Fixed a Windows-only flake in `verify-capture.test.ts` where cleanup could throw
  `EBUSY: resource busy or locked, rmdir` right after a spawned verify capture
  child process reported closed. Test-only change; no runtime behavior change.
- Live-claim recovery reuses its bound checkout (SQ-2898)
  Live-claim recovery now returns a continuation spawn without `isolation`, so
  Claude Code resumes in the rebound checkout instead of creating one the board
  cannot bind.

## v3.576.0 (2026-09-22)

### sidequest 5.3.0 → 5.3.1

#### Fixes

- Sidequest MCP refusals name the complete next call (SQ-3068)
  `release` now reports missing reason and kind together before it changes a
  claim. A full story log names the exact orchestrator rotation call, and that
  call can rotate then append the pending entry. `groomClose` falls back to the
  known MCP session identity when `by` is omitted.
- Story log rotation happens on append (SQ-3069)
  `story_log` now archives older live entries before an append would exceed the
  briefing window. `full: true` returns archived history before the live log.

## v3.575.0 (2026-09-22)

### Repository

- Add CONTRIBUTING.md and a PR template naming develop and the release fragment (SQ-3045)

### model-gateway 0.51.3 → 0.51.4

#### Fixes

- Correct discovery.ts catalog-refresh rationale and drop a dead gateway helper (SQ-3057)
  Sidequest's `discovery.ts` comment still described the pre-SQ-3003 behavior of `model-gateway catalog
  --refresh --json` (exit 0 while printing the stale catalog when the proxy is down). Updated it to match
  the current contract: a declined refresh now exits non-zero with a stderr reason, and exit 0 means the
  catalog file is current. No behavior change.

  Also deleted an unreachable catalog-refresh subsystem in `model-gateway`'s `request-worker.js` that
  duplicated the live implementation in `commands.js`, was never exported or called, and referenced
  undefined globals that would have thrown if it ever ran.
- Refresh the shipped Opus fallback and surface stale CLI aliases (SQ-3064)
  Model Gateway now ships Opus 5.5 as its fallback pin. `pin` and `doctor` report when a Claude CLI alias resolves an older native model, name the newer id, and show the persistent override command.
- Propagate Claude alias pins to wired projects (SQ-3073)
  `pin` now updates the gateway-owned `ANTHROPIC_DEFAULT_*_MODEL` values in every registered wired project, skips a project whose value the user typed, and prunes registered projects whose directory is gone. A value an earlier release shipped still counts as gateway-owned, so a project left on an older default gets replaced. `doctor` names registered projects whose pins disagree with the effective pins.

### observability 0.7.33 → 0.7.34

#### Fixes

- Price Claude Opus 5.5 telemetry (SQ-3062)
  Opus 5.5 and its 1M alias now have list-price estimates, while cache economics derives Anthropic rates from the shared map.

### quartermaster 0.11.3 → 0.11.4

#### Fixes

- Align CRAP gates with the strict six-point standard (SQ-3047)
  Makes CRAP measurement fail closed, checks only functions a change writes, and uses the shared quality parser for Quartermaster and plugin sources.

### sidequest 5.2.2 → 5.3.0

#### Features

- Route creative-music, research, and writing starter profiles opus-first with fable fallback (SQ-3065)
  Opus 5.5 now performs at Fable 5.1 level on most creative-music, research, and writing work for far less per MTok. Swapped the seven fable-primary/opus-fallback seed routes so new boards start on opus with fable as fallback, and bumped ROUTING_PROFILE_SEED_REVISION to 8 so existing seeded boards pick up the new default on their next reseed. No live board routes were touched by this ticket.

#### Fixes

- Align CRAP gates with the strict six-point standard (SQ-3047)
  Makes CRAP measurement fail closed, checks only functions a change writes, and uses the shared quality parser for Quartermaster and plugin sources.
- Correct discovery.ts catalog-refresh rationale and drop a dead gateway helper (SQ-3057)
  Sidequest's `discovery.ts` comment still described the pre-SQ-3003 behavior of `model-gateway catalog
  --refresh --json` (exit 0 while printing the stale catalog when the proxy is down). Updated it to match
  the current contract: a declined refresh now exits non-zero with a stderr reason, and exit 0 means the
  catalog file is current. No behavior change.

  Also deleted an unreachable catalog-refresh subsystem in `model-gateway`'s `request-worker.js` that
  duplicated the live implementation in `commands.js`, was never exported or called, and referenced
  undefined globals that would have thrown if it ever ran.
- Unattributed board comments no longer claim to be the orchestrator (SQ-3058)
  A comment posted through the MCP `comment` tool without `by` used to be stamped
  `orchestrator-<session>` whenever the ticket had no claim bound to the serving
  session. Every caller reaches that server on the one session id its process
  holds, so the label named a role the board never observed: two read-only
  executors' findings were recorded under an orchestrator identity belonging to a
  session that wrote neither body.

  Those comments now record what is actually known, the calling session, and
  nothing about who or what role it was. Passing `by` still wins, and a comment
  from the live claim holder's session is still credited to the claim holder.
- Make Claude tier labels follow the wired model pin (SQ-3063)
- Orchestrator guidance stops treating liveness checks and host prompts as free (SQ-3070)
  The orchestration reference had the orchestrator calling `TaskStop` after every
  terminal executor (mostly answered `No task found`, since the host had already
  unregistered it), checking a freshly spawned Codex executor's liveness by
  listing `codex.exe` processes, answering the host's periodic "Goal check-in"
  prompt with a full status report as if it were an evidence request, and ending
  turns with a "Waiting..." paragraph instead of just ending. Each one burned a
  wasted turn at the session model's rate.

  `TaskStop` is now said once, in `SKILL.md`; `orchestration.md` points there
  instead of restating it. Liveness reads are `pulse`/`changes --since` only, on
  a notification or user prompt, never right after spawning, and a process list
  is never evidence about a dispatch. A host check-in or idle-nudge prompt gets a
  one-line answer or the pending work continues, no wave re-summary. After
  dispatching, the turn ends naming what is in flight in one line.
- MCP integrate recognizes an orchestrator lock across server sessions (SQ-3072)
  MCP integration now recognizes the same worker's publish lock for the registered
  repository when the MCP server has a different runtime session. Lock refusals
  name both the lock session and the MCP runtime session.
- Keep Claude routes on their tier while labels follow the wired pin (SQ-3074)
  A Claude route's `runsModel` stays the tier (`opus`, `sonnet`, `fable`) so dispatch, executor names and briefings keep working; only `apiModel` and the display label follow the pinned model id from the wired `ANTHROPIC_DEFAULT_*_MODEL` values. Test runs no longer inherit those pins from the developer machine.

## v3.574.0 (2026-09-22)

### model-gateway 0.51.2 → 0.51.3

#### Fixes

- catalog --refresh reports a failed refresh instead of reprinting the stale catalog (SQ-3003)
  `catalog --refresh --json` used to print the stored catalog and exit 0 whenever the refresh declined
  to write, with nothing on stderr. Sidequest checks only the exit code, so it accepted the unchanged
  file, found it outside the five-minute freshness window, and dropped the gateway model routes from
  the board a few minutes after every shim start (#227).

  An explicit `--refresh` that cannot write now exits non-zero and names the reason on stderr: the shim
  is not answering `/healthz`, `/v1/models` returned an error, or the model list held no gateway ids.
  stdout is unchanged as a machine contract, still printing the retained catalog with its original
  `updatedAt`, and nothing rewrites the file or its timestamp on a refusal. A refresh triggered only by
  staleness, without the flag, still exits 0 and just reports the reason.
- Clarify Gateway recovery and RC hosts handling (SQ-3026)
  Clarifies Gateway recovery after attributed OpenAI rejections and the confirmation-gated RC hosts update. The `env` RC-compatibility line now points users at `remote-control enable --confirm`, the command that actually backs up and writes the hosts entry, instead of telling them to add it themselves.

### observability 0.7.32 → 0.7.33

#### Fixes

- Repair complete inventoried privacy and signal routing documentation (SQ-3019)
  Correct privacy storage wording and document the consent-filtered log outbox with separate trace and metric Collector sink pipelines.
- Restore lost privacy matrix assertions (SQ-3024)
  Restore two SQ-3013 privacy-matrix test protections dropped in SQ-3019: exact
  Windows/fallback `observability.json` path checks and the setup-reference
  "private config" / "current-user-only permissions" prohibitions. Test-only
  fix, no runtime or documentation prose changes.

### quartermaster 0.11.2 → 0.11.3

#### Fixes

- Repair complete inventoried privacy and signal routing documentation (SQ-3019)
  Correct privacy storage wording and document the consent-filtered log outbox with separate trace and metric Collector sink pipelines.
- Restore lost privacy matrix assertions (SQ-3024)
  Restore two SQ-3013 privacy-matrix test protections dropped in SQ-3019: exact
  Windows/fallback `observability.json` path checks and the setup-reference
  "private config" / "current-user-only permissions" prohibitions. Test-only
  fix, no runtime or documentation prose changes.
- Clarify Gateway recovery and RC hosts handling (SQ-3026)
  Clarifies Gateway recovery after attributed OpenAI rejections and the confirmation-gated RC hosts update. The `env` RC-compatibility line now points users at `remote-control enable --confirm`, the command that actually backs up and writes the hosts entry, instead of telling them to add it themselves.

### sidequest 5.2.1 → 5.2.2

#### Fixes

- Align executor verification guidance (SQ-3011)
  Executor guidance now commits before pinned verification and checkpoints incomplete work for a fresh continuation.

## v3.573.0 (2026-09-20)

### sidequest 5.2.0 → 5.2.1

#### Fixes

- Resume safe parked-recovery metadata pruning (SQ-2997)
  Every safe sweep now runs Git's metadata-only worktree prune after retained parks reconcile, even when that invocation removed no worktrees or quarantine entries. Unresolved parked registrations still veto pruning, so their detached commits remain protected until a later repair succeeds.
- Sweep-report tests scale their wait bound and bound the startup calibration itself (SQ-3000)
  The hooks test suite's shared `waitForPath` helper waited a hardcoded 2000ms for a detached sweep worker's report file, which a loaded Windows CI runner could exceed even when nothing was broken. It now scales its bound against a `node -e ''` baseline measured in the same run, with a 5000ms floor, and gained deterministic delayed-report and never-report controls. The baseline measurement itself now carries an explicit 5000ms timeout, so a stalled child process (or an inherited preload that never returns) fails the run loudly instead of hanging test collection indefinitely.

## v3.572.0 (2026-09-19)

### quartermaster 0.11.1 → 0.11.2

#### Fixes

- Fix resupply eval schema (SQ-2995)
  Make Quartermaster's resupply host-capability evals compatible with skill-creator.

## v3.571.0 (2026-09-19)

### sidequest 5.1.22 → 5.2.0

#### Features

- One retirement authority answers every unclaimed-attempt route, on both surfaces (SQ-2961)
  A dispatch whose runtime died before its first claim retires on recovery evidence instead of waiting out the hour-long idle backstop, and `groomClose --deliveryCommit` names that retirement as its exit. Recovery evidence is unverified attestation, so the retirement waits for a deadline: 15 minutes by default (`SIDEQUEST_CLAIM_GRACE_MIN`, clamped to the idle backstop) measured from the latest signal the runtime actually produced. An attempt whose WorktreeCreate has not recorded finished provisioning never becomes grace-retirable at all, because a cold `npm ci` looks exactly like a dead hook from the board, so it only ever reaches the idle backstop.

  That deadline is now decided in exactly one place, and both surfaces ask it. `dispatch --recovery-evidence`, `--retire-only`, `groomClose` with `recoveryEvidence`, `pulse`, and `sidequest groom-close --recovery-evidence` all read it, so they print the same instant and flip to acceptance together. `groomClose` used to skip the deadline entirely and could retire a runtime that had launched seconds earlier; it now refuses with the same countdown the dispatch call prints, and once that countdown runs out the same call retires the attempt and closes the ticket, including a bound attempt that never claimed. The CLI accepted `--recovery-evidence` and silently ignored it, refusing `active_dispatch` before and after the deadline alike, so its advertised recovery door could never open. It runs the same store authority as the MCP tool now rather than a second implementation of it.

  Preparing a dispatch is no longer counted as a runtime signal, so the deadline runs from what a runtime actually does: launch, WorktreeCreate start and completion, finished provisioning, bind, briefing fetch, claim, and now a board write from that runtime. The launcher session is the trust boundary for that eighth signal, and on its own it was far too wide: fan-out siblings and the orchestrator all write on the one session the dispatch recorded, and the MCP transport carries no per-agent identity, so matching the session alone let an orchestrator's own progress comments hold a dead attempt open forever. A comment counts only when it lands on the attempt's own ticket, on that launcher session, after launch, before any claim, and under the exact runtime name SubagentStart bound. A same-session caller that deliberately writes under that bound name is trusted as that runtime; any other `by`, a different session, a write dated before launch, or an attempt whose bind recorded only an agent id counts for nothing. An attempt that recorded none of these signals never had a runtime to protect and is retirable at once.

  Five WorktreeCreate callbacks are generation-scoped and have to present the attempt generation they were bound to, checked before anything else: creation completed, finished provisioning, provisioning failure, dependency link, and recovery. A callback with no generation is refused as `missing_attempt`, one from a retired attempt as `stale_attempt`, and both stamp nothing, so a late hook can no longer shorten the protection of the replacement that reused the same session and checkout, and a hook that finds out mid-provisioning that its attempt was retired writes a truthful notice and exits without touching the attempt that now owns the checkout.

  The start binding is the exception, and the docs say so rather than claiming otherwise. The hook learns its generation FROM that call, and a WorktreeCreate payload carries only a session id, a cwd, and a worktree name that resolves to the checkout path already being matched, so there is no per-invocation discriminator to pin before creation: no branch of the code can make the start binding generation-scoped without breaking the hook that needs it. It is scoped to the session and the checkout instead, with the two hijacks that scoping allowed closed. A caller that does know its generation is held to it, so a retired hook presenting its own generation binds nothing. A retired attempt still holding the checkout answers `stale_attempt` rather than letting its late hook bind some other live attempt of the same session. And a second caller with no generation arriving at a checkout a live attempt is still creating is refused, because that attempt's own hook already holds the generation, so a generation-less caller can never acquire a live one mid-creation. A re-entry on a finished checkout still resolves, which is the one case that stamps nothing anyway.

#### Fixes

- Reject dirty Sidequest verification captures (SQ-2936)
  Sidequest now refuses verification captures from dirty worktrees, so uncommitted changes cannot certify a submitted commit.
- Keep gateway models visible with discovery overrides (SQ-2937)
  Discovery overrides now keep the installed gateway catalog available and leave fixture catalogs isolated from gateway refreshes.
- Recovery refuses a retained checkout stuck mid-replay (SQ-2938)
  A recovery dispatch that cherry-picked a preserved candidate into a fresh checkout, hit a conflict, and released could hand that same conflicted checkout to the replacement executor. A conflict does not move HEAD, so the checkout still matched its release-time identity and read as a healthy dirty continuation, and an explicit `integrationBranch` recovery base made the briefing agree, because the old base's ancestry passed against a tree that never held the candidate.

  Resume now refuses any retained checkout with unmerged index entries or an in-progress cherry-pick, merge, revert, rebase or bisect, for plain recovery and explicit-base recovery alike. Nothing is resolved or discarded: the conflicted checkout is preserved as failed-replay evidence, the replacement executor gets a fresh isolated checkout, and the refusal names the checkout, its unmerged paths, and the two ways forward. The dirty-worktree continuation briefing also proves the retained revision and the retained changes before it trusts base ancestry.
- Lifecycle calls resolve the board from the caller's own claim and worktree (SQ-2939)
  An executor working a ticket on a sibling repository's board no longer has its commits, submissions, checkpoints and dispatch calls land on the spawning session's board when it passes its `worktree`. With `project` omitted, the board comes from the caller's own binding: the ref plus the worktree its dispatch reserved, or the ref plus the claim owner for a shared-tree dispatch. Calls that take no `worktree` argument (comment, release, done, claim, plan, scope requests) still need `project` to reach the sibling board; without it they stay on the session's board. When nothing binds, the call stays on the session's board with its existing refusals unchanged.
- user-story skill dispatches or prepares confirmed in-scope blockers (SQ-2966)
  The `user-story` skill's wave-execution guidance now tells the orchestrator
  to act on a confirmed blocker that falls within the user's delegated work
  instead of stopping at a status report: dispatch the existing ticket once
  it's ready, or start the authorized prerequisite preparation, recording the
  concrete dependency, owner, and resume condition. Unrelated CI or review is
  not treated as a dependency, and acknowledging or reprioritizing a report
  does not count as taking ownership of it. Added focused eval prompts under
  `plugins/sidequest/skills/user-story/evals/evals.json` covering a ready
  in-scope blocker, a genuine prerequisite, and an out-of-scope peer report.
- pass manual verification evidence through external-deliverable closeout (SQ-2968)
  `done` on a `externalDeliverable:true` ticket whose pinned verifier has no
  command (a manual, document, link, schema, or custom verifier — e.g. no-source
  research) always refused with "required manual verification evidence is
  missing", even when the caller supplied `--verify`/`verify` evidence: the CLI
  and MCP `done` handlers never passed that evidence through to the shared
  external-deliverable closeout authority, so it always checked an empty string.
  `externalDeliverableCloseout` now takes and forwards the caller's typed verify
  evidence, so a clean external deliverable with a non-command pinned verifier
  can close with valid manual evidence, same as it already could for
  command-pinned and working-tree-delivery closeout. A dirty declared scope, a
  missing pinned-command capture, and an unsupported review-pinned requirement
  all still refuse exactly as before — verify text cannot substitute for a
  command capture or for independent review. Updated the MCP `done` tool
  description and the dispatch-briefing closeout text to describe both paths.
- Admit inherited rejected ancestry, and let a committed apply tree close it (SQ-2983)
  A repair linked `related` to a source whose exact candidate carries an oracle-confirmed review rejection can now submit the range that inherits it, keeping the full range so review, replay/apply/merge delivery, and per-path supersession still see every inherited byte. Active, unrelated, mirror-only, stale-identity, and partially inherited overlaps stay refused, and each refusal names the missing half.

  `apply` delivery no longer strands the rejected submission it replaces. Because `apply` materializes the range into the integration working tree, the head it records holds none of the delivered bytes, so supersession had nothing to prove per-path lineage against and unchanged inherited paths could only be closed with false replacement evidence. Committing that materialized tree and passing it to `groomClose` as `deliveryCommit` now completes the same verified delivery record: it re-runs the merged-tree verifier, refuses a commit that is unreachable from the recorded target or whose tree differs from the reviewed candidate on any submitted path, and records it as the delivered content supersession reads. `integrate` still refuses a closed repair, and its refusal names that flow.

  That binding is also retryable. The record it completes is already delivered, so a refusal, a failing verifier included, reports the failure and leaves the delivered record, its completion, and the submission exactly as they were. Fix the cause and bind the same commit again; a binding that already succeeded is not recorded twice.

## v3.570.0 (2026-09-15)

### quartermaster 0.11.0 → 0.11.1

#### Fixes

- quartermaster: decisions list now respects --project (SQ-2920) [`e91abdf`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e91abdf037f2f51105a315212dce314dce3d438a)

### sidequest 5.1.21 → 5.1.22

#### Fixes

- integrate accepts a top-level verificationWaiver over MCP (GH-109)
  The `integrate` tool's `verificationWaiver` property now declares `type: object` with typed fields, so an MCP host that only honors typed schemas sends it as an object instead of stringifying or dropping it. A JSON string in that position stays refused: the typed schema is the fix, and the authority that skips verification keeps one grammar.
- verify-capture binds the capture to the dispatch worktree (GH-110)
  The pinned verify-capture wrapper now binds its capture to the dispatch's own worktree instead of trusting process.cwd(): the briefing command passes --worktree for isolated-worktree dispatches, the wrapper runs there even when invoked from elsewhere, the flag is refused when it names any tree other than the one the dispatch bound (a same-HEAD checkout with different ignored build state must not certify the candidate), and it refuses (rather than silently certifying the wrong revision) when no flag is given and cwd sits outside the ticket's bound worktree. Shared-tree and working-tree-delivery dispatches are unaffected.
- Direct Board MCP outages to the user (SQ-2921)
  Tell agents to report a disconnected Board MCP server so the user can reconnect it from /mcp or restart Claude Code.
- Fix scopeRequest refusal printing "refused undefined; only null is implicitly writable" (SQ-2925)
  Fixed a scopeRequest auto-approval bug where a ticket that had already declared its own
  release fragment could get its scope request refused with "refused undefined; only null is
  implicitly writable" and no path named. The shared refusal formatter now throws a clear
  internal error if it's ever called without a ticket ref, instead of interpolating
  undefined/null into the message. The executor briefing also now tells executors to call
  scopeRequest and wait when the pinned verifier needs paths outside declared scope, instead
  of releasing a verified candidate.
- Stop a sibling's checkout from blocking a failed dispatch's retry (SQ-2926)
  Worktree creation attributes a new checkout in creation order, so a sibling whose own WorktreeCreate died left the surviving checkout recorded against a reservation that never created one. The agent now takes that binding back even when it holds nothing to swap, and a retry honours an immutable recovery fact only for a checkout this attempt's own agent ran in, so a ticket already carrying the crossed fact can be dispatched again.

## v3.569.0 (2026-09-15)

### sidequest 5.1.20 → 5.1.21

#### Fixes

- Record replacements for obsolete delivery verifiers (SQ-2885)
  Delivered tickets can record a passing replacement verifier when their sealed command no longer runs, while retaining the original requirement and its evidence.

## v3.568.0 (2026-09-15)

### model-gateway 0.51.1 → 0.51.2

#### Fixes

- Fix stale RC-compatibility diagnosis wording in the model-gateway README (SQ-2909)
  The README described RC-compatibility diagnosis as a plain port-80 check. It now matches the actual `bound`/`bindable`/`unavailable (CODE)`/`unknown` serving-supervisor states the CLI reports.

### observability 0.7.31 → 0.7.32

#### Fixes

- Correct observability README dashboard claims (SQ-2911)
  Drop the README's claim that the local dashboard shows Sidequest costs; that breakdown comes from the separate token-usage-report CLI, not any Grafana panel.

### quartermaster 0.10.2 → 0.11.0

#### Features

- quartermaster crap gate measures per-function CRAP from lcov and lizard (SQ-2904)
  `node bin/quartermaster.js crap` scores every function with `cc^2 * (1 - coverage)^3 + cc`, taking coverage from an lcov file and complexity from lizard, so it works in any language lizard reads. A new project gets a ceiling on every function; an existing one can set `ratchet` to a git ref, which fails any function in a changed file that got worse, holds new functions to the ceiling, and reports how many pre-existing functions already sit above it. Settings live in `.claude/quartermaster/crap.json`. It exits 2 when it cannot measure, with the install hint for lizard, rather than reporting a pass it did not earn.

#### Fixes

- Explain and install the CRAP gate (SQ-2905)
  Explain the CRAP gate in setup, resupply, and the Quartermaster guide.
- Fix quartermaster README CLI drift (SQ-2913)
  The README's `mine` line was missing `--no-subagents`, `decisions add --status` was missing the `deferred` status, and `enable-auto-allowlist` showed `--project` as required when it is optional. All three now match `quartermaster --help`.

### sidequest 5.1.19 → 5.1.20

#### Fixes

- pulse stops calling a live executor dead over an old attempt's death (SQ-2868)
  `pulse` answered `dead` from any died record it could find in a ticket's dispatch
  history. So a ticket whose earlier attempt died and was then claimed fresh reported
  its live executor as dead, and so did a current died record whose terminal time
  predates the claim now holding the ticket. `dead` is what sends an orchestrator
  looking for recovery evidence to retire an attempt, so the wrong label pointed
  recovery at a runtime that was still working.

  A died record now has to belong to the attempt being asked about: matching attempt
  identity, and a terminal time no older than the current claim. An attempt that
  genuinely died while holding its claim still reports dead, and the claim guard that
  refuses to free a held claim without attested termination is unchanged.
- Let a reduced-schema dispatch claim on the host it exists for (SQ-2881)
  A reduced Agent-schema dispatch cannot pass `mode`, so its executor inherits the spawning session's permission mode. The first claim now accepts `auto` alongside `bypassPermissions` and records which one it observed, instead of demanding a value that path could never produce. A refused mode keeps the runtime's `agent_id` so its own terminal hook can retire the attempt.
- Fix home delete guard flag parsing (SQ-2883)
  Fix the home-delete guard so hyphens in non-recursive filenames do not read as recursive flags.
- Cross-project dispatch cuts its worktree and verifies in the ticket's own repository (SQ-2884)
  Dispatching a ticket whose project is a different repository from the session's checkout used to be a dead end. Worktree isolation was refused with a remedy the refused caller couldn't take, and `sharedTree:true` recorded verification that proved nothing: a doc verify built from negated greps, run from the parent checkout, matched no files, so every negation succeeded and the capture was recorded as passed.

  Now the WorktreeCreate hook falls back to the board that reserved the creation, so an isolated cross-project dispatch is cut from the ticket's own repository. Verification runs in the ticket's project when the executor's cwd is a different repository, and a capture that ran outside the ticket's repository is refused with `verification_capture_foreign_repository` instead of being certified. The prepare-time refusal now fires only for the case that's genuinely ambiguous, a session holding launched isolated dispatches on two boards at once, and its remedy is one the caller can actually take.
- Recover host-reported executor timeouts (SQ-2886)
  Sidequest can recover a claimed executor after the host reports a stream idle timeout, while a later live heartbeat keeps the claim protected.
- user-story lists unknowns and investigates them before asking (SQ-2901)
  The user-story skill now starts by listing what the request leaves unclear, sends each code-answerable unknown to a parallel read-only sub-agent, and asks the user only what the investigation could not settle, with the findings attached to the question.
- Serialize full-suite verification gates (SQ-2902)
  Serialize full-suite captures and integration gates so machine load does not fail passing verification.
- A failed capture-slot release no longer parks every later full-suite gate behind a live waiter (SQ-2916)
  When the board process could not release the full-suite capture slot (its `active` lease rename
  refused with `EPERM` while a scanner held the directory), it gave up before removing its own
  waiter file. The board process stays alive, so that waiter kept looking live to every later
  capture, and each one queued behind a slot nobody would release. Both release paths now remove
  the waiter regardless of whether the lease could be released, and report the first failure.

  The integrate outer timeout default is now 25 minutes, above the 20-minute phase budget a full
  suite can legitimately spend, and a verification failure comment says how long the capture waited
  for the slot and at which queue position.
- pulse and the claim sweep now agree on which stop attests a claim's runtime (SQ-2917)
  `pulse` accepted a died record for the current attempt whenever it was no older than the claim.
  The sweep authority also rejects a stop the claim outlived: activity recorded at or after the stop,
  which is exactly what a runtime writing to the board again after its stop hook fired produces. So
  `pulse` could say `dead` over a runtime the sweep kept holding, and the projection `pulse` read the
  claim through did not even carry the last activity time.

  The ordering rule now lives in one place, both sides call it, `pulse` reads the raw claim, and a
  stop at the same instant as the claim's last activity counts as outlived, matching the resume rule.

## v3.567.0 (2026-09-14)

### model-gateway 0.51.0 → 0.51.1

#### Fixes

- A streaming answer that dies mid-flight now ends instead of hanging (SQ-2855)
  When the gateway's worker died partway through streaming an answer, the client kept an open response that never completed: no error, no end, just a request that sat there. The supervisor now closes that connection, so Claude Code sees the stream break and can decide whether to ask again instead of waiting forever. A healthy stream is untouched.
- Test the shim's worker resend decision directly (SQ-2856)
  The shim's worker resend decision now has direct regression coverage for replaying to a replacement worker and returning 503 without replaying while the current worker remains alive.
- Gateway processes now shut down gracefully before forced termination (SQ-2869)
  The model gateway now requests a graceful shutdown and waits for its workers to exit before using forced termination as a last resort. This lets worker processes flush their V8 coverage and avoids interrupting normal gateway cleanup.

### sidequest 5.1.18 → 5.1.19

#### Fixes

- Recover stuck verify captures (SQ-2809)
  Full-suite verification now shares a repository slot across linked worktrees and clears dead capture owners.
- A dead launch frees its ticket in seconds instead of waiting out the backstop (SQ-2864)
  An executor that died before claiming used to hold its ticket far longer than it should, and both
  reasons were in the SubagentStop path.

  It arrived too late. Finding the attempt that just stopped meant reading every ticket in every
  project, which on a board of 28 projects and 5190 tickets cost 2.0 seconds of the 5 the host allows
  that hook when an agent dies mid-query, and grew with the board forever. The board now narrows the
  candidates in SQLite first, so the hook costs 238ms instead of 2307ms on that same board and stops
  caring how big the board gets. SubagentStart's binding got the same treatment, because that hook
  being cancelled is what causes the second problem.

  It often could not tell which attempt had stopped. SubagentStop carries the host's agent id but no
  name, so an attempt whose SubagentStart was cancelled before it recorded that id was unreachable by
  its own terminal hook: 36 such attempts on this board waited a median of 2 minutes and up to 3.2
  hours for someone to retire them by hand. The hook now reads the launch name out of the sidecar the
  host writes next to the agent's transcript, and uses it only when the id found nothing, so a stop
  that already matched keeps matching exactly as before. The declared hook timeout also stops asking
  for 10 seconds where the host waits 5.
- Add source CRAP delta measurement (SQ-2879)
  Add a rerunnable source-level CRAP report that merges coverage from direct TypeScript and compiled child-process execution, then gates only regressions from the merge base. The base defaults to `develop` so a branch is measured against what it actually forked from, and `--base` overrides it.

## v3.566.0 (2026-09-14)

### model-gateway 0.50.25 → 0.51.0

#### Features

- Gateway lifecycle controls now need a token, and proxy downloads are checksum-verified (PR-59)
  The local shim exposes /restart and /drain so the gateway can recover a stuck worker. Both used to accept any request that reached the loopback port, which means anything else running on the machine could restart your gateway or drain a worker out from under an in-flight request. They now require a token the supervisor generates for itself, and the request has to arrive on loopback with a matching Host header.

  The proxy binary download is also verified against its published checksum before anything is extracted. A mismatch is refused instead of unpacked.

  Thanks to zlDev for both halves and for the test fix.

#### Fixes

- Reliable gateway startup checks (SQ-2844)
  Give a started gateway its own health-check window so loaded Windows runners do not report a missing listener after one was found.
- Gateway no longer resends a request the worker already took (SQ-2846)
  The gateway shim runs a supervisor in front of a worker process, and the
  supervisor retried a request whenever its connection to the worker failed
  before an answer came back. It had no way to tell "the worker never got this"
  from "the worker got it, forwarded it upstream, and then the connection died",
  so it resent the body in both cases. The second case means a second inference
  billed to your ChatGPT subscription for a request you made once, and you would
  never see it: the client still gets exactly one response.

  The supervisor now tracks which worker took the body and only resends once that
  worker is gone. A worker that crashes or gets restarted still has its in-flight
  request replayed to the replacement, same as before.
- Lost shim worker requests now say what failed (SQ-2854)
  When the supervisor cannot deliver a request to its shim worker, its retryable
  503 now says that rather than looking like an upstream or authentication failure.
  If the worker accepted the body and its response was lost, the supervisor also
  records the worker, supervisor, and error in the lifecycle log for `doctor`.
- A lost worker connection no longer buys a second inference behind your back (SQ-2861)
  SQ-2846 stopped the gateway supervisor resending a request its worker had
  already taken, and answered 503 instead. That moved the duplicate rather than
  removing it: Claude Code treats 503 as retryable and resent the identical body
  on its own, measured here at five resends of one request, so the second
  inference still happened and you still paid for it.

  When a worker took the body and then went quiet, the shim now answers 503 with
  `x-should-retry: false`, which the client honours: measured at one attempt
  instead of six against the same status and body. You get one visible error
  saying the answer is gone and that a retry is a second inference, and you decide
  whether to resend. Nothing recovers that first answer, which is the honest
  outcome: once the request is upstream, the gateway cannot get it back and cannot
  un-bill it. Holding the worker's answer for collection would avoid the loss
  entirely and is filed separately.

  The supervisor also opens its own connection per request to the worker instead
  of reusing a pooled one. A pooled connection the worker closes at the same
  moment fails after the body is written even though the worker never read it, and
  that is indistinguishable from a worker that took the body: measured four
  requests over one socket, so three of four hiccups would have been reported as
  unrecoverable and refused a retry they should have got.
- A finished Codex compaction is no longer re-run when its terminal frame is lost (SQ-2867)
  A compaction stream that delivered the whole summary and an `end_turn` stop reason but lost only the
  `message_stop` frame used to be re-inferred, so the largest request in the session was paid for twice and the
  finished summary was thrown away. The gateway now treats the generation as finished when the model says so:
  an `end_turn` or `stop_sequence` stop reason with no content after it and no content block left open, or the
  `message_stop` frame itself. It closes the client's turn with a `message_stop` of its own when that frame was
  lost.

  Stop reasons that truncate (`max_tokens`, `refusal`, `pause_turn`, `tool_use`, and anything unrecognized)
  still re-run the compaction, as does an upstream error frame after the stop, so a truncated summary is never
  delivered as a complete one. A stream that contradicts its own stop reason is never counted as a success, so
  it cannot clear an attributed 429.
- Delivered compactions report completed after a late socket abort (SQ-2870)
  When the gateway had already received and delivered a completed compaction, a later upstream socket abort could still label its route diagnostic as `aborted`. Completed compactions now retain their completed diagnostic outcome. Removed the unused compaction implementation left in the command process after compaction handling moved to the request worker.

### sidequest 5.1.17 → 5.1.18

#### Fixes

- A removed worktree or a replayed session end no longer frees a live executor's claim (SQ-2862)
  Two things could hand a ticket to a replacement executor while the original was
  still working on it, and both came from treating a fact as proof of something it
  never showed.

  The first was a missing checkout. If an isolated executor's worktree stopped
  existing, the claim sweep freed the ticket on the spot. People assumed the
  filesystem protected this, because a process holding a directory as its working
  directory blocks removal on Windows. Claude's native agents are loops inside the
  session process and hold no directory, so `git worktree remove --force` succeeds
  under a working executor and its runtime carries right on writing. Sidequest's
  own sweep never removes a checkout whose ticket is claimed, so any removal under
  a live claim is unsanctioned by definition. A gone checkout now reports nothing
  about liveness.

  The second was the session id. The SessionEnd hook released every claim
  registered to the id it was handed, and stamped a durable `died` record on the
  dispatch. Nothing in that payload binds the id to a live session: there is no
  generation, nonce or owning pid, two of the event's own reasons (`clear`,
  `resume`) fire while the process keeps running, and there is no way to ask
  whether an id is still in use. So the assertion was replayable, and a replay
  freed live work and left behind a death record that reads as observed forever.
  `reconcile` now forgets the session's claim registrations and reports which
  claims it left held, without releasing any of them.

  The cost is slower recovery in the cases that no longer have evidence. An
  executor whose checkout was removed, and one whose session genuinely ended
  mid-turn, used to be recovered instantly and now wait for the unobserved-death
  backstop at 24 hours (1 hour for a hand claim with no dispatch). Everything with
  real evidence is unchanged and still instant: a durable died or stopped outcome
  from that runtime's own terminal record frees the claim immediately, whether or
  not its checkout still exists. Recovering a live executor's work costs far more
  than a ticket waiting, so that is the right way round.

  Worth knowing if you lean on that backstop: both windows are exclusive, so the
  first release is a moment past them rather than exactly on them, and the
  24-hour one does not check whether the executor is alive. An executor that runs
  that long without writing anything to the board loses its claim, same as before
  this change. Long work should keep leaving a trail.
- Opening the board no longer queues a hook behind a board writer (SQ-2876)
  Every Sidequest hook opens the board database, and opening it used to take the
  write lock whether or not there was anything to write. A hook that only reads
  would queue behind whichever writer held the lock, and Claude Code kills a hook
  at ten seconds, so a busy moment could take a read-only hook down with it.

  Opening a database already at the current schema is now read-only and takes no
  lock at all, so those hooks no longer wait on writers.

  A store that is behind still migrates, and that genuinely needs the lock. It
  gets its own longer budget rather than the short one a hook has to live inside:
  a migration runs once per store, in a process doing real work, and refusing
  early there just leaves you without a usable board. On a large store the v7
  migration holds the lock for around ten seconds, which the migration budget
  covers and a hook budget would not.

## v3.565.0 (2026-09-13)

### model-gateway 0.50.24 → 0.50.25

#### Fixes

- Fix Codex sign-in guidance (SQ-2839)
  Codex authentication failures now show the model-gateway login command that works on this install.
- Stable Model Gateway commands (SQ-2840)
  Use `~/.claude/model-gateway/model-gateway.js` for gateway commands so they keep working across plugin upgrades.

### sidequest 5.1.16 → 5.1.17

#### Fixes

- Retire expired bound attempts (SQ-2834)
  `--retire-only` now accepts expired, bound-but-unclaimed dispatch attempts, matching recovery evidence. Immediate API-failure recovery remains unresolved.

## v3.564.0 (2026-09-13)

### model-gateway 0.50.23 → 0.50.24

#### Fixes

- Safe compaction stream diagnostics (SQ-2822)
  Add privacy-safe diagnostics for Codex compaction stream outcomes.

### sidequest 5.1.15 → 5.1.16

#### Fixes

- Protected-branch release publication and a provable sync-back waiver (SQ-2829)
  Releasing is three explicit steps: `cut.mjs --prepare` builds the window on a release branch from `develop`, a promotion PR carries it to `main`, and `finalize.mjs` tags the exact merged `main` commit it validated, with the target named explicitly and no override for a failed Test run, a comparison other than the first parent, or a publish branch that moved while it was validating. Direct publication of `main` now needs `--direct-publish` and is never used here. The release guard requires a real version move from a PR into `main`.

  It also recognises the `main` → `develop` sync-back from the forge's repository and ref metadata rather than a branch name, and then proves the waiver instead of inferring it. The publish ref is pinned to one commit, and a release-owned path is waived only where the PR's resulting tree holds exactly the entry that commit published: same content and same mode, or absent on both sides. Different content, a different mode, a path only one side has, an entry that is not an ordinary file, and a tree git cannot read all keep the ordinary fragment requirement, so an edit riding the sync merge commit no longer collects the waiver. Build the sync as a plain merge of `main` into a branch off `develop` and amend nothing on top; the refusal names the path, the reason, and the two remedies.

## v3.563.0 (2026-09-12)

### model-gateway 0.50.22 → 0.50.23

#### Fixes

- Correct the README's account of gateway ownership checks (SQ-2813)
  The plugin README described the pre-elevation ownership rule and a `stale pid file` diagnostic that is never printed. It now matches what cleanup actually does, including the Windows case where a hidden command line means the process is probably elevated.
- Stop the shim leaking a listener per keep-alive request (SQ-2814)
  The shim registered a telemetry cancel listener on the connection socket once per request. Claude Code keeps that connection open and sends many requests down it, so the listeners piled up for the life of the connection, flooded `shim.log` with `MaxListenersExceededWarning`, and held every request's telemetry closure in memory until the client disconnected. The per-response listener already covers a connection dropped mid-response, so the socket registration is gone.

### sidequest 5.1.14 → 5.1.15

#### Fixes

- Detect stale Sidequest servers (SQ-2807)
  Dispatch now refuses stale serving builds, warns when the server is newer, and includes the serving version in refusal results.
- Close serving-build guard gaps (SQ-2817)
  Dispatch compatibility now retries transient install reads and refuses unreadable or build-metadata-drifted serving builds.

## v3.562.0 (2026-09-12)

### model-gateway 0.50.21 → 0.50.22

#### Fixes

- Preserve verified gateway PID records across Windows elevation boundaries (SQ-2810)
  Model Gateway now recognizes a recorded process by its matching start time when Windows hides its command line, retains that record, and reports failed cross-elevation stops instead of claiming they worked.
- Say whether a Claude alias pin was detected or is the shipped fallback (SQ-2811)
  `doctor` and `pin` now name where each Claude alias pin came from, so a value probed against your CLI no longer looks identical to a shipped fallback that was never detected for it.

### quartermaster 0.10.1 → 0.10.2

#### Fixes

- Check plugin recommendations against current reality (SQ-2803)
  Quartermaster checks current plugin status and reported experience before it proposes an install.
- Stop retiring proposals the user never rejected (SQ-2812)
  A recorded rejection now only silences the project it was recorded in, instead of every project on the machine, and the skills say plainly that `rejected` records the user saying no to something they were actually shown, never Quartermaster's own decision not to raise it. A plugin from a marketplace you have not added yet is proposed with its `marketplace add` command rather than dropped as uninspectable.

### sidequest 5.1.13 → 5.1.14

#### Fixes

- Snapshot child failures no longer get told to retry as if the project were unreadable (SQ-2801)
  A dispatch that could not snapshot a project because the filesystem-snapshot
  child process failed to run, exited non-zero, or printed a result that could
  not be parsed used to get the same "could not snapshot ... Retry dispatch
  after the project is readable" message as a genuinely unreadable project.
  That advice was wrong for all three child-failure cases, since retrying
  reproduces the identical refusal. The refusal now names which of the four
  cases actually happened (child could not run, exited non-zero, printed an
  unparseable result, or the project is genuinely unreadable), including the
  exit status and a bounded stderr excerpt when the child ran and failed. The
  genuinely-unreadable-project wording is unchanged.

## v3.561.0 (2026-09-12)

### sidequest 5.1.12 → 5.1.13

#### Fixes

- End the non-Git snapshot hang on cloud-synced files (SQ-2799)
  A non-Git project whose files live under OneDrive or another sync client could still hang dispatch forever: the snapshot's ten-second clock was only checked between files, and a single read of a files-on-demand placeholder never returns. The snapshot now runs in a separate process that gets killed when the clock runs out, so the refusal always arrives, and it names the file the read hung on plus the recourse (initialize a git repository, or point the board at a local directory no sync client mirrors). Baseline digests are unchanged.
- Speed up sidequest full-suite Windows tests (SQ-2800)
  Reduce oversized fixture populations and report full-suite phase timing in GitHub Actions summaries.

## v3.560.0 (2026-09-12)

### model-gateway 0.50.20 → 0.50.21

#### Fixes

- Stabilize the discovery-cache auth test (SQ-2794)
  Make the discovery-cache auth test deterministic when a loaded Windows runner slows port-ownership probes.
- Name the port-ownership probe budget failure (SQ-2796)
  Tell users when a bounded port-ownership probe ran out of time and where to override its budget.
- Pin the Windows detached launch against job-object close-kill (SQ-2798)
  Measured whether the gateway's Windows detached launch survives its caller being
  killed inside a job object. It does: the WMI-created supervisor outlives a job
  armed with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, while a plain
  `spawn({detached:true})` child dies with it. The regression test now reproduces
  that close-kill instead of calling `TerminateJobObject`, so it fails if the
  launch path ever drops WMI.

### quartermaster 0.10.0 → 0.10.1

#### Fixes

- Find desktop-installed Claude Code (SQ-2791)
  Toolshed updates now find Claude Code installed by the Windows desktop app when it is not on PATH, and report failed updates without false reload advice.

### sidequest 5.1.11 → 5.1.12

#### Fixes

- Guard marketplace-only release windows (SQ-2787)
  Sidequest now blocks dispatches from local release commits that carry only the marketplace tag.
- A reused singleton gate capture has to prove the committed content (SQ-2789)
  Assembling a single-ticket wave used to re-run the ticket's pinned verifier against the
  candidate's own worktree, even though that candidate already carries an authoritative
  verify-capture from submit. Across the last 12 delivered tickets that duplicated 688.9s of
  1350.6s of total gate time, averaging 55s per ticket. Singleton admission now reuses that
  capture, and the gate says so in its evidence.

  The capture only stands in for the candidate when it proves the candidate's committed content.
  A capture used to bind to nothing but the verify cwd's HEAD, so one taken over uncommitted edits
  was indistinguishable from one taken at the committed content: a run over a passing edit that was
  never committed could admit a failing candidate. The wrapper now records whether that cwd had any
  uncommitted changes, and reuse requires the recorded proof. A capture from a dirty worktree, and
  any capture recorded before this change, is never reused: the gate provisions a worktree and runs
  the command as before.

  A capture for another commit, a candidate with no capture, and every multi-ticket wave still run
  the command. The merged-tree gate at delivery is unchanged: it is the only run that observes the
  tree that ships.
- Recover dead pre-runtime dispatches (SQ-2793)
  Recover abandoned pre-runtime dispatch attempts without weakening protections for bound or claimed work.
- Explain unavailable dispatch bindings (SQ-2797)
  Explain whether a worktree binding failed on session, worktree, or project facts.

## v3.559.0 (2026-09-12)

### Repository

- Roll back failed local release cuts (SQ-2775)
  A failed pre-push cut now resets its release commit and removes its local tags,
  so a doomed release window cannot remain in the checkout. Manual fallback uses
  `git update-ref -d refs/tags/<tag>` when automatic rollback itself fails.
- Let release fragments declare repository-only work (SQ-2779)

### model-gateway 0.50.19 → 0.50.20

#### Fixes

- Reap model-gateway test proxy fixtures before cleanup (SQ-2760)
  Model-gateway isolation tests now reap observed proxy and worker processes before removing temporary homes.
- Use pure sibling version checks (SQ-2768)
  Use the pure sibling version comparison without spawning a shim or copying plugin trees.
- Repair gateway project identity attribution (SQ-2783)
  Gateway usage keeps compatibility with older project-name IDs while resolving transcript labels from the repository root for dashboard attribution.
- Canonicalize gateway repository labels (SQ-2785)
  Gateway usage now canonicalizes repository roots so labels agree with Observability hooks through links and Windows path-casing variants.

### observability 0.7.30 → 0.7.31

#### Fixes

- Use canonical IDs for native telemetry (SQ-2750)
  Project telemetry now sends the repository SHA-256 identity as `project.id` and its sanitized name as `project.name`; dashboards keep matching legacy name-labelled samples until telemetry is re-enabled.
- Repair gateway project identity attribution (SQ-2783)
  Gateway usage keeps compatibility with older project-name IDs while resolving transcript labels from the repository root for dashboard attribution.

### sidequest 5.1.10 → 5.1.11

#### Fixes

- Wave and integration refusals now name the recovery for a rewound baseline (SQ-2770)
  When a candidate's recorded baseline is no longer reachable from the integration
  target, redispatching cannot recover it: the work is already verified against a
  revision the branch rewound past. Both refusal surfaces said "redispatch against
  the current base" anyway. They now say what actually works, which is a hand merge
  onto the current target, a re-gate, and `groomClose` with `deliveryCommit`.
- Dispatch refuses to baseline on an unpublished release tip (SQ-2777)
  A release cut tags its commit before it runs the release suites and only pushes
  once they pass, so for the length of that run local main sits on a tip that may
  still be rewound. A dispatch prepared there handed the executor a checkout forked
  from that commit, and after the rewind the candidate's submission range came back
  as [release commit, candidate] and failed `outside_scope`. Preparation now refuses
  while the baseline carries the annotated release tag set (the marketplace
  `v<version>` tag plus at least one `<plugin>-v<version>` tag) and is not yet on the
  remote branch, naming the tags and the teardown. An ordinary unpushed local commit
  carries no such tags and still baselines local main exactly as before.

## v3.558.0 (2026-09-11)

### model-gateway 0.50.18 → 0.50.19

#### Fixes

- Enforce repository consent before telemetry capture and export (SQ-2511) [`4e97b71`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4e97b719442209d2d175f36aed56c96ccddfbac1)
- Repair telemetry consent boundaries (SQ-2753)
  Keep denied repository telemetry out of gateway attribution and retain denied hook rows until their repository opts in again.
- Make the observer outbox the only gated log export (SQ-2756)
  The Collector no longer has a `logs/sink` pipeline, so a log record reaches a configured sink only through the observer's outbox, where the repository opt-in gate lives. `traces/sink` and `metrics/sink` are unchanged and stay outside that gate. The two dashboard panels that read the raw `service_name="codex-gateway"` stream, "Gateway errors and throttles" and "Gateway records, 5m", are re-pointed at `service_name="workbench-observer"` filtered on the gateway event names rather than dropped; the error panel now counts the observer's `throttled`, `client_error`, and `server_error` statuses instead of matching error text.

  A denied session now leaves a `consent_denial` row (session id and timestamp, nothing else) so the denial survives an observer restart instead of being undone when the session map is warmed from stored hook history. It clears when the same session next produces an accepted hook observation carrying identity, and it is pruned with the existing retention delete.

  A gateway record names its project by directory name, never by canonical ID, so the observer now treats a raw `project_id` as identity only when it is already a canonical hex ID, and otherwise accepts it only when it matches the name mapped to that session. Accepted cost: a session whose working directory is a subdirectory of the repository root resolves a different name than the hook's repository-root name, so its gateway usage is denied rather than attributed. That is the fail-closed direction.
- Keep proxy updates under supervisor ownership (SQ-2765)
  Proxy version updates now let the running shim supervisor restart the proxy.

### observability 0.7.29 → 0.7.30

#### Fixes

- Enforce repository consent before telemetry capture and export (SQ-2511) [`4e97b71`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4e97b719442209d2d175f36aed56c96ccddfbac1)
- Repair telemetry consent boundaries (SQ-2753)
  Keep denied repository telemetry out of gateway attribution and retain denied hook rows until their repository opts in again.
- Make the observer outbox the only gated log export (SQ-2756)
  The Collector no longer has a `logs/sink` pipeline, so a log record reaches a configured sink only through the observer's outbox, where the repository opt-in gate lives. `traces/sink` and `metrics/sink` are unchanged and stay outside that gate. The two dashboard panels that read the raw `service_name="codex-gateway"` stream, "Gateway errors and throttles" and "Gateway records, 5m", are re-pointed at `service_name="workbench-observer"` filtered on the gateway event names rather than dropped; the error panel now counts the observer's `throttled`, `client_error`, and `server_error` statuses instead of matching error text.

  A denied session now leaves a `consent_denial` row (session id and timestamp, nothing else) so the denial survives an observer restart instead of being undone when the session map is warmed from stored hook history. It clears when the same session next produces an accepted hook observation carrying identity, and it is pruned with the existing retention delete.

  A gateway record names its project by directory name, never by canonical ID, so the observer now treats a raw `project_id` as identity only when it is already a canonical hex ID, and otherwise accepts it only when it matches the name mapped to that session. Accepted cost: a session whose working directory is a subdirectory of the repository root resolves a different name than the hook's repository-root name, so its gateway usage is denied rather than attributed. That is the fail-closed direction.

### quartermaster 0.9.4 → 0.10.0

#### Features

- Reopen resupply offers on strong new evidence (SQ-2762)
  Preserve evidence after declined rounds and back off consecutive declines.

### sidequest 5.1.9 → 5.1.10

#### Fixes

- Provision candidate wave gates (SQ-2527)
  Wave verification now provisions configured dependency paths and worktree setup in a candidate worktree before the gate runs.
- Redispatch after a failed continuation spawn no longer locks the ticket (SQ-2537)
  A continuation dispatch resumes the checkout an earlier attempt retained, so it never
  creates one of its own. When such a spawn died in the WorktreeCreate hook before any
  executor ran, `dispatch --recovery-evidence` refused the exact retirement the previous
  refusal had prescribed, and the ticket sat until the one-hour claim-idle backstop. The
  retry gate now ignores a cleanup refusal about a checkout this attempt never created;
  the retained checkout and its commits stay untouched. A checkout the attempt reserved
  itself still blocks the retry. Repeating the evidence command on an already-retired
  attempt now says so and points at plain `dispatch`, and the PreToolUse Agent hook
  refuses an `isolation` field added to a continuation spawn, naming the retained
  checkout, before the harness can fail on it.
- A claim-token-bound candidate can pass its bound review again (SQ-2763)
  A dispatch that binds through its claim token, which is what a continuation does, never records a harness agent id. Review provenance demanded one on both sides, so any candidate submitted by such an executor became permanently unintegrable the moment it carried a bound review: `integrate`, manual delivery with `deliveryCommit`, `groomClose` with `integration:true`, and `supersede_submission` all refused, and the refusal named no way out.

  Provenance now resolves an identity from what the terminal attempt already recorded, and it treats the two sides differently. On the candidate side, the hook-bound agent id when there is one, otherwise the dispatch token prefix and agent name that a proven claim-token binding stamps at bind time. On the review side, only the hook-bound agent id: a token plus a launch-stamped name authenticates a dispatch, and one runtime can hold several of those, so it cannot show that a reviewer is a different runtime. A review that never bound a runtime still refuses with `agent_identity_missing`.

  The independence check still fails closed, refusing with `shared_agent_identity` whenever the candidate and its review have any identity component in common; session id is deliberately not compared, because fan-out siblings legitimately share one.

  The `candidate_review_required` refusal now says which side recorded no identity, what an identity is, how to inspect both attempts, the three real recoveries, and that the manual and `groomClose` routes enforce the same check rather than escaping it.
- Bound non-Git dispatch snapshots (SQ-2764)
  Non-Git projects now refuse an oversized or slow filesystem snapshot instead of leaving dispatch stuck. The refusal names the exceeded path, byte, or time cap and tells you to initialize a git repository or point the board at a smaller directory. Snapshots that stay within the caps keep their existing baseline digest.
- Shorten SQLite lock diagnostic test (SQ-2766)
  Reduce the SQLite lock diagnostic test timeout while preserving retry diagnostics coverage.
- Fix the always-red four-concurrent-Stop-hooks test (SQ-2771)
  The Stop-cascade hook test read an observability spool file that was never
  written. Observability capture has been consent-gated for a while now, and the
  test's fixture board was never opted in, so the hook correctly wrote nothing and
  the read blew up with ENOENT on every run, on every platform. The fixture now
  opts itself in, so the test measures what it claims to measure.
- A reviewer has to bind a runtime, not just hold a second dispatch token (SQ-2772)
  Review provenance treated a dispatch token prefix plus the agent name a launch stamps as a runtime identity on both sides of the candidate gate. It is not one. A token and a launch name authenticate a DISPATCH, and one parent runtime can hold several: dispatch the source, let it claim through its own token without ever binding, submit, then dispatch a differently named sibling that binds the same way and closes as the review. Two distinct token/name pairs, one physical process, and the gate returned `ok`.

  The rule is now asymmetric, matching what each credential actually proves. Terminal attempts record their `bindSource`, so provenance can tell a real claim-token binding from an attempt that merely never bound. The side that submitted the candidate may still fall back to a proven claim-token binding's token prefix and agent name, which is what keeps continuation-submitted candidates integrable. The reviewing side needs the hook-bound agent id and nothing else stands in, because only the harness-reported `agent_id` names a runtime.

  Consequence worth knowing: a review that raced past the identity hook is refused again with `agent_identity_missing`, and any candidate whose bound review closed that way stays blocked until the review is re-dispatched on a host whose PreToolUse hook reports `agent_id`. A missing lifecycle record is cheaper than a gate that admits self-review. The `candidate_review_required` refusal now names which side failed, what that side's proof has to be, and the recovery for each.
- Candidates submitted before bind sources were recorded can integrate again (SQ-2773)
  Terminal attempts only started recording `bindSource` in SQ-2772, so every candidate submitted before that reads as one that never bound a runtime at all. Review provenance returned `agent_identity_missing` for those rows forever, and integrate, manual delivery and groomClose all refused work that was already merged and green on main, with two more tickets stuck behind it waiting to supersede.

  Nothing was actually missing. `boundAt` has always recorded that a bind happened, and the only writer that sets it without an agent id is the claim token, so a pre-SQ-2772 attempt carrying `boundAt` and no `agentId` bound through its dispatch token. Provenance now reads that record when, and only when, the attempt carries no `bindSource` key at all. Every attempt the current writer appends carries the key, null included, so a live dispatch can never take this path and nothing on the board is rewritten.

  The reviewing side is untouched: it still needs the hook-bound agent id, so a same-session sibling pair holding two claim tokens refuses exactly as SQ-2772 made it. What changed on the refusal is the wording. `agent_identity_missing` on the submitting side now says the attempt recorded no binding at all, that an older attempt would have resolved through its recorded bind time, and that re-dispatching is the only route, instead of reading like something a retry would fix.
- Continuation isolation refusal test matches the checkout path the board canonicalized (SQ-2774)
  Fixed a Windows CI test failure in the continuation isolation refusal check. The test built its expectation from the raw temp path, but on a runner whose temp directory carries an 8.3 short name (`C:\Users\RUNNER~1\...`) that never matches the refusal message, which names the checkout as the board canonicalized it (`c:\users\runneradmin\...`). Case-insensitive matching covered the case difference and not the short-versus-long form. The test now canonicalizes the fixture path the same way the board does before matching.

## v3.557.0 (2026-09-11)

### model-gateway 0.50.17 → 0.50.18

#### Fixes

- Avoid concurrent gateway telemetry fixture port races (SQ-2539)
  Bind gateway telemetry fixtures on OS-assigned ports so concurrent suites cannot race on a closed probe port.
- Attribute gateway usage to Sidequest tickets (SQ-2749)
  Sidequest dispatch markers now carry their ticket ref so gateway usage and derived records can be attributed to the originating ticket.

### quartermaster 0.9.3 → 0.9.4

#### Fixes

- Ignore harness messages in correction signals (SQ-2494)
  Quartermaster no longer treats leading harness task notifications or system reminders as user corrections.
- Refresh plugin versions after reload (SQ-2536)
  Reloading plugins now refreshes their loaded-version records, so stale reload warnings stop after a successful reload.

### sidequest 5.1.8 → 5.1.9

#### Fixes

- TaskStop guidance covers already-exited background executors (SQ-2535)
  TaskStop guidance in SKILL.md, the SessionStart orchestrator context, and references/orchestration.md
  now says TaskStop only applies to a still-registered teammate; a `No task found` or `not running
  (status: completed)` reply means it already exited and needs no retry or investigation.
- Refresh plugin versions after reload (SQ-2536)
  Reloading plugins now refreshes their loaded-version records, so stale reload warnings stop after a successful reload.
- Refuse a cross-project isolated dispatch instead of handing back an unusable spawn (SQ-2570)
  An isolated worktree is created by the spawning session's WorktreeCreate hook, and that hook resolves the board from its own checkout. Dispatching a worktree ticket for a different registered project therefore returned a normal spawn spec whose lease refused creation with `dispatch_binding_unavailable`, and the executor died before it started. Dispatch now refuses that up front and names sharedTree:true as the way through. The hook's own refusals say which board they searched and what to do next, and a creation that finds only a prepared dispatch for its session reports `dispatch_launch_unrecorded` instead of looking like a missing dispatch.
- Preserve pre-edit verification failure evidence (SQ-2577)
- Report worktree sweep classification progress (SQ-2674)
  Show live worktree classification progress without changing safe cleanup eligibility.
- Resolve overlapping candidates with different pinned verifiers (SQ-2688)
  Guide verified manual delivery when overlapping candidates use different pinned verifiers.
- Verify capture says which command it refused (SQ-2713)
  A refused verification capture printed only `capture=unrecorded reason=...`, so an executor could not see whether its command or the pinned one differed and could only retry the same run. The wrapper now prints the store's refusal message, which names the pinned and captured commands side by side.
- Negative controls declare their failure kind (SQ-2731)
  The negative-control guard no longer guesses the failure class from comment prose, which refused truthful evidence that merely mentioned an ImportError or a collection error. The marker line now carries `failure-kind=assertion`, `failure-kind=import`, or `failure-kind=collection`; a missing or unknown value refuses with `negative_control_failure_kind_required`.
- Changed test names match runtime reports (SQ-2746)
  Sidequest now decodes quoted test-name escapes before checking negative-control reports, so names containing apostrophes, quotes, backticks, or backslashes match the runtime result. Template-literal names with substitutions are skipped because no fixed runtime name exists.
- Forbid raw parent-repo scratch worktrees and node_modules junctions in executor guidance (SQ-2747)
  Every generated executor now tells agents never to create a raw scratch git worktree inside the parent repo, and never to junction or symlink node_modules from an existing install into an ad-hoc checkout — removing such a checkout with `git worktree remove --force` can delete the junction target's contents. Use an isolated local fixture clone or the registered WorktreeCreate provisioning path instead.
- Attribute gateway usage to Sidequest tickets (SQ-2749)
  Sidequest dispatch markers now carry their ticket ref so gateway usage and derived records can be attributed to the originating ticket.
- Candidate overlap refuses on real changed paths, not shared declared directories (SQ-2752)
  Wave assembly refused `candidate_overlap` whenever another pending candidate merely
  DECLARED a directory the participant had changed a file in. Two tickets declaring
  `plugins/sidequest/lib` and `plugins/sidequest/test` blocked each other even when they
  changed completely different files, so every pending candidate blocked every other one.
  The check now intersects both candidates' recorded changed paths, and the refusal lists
  only the files they both actually changed.

## v3.556.0 (2026-09-11)

### model-gateway 0.50.16 → 0.50.17

#### Fixes

- Refuse unsupported thread continuations (SQ-2741)
  Model Gateway now refuses Codex and Grok thread continuations locally, so supported clients can retry with full message history instead of losing context.

### quartermaster 0.9.2 → 0.9.3

#### Fixes

- Keep resupply offers current for active sessions (SQ-2740)
  Count current-project transcript metadata so resupply can become due after sessions that do not end cleanly.

## v3.555.0 (2026-09-11)

### quartermaster 0.9.1 → 0.9.2

#### Fixes

- Preflight Claude Code before Toolshed updates (SQ-2732)

## v3.554.0 (2026-09-11)

### quartermaster 0.9.0 → 0.9.1

#### Fixes

- Block bare PowerShell suggestions (SQ-2727)
  Quartermaster no longer automatically suggests or writes bare PowerShell permissions.

### sidequest 5.1.7 → 5.1.8

#### Fixes

- Exclude skipped and neutral runs from CI failure alerts (SQ-2726)
  The board watch's CI alert no longer reports a `skipped` or `neutral` GitHub Actions run as a failure. A head with only skipped/neutral runs can still surface as unchecked, since only a completed success run proves the head is checked.
- Clarify verdict outcome as candidate-addressed (SQ-2728)
  The `verdict` tool schema, CLI `--outcome` guidance, and orchestration reference now state plainly that a bound candidate review's outcome describes the CANDIDATE, not agreement with the reviewer's prose: `rejected` confirms the candidate must not ship, `accepted` approves the candidate, and `inconclusive` approves nothing. A finalized `accepted` cannot be reversed by another verdict. This clarifies the contract (GitHub #54 / SQ-2722); it does not add a correction path for a mistaken `accepted`.

## v3.553.0 (2026-09-11)

### sidequest 5.1.6 → 5.1.7

#### Fixes

- Repair remote landed-proof reads (SQ-2720)
  Remote-mode landed proof now resolves the frozen remote-tracking ref even when a tag shadows its short upstream name, and grooming checks that required ref before optional local proof. Delivery remains local integration plus verification, with no board fetch or push.

## v3.552.0 (2026-09-10)

### live-rules 2.10.5 → 2.11.0

#### Features

- Deliver startup live rules to native subagents (SQ-2709)
  Startup-scoped live rules now reach native subagents once at SubagentStart, under a per-subagent ledger that leaves the parent session's ledger alone.

### quartermaster 0.8.1 → 0.9.0

#### Features

- Retire Whittle into Quartermaster's clean-code baseline (SQ-2710)
  Quartermaster setup now seeds the clean-code baseline as its single policy home, and the Whittle plugin is retired.

#### Fixes

- Strip Whittle to its Claude Code integration (SQ-2708)
  Stale third-party notices are dropped from Sidequest and Quartermaster, and Quartermaster setup no longer offers a separate clean-code plugin.

### sidequest 5.1.5 → 5.1.6

#### Fixes

- Strip Whittle to its Claude Code integration (SQ-2708)
  Stale third-party notices are dropped from Sidequest and Quartermaster, and Quartermaster setup no longer offers a separate clean-code plugin.

## v3.551.0 (2026-09-10)

### model-gateway 0.50.15 → 0.50.16

#### Fixes

- Pin POSIX process probe locale (SQ-2702)
  Process ownership probes now use a stable POSIX locale without changing your global settings.
- Qualify RC compatibility transport and eligibility guidance (SQ-2704)

### sidequest 5.1.4 → 5.1.5

#### Fixes

- Preserve dispatch tokens on transaction rollback (SQ-2698) [`2a344c6`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2a344c60dea3e4bb2f550fa5060a9eb9cfd9fc78)

## v3.550.0 (2026-09-10)

### sidequest 5.1.3 → 5.1.4

#### Fixes

- Keep ticket attachments after failed deletion (SQ-2694)
  Keep ticket attachments when a database rollback prevents ticket deletion.

## v3.549.0 (2026-09-10)

### sidequest 5.1.2 → 5.1.3

#### Fixes

- Route effective readonly ticket overrides (SQ-2649)
- Preserve source wave invalidation (SQ-2655)
  Sidequest preserves submitted filesystem-snapshot candidates when mismatched source-revision wave baselines refuse assembly.
- Align submission fixtures with per-ticket delivery targets (SQ-2690)
  Submission test fixtures now tell the board about the scratch branch they deliver onto instead of fabricating a delivery target object, so the suite stays correct once integration resolves each ticket's delivery target from recorded board/ticket configuration rather than the caller-supplied target.

## v3.548.0 (2026-09-10)

### sidequest 5.1.1 → 5.1.2

#### Fixes

- Validate sibling delivery integrity (SQ-2670)
  Refuse a working-tree delivery closeout when a completed sibling's recorded handoff no longer matches the shared checkout.

## v3.547.0 (2026-09-10)

### model-gateway 0.50.14 → 0.50.15

#### Fixes

- Normalize legacy context failures (SQ-2681)
  Model Gateway now classifies legacy upstream context-window errors as client request-too-large responses before recording Codex readiness and route telemetry.

## v3.546.0 (2026-09-10)

### quartermaster 0.8.0 → 0.8.1

#### Fixes

- Report host policy blocks without inventing permission provenance (SQ-2682)
  Clarify that permission-rule is a host policy label, not permission-rule provenance.

## v3.545.0 (2026-09-10)

### model-gateway 0.50.13 → 0.50.14

#### Fixes

- Document Desktop's Anthropic-only Gateway model limitation (SQ-2683)
  Documented that installed Claude Desktop 1.49585.0's native Gateway configuration validates
  every model ID client-side and rejects any `gpt`/`codex`/non-Anthropic family marker before it
  reaches the picker or a session, even when the endpoint is correctly wired and there is no
  forced `ANTHROPIC_BASE_URL` override. Only a genuinely Anthropic-backed route works there. No
  disguise alias, binary patch, credential/auth substitution, or workaround is supported; the
  Claude Code CLI remains the verified path for Codex/Grok gateway models. This is version-specific
  and can be revisited if a future Desktop release removes the model-family filter.

## v3.544.0 (2026-09-10)

### model-gateway 0.50.12 → 0.50.13

#### Fixes

- Normalize legacy gateway cache through canonical model-window policy (SQ-2675)
  Fix the legacy gateway model-cache cleaner stripping the `[1m]` alias suffix from every owned row unconditionally. It now normalizes each row through the same canonical model-window policy the discovery cache already uses, so a row keeps or gains `[1m]` correctly based on its actual advertised context window instead of always losing it.

## v3.543.0 (2026-09-10)

### model-gateway 0.50.11 → 0.50.12

#### Fixes

- Emit canonical gateway route spans for failure reporting (SQ-2640)
  Use canonical route span names so failed Codex requests reach observability with their terminal status.
- Keep timed-out ownership inspection unknown (SQ-2645)
  Prevent a timed-out process inspection from treating a live listener as unowned.
- Give Windows ownership probes their measured lookup budget (SQ-2668)
  Windows `Win32_Process` ownership lookups measure ~1.8-2.4s even on keyed
  queries, so the shared 2-second `CODEX_GATEWAY_PROBE_TIMEOUT_MS` default left
  no room for the two-attempt retry in `resolvePortOwner` and produced
  false `owner-unknown` results. Windows now defaults to 8 seconds; other
  platforms keep 2 seconds. An explicit `CODEX_GATEWAY_PROBE_TIMEOUT_MS`
  override still wins on every platform.

## v3.542.0 (2026-09-10)

### model-gateway 0.50.10 → 0.50.11

#### Fixes

- Correct subagent gateway routing guidance and document the invocation limit (SQ-2633)

## v3.541.0 (2026-09-10)

### model-gateway 0.50.9 → 0.50.10

#### Fixes

- Use an ephemeral health port in wiring tests (SQ-2627)

## v3.540.0 (2026-09-10)

### model-gateway 0.50.8 → 0.50.9

#### Fixes

- Verify RC bindability before changing hosts (SQ-2625)
  RC compatibility now checks bindability in the running supervisor, activates its listener without restarting the gateway, and refuses unknown or unavailable capability before hosts changes. Failed enablement conditionally restores its own hosts bytes while preserving observed external edits. Wiring synchronization reports verified settings after legacy migration; inherited environment-only compatibility remains process-limited. CLI regression fixtures isolate project settings.

## v3.539.0 (2026-09-09)

### model-gateway 0.50.7 → 0.50.8

#### Fixes

- Observe sibling replacement after ensure completes (SQ-2616)

## v3.538.0 (2026-09-09)

### model-gateway 0.50.6 → 0.50.7

#### Fixes

- Bound gateway test-file concurrency to prevent CIM saturation (SQ-2615)

### sidequest 5.1.0 → 5.1.1

#### Fixes

- Keep Sidequest guidance within its load budget (SQ-2601)
  Remove repeated ticket-authoring guidance and tighten existing wording while preserving the planning, inline-work and safety boundaries. The existing skill-size limit stays unchanged.

## v3.537.0 (2026-09-09)

### model-gateway 0.50.5 → 0.50.6

#### Fixes

- Confirm gateway health before proxy recovery (SQ-2549)
- Preserve user wiring during settings migration (SQ-2586)
- Keep unconfirmed gateway ownership out of lifecycle changes (SQ-2602)
- Preserve full gateway process commands in narrow terminals (SQ-2607)
- Replay reviewed Codex schema adapter (SQ-2608)
  Replay the independently reviewed bounded Codex schema compatibility adapter with a fresh executor submission.
- Clarify forced host gateway guidance (SQ-2611)
- Isolate user-wiring test from invoking checkout (SQ-2612)
  Isolate the RC compatibility user-wiring test from project-local settings in the invoking checkout.

### quartermaster 0.7.7 → 0.8.0

#### Features

- Add Whittle clean-code policy (SQ-2600)
  Whittle applies one clean-code policy through Claude Code lifecycle hooks, native host adapters, static instruction exports, and a read-only MCP prompt/tool. It has no modes, saved preferences, or switching commands. Quartermaster offers it without changing consumer configuration. Native adapter checks cover callback contracts; live OpenCode, Pi, and Hermes hosts were not run.

#### Fixes

- Seed reuse-first Quartermaster project rules (SQ-2590)
  Seed generated Quartermaster project rules with reuse-first implementation guidance and approval-gated resupply.
- Keep improvement decisions with orchestrator (SQ-2601)
  Keep improvement selection and boundaries with the orchestrator while executors implement the pinned plan.

### sidequest 5.0.41 → 5.1.0

#### Features

- Support reduced host Agent schemas safely (SQ-2550)
- Close commandless working-tree delivery with evidence (SQ-2594) [`023b365`](https://github.com/Eigenwise/eigenwise-toolshed/commit/023b3657ddc3348be546dbcb07abb1baf75ee26f)

#### Fixes

- Clean owned dependency links without following targets (SQ-2548)
- Preserve dependency targets during worktree recovery (SQ-2558)
- Repair reduced Agent-schema route guards and contracts (SQ-2559)
- Honor configured worktree bases for read-only dispatches (SQ-2560)
- Sidequest guidance favors focused verification (SQ-2589)
  Guide executors toward minimal shared-root fixes, focused checks, and reviews only where a named seam needs them.
- Keep fresh dispatches claimable after failed launches (SQ-2593)
  Subagent startup no longer invalidates a newer prepared dispatch after an earlier launch fails.
- Sidequest routes Whittle report guidance (SQ-2598)
  Document read-only review, audit, and shortcut-debt reports through Sidequest, with Whittle help pointing to the same routes.
- Keep improvement decisions with orchestrator (SQ-2601)
  Keep improvement selection and boundaries with the orchestrator while executors implement the pinned plan.

### whittle 0.0.0 → 0.1.0

#### Features

- Add Whittle clean-code policy (SQ-2600)
  Whittle applies one clean-code policy through Claude Code lifecycle hooks, native host adapters, static instruction exports, and a read-only MCP prompt/tool. It has no modes, saved preferences, or switching commands. Quartermaster offers it without changing consumer configuration. Native adapter checks cover callback contracts; live OpenCode, Pi, and Hermes hosts were not run.

## v3.536.0 (2026-09-09)

### sidequest 5.0.40 → 5.0.41

#### Fixes

- Keep Sidequest release tests within budget (SQ-2596)
  Sidequest release verification now clears submission fixtures between cases, removing the stale Git resolution work that caused the functional phase to hit its eight-minute timeout.

## v3.535.0 (2026-09-09)

### sidequest 5.0.39 → 5.0.40

#### Fixes

- Let accepted repairs bypass rejected candidate overlap (SQ-2585)

## v3.534.0 (2026-09-09)

### model-gateway 0.50.4 → 0.50.5

#### Fixes

- Correct Model Gateway documentation (SQ-2532)
  Align Model Gateway documentation with the Claude Code picker version gate, Astra proxy support, and the 325000 context cap's 292000 compaction point.

### observability 0.7.28 → 0.7.29

#### Fixes

- Correct observability documentation claims (SQ-2533)
  Correct observability documentation for disable behavior, automatic retention pruning, and separate verifier metric and observer-health results.

### quartermaster 0.7.6 → 0.7.7

#### Fixes

- Correct Quartermaster maintenance guidance (SQ-2534)
  Use the namespaced Quartermaster commands and document Live Rules reinjection cadence accurately.

### sidequest 5.0.38 → 5.0.39

#### Fixes

- Shared-tree writers no longer release over staged paths that pre-dated their dispatch (SQ-2530)
- Align Sidequest publish guidance with shipped behavior (SQ-2531) [`6e6a4f5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6e6a4f5d0faf0b78454a3e968b3c7a242507a7cb)
- Ignore pre-existing shared-tree dirt during executor delivery (SQ-2538)

## v3.533.0 (2026-09-08)

### codebase-mapper 2.15.7 → 2.15.8

#### Fixes

- Align Live Rules and Codebase Mapper docs with automation (SQ-2515)
  Document atomic Live Rules storage, migration and seen-hash injection cadence. Clarify automatic map assessment, no-op handling, optional Sidequest handoff and standalone fallback.
- Sync skill-text assertions after the documentation reword (SQ-2522)
  Test-only: the handoff and updater skill assertions now match the reworded prose without weakening the contract they check.

### live-rules 2.10.4 → 2.10.5

#### Fixes

- Align Live Rules and Codebase Mapper docs with automation (SQ-2515)
  Document atomic Live Rules storage, migration and seen-hash injection cadence. Clarify automatic map assessment, no-op handling, optional Sidequest handoff and standalone fallback.

### model-gateway 0.50.3 → 0.50.4

#### Fixes

- Fix gateway and observability setup guidance (SQ-2514)
  Clarify gateway onboarding, model visibility recovery, local record controls, and observability setup, privacy, recovery, retention, and pricing guidance.
- Declare a 300s suite timeout for the gateway tests (SQ-2529)
  Declare `suiteTimeout` for the Model Gateway test suite so its process-isolation tests get the same five-minute file budget the observability suite already has; the suite spawns and retires real gateway processes and can exceed two minutes on a busy machine.

### observability 0.7.27 → 0.7.28

#### Fixes

- Fix gateway and observability setup guidance (SQ-2514)
  Clarify gateway onboarding, model visibility recovery, local record controls, and observability setup, privacy, recovery, retention, and pricing guidance.

### quartermaster 0.7.5 → 0.7.6

#### Fixes

- Clarify Quartermaster setup and privacy guidance (SQ-2512)
  Clarifies the guided setup handoff, registry-wide update scope, bounded session-summary privacy boundary, and maintenance reload rules.
- Sync skill-text assertions after the documentation reword (SQ-2522)
  Test-only: the handoff and updater skill assertions now match the reworded prose without weakening the contract they check.

### sidequest 5.0.37 → 5.0.38

#### Fixes

- Align Sidequest lifecycle guidance (SQ-2513)
  Align Sidequest lifecycle guidance, recovery instructions, and human workflow docs with the shipped behavior.
- Allow owned helper evidence writes (SQ-2518)
  Helpers admitted to an active ticket can write that ticket's board-owned verification evidence without widening repository scope. Evidence for other tickets and escaped paths stays blocked.
- Reject foreign evidence aliases (SQ-2520)
  Sidequest now refuses helper writes that reach another ticket's board-owned verification evidence through a scratchpad junction.
- Sync MCP descriptor golden and skill byte budget (SQ-2523)
  Regenerate the MCP tool descriptor golden after the lifecycle guidance reword shortened two field descriptions, and trim the sidequest skill back under its session-load byte budget.

## v3.532.0 (2026-09-08)

### sidequest 5.0.36 → 5.0.37

#### Fixes

- Start read-only research without an initial Git commit (SQ-2517) [`67d20f1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/67d20f1c1466ba1f8a1b767e86446a672accef2d)

## v3.531.0 (2026-09-08)

### sidequest 5.0.35 → 5.0.36

#### Fixes

- Fix executor launch after plugin reload (SQ-2509) [`756abee`](https://github.com/Eigenwise/eigenwise-toolshed/commit/756abeee210ba3f79c84694beed228cb907e4ef9)

## v3.530.0 (2026-09-08)

### sidequest 5.0.34 → 5.0.35

#### Fixes

- Preserve ticket delivery branch targets (SQ-2504)
  Ticket delivery and abandonment now keep the integration target recorded at dispatch when the board target or checkout later changes.

## v3.529.0 (2026-09-08)

### observability 0.7.26 → 0.7.27

#### Fixes

- Keep Astra costs in provisioned dashboards (SQ-2503)
  The newest running observer now prevents older open sessions from replacing current provisioned dashboards during downstream health failures.

### sidequest 5.0.33 → 5.0.34

#### Fixes

- Keep local board references out of GitHub updates (SQ-2500)

## v3.528.0 (2026-09-08)

### sidequest 5.0.32 → 5.0.33

#### Fixes

- Bundle Sidequest executors for reliable first-install agent discovery (SQ-2499)

## v3.527.0 (2026-09-07)

### observability 0.7.25 → 0.7.26

#### Fixes

- Price Astra in Grafana cost panels (SQ-2497)

## v3.526.0 (2026-09-07)

### observability 0.7.24 → 0.7.25

#### Fixes

- Show unpriced model usage (SQ-2496)
  Show token volumes for models without published API pricing in the Grafana dashboard, while keeping cost totals clearly scoped to priced models.

## v3.525.0 (2026-09-07)

### quartermaster 0.7.4 → 0.7.5

#### Fixes

- Recommend a consistent Codex compaction window (SQ-2493) [`2994017`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2994017d5dc91ffc86c309589dbfbc8b7cf0cacb)

### sidequest 5.0.31 → 5.0.32

#### Fixes

- Working-tree dispatch preserves unrecordable dirty baselines (SQ-2492)

## v3.524.0 (2026-09-07)

### sidequest 5.0.30 → 5.0.31

#### Fixes

- Fan out unpinnable contract investigations (SQ-2490) [`351ca52`](https://github.com/Eigenwise/eigenwise-toolshed/commit/351ca52ee3bf611e51741c38f94c6315deb7b1ee)

## v3.523.0 (2026-09-07)

### model-gateway 0.50.2 → 0.50.3

#### Fixes

- Wait for gateway test fixture teardown (SQ-2488) [`ab71e12`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ab71e12eb186363e04780df8a3e4a7696dff7974)

### quartermaster 0.7.3 → 0.7.4

#### Fixes

- Refresh marketplace freshness at Stop time (SQ-2489)

## v3.522.0 (2026-09-06)

### model-gateway 0.50.1 → 0.50.2

#### Fixes

- Wait for fixture gateway shutdown (SQ-2482)
  Model Gateway test fixtures now wait for the supervisor, worker, and pid-record writes before removing their temporary home.
- ensure keeps live sibling-version gateway records instead of logging them as stale pid files (SQ-2483)
  After an upgrade, `ensure` reported the live worker and proxy as stale pid files even though it had just started them. The ownership probe now recognizes a live gateway process from a sibling install version, so the records survive and the stale-pid line only appears for processes that are gone.
- preserve live proxy records when Windows reports a physical path spelling (SQ-2486)
  `ensure` now resolves the proxy executable path before deciding whether a live pid record belongs to this gateway. This keeps a shared proxy record when Windows reports the command with an equivalent physical path spelling.
- restart sibling gateway processes on Linux without lsof (SQ-2487)
  `ensure` now finds listening Linux processes through `/proc` when `lsof` is unavailable, so it can replace an older sibling gateway before launching its replacement.

### sidequest 5.0.29 → 5.0.30

#### Fixes

- Accept threaded negative-control test markers (SQ-2484)
  Sidequest now accepts claim-holder negative-control test markers posted anywhere on the ticket thread and names the markers it found when evidence is incomplete.

## v3.521.0 (2026-09-06)

### model-gateway 0.50.0 → 0.50.1

#### Fixes

- Keep shared proxy ownership tied to its supervisor (SQ-2474)
  Model Gateway now refuses to stop a shared proxy binary unless the live process tree proves it was launched by the recovering supervisor.
- Replace older Model Gateway shims on upgrade (SQ-2479)
  Model Gateway upgrades now replace an older cached sibling shim while leaving genuinely foreign installs alone.
- Refuse foreign Model Gateway cache junctions (SQ-2481)
  Model Gateway now leaves foreign installs alone when their process path passes through a cache junction or symlink.

## v3.520.0 (2026-09-06)

### model-gateway 0.49.0 → 0.50.0

#### Features

- Refresh OAuth model discovery cache (SQ-2439)
- Give Codex models a full client context window (SQ-2440)
  Codex picker and Sidequest catalog models now use Claude Code's `[1m]` alias so sessions avoid the 200k unknown-model compaction window while Model Gateway keeps the verified backend limit and headroom.

#### Fixes

- Record gateway lifecycle evidence (SQ-2446)
- Isolate gateway test fixtures (SQ-2448)
  Gateway test processes now use isolated user state, sockets, ports, caches, logs, and proxy settings.
- Keep SessionStart gateway startup outside hook cleanup (SQ-2452)
  Launcher source: Kenny's inline fix (`0c1133432b801e0ca6666d8fa4565c44d5f6f614`).
- Stabilize stale-pin fixture (SQ-2454)
  The stale-pin regression fixture now isolates fake Claude attempt counters per alias, preventing parallel probes from overwriting each other's state.
- Scope gateway supervisor cleanup (SQ-2455)
  Gateway cleanup now only acts on the configured install's recorded processes, so isolated test runs leave the installed gateway alone.
- Wait for isolated gateway fixture cleanup (SQ-2458)
  Fixes isolated model-gateway test cleanup by waiting for tracked supervisor processes to exit after signaling them. The Linux failure was a cleanup race, not a production stop-path or zombie-detection issue.
- Protect foreign gateway processes (SQ-2460)
  Model Gateway now verifies process ownership before stopping a proxy, reaping recorded PIDs, or asking a shim to restart. Stale PID files are removed and reported without stopping a reused process.
- Centralize gateway model window policy (SQ-2467)
  Model Gateway now uses one policy table for advertised windows, `[1m]` aliases, and routing. Grok 4.5 gets its 500k picker alias, while unmeasured Codex rows use an explicit documented default.
- Show model window policy in doctor (SQ-2469)
  Show every active model's context-window policy in doctor and flag a shim whose picker ids are stale.
- Keep gateway recovery probes tied to the supervisor (SQ-2476)
  Model Gateway now bounds ownership probes during proxy recovery, kills their child trees with the supervisor, and waits for them to close so a timed probe cannot hold a fixture home open.
- Derive and log Codex sentry policies (SQ-2477)
  Model Gateway now caps each Codex sentry trigger against that model's verified backend window, preserving compaction headroom for smaller-window rows. It logs one startup policy line for every model policy row, including unmeasured defaults and rows where the sentry is disabled.
- Find detached probe children by parent pid in the reap test (SQ-2478)
  The probe-child reap test now locates the supervisor's detached probe child by parent pid on Linux and macOS, where a detached child leads its own process group, so the test passes on the ubuntu CI job.

### observability 0.7.23 → 0.7.24

#### Fixes

- Give local prompt hooks room under load (SQ-2466)
  Raise the local observability lifecycle hooks, request-body preflight, and Quartermaster prompt freshness hook from 2-3 seconds to 10 seconds. Session-start hooks that spawn processes or make network calls keep their existing budgets.

### quartermaster 0.7.2 → 0.7.3

#### Fixes

- Give local prompt hooks room under load (SQ-2466)
  Raise the local observability lifecycle hooks, request-body preflight, and Quartermaster prompt freshness hook from 2-3 seconds to 10 seconds. Session-start hooks that spawn processes or make network calls keep their existing budgets.

### sidequest 5.0.28 → 5.0.29

#### Fixes

- Retain worktree recovery storage (SQ-2453)
  Sidequest now reports worktree, backup, and quarantine disk use, expires old recovery entries, and keeps only the newest entries per agent. Quarantine removes ignored build output and dependency directories after moving the checkout so recovery evidence stays readable without retaining regenerable trees.
- Recover dispatch identity for resumed live claims (SQ-2459)
  Resumed live Sidequest claims can re-mint their dispatch token and re-bind their linked isolated worktree without releasing the claim.
- Close accepted readonly oracle reviews (SQ-2462)
  Accepted oracle verdicts now close readonly reviews, preserve their completion evidence, and let their verified review identity pass integration.
- Refresh wave baselines at assembly (SQ-2463)
  Sidequest now opens each assembled wave at the current integration target, accepts ancestor-baseline candidates through the merged-tree gate, and preserves submitted candidates when assembly refuses.
- Stop the MCP exit test racing its own stdin writer (SQ-2465)
  The MCP server exit tests ignore EPIPE on the child's stdin, so a write that lands after the server's deliberate exit no longer fails the suite.
- Retry verify capture slot races (SQ-2475)
  Full-suite verification capture now waits through transient Windows slot filesystem races instead of failing while another capture releases its slot.

## v3.519.0 (2026-09-05)

### quartermaster 0.7.1 → 0.7.2

#### Fixes

- Preserve gateway startup health-check failures (SQ-2445)
- Ignore archived Sidequest boards in health audit (SQ-2449)
  Quartermaster now ignores archived Sidequest boards when reporting project and local install health.

### sidequest 5.0.27 → 5.0.28

#### Fixes

- Close abandoned MCP connections (SQ-2443)
  Sidequest now closes MCP connections that finish initialization without sending the initialized notification.

## v3.518.0 (2026-09-05)

### model-gateway 0.48.20 → 0.49.0

#### Features

- Raise Codex context windows to 920k tokens (SQ-2438)

## v3.517.0 (2026-09-04)

### sidequest 5.0.26 → 5.0.27

#### Fixes

- Serialize full-suite verification captures (SQ-2437)
  Full-suite verification captures now wait for a per-host project slot, so parallel fan-out does not exhaust the phase budget.

## v3.516.0 (2026-09-04)

### sidequest 5.0.25 → 5.0.26

#### Fixes

- Run Windows verify captures through a POSIX shell (SQ-2431)
  Verify captures on Windows now run through Git Bash when Git for Windows provides one, record which shell ran, and report a Command Prompt parse failure as `could_not_run` instead of `toolchain_missing`.
- Sign board commits when the repository requires DCO (SQ-2432)
  The board commit tool adds the `Signed-off-by` trailer when the repository asks for `git commit -s` (a `DCO`, `CONTRIBUTING.md`, or `AGENTS.md` at the root naming it), so executor commits pass DCO checks without a cherry-pick.
- Dispatch isolated worktrees from local main (SQ-2433)
  Isolated dispatches now start from unpushed local integration work when it is ahead of origin, so executor worktrees and submission baselines match the branch that will receive the change.
- Check delivery reachability against the local integration branch (SQ-2434)
  `groomClose` with a `deliveryCommit` now checks reachability from the local integration branch instead of its upstream, and the completion record says whether the commit has reached the upstream yet.
- Keep landed Sidequest closes out of pending candidate conflicts (SQ-2435) [`6f06724`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6f06724fb47a68018c330157a5a9e8b432afb795)
- Live verifier amendments apply immediately (SQ-2436)
  Updating a claimed ticket's verifier now refreshes its live dispatch and records the old and new command.

## v3.515.0 (2026-09-04)

### model-gateway 0.48.19 → 0.48.20

#### Fixes

- Isolate Claude pin probes from nonessential traffic (SQ-2425)
  Claude pin probes now disable nonessential CLI traffic while preserving proxy observation for the local endpoint.

### observability 0.7.22 → 0.7.23

#### Fixes

- Make statusline health tests hermetic (SQ-2423)
  Statusline health tests now use isolated observer state, so a user's local outbox cannot change test output. The suite also covers the stalled outbox health suffix.

### sidequest 5.0.24 → 5.0.25

#### Fixes

- Keep pulse oracle state accurate (SQ-2326)
  Pulse now hides an oracle handoff after the ticket resumes work, matching verdict's pending-oracle state.
- Keep dispatched verification captures pinned (SQ-2424)
  Verification capture now keeps the command pinned in the active dispatch when an older lifecycle mirror remains in ticket state. Command mismatches show both pinned and captured commands.
- Prevent stranded worktree setup timeouts (SQ-2426)
  Worktree setup now records timeout failures, preserves the checkout, and lets recovery replace incomplete bindings.
- Reclaim settled legacy worktrees (SQ-2427)
  Reclaim clean, settled legacy agent worktrees and report factual sweep progress when SessionStart defers cleanup.
- Prevent dropped MCP wave participants (SQ-2428)
  Sidequest now refuses invalid wave arrays and highlights related submitted candidates omitted from a singleton wave.
- Reconcile candidate wave conflicts (SQ-2429)
  Allow pending candidate waves to assemble explicitly, preserve overlapping candidates, and reconcile delivered candidates despite live sibling claims.
- Flush ticket telemetry after synchronous work (SQ-2430)
  Keep a live local observer request open through synchronous CLI work, then apply its response timeout after connection.

## v3.514.0 (2026-09-04)

### model-gateway 0.48.18 → 0.48.19

#### Fixes

- Deflake model-gateway streaming and sentry tests (SQ-2414)
  Makes concurrent gateway test startup, health polling, and upstream request counting deterministic.
- Repair stale Model Gateway pin detection (SQ-2418)
  Keep Claude pin detection local and retry stale aliases without serving an old pin for a new CLI version.
- Keep Claude pin probes visible to proxy monitoring (SQ-2421)
  Keep local pin probes out of a configured proxy without hiding any non-local Claude CLI traffic from proxy monitoring.

### observability 0.7.21 → 0.7.22

#### Fixes

- Price Claude Fable 5.1 telemetry (SQ-2422)

### sidequest 5.0.23 → 5.0.24

#### Fixes

- Explain SubagentStop hook test failures (SQ-2409)
  Make the held-claim hook test show its subprocess exit details when it fails.
- Explain terminal submitted-dispatch closeout (SQ-2413)
- Recognize versionless Claude quota limits (SQ-2416)
- Keep negative-control comments with executor claims (SQ-2419)
  Negative-control evidence now stays with the claimed executor, and duplicate markers do not add duplicate comments.

## v3.513.0 (2026-09-03)

### sidequest 5.0.22 → 5.0.23

#### Fixes

- Guard live ticket closeout updates (SQ-2393)
  Sidequest now prevents executors from changing closeout-affecting fields on their claimed tickets.
- Trust dispatch identity for closeout updates (SQ-2395)
  Sidequest now accepts live closeout updates only from the runtime that prepared the dispatch, so --by and MCP labels cannot grant control-plane access.
- Guard live-claim mutations at the tool boundary (SQ-2397)
  While a ticket is live-claimed, only the orchestrator's main-thread MCP tools can change its closeout fields or delete it. Every other surface must release the claim first.

  Closeout-field updates (files, status, readonly, workingTreeDelivery, externalDeliverable, verify/verifyKind/attestationArtifact and their executor* spellings) are authorized by the PreToolUse hook via `isSubagentCaller`; the store additionally refuses them unless the MCP handler passes an explicit grant, so subagent MCP, CLI, and the dashboard all refuse a live-claim closeout change without releasing first.

  Deleting a live-claimed ticket sheds the claim and all closeout state, so it is guarded the same way: `deleteTicket` refuses a live claim unless the main-thread MCP `remove` supplies the grant. The dashboard `DELETE /api/tickets/:id` (127.0.0.1, unauthenticated, so indistinguishable from an executor's own shell on a single-user box) and CLI `rm --force` no longer override a live claim, and a subagent MCP `remove` carrying `force:true` is denied at the hook. `DELETE /api/projects/:slug`, which drops every ticket, refuses while any ticket in the project is live-claimed, and so does `sidequest merge <src> <dst>` (dry-run included), which deletes and recreates every source ticket. Arbitrary code that imports the store or starts another MCP server process remains outside that boundary.
- Bind shared dispatch claims to runtime agents (SQ-2398)
  Shared-checkout dispatches now bind their observed runtime agent when they claim, so fan-out siblings of the same executor type in one session each carry their own agent id and the write guard accepts each sibling's writes instead of refusing every shared-checkout write as an unknown identity.

  When the claim omits the optional `project`, the bind resolves the board through the same authority as the MCP claim handler (`store.sessionProjectRoot`: `CLAUDE_PROJECT_DIR`, then the process cwd), never the tool call's cwd, so a claim made from a worktree or an unrelated checkout binds the board the claim lands on. The bind also requires the runtime's session to match the reservation's: a sibling from another session presenting the owner's token is refused with `session_mismatch`.

  What the bind attaches is the harness-reported runtime (hook stdin `agent_id`) to the claim the dispatch token authorizes. The token is the per-dispatch credential and each executor is handed only its own; presenting another dispatch's token means reading a file the executor was never given, which is the same class as importing the store and sits outside this boundary. Claude Code's hook schema carries no `agent_name`, so there is no harness-authored per-dispatch discriminator beyond the token.
- Accept shared-tree sibling boundaries when submitting (SQ-2399)
  Submitting a shared-checkout candidate no longer deadlocks once a sibling's commit lands ahead of it. The submission range accepts an approved submitted-ticket boundary as its base, so a linear shared history stops reporting `duplicate_submission` for the sibling's commit while an explicit sibling base stops reporting `unrecognized_base`. Isolated single-ticket candidates keep their own merge base unchanged.

## v3.512.0 (2026-09-02)

### sidequest 5.0.21 → 5.0.22

#### Fixes

- Keep wave submissions recoverable (SQ-2384)
  Refused wave assembly keeps submitted candidates available for individual delivery and shows the recovery state in pulse.
- Guard pending groom-close delivery (SQ-2386)
  Pending submissions now need proven candidate delivery before groom-close, or an explicit recorded abandonment.
- Close unconsumed prepared dispatches during grooming (SQ-2388) [`822579c`](https://github.com/Eigenwise/eigenwise-toolshed/commit/822579cd6f209759cf2182ff08d516d2d4c2a753)
- Require declared external deliverable closeouts (SQ-2391)
  External deliverable closeouts now require an explicit ticket declaration and a verification capture from the current dispatch attempt.

## v3.511.0 (2026-09-01)

### sidequest 5.0.20 → 5.0.21

#### Fixes

- Honor granted write scope (SQ-2379)
  Granted scope rulings now apply to write hooks and commit admission, with consistent glob matching.
- Close working-tree deliverables (SQ-2380)
  Allow explicitly declared shared-checkout working-tree delivery with pinned verification evidence.
- Portable working-tree capture test command (SQ-2383)
  Replace the Windows-only `cd` verify command in the working-tree capture regression with a portable Node one-liner so the suite passes on Linux runners.

## v3.510.0 (2026-08-31)

### observability 0.7.20 → 0.7.21

#### Fixes

- Make retention CLI fixture time-independent (SQ-2378)
  Make the observability retention CLI test independent of the calendar date.

## v3.509.0 (2026-08-31)

### sidequest 5.0.19 → 5.0.20

#### Fixes

- Record oracle review rejections (SQ-2370)
  Rejected oracle verdicts now retire the rejected candidate after a reviewed integrated repair, while accepted reviews stay locked.
- Deliver reviewed assembled-wave interactions (SQ-2371)
  Allow assembled-wave delivery when a reviewed descendant interaction preserves the submitted paths and passes merged-tree verification.
- Validate reviewed groom-close interactions (SQ-2376)
  Validate every supplied delivery interaction through candidate containment, assembled-wave gating, and merged-tree verification before groom-close can consume a submission.

## v3.508.0 (2026-08-28)

### sidequest 5.0.18 → 5.0.19

#### Fixes

- Reconcile renamed delivered content (SQ-2369)

## v3.507.0 (2026-08-28)

### sidequest 5.0.17 → 5.0.18

#### Fixes

- Nudge native agent fan-out toward routed tickets (SQ-2367) [`7728668`](https://github.com/Eigenwise/eigenwise-toolshed/commit/77286684c92096783814e1c2a134681e7acb71e2)
- Name the upstream defect filing destination (SQ-2368)

## v3.506.0 (2026-08-27)

### quartermaster 0.7.0 → 0.7.1

#### Fixes

- Summarize blocked permission allowlist reports (SQ-2361)
- Keep successful hook attachments out of Quartermaster errors (SQ-2364)
  Quartermaster now separates hook timeouts from failed hooks and ignores successful context attachments.
- Improve existing Quartermaster capabilities during resupply (SQ-2366)

### sidequest 5.0.16 → 5.0.17

#### Fixes

- Keep Stop reconciliation responsive on busy boards (SQ-2363)
  Stop reconciliation now reads the active board instead of scanning tickets from every Sidequest project.
- Wait for ambient telemetry observer (SQ-2365)
  The Sidequest telemetry test now waits longer for the ambient observer's positive-control event on slow runners.

## v3.505.0 (2026-08-25)

### quartermaster 0.6.1 → 0.7.0

#### Features

- Force the Quartermaster resupply offer at a real pause (SQ-2360)

## v3.504.0 (2026-08-23)

### sidequest 5.0.15 → 5.0.16

#### Fixes

- Clarify diverged upstream integration refusals (SQ-2355)
  Explain when a submitted candidate's expected upstream no longer exists on the integration branch, including the right recovery paths.
- Retry transient installed-plugin registry reads (SQ-2357)
  Retry transient Windows registry replacement gaps during dispatch preflight so installed-plugin checks do not report a missing Sidequest install while the registry is being replaced.
- Restore verified delivery rollback (SQ-2358)
  Sidequest now restores the recorded pre-merge checkout when a post-merge verifier rebuilds tracked output, while preserving main if it advances unexpectedly.

## v3.503.0 (2026-08-23)

### model-gateway 0.48.17 → 0.48.18

#### Fixes

- Clarify Model Gateway install and wiring scopes (SQ-2349)
  Model Gateway's README now covers user, project, and local installs, along with project-local and machine-wide wiring choices.
- Refresh renamed plugin prose (SQ-2352)
  Refresh stale Workbench and codex-gateway prose to the current Observability and model-gateway names, and clarify Quartermaster's managed status-line healing output.

### observability 0.7.19 → 0.7.20

#### Fixes

- Clarify observability install scopes (SQ-2346) [`4fc5f18`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4fc5f18a7561dccffdf2776405c0c00298f4e579)
- Describe scoped gateway wiring (SQ-2350)
  Describe Model Gateway project and machine-wide wiring scopes in updater and telemetry guidance.
- Rename Observability prose (SQ-2351)
  Rename remaining Workbench-facing Observability strings and internal documentation.

### quartermaster 0.6.0 → 0.6.1

#### Fixes

- Quartermaster scope guidance defaults to project installs (SQ-2347)
  Quartermaster guidance now covers every supported scope and defaults examples to project installs.
- Describe scoped gateway wiring (SQ-2350)
  Describe Model Gateway project and machine-wide wiring scopes in updater and telemetry guidance.
- Refresh renamed plugin prose (SQ-2352)
  Refresh stale Workbench and codex-gateway prose to the current Observability and model-gateway names, and clarify Quartermaster's managed status-line healing output.

### sidequest 5.0.14 → 5.0.15

#### Fixes

- Refresh renamed plugin prose (SQ-2352)
  Refresh stale Workbench and codex-gateway prose to the current Observability and model-gateway names, and clarify Quartermaster's managed status-line healing output.

## v3.502.0 (2026-08-22)

### sidequest 5.0.13 → 5.0.14

#### Fixes

- Explain verifier amendments during active dispatches (SQ-2343) [`831c522`](https://github.com/Eigenwise/eigenwise-toolshed/commit/831c5227add1d238d3f2e55817d4e32547284a69)

## v3.501.0 (2026-08-22)

### observability 0.7.18 → 0.7.19

#### Fixes

- Keep Grafana project dashboards after activity probe failures (SQ-2344)
  Dashboard provisioning keeps opted-in project matchers when the Prometheus activity probe fails or returns no projects.

## v3.500.0 (2026-08-22)

### observability 0.7.17 → 0.7.18

#### Fixes

- Clarify Docker dashboard diagnostics (SQ-2318)
  Observability now distinguishes missing Docker, daemon failures, and timed-out checks instead of incorrectly reporting Docker unavailable.
- Report stalled outbox delivery (SQ-2321)
  Report aged outbox backlogs in health and the statusline before telemetry gaps go unnoticed.
- Start observers from the newest installed plugin (SQ-2341)
  Observability hooks now launch the newest installed observer and leave a newer running observer alone.

## v3.499.0 (2026-08-22)

### sidequest 5.0.12 → 5.0.13

#### Fixes

- Reject MCP calls missing required arguments (SQ-2340)
  MCP calls with missing required arguments now explain the missing field instead of looking up an undefined ticket. Pulse also points project-wide liveness reads to changes.

## v3.498.0 (2026-08-21)

### sidequest 5.0.11 → 5.0.12

#### Fixes

- Scope board watch alerts to the active session (SQ-2338) [`b1c4664`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b1c466442720c9ec6916fffd19f408d073e9b107)

## v3.497.0 (2026-08-21)

### observability 0.7.16 → 0.7.17

#### Fixes

- Verify dashboard startup (SQ-2320)
  Verify the Grafana dashboard container is running and accepting OTLP before setup succeeds.

### sidequest 5.0.10 → 5.0.11

#### Fixes

- Recover stranded Sidequest redispatches (SQ-2328)
  Fresh isolated redispatches now bind to their created checkout even when the runtime reports stale identity. Token-validated failed claims can surrender immediately, and release-fragment-only checkpoints no longer block retries.
- Name refused scope paths accurately (SQ-2332)
- Make Sidequest ticket-link screenshots readable (SQ-2334)
- Stabilize settings screenshot capture (SQ-2335)
  Wait for the populated routing settings list before capturing the dashboard settings screenshot.
- Pin SessionStart sweep deadlines in tests (SQ-2336)
  Pin the SessionStart sweep deadline in hook tests so assertions do not depend on machine speed.
- Close already-landed Sidequest candidates (SQ-2337)
  Grooming now records a reachable submitted candidate as delivered without rerunning an assembled-wave gate. Missing gate commands identify the broken environment and configured worktree setup, while `skipVerify` without a complete waiver is refused before assembly.

## v3.496.0 (2026-08-21)

### model-gateway 0.48.16 → 0.48.17

#### Fixes

- Restore project-local Model Gateway wiring (SQ-2330)
  Model Gateway now writes its default wiring to each project's local settings and explains precedence when a shared user fallback is also configured.

## v3.495.0 (2026-08-21)

### observability 0.7.15 → 0.7.16

#### Fixes

- Hand off retired observers (SQ-2317)
  Observers now hand off to a verified newer installation before retiring, so an update in any project no longer stops machine-wide telemetry. Missing installations leave the active observer serving and retirement failures include the reason in the log.
- Keep observers whose record was just written (SQ-2323)
  Observability no longer treats a process record written in the current millisecond as stale, so a healthy observer is not replaced on session start.

### sidequest 5.0.9 → 5.0.10

#### Fixes

- Block foreign release-fragment scope (SQ-2316)
  Reject foreign release fragments when tickets declare files, and report every refused path in mixed scope requests.
- Widen spawn-armed deadline race window (SQ-2324)
  The deadline tree tests now leave enough startup time for Windows to record a spawned descendant before the deadline race begins.
- Distinguish wave assembly from delivery acknowledgements (SQ-2325)
  The integrate MCP response now identifies assembled waves and delivered candidates, including wave gate and invalidation context.

## v3.494.0 (2026-08-20)

### codebase-mapper 2.15.6 → 2.15.7

#### Fixes

- Make codebase-mapper Stop-veto fixture cleanup race-safe (SQ-2290)

### model-gateway 0.48.15 → 0.48.16

#### Fixes

- Tolerate partial gateway usage records (SQ-2313)
  Gateway usage polling now ignores an incomplete trailing record while it is still being appended.
- Correct stale observability paths (SQ-2314)
  Updated examples, Grafana instructions, test-support consumers, and the gateway observability seam comment to point at their current paths after the Workbench removal.

### observability 0.7.14 → 0.7.15

#### Fixes

- Restore wedged observers (SQ-2298)
  Observability now replaces a managed observer that stops refreshing its process-record heartbeat, while preserving long spool drains.
- Isolate Sidequest test telemetry (SQ-2302)
  Sidequest test CLIs no longer emit ticket telemetry to a local observer, and OTLP project resource IDs now reach observability records.
- Correct stale observability paths (SQ-2314)
  Updated examples, Grafana instructions, test-support consumers, and the gateway observability seam comment to point at their current paths after the Workbench removal.

### quartermaster 0.5.5 → 0.6.0

#### Features

- Move Workbench into Quartermaster (SQ-2307)
  Quartermaster now includes Toolshed updates, health checks, workspace settings support, and freshness hooks. The separate Workbench plugin is gone.
- Use project scope for new Toolshed installs (SQ-2308)

### sidequest 5.0.8 → 5.0.9

#### Fixes

- Isolate Sidequest test telemetry (SQ-2302)
  Sidequest test CLIs no longer emit ticket telemetry to a local observer, and OTLP project resource IDs now reach observability records.
- Reap abandoned MCP sessions (SQ-2310)
  Sidequest now closes an MCP session that stops responding while keeping its pipe open, without touching another server process.
- Refuse foreign release fragment scope requests (SQ-2311)
  Reject scope requests for another ticket’s release fragment before work starts, using the same rule the commit gate enforces.
- Prevent concurrent test fixture JSON truncation (SQ-2312)
  Write shared Sidequest install JSON through temporary files before replacing the targets atomically, so concurrent full-suite test files cannot read truncated fixture data.

## v3.493.0 (2026-08-20)

### live-rules 2.10.3 → 2.10.4

#### Fixes

- Fix stale cross-plugin command references (SQ-2306)

### model-gateway 0.48.14 → 0.48.15

#### Fixes

- Fix stale cross-plugin command references (SQ-2306)

### observability 0.7.13 → 0.7.14

#### Fixes

- Keep telemetry running when dashboard activity checks fail (SQ-2296)
  Telemetry setup now keeps the observer running and provisions the global dashboard if Prometheus cannot report active projects.
- Fix stale cross-plugin command references (SQ-2306)

### sidequest 5.0.7 → 5.0.8

#### Fixes

- Stop Sidequest MCP sibling reaping (SQ-2297)
  Sidequest MCP servers now shut down with their stdio client without killing similarly named sibling processes.

### workbench 0.88.7 → 0.89.0

#### Features

- Remove the code-intel MCP server (SQ-2305) [`b63c95c`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b63c95c2)
  Workbench no longer ships the `code-intel` MCP server or its `definition`, `references`, and `diagnostics` tools. It covered only TypeScript, JavaScript, Python, and C++, and a language server plugin is the better route for the rest. The Toolshed doctor no longer checks for a language server backend.

## v3.492.0 (2026-08-20)

### observability 0.7.12 → 0.7.13

#### Fixes

- Finish late hook spool drains (SQ-2294)
  Finished hook spool drains now clear their temporary file and reset failure state even when the final batch exceeds its time budget.
- Keep busy observers alive (SQ-2295)
  Avoid replacing a managed observer when its health probe times out during spool processing.

## v3.491.0 (2026-08-20)

### codebase-mapper 2.15.5 → 2.15.6

#### Fixes

- Correct when Live Rules guidance and the codebase map reach Claude (SQ-2289)
  State that rules land at session start and return only when their text changes, and that the codebase map also reaches dispatched executors and general-purpose subagents.

### live-rules 2.10.2 → 2.10.3

#### Fixes

- Correct when Live Rules guidance and the codebase map reach Claude (SQ-2289)
  State that rules land at session start and return only when their text changes, and that the codebase map also reaches dispatched executors and general-purpose subagents.

### model-gateway 0.48.13 → 0.48.14

#### Fixes

- Report effective model-gateway wiring (SQ-2280)
  Make doctor and SessionStart notices accurately describe project-local model-gateway wiring.
- Correct Observability privacy and model docs (SQ-2282)
  Correct Observability privacy, recovery, and setup guidance, and list current Model Gateway IDs.
- Explain Remote Control project gateway opt-out (SQ-2284)
  Document turning Model Gateway off for one project and refuse RC-compatibility before a port-80 conflict can change the hosts file.

### observability 0.7.11 → 0.7.12

#### Fixes

- Correct Observability privacy and model docs (SQ-2282)
  Correct Observability privacy, recovery, and setup guidance, and list current Model Gateway IDs.
- Capture seeded Grafana observability rows (SQ-2286)
  Replace fabricated observability dashboard images with live row captures from the isolated Grafana fixture, using deterministic synthetic telemetry across the full time window.

### quartermaster 0.5.4 → 0.5.5

#### Fixes

- Align the Workbench and Quartermaster READMEs with what code-intel and live rules actually do (SQ-2291)
  Name Python and the upward language-server search in the code-intel section, and stop describing the setup-seeded live rule as per-prompt.

### sidequest 5.0.6 → 5.0.7

#### Fixes

- Align the Sidequest README with enforced submission and freshness rules (SQ-2278)
  Describe non-Git submissions as filesystem-snapshot revisions with verifier evidence, and state the dispatch version-skew rule the way the code enforces it.
- Keep route effort and ticket count readable in Settings (SQ-2285)
  Lay out each routing profile's model and effort separately from its ticket count in Settings.
- Route multi-part work through the user-story skill (SQ-2287)
  Load the user-story skill before ticketing or dispatching work beyond a small task, while keeping named quick edits, one-line fixes, operational requests, and direct questions inline.
- Detect live integration conflicts from changed paths (SQ-2288)
  Let integrations proceed past unrelated live claims by comparing submitted changed paths with each sibling ticket's declared files, while still refusing real overlap with the conflicting surfaces named.

### workbench 0.88.6 → 0.88.7

#### Fixes

- Align the Workbench and Quartermaster READMEs with what code-intel and live rules actually do (SQ-2291)
  Name Python and the upward language-server search in the code-intel section, and stop describing the setup-seeded live rule as per-prompt.

## v3.490.0 (2026-08-19)

### sidequest 5.0.5 → 5.0.6

#### Fixes

- Require completed command verification captures (SQ-2263)
  Declared command verification now requires a completed capture tied to the submitted candidate.
- Let CLI repair commits take over rejected release fragments (SQ-2268)
  CLI repair commits can replace a related review-rejected candidate's release fragment.
- Keep verification evidence outside delivered work (SQ-2269)
  Dispatches now name a board-owned verification evidence directory, keep it out of ticket scope and delivery, and name dirty integration-target paths.
- Reclaim delivered isolated worktrees promptly (SQ-2270)
  Delivered isolated worktrees now clean up at integration time, while retained continuations and busy or locked trees stay protected for the next SessionStart sweep.
- Accept documented MCP argument aliases (SQ-2271)
  MCP tools now accept the documented story and link argument names, and board settings explain their read form.
- Pin shared-file shapes before wave dispatch (SQ-2272)
  Wave planning guidance now requires shared-file shapes to be pinned in the story contract or owned by a prerequisite ticket before dispatch.

## v3.489.0 (2026-08-19)

### sidequest 5.0.4 → 5.0.5

#### Fixes

- Record reset and working-tree deliveries (SQ-2254)
  Record pinned candidate delivery when integration leaves verified content in the working tree.
- Repair chains can take over superseded release fragments (SQ-2257)
  Repair tickets can replace a rejected candidate's release fragment without shipping duplicates.
- Persist Sidequest non-Git revision adapters (SQ-2264)
- Detect prepared runtime drift (SQ-2265)
  Prepared dispatches now refuse reuse when the installed Sidequest version, MCP configuration, or hook configuration changed.
- Remove unused inline eligibility decision (SQ-2266)
  Remove the unused kernel inline-eligibility export so the orchestrator briefing remains the single authority for inline work.
- Keep manual verification contracts out of shells (SQ-2267)
  Manual verification prefixes now stay evidence contracts in legacy ticket briefings and submission checks.

## v3.488.0 (2026-08-19)

### sidequest 5.0.3 → 5.0.4

#### Fixes

- Make wave assembly the delivery authority (SQ-2261)
  Pins compatible submissions into one gated wave, delivers its exact participants together, and records verification on the resulting revision.

## v3.487.0 (2026-08-19)

### sidequest 5.0.2 → 5.0.3

#### Fixes

- Keep glob scopes consistent (SQ-2252)
  Uses one matcher for declared descendant glob scopes during requests and submission.
- Keep submission tests on generated runtime code (SQ-2253)
  Avoids a late TypeScript transform in the grooming-abandonment test so full-suite esbuild load cannot strand its test worker.

## v3.486.0 (2026-08-19)

### sidequest 5.0.1 → 5.0.2

#### Fixes

- Unify verification results (SQ-1918)
  Pins verification requirements at dispatch, preserves canonical evidence through delivery, and keeps full process-verification logs for failures.
- Scope integration holds to active submission races (SQ-2244)
- Keep executor verification in the foreground (SQ-2245)
- Repair verification evidence and waivers (SQ-2247)
  Keeps evidence-only verification out of the process runner, accepts bounded waivers through CLI and MCP integrations, and preserves manual evidence in completion records.
- Boot mid-wave Sidequest skill recovery (SQ-2248)
- Clarify when to use the Sidequest skill (SQ-2249)
- Persist oracle review outcomes (SQ-2251)
  Records oracle-confirmed review defects on both sides of a bound candidate and lets an integrated repair supersede that rejected submission.

### workbench 0.88.5 → 0.88.6

#### Fixes

- Ignore third-party marketplaces in Workbench freshness hooks (SQ-2250)

## v3.485.0 (2026-08-19)

### sidequest 5.0.0 → 5.0.1

#### Fixes

- Retry Windows fixture renames (SQ-2239)
  Retries transient Windows rename failures in the Sidequest test-install fixture.
- Suppress self-authored board watch comments (SQ-2240)
- Retry transient plugin registry reads (SQ-2241)
  Retries transient Windows file-read failures while dispatch preflight checks the installed plugin registry and install manifest.
- Make the slow claim sweep test load-immune (SQ-2242)
  Removes a load-sensitive wall-clock assertion from the SessionStart sweep test while retaining its deadline and briefing checks.
- Recover abandoned executor claims (SQ-2243)
  Releases dispatch-bound claims after the 24-hour unobserved-death backstop when no terminal outcome was recorded.

## v3.484.0 (2026-08-18)

### sidequest 4.53.0 → 5.0.0

#### Breaking changes

- Remove legacy scope, token, and pulse aliases (SQ-1916)

#### Fixes

- Avoid deadline race test load flakes (SQ-2235) [`eea3734`](https://github.com/Eigenwise/eigenwise-toolshed/commit/eea37347373e7be2bd43a587f273c321a9625998)
- Escalate inline-work dispatch nudges (SQ-2236)
- Dispatch routed board work by default (SQ-2238)

### workbench 0.88.4 → 0.88.5

#### Fixes

- Report enabled-but-not-installed plugins as dead flags in the Toolshed health check (SQ-2237)

## v3.483.0 (2026-08-18)

### model-gateway 0.48.12 → 0.48.13

#### Fixes

- Keep stale model-gateway sessions from replacing newer serving shims (SQ-2233)
  Old plugin copies now leave a newer serving shim running and direct remediation through the newest installed copy.
- Refuse worker downgrades through the shim restart handler (SQ-2234)
  Worker restarts now choose the newest installed CLI and keep a newer worker from being replaced by an older plugin copy.

### sidequest 4.52.11 → 4.53.0

#### Features

- Ship complete Sidequest executor briefings (SQ-2229)

#### Fixes

- Raise Sidequest MCP read paging to Claude Code's result ceiling (SQ-2230)
- Surface Sidequest defects in executor briefings (SQ-2231)
- Keep executor routes visible in agent launch names (SQ-2232)

## v3.482.0 (2026-08-17)

### model-gateway 0.48.11 → 0.48.12

#### Fixes

- Preserve unwired committed settings during gateway legacy migration (SQ-2225)
- Clean up stale atomic-write temporary files (SQ-2228)

### observability 0.7.10 → 0.7.11

#### Fixes

- Keep observability observer fixtures independent of retention time (SQ-2220)

### sidequest 4.52.10 → 4.52.11

#### Fixes

- Retire duplicate GitHub Release workflow (SQ-2219)
- Retire stale Sidequest compatibility dispatches (SQ-2222)
- Cache Sidequest catalog discovery (SQ-2223)
- Keep Sidequest SessionStart briefing ahead of maintenance (SQ-2224)
- Preserve Sidequest dispatches through transient install reads (SQ-2226)

## v3.481.0 (2026-08-17)

### quartermaster 0.5.3 → 0.5.4

#### Fixes

- Canonicalize Quartermaster project state paths (SQ-2216)
  Quartermaster now shares state and decision verification across equivalent project path spellings, and migrates existing raw-keyed state files on first read.

### sidequest 4.52.9 → 4.52.10

#### Fixes

- Require dispatched tickets for builtin executor spawns (SQ-2215)
  Modeled builtin executor spawns on routed boards now require a dispatched ticket, preventing unticketed work from bypassing the board.
- Fix cold-session Sidequest briefing guidance (SQ-2217)
  Cold SessionStart briefings no longer advertise unavailable executors, duplicate checkpoint guidance, or omit the board setup path.
- Cap GitHub Releases at one per day (SQ-2218)
  GitHub Release publishing now catches up once per UTC day without making successful release cuts wait for a deferred notification.

## v3.480.0 (2026-08-17)

### model-gateway 0.48.10 → 0.48.11

#### Fixes

- Catalog writes stop losing to whoever is reading the catalog (SQ-2212)
  The model catalog is written by replacing the file, and on Windows you cannot replace a file another process
  holds open. This one is read on every session start, so the write lost that race roughly three times a day:
  one real state directory had 32 orphaned `catalog.json.*.tmp` files spanning eleven days, every one a distinct
  catalog that was written in full and then never became the catalog. Nobody noticed because every caller
  swallows the failure, one of them commented "advisory only".

  The replace now waits out the reader and retries with a short backoff, the temp file is cleaned up whether the
  write lands or not, a failure that survives all the retries says so instead of vanishing, and a successful
  write sweeps up temps that earlier ones abandoned, so the orphans already on disk clear themselves.

### sidequest 4.52.8 → 4.52.9

#### Fixes

- Hook guidance now reaches the model, not just the terminal (SQ-2213)
  Every nudge and teaching message the hooks emitted through `systemMessage` was invisible to the model:
  Claude Code renders that field in the terminal and sends the model nothing (verified in the 2.1.233 binary,
  whose attachment table maps it to an empty message list). So the inline-work boundary nudge, the injected-model
  lessons, and the quota-fallback guidance were read by the user and never by the agent they were written for.

  Model-facing notices now mirror into `hookSpecificOutput.additionalContext`, which does land in the
  conversation, for PreToolUse and PostToolUseFailure. The terminal copy stays. Stop-time notices deliberately
  stay UI-only: Stop `additionalContext` resumes the conversation so the model can act on it, which would turn
  a stop-time suggestion into a loop.
- Explore fan-out no longer bypasses board routing (SQ-2214)
  Explore spawns passed the executor gate unconditionally, so a session that got its generic Agent denied could
  relaunch the same job as Explore and fan out on the session model. Observed live: four Explore deep-dives at
  165k+ tokens each doing work that a routed `codebase-exploration` spike runs on a much cheaper route, and the
  model admitting afterwards that it took the loophole.

  On a routed board, main-session Explore now has a boundary: the first two spawns pass with a model-visible
  reminder that Explore is a quick evidence sweep, the third and later are refused while the session has had no
  board interaction, and an Explore spawn matching work a generic Agent was already denied for is refused
  outright. Executors' Explore helpers, `claude-code-guide`, and `statusline-setup` are untouched, as are
  unrouted projects. The board-first reminder and the orchestration skill text now state the same boundary.

## v3.479.0 (2026-08-17)

### sidequest 4.52.7 → 4.52.8

#### Fixes

- The board tells you how to call it before it refuses you (SQ-1955)
  Some board calls have a requirement the schema has no way to state: `release` needs a reason even though the schema
  only marks `ref` and `by` required, an `attestation` verify has an exact grammar, and `groomClose` is one tool doing
  three different jobs with three different gates. The grammar was written out in the source all along, but MCP strips
  property descriptions that are not on its whitelist, so it reached nobody and three tickets in a row were refused for
  guessing it.

  The contracts that a caller cannot get right on the first try now ship in the published tool schemas, which cost the
  tools/list budget a raise and are worth it. The reasons behind them, the synonyms the validator quietly accepts
  (`m` for a comment `body`, `target` for a link's `to`, `priority: "medium"` for `"normal"`), and the places the CLI
  and MCP name the same thing differently live in the skill's new `invocation-contracts` reference, drift-tested against
  the aliases and enums in code so a stale synonym list fails the build instead of misleading an agent.
- Foreign worktree diagnostics are labelled by the lease that owns them (SQ-1957)
  Claude Code keys its LSP diagnostics registry per session rather than per agent, so an executor's errors land in
  the orchestrator's context and nothing in the product can stop them: there is no setting, and no hook runs between
  publication and the attachment. That was already known. What the warning about it said was too flat to use. It
  covered only `<project>/.claude/worktrees/agent-*`, so it stayed silent for the root Sidequest actually provisions
  under, and it said nothing at all about paths already swept from disk, which is the case where every diagnostic is
  guaranteed false.

  The warning now reads the board and names each foreign worktree by the lease that owns it: a live claim (expected
  mid-refactor state that never outranks that executor's own verify), a path already gone from disk (always false),
  or a candidate awaiting integration (worth reading before you integrate, and it outweighs an executor's `verify
  passed`). Both worktree roots are covered, and a swept path keeps its line only while it can still be publishing.
- A fan-out that crossed two worktrees now sorts itself out (SQ-2190)
  Worktree creation cannot tell which dispatch a new checkout belongs to. Its hook knows the session and the path,
  and the harness agent id that names the path only reaches the board later, so under a fan-out every sibling
  reservation is eligible and creation attributes them in creation order. Create them in any other order and each
  reservation ends up holding a sibling's checkout, which both executors then discover the hard way: the binding is
  crossed, so their claims fail as `unbound_dispatch` and two runs die on a reason nobody can act on.

  The first moment anything can tell them apart is the agent reporting the checkout it is actually running in, and an
  observation outranks a guess, so the pair is exchanged instead of refused. It only ever happens between two
  reservations of the same session that are both still unclaimed and identity-unbound, so a checkout is never taken
  from an executor that has proven it owns one, and a path no reservation in the session created still matches
  nothing and is still refused.

### workbench 0.88.3 → 0.88.4

#### Fixes

- Health findings stop calling an installed plugin missing (SQ-2211)
  A project can enable a plugin two ways: install it, or list it under `enabledPlugins` in its own
  `.claude/settings.json`. The second way leaves no row in Claude Code's install registry, and the health check
  only read the registry, so it announced "this project has a codebase map but no codebase-mapper install, so
  nothing maintains it" at a project whose committed settings enable exactly that plugin. Same for a Sidequest
  board enabled the same way. Both findings are classed as blocking the user, which is the worst place to be
  wrong.

  Marketplaces have the same split: a project can declare its own under `extraKnownMarketplaces` with
  `autoUpdate: true`, and that flag never lands in the user registry either, so two marketplaces that update
  themselves fine were reported as having auto-update off.

  Both questions now read the project's settings alongside the registry, honoring an explicit `false` in a
  higher-precedence file as the disable it is, while a layer that merely names something without a flag changes
  nothing. A user-level enable still reads as enabled everywhere rather than installed here. The registry keeps
  doing what it is actually good for, which is saying which version a project runs and where its cache lives.

  Net effect on the project that turned this up: three findings, all of them announced as blocking, down to the
  one that was true.

## v3.478.0 (2026-08-17)

### model-gateway 0.48.9 → 0.48.10

#### Fixes

- The gateway tells you when it needs you, instead of telling only the model (SQ-1901)
  The gateway's session-start hook has always noticed a half-configured state: not set up, not signed in, running
  but not wired to this session, a proxy it could not start. It said so on stdout, which is model context and
  nothing else, so the one person who could fix it never saw a word. A session sat unwired for hours and it took
  asking the model which hooks had run to find out.

  Now those states get one line in the session's system message, where you can actually see it, and each names its
  own exact command. Routine output stays out of it, so a healthy session says nothing to you. The hook always
  exits 0 for this reason: Claude Code reads a hook's message only from a clean exit, so failing loudly there
  would trade the line you can read for a bare "hook failed" badge. Running `ensure` yourself still exits nonzero.

  One new state is called out: wiring that exists only as an exported `ANTHROPIC_BASE_URL` with no settings file
  behind it. That routes the terminal you exported it in and nothing else, and `setup` deliberately will not copy
  an environment value into your settings, so it skipped the write on every run and said nothing useful about it.
  Both messages now name `env --write-user`.

### sidequest 4.52.6 → 4.52.7

#### Fixes

- A candidate review can only close from the tree it was asked to review (SQ-2207)
  A review-audit ticket bound to an exact candidate is dispatched into an isolated checkout at that commit, and
  its briefing tells it to detach onto it. Nothing checked that it was still standing there when it closed, so a
  reviewer that walked off the candidate could record a verdict about different code. That is how a commit whose
  own suite passed got rejected.

  A review now ENDS on its candidate. At a terminal `done` the board reads the review checkout's own revision:
  another commit is refused as `review_tree_mismatch`, which names the observed revision, the candidate, and the
  exact `git -C <worktree> checkout --detach <candidate>` repair, and a checkout it cannot read at all is refused
  as `review_tree_unobservable` and released as a technical blocker instead of closing unobserved. The reviewer
  is told the rule in its briefing, including that comparing against the integration branch never needs HEAD to
  move. A review that finds a defect is unaffected: it still releases with kind oracle.

### workbench 0.88.2 → 0.88.3

#### Fixes

- Project health findings you have to fix now reach you, not only the model (SQ-1900)
  The session-start health check emits its report as SessionStart additional context, which only the model reads.
  So a finding you personally had to go fix reached nobody. On 2026-08-13 it correctly found a Sidequest board
  whose install had been pruned away, auto-update off, and a stale marketplace cache, and none of that surfaced
  until someone thought to ask the model what hooks had fired.

  Findings that need YOUR action now get one line in the session's system message: the worst one, a count of the
  rest, and a nudge to ask for the full health report. A session with nothing wrong still says nothing at all,
  because this fires on every session start and noise is how a warning stops being read. Which findings those are
  is recorded where each one is produced, not guessed from its wording: a missing install, an unregistered
  marketplace, a gateway that is down or unauthenticated, and a Node or Claude Code below the floor block you;
  auto-update off and a stale cache are drifting on you. An install merely behind its cached version stays quiet
  here, because the update notice already names it with its remedy.
- A codebase map with nothing maintaining it now says so (SQ-2209)
  The session-start health check already tells you when a Sidequest board has lost its Sidequest install. A
  codebase map had no equivalent: a project carrying `.claude/.codebase-info` with codebase-mapper uninstalled kept
  injecting that map on every session start, which reads as maintained while it quietly goes out of date.

  That state is now a finding, with the same distinction the board check makes: a user-scope install is called out
  as having no project or local install rather than none at all. A project with no map is never asked to install a
  mapper.

## v3.477.0 (2026-08-17)

### codebase-mapper 2.15.4 → 2.15.5

#### Fixes

- Test fixtures pin their initial git branch, and a guard keeps them pinned (SQ-2201)
  `git init` takes its branch name from `init.defaultBranch`, and the full suite runs with global and system git
  config nulled out, so the same fixture started on `main` under `npm run test:files` and `master` under
  `npm run test:full`. A fixture that later named a branch did not fail cleanly there: `git checkout main` with
  no local `main` and an `origin/main` present creates a local branch tracking the remote, so the assertions ran
  against a tree the fixture never built. That cost two full-gate failures whose entire output was two
  unexplained shas.

  Every git fixture across both suites now passes `-b main` to `git init` (43 call sites), and a new guard test
  scans the sidequest test directory for a `git init` that inherits the ambient default. A test that is
  deliberately about the unconfigured default opts out with an `unpinned-initial-branch: <why>` comment, which
  is how the one honest case, the assertion that the full suite has no default branch configured, stays.

### model-gateway 0.48.8 → 0.48.9

#### Fixes

- Codex and Grok models stop vanishing five minutes after the gateway's last catalog write (SQ-2208)
  Sidequest treats a model-gateway catalog older than five minutes as absent, which is right: a catalog nobody
  has rewritten proves nothing about a gateway that may be down. Nothing rewrites it on its own, though, so on a
  healthy machine every Codex and Grok model silently disappeared from every board five minutes after whatever
  command last happened to touch the file, and stayed gone until some unrelated command touched it again. A board
  routing a category to a gateway model then refused to dispatch it as "not available from the live catalog".

  Readiness already refreshed a stale catalog through the newest installed gateway; the model list now shares that
  path, so a stale catalog costs one refresh per process instead of going dark. A failed refresh is retried after
  thirty seconds rather than pinned for the whole five-minute window, and a gateway that is down cannot spawn a
  child process per route resolution.

  That refresh had never actually worked. It parsed the gateway CLI's stdout, and `catalog --refresh --json` prints
  a human diagnostic line when the write preserves models from a subset response, so the parse threw and the
  refresh returned nothing in the exact case it exists for. Two fixes, one per side: the refresh now runs for its
  side effect and re-reads the catalog file, which is the authority, and the gateway keeps a `--json` invocation's
  stdout to data by emitting human lines on stderr. Its exit code is not the authority either, since it exits 0
  printing the stored catalog when the proxy is down, so an attempt counts as a refresh only when the file it left
  behind is current.

### sidequest 4.52.5 → 4.52.6

#### Fixes

- A missing remote integration ref refuses instead of silently rebasing the dispatch (SQ-2089)
  With `worktreeBase: origin-main`, a configured `integrationBranch` whose remote ref did not exist silently
  produced no integration target, so the isolated checkout was based on whatever main happened to be rather
  than on the branch the board named as its authority. That is how a recovery wave generated an immutable
  candidate parented on a stale commit nobody had configured.

  One catch covered two different situations. A repository with no `origin` at all has no remote baseline to
  want, so falling through to the non-integration default is right there and stays. A repository that HAS an
  origin but is missing that branch's remote ref is a configured authority that did not resolve, and it now
  refuses with the missing ref named and both ways out: fetch or push the branch, or set `worktreeBase` to
  `local-main` to fork the local branch instead. A refused baseline mints no dispatch token.

  Measured across a fixture with three distinct commits (stale `origin/main`, an advanced local `main`, and a
  separate configured branch), the other three combinations were already correct and still are: `origin-main`
  forks the remote ref even when local main is ahead, `local-main` forks the local branch, and a configured
  non-main branch is the authority rather than main. `dispatch.baseCommit` and the created worktree HEAD agree
  in every case that launches, and pushing the previously-unpushed branch makes the identical configuration
  legal.
- Test fixtures pin their initial git branch, and a guard keeps them pinned (SQ-2201)
  `git init` takes its branch name from `init.defaultBranch`, and the full suite runs with global and system git
  config nulled out, so the same fixture started on `main` under `npm run test:files` and `master` under
  `npm run test:full`. A fixture that later named a branch did not fail cleanly there: `git checkout main` with
  no local `main` and an `origin/main` present creates a local branch tracking the remote, so the assertions ran
  against a tree the fixture never built. That cost two full-gate failures whose entire output was two
  unexplained shas.

  Every git fixture across both suites now passes `-b main` to `git init` (43 call sites), and a new guard test
  scans the sidequest test directory for a `git init` that inherits the ambient default. A test that is
  deliberately about the unconfigured default opts out with an `unpinned-initial-branch: <why>` comment, which
  is how the one honest case, the assertion that the full suite has no default branch configured, stays.
- A candidate review is told to synchronize its worktree to the exact candidate (SQ-2203)
  A `review-audit` dispatch bound to a candidate recorded that commit as its baseline, and then nothing told the
  reviewer to go there. The only emitter of the "Worktree synchronization (run before work)" instruction
  required `dispatch.integrationTarget`, and a readonly dispatch never has one, because `readonly` alone makes
  `isolatedRepositoryDispatch` false where that target is chosen. So the reviewer kept whatever commit the
  harness gave its worktree, ran that tree's suite, and could reject a candidate whose own declared suite
  passed.

  The briefing now emits a candidate synchronization instruction whenever a dispatch carries a Git review
  candidate, whether or not an integration target exists: check `git rev-parse HEAD`, detach onto the candidate
  if it differs, and stop and report if that fails rather than reviewing what the worktree holds. No fetch is
  involved, because a linked worktree shares the project repository's object database and preparation has
  already resolved the commit there.

  The orchestration reference said dispatch "pins the review to that exact immutable commit in an isolated
  checkout", which was true of the board record and not of the checkout. It now says how the checkout gets
  there.
- Dispatching a ticket whose submission is pending refuses instead of minting an unclaimable attempt (SQ-2204)
  A ticket with a pending submission is parked for the publish transaction, and claiming one has always been
  refused with reason `submitted` because re-claiming would fork an already-verified commit. Preparing a
  dispatch over it was not refused, so it minted a token no executor could ever claim, and the fresh prepared
  attempt then outranked the submitted one in the dispatch projection while the submission stayed valid.
  Anything reading the current `dispatch.agentId` for provenance read an executor that never touched the
  candidate.

  Preparation now refuses while a submission is pending, before anything is written, and names the three exits:
  integrate it, `rework` it (which clears the submission, so it is the path to a replacement executor), or close
  it as an abandoned submission with evidence it never landed. A refused preparation mints no token and leaves
  the submitted attempt on top, so an attempt already recorded on a board this way stays in history rather than
  being retroactively dropped.
- An unprepared Codex claim names the executor the ticket actually answers to (SQ-2205)
  A readonly Codex ticket with no prepared dispatch refused a claim from the only executor it is ever spawned
  as, `sidequest-exec-dispatch-readonly`, and the refusal told it to spawn `sidequest-exec-dispatch` instead.
  The guard compared the caller's name against `exec.agent`, which is the read-write dispatch name for every
  Codex route whether the category is readonly or not. That is the exact refusal pair reported in SQ-2110, and
  it reproduces on a single version with no plugin skew.

  Claim refusals now name the executor prepare would record, which is the same authority the prepared-dispatch
  comparison already used, so the three refusals that name an executor before a dispatch exists
  (`executor_mismatch`, `effort_mismatch`, `direct_not_allowed`) all agree with it.

  Two agent-facing reference surfaces were stale in the same place. `routing-details.md` still showed the
  pre-collapse `sidequest-exec-dispatch-<effort>` shape and told the orchestrator to spawn `exec.agent`, which
  is the wrong executor for a readonly category; it now points at the executor the dispatch returned.
  `orchestration.md` claimed all five effort levels are provisioned for Codex dispatch, where in fact Codex
  dispatch is one read-write def and one readonly def, with effort carried by the route marker.
- A bound dispatch that never claimed can be retired on evidence instead of stranding its ticket (SQ-2206)
  A dispatch that bound a runtime and never claimed had exactly one exit: its own stop hook. Redispatch refused
  it as a live attempt, recovery evidence refused it as bound to a runtime, and session-start reconciliation
  skips bound attempts deliberately. So a runtime that died without firing that hook, a killed process, a closed
  session, a harness crash, left the ticket unreachable by every board path. The recorded recovery for that
  state was resuming the original session just to let it exit.

  A claim is a bound executor's FIRST action, so a bound attempt that has not claimed within the board's
  claim-idle backstop is not winding down, it is gone. Recovery evidence now retires that attempt, and only
  after the backstop: inside the window a live executor stays protected exactly as before, and the refusal says
  how many minutes are left and that the terminal hook is the normal exit. The retired attempt is recorded with
  failure shape `stranded_bound_launch_superseded`, distinct from the unbound `unclaimed_launch_superseded`.

  `pulse` now reports that state as `stalled` with "dispatch bound a runtime that never claimed, past the
  claim-idle backstop", because an orchestrator cannot reach for a recovery it is never told about. The CLI help,
  the MCP `recoveryEvidence` description, the claim-token refusal guidance, and the orchestration reference all
  name the second shape now.
- Codex and Grok models stop vanishing five minutes after the gateway's last catalog write (SQ-2208)
  Sidequest treats a model-gateway catalog older than five minutes as absent, which is right: a catalog nobody
  has rewritten proves nothing about a gateway that may be down. Nothing rewrites it on its own, though, so on a
  healthy machine every Codex and Grok model silently disappeared from every board five minutes after whatever
  command last happened to touch the file, and stayed gone until some unrelated command touched it again. A board
  routing a category to a gateway model then refused to dispatch it as "not available from the live catalog".

  Readiness already refreshed a stale catalog through the newest installed gateway; the model list now shares that
  path, so a stale catalog costs one refresh per process instead of going dark. A failed refresh is retried after
  thirty seconds rather than pinned for the whole five-minute window, and a gateway that is down cannot spawn a
  child process per route resolution.

  That refresh had never actually worked. It parsed the gateway CLI's stdout, and `catalog --refresh --json` prints
  a human diagnostic line when the write preserves models from a subset response, so the parse threw and the
  refresh returned nothing in the exact case it exists for. Two fixes, one per side: the refresh now runs for its
  side effect and re-reads the catalog file, which is the authority, and the gateway keeps a `--json` invocation's
  stdout to data by emitting human lines on stderr. Its exit code is not the authority either, since it exits 0
  printing the stored catalog when the proxy is down, so an attempt counts as a refresh only when the file it left
  behind is current.

## v3.476.0 (2026-08-17)

### sidequest 4.52.4 → 4.52.5

#### Fixes

- Verify-path warnings resolve arguments against the base the command establishes (SQ-1962)
  Dispatch validation told four tickets in a row that their existing test files were absent from the repo, and
  reported a git revision range as a missing file. It resolved every path-shaped token in the recorded verify
  command against the repository root, no matter what base the command set up.

  Measured before the fix, four of seven representative commands were wrong:

      npm --prefix plugins/sidequest run test:files -- test/mcp.test.ts   absent: test/mcp.test.ts
      cd plugins/sidequest && npm run test:files -- test/*.test.ts        absent: test/...
      git diff 1af30b7f..fa999563 --name-only                            absent: 1af30b7f..fa999563

  Arguments now resolve against the base their own command segment establishes, through `npm --prefix` or a
  `cd`, and the prefix operand is consumed rather than resolved a second time against the directory it just
  named. A `cd` moves the base for every segment after it wherever it appears, not only as the first one: real
  recorded commands walk between packages partway through with `cd ../workbench` and `cd ../..`. Git segments are skipped: revisions and paths share the same operand position there, and
  `base..candidate` is a range rather than a climb out of a directory, so nothing in one can be resolved
  without guessing. A base that is missing or outside the repo is left to the check that names the directory,
  instead of being reported again as absent files.

  A genuinely missing path still warns, and now names where the command would actually look for it
  (`plugins/sidequest/test/missing.test.ts` rather than a bare `test/missing.test.ts` that could mean either
  place).
- Anchor prose stops becoming symbol probes (SQ-1987)
  Whatever word sat before `in <path>` in an anchor became a source-symbol assertion, so ordinary sentences
  demanded ordinary English as code: `lives`, `both`, and `each` were each reported missing from a real file,
  and the author's only workaround was contorting the sentence until the parser stopped recognizing a claim.

  A symbol claim now needs explicit evidence: backticks the author typed, or a token shaped like code (an
  underscore, a `$`, or a camelCase hump). Measured over the 46 recorded anchor claims across these boards, 35
  were ordinary English and every genuine symbol among the rest still qualifies, including a commit sha and a
  sentence-initial capitalized word that both correctly stop warning. Missing-path warnings are untouched, and
  ticket-authoring guidance now says how to opt an all-lowercase identifier back into the check.
- Story decision freshness warnings are pinned across every temporal order (SQ-2079)
  A dogfood report said a story decision log warning named a decision that predated its ticket, on a ticket
  that was still todo with no claim. Four writers set the boundary that warning compares against (ticket
  creation, story attach, dispatch preparation, claim), so which one ran decides whether a decision counts as
  unseen, and a report like that means one of them did not run.

  Measured across eight temporal orders, the current build gets all of them right: a decision that predates the
  ticket is recorded as seen at creation, an unclaimed todo ticket is never told something is missing from a
  briefing it does not have yet, claiming and preparing both move the boundary to the moment they froze the
  briefing, and attaching a claimed ticket to a story inherits the decisions that story already had. Only a
  decision that lands after a claim or after a dispatch preparation warns, and it names which of the two it
  outran.

  Those eight orders are now a regression matrix in the suite. No behavior changed.
- Retire a prepared dispatch that never reached a runtime (SQ-2136)
  Recovery evidence only retired a dispatch whose outcome was `launched`, so a `prepared` attempt that never
  launched refused with a message asserting it was bound, claimed, checkpointed, or terminal when it was none
  of those. An orchestrator reading that refusal had no reason to believe the ticket was recoverable at all.

  `dispatch --recovery-evidence` (MCP `recoveryEvidence`) now retires either pre-runtime state, prepared or
  launched, as long as nothing downstream of the token exists: no runtime binding, no claim, no checkpoint. The
  retired attempt is preserved in `dispatch.attempts` with its evidence and its unlaunched timestamps, and one
  fresh dispatch identity is prepared. Bound, claimed, checkpointed, and terminal attempts still fail closed,
  and the refusal now names which of those it actually found instead of listing all four.

  The CLI help for `dispatch` also documents `--recovery-evidence`, which it accepted but never mentioned.
- A fixture gateway catalog no longer expires partway through a long test file (SQ-2199)
  The product treats a model-gateway catalog older than five minutes as absent, which is right on a real machine:
  a gateway that stopped answering should refuse dispatch and tell you to run `ensure`, not silently reroute.
  Twelve test files write one fake catalog at module load, so on a slow runner they cross that line mid-file and
  every codex route they set up starts refusing. That is what turned the v3.475.0 release commit red on
  windows-latest, in two scope tests that never mention a provider:

      not ok 746 - shared-tree live dispatches grow their scope without shedding the submission binding
      not ok 747 - MCP update lets the claim holder narrow isolated live dispatch scope but refuses combined
                   additions

  Both threw `Codex dispatch refused: model-gateway readiness is unavailable`, and a re-run of the same commit
  was green, so the failing input was elapsed time rather than anything in the diff. Measured on win32: a catalog
  stamped four minutes ago answers with readiness ready and one discovered model, one stamped six minutes ago
  answers with null and no models.

  A shared `beforeEach` now re-stamps whatever catalog `SIDEQUEST_DISCOVERY_DIRS` points at, so what a test
  proves depends on the catalog it seeded rather than on how long the suite has been running. The file that
  asserts the stale behavior itself keeps its own catalogs and does not use the hook.
- Verify preflight looks up each npm script in the package its own segment reached (SQ-2200)
  The preflight that refuses an unrunnable verify command stripped only a leading `cd` and then treated that
  one directory as the base for every following segment. So `cd first && npm run build && cd ../second && npm
  run build:check` had `build:check` looked up in `first/package.json`, and a command that walks between
  packages could be refused at filing time for a script that is exactly where it belongs.

  This is the same defect SQ-1962 fixed one function over in the path scanner, and it matters more here because
  this check throws rather than warns: a false positive blocks filing the ticket. The base now moves on any
  `cd` segment wherever it appears, and a `cd` that leaves the repository is still refused by the message that
  says so. Single-`cd` commands, which are nearly all of them, behave exactly as before.

## v3.475.0 (2026-08-17)

### sidequest 4.52.3 → 4.52.4

#### Fixes

- A race row that loses its own startup race no longer fails the gate (SQ-2197)
  The exact-deadline race test gives each row a 500ms deadline, and the phase root has to start a node
  interpreter, spawn a second node and record its descendant's pid inside that window. On a loaded
  windows-latest runner the deadline sometimes wins, and nothing about termination is broken when it does.

  Before SQ-2195 this appeared as a zero-byte pid file parsed as pid 0, reported as a descendant still live
  after 5000ms, blaming termination for a pid that was never written. With the pid file now written by rename it
  surfaced honestly as "the phase root never reported its descendant", which is accurate but still failed the
  gate on unchanged code.

  The row cannot simply be skipped: the root spawns its descendant before recording the pid, so a missing pid
  does not prove that no descendant exists. A row without a pid now skips only the by-pid terminality probe and
  still contributes to the marker check every row gets, which asserts the descendant never acted, the property
  the test exists to prove. At least 60 of the 100 roots must record a descendant, so the test reports a runner
  too loaded to be testing termination instead of quietly passing on marker checks alone.

## v3.474.0 (2026-08-17)

### sidequest 4.52.2 → 4.52.3

#### Fixes

- A raw commit in an isolated worktree no longer costs the write lease (SQ-2193)
  SQ-2182 fixed the commit path the board owns. A raw `git commit` reached the identical dead end by a route no
  guard covered: `guard-shared-tree-commit` skips any checkout whose `.git` is a file, which is every linked
  worktree, so the commit succeeded, recorded nothing, and every later Edit or Write in that worktree was
  refused for the rest of the run. Submit then demanded a release fragment the executor could no longer write.

  Denying the raw commit instead was the original plan and it turned out to be wrong. SQ-2180's preserve step
  tells a dirty continuation to run `git add -A && git commit` in exactly that worktree, and that step cannot
  go through the board tool, which commits declared scope only while preserving needs everything in the tree.

  So the write lease is what changed. It demanded the observed revision EQUAL the dispatch baseline; it now
  accepts any revision the baseline is an ancestor of, while the authorizing claim is still held. That is not a
  relaxation so much as making the lease agree with the contract executors already receive: the worktree
  synchronization step in every dispatch briefing defines a correct worktree as one where
  `git merge-base --is-ancestor <baseCommit> HEAD` passes. The two rules disagreed and the briefing's was right.

  Creation deliberately keeps exact equality. Submission ranges are computed against the baseline, so a
  worktree created even one commit ahead of it would attribute a commit this executor never wrote to the ticket.

  The refusals that remain now name their own cause instead of one shared message: foreign history says HEAD
  does not descend from the baseline, a released claim says the claim is gone, and an unreadable ancestry says
  that rather than implying drift. Ancestry is tracked as three states, not a boolean, so "could not read it"
  keeps refusing instead of collapsing into the same value as "is not an ancestor".

  `scripts/_exec-template.md` said `mcp__plugin_sidequest_board__commit` was the only sanctioned commit path,
  unscoped, which contradicted the preserve step it also ships. It is now scoped to the shared tree, and states
  the isolated-worktree tradeoff plainly: the board tool commits declared scope only, a raw commit takes
  everything including paths you never requested.
- Test bounds stop measuring how loaded the runner is (SQ-2194)
  Three separate gate failures on unchanged code came from the same mistake: an assertion with a tuned
  millisecond ceiling. SQ-2179, SQ-2191 and a 100ms flush window in the verify-capture test all failed because
  a loaded runner missed a bound, not because anything regressed.

  The remaining sites in the owned-process-tree test are converted to one named budget that separates
  "termination finished" from "termination hung". A hung path takes the whole phase timeout or never ends, so
  anything comfortably short of that timeout draws the same line, and a tighter number tests nothing extra.
  Two of the old call sites reported bounds of 900ms and 700ms in their failure messages while actually
  asserting 1600ms and 1200ms, which the shared helper makes impossible.

  One bound stays deliberately tight, and says why: 1884 of that test's 1885 sequences end with a supervisor
  that never settles, so the grace is spent on nearly every row and widening it would push the test past its
  own timeout. Its only assertion is on the green/not-green verdict, which does not depend on how long
  termination took.
- A value that is not a process id is refused instead of reading as live (SQ-2195)
  The Test workflow went red on `main` for v3.473.0, on windows-latest only, with one failure out of 1193:

      the descendant of race row 81 (process 0) was still live after 5000ms

  Process 0 is not a process id. `kill` reads 0 as a process group, so on win32 `process.kill(0, 0)` simply
  succeeds and `classifyProcessState(0)` answers `live` forever. The row waited out its entire budget and then
  reported a leaked descendant that had never existed, which is a worse failure than the flake: the message
  named termination as the cause when the real cause was a pid that was never recorded.

  It came from an unparsed pid file. The phase-root fixture wrote its descendant's pid with
  `fs.writeFileSync`, which creates the file before it fills it, and the race deadline kills that root at an
  arbitrary instant. A kill landing inside that window leaves a zero-byte file, and `Number('')` is 0.

  Three changes. `classifyProcessState` now throws on anything that is not a positive integer rather than
  answering a question the caller did not ask. The fixture writes its pid file by rename, which is atomic, so
  a reader sees either no file or the whole pid. And the pid readers validate what they parsed, so a fixture
  that failed to record a pid says exactly that instead of handing a bogus value to a termination assertion.
- Seed refresh no longer tries to nest a transaction (SQ-2196)
  An unrelated operation could fail with `cannot start a transaction within a transaction`. It took down a
  submission test on windows-latest, and the trigger was neither submissions nor that test: it was a routing
  profile left mismatched by something that ran earlier in the same process.

  `transaction()` has always been reentrancy-guarded, because SQLite has no nested transactions. The two
  routing-profile seed refreshers called `db.txn` directly and so could not see an open transaction. Both run
  from `database()`, which any code inside an open transaction is free to call, so a seed that needed repairing
  at that moment began a second transaction and threw out of whichever operation happened to be running.

  All three now share one depth-guarded helper, so a seed refresh reached from inside a transaction joins it
  instead of beginning its own. A test asserts that the helper is the only thing that begins a transaction,
  which is the part a future change could get wrong again.

## v3.473.0 (2026-08-17)

### sidequest 4.52.1 → 4.52.2

#### Fixes

- A continuation with retained uncommitted work is no longer told to discard it (SQ-2180)
  When an executor picked up a ticket whose previous attempt had left uncommitted work in its worktree, and
  a release had landed in between, the sync step told it to `git reset --hard` onto the new base. That would
  have destroyed the retained work, which existed nowhere else: not committed, not stashed, not pinned. One
  executor read the instruction, said it would destroy 11 files, and stopped to ask instead of following it.

  That state now gets a preserve-first sequence: commit the retained changes on the worktree's own branch,
  check that the commit really covers them, then rebase onto the new base. It also says why not to reach for
  `git stash` (the stash stack is shared with other worktrees and sessions, so a pop can take someone else's
  entry) and why to rebase rather than merge (a release deletes the changelog fragments it consumed, and
  merging an older base forward brings them back and re-ships released entries).

  The sync step for a clean worktree is unchanged.
- Continuations can reach their retained worktree again (SQ-2183)
  A ticket that ended with a retained worktree could not be redispatched. The continuation briefing opened by
  telling the executor to call `EnterWorktree` on that worktree, and `EnterWorktree` only accepts worktrees
  under `<repo>/.claude/worktrees` while board-retained ones live under the Sidequest home. Nothing
  reconciles those two locations, so the call failed every time, and executors released without doing any
  work because the first step of their contract was impossible.

  Moving the working directory was never necessary. The claim already binds the ticket to the retained
  worktree, so writes there are authorized, and the shared-checkout guard only refuses git mutations aimed at
  the shared root. The briefing now says to work the retained worktree by absolute path and run git against
  it with `git -C`, and it says plainly not to call `EnterWorktree`.

  The dirty-resume contract also now states that the retained changes were never committed and never stashed,
  so that worktree holds the only copy.

## v3.472.0 (2026-08-17)

### sidequest 4.52.0 → 4.52.1

#### Fixes

- Committing through the board no longer costs an executor its write access (SQ-2182)
  An executor that committed its work through the board lost the ability to write anything else in its own
  worktree. The commit moved HEAD away from the revision the dispatch recorded, the write guard read that as
  drift, and every following edit was refused. Submit then asked for a release fragment the executor was no
  longer allowed to create, so the run ended with finished work it could not hand in.

  The board now records the commits it authors for a held claim, and the write guard treats those as the
  executor's own sanctioned work instead of drift. Losing the claim still takes the write authority away.

  The refusal you get for a genuinely unexpected revision now leads with the reason and says plainly that
  scope is not the problem, because the old wording sent executors off to request access they already had.

## v3.471.0 (2026-08-17)

### sidequest 4.51.0 → 4.52.0

#### Features

- Concurrent dispatches from one session no longer collapse into no dispatch at all (SQ-2189)
  Two write executors launched from the same orchestrator session were both refused their FIRST edit, inside their own isolated worktree, and told they had no dispatch record for a shared-checkout write. Both correctly followed the recovery text and ended themselves, so write dispatch was unusable on that board for the rest of the session.

  The cause is that a dispatch record carries the session id and the executor name, and a fan-out gives every sibling the same pair. `dispatchIsolationExpectation` resolved a set of two candidates to no match at all, exactly as if the board had never heard of the executor. A dispatch that ran alone in the same session bound its runtime identity and wrote fine, which is why this only showed up under concurrency.

  The observed checkout now breaks the tie. Callers pass the worktree they are acting in, and a candidate set is narrowed to the dispatch that reserved that path, which can only ever pick from candidates that already matched on session and executor. The same evidence now also disambiguates runtime identity binding, where it had been used only when no agent name was supplied at all: a completed creation target is a reserved path unique to one dispatch, so it outranks a name, and gating it on a missing name left a named bind ambiguous whenever a sibling had no recorded name to filter against.

  Two things about the refusal itself:

  - A write confined to the agent's own linked worktree is no longer called a shared-checkout write. That classification pointed every reader at the wrong fault while the real one, an unresolvable dispatch identity, went unnamed.
  - The refusal now carries what the board actually saw: how many live dispatch records matched the session, the session and executor together, the agent id, and the observed worktree. Every cause of an unresolved identity used to produce the same sentence, and the hook payload that separates them is gone by the time anyone investigates.

#### Fixes

- Exact-deadline race rows no longer measure runner load (SQ-2191)
  The 100-row exact-deadline race test failed on windows-latest against unchanged production code: one row reported its phase root still alive 260ms after termination started, which is the sum of a 60ms termination grace and a 200ms cleanup drain. On a contended runner that window is not long enough to reap a spinning phase root every time.

  Both values are timeouts rather than sleeps, so a wider window costs nothing when the tree dies promptly and only changes what counts as a broken termination path. Raised to 400ms and 600ms. The combined window stays well under the descendant fixture's own 2000ms lifetime, which is what keeps the assertion honest: a descendant that self-exits instead of being terminated is still caught.

  Same class as the pid-recycling failure in the same test: a tuned millisecond bound measuring the runner instead of the behavior under test.

## v3.470.0 (2026-08-16)

### sidequest 4.50.8 → 4.51.0

#### Features

- Grooming can close a submission that never landed (SQ-2188)
  A ticket holding a submitted candidate that never reached the integration branch could not be closed at all. Grooming tried to record the candidate as delivered, which is refused because the commit is not reachable from the branch, and integration is refused because the candidate no longer merges. That left 46 tickets on one board with no legal closure, which is how a board fills up with work nobody can retire.

  `groom-close` now takes `--abandon-submission` (MCP `abandonSubmission`), which records the candidate as abandoned instead of dressing it up as a delivery. The reachability test is the mirror of the delivery path's: abandonment is legal only while the candidate is absent from the integration branch, so it can never be used to write off work that actually shipped. Attempting it on a candidate that did land is refused as `candidate_already_landed` and points at the delivery closure instead.

  The refusal an agent gets when a delivery closure fails now names the abandonment path and the evidence it needs, rather than leaving grooming with no move it knows about. That hint keys on whether the candidate is actually reachable from the integration branch, not on the refusal code: a stranded candidate is refused for divergence long before reachability is ever checked, and a candidate that did land can be refused for reasons abandonment would not fix, such as a pending candidate review. Keying it on the code sent one such ticket a message telling it to abandon work that had already shipped.

#### Fixes

- Stop the owned-process-tree gate failing on healthy code (SQ-2179)
  Two tests in the owned-process-tree suite failed on windows-latest against code they do not exercise, four times in one day across three commits, and passed on rerun of unchanged shas. Both were measuring the runner instead of the product.

  The exact-deadline race test collected all 100 descendant process ids and only probed them once the loop finished, about 50 seconds later. Windows recycles process ids aggressively, so an exited descendant's id could land on an unrelated live process by the time it was probed, which read as a leaked descendant. Each row now proves its own descendant terminal immediately, while that id still names only that descendant.

  The Windows live-handle test asserted termination finished in under 20ms as a stand-in for "no helper process was spawned". That timed the CI runner's load. The mechanism is stated directly in the result instead: only the directly-owned path reports no owned group id and makes the phase process its own owner. The latency bound stays, widened to the grace window the phase was actually given, where it still catches an escalation or a spawned terminator without failing on a busy machine.
- Grooming can close tickets whose work already shipped (SQ-2184)
  Closing a ticket whose work was already released used to be impossible. Every control-plane path refused it: plain grooming said `pending_submission`, passing a delivery commit said `missing_release_fragment`, and both `--integration` and `integrate` said `tip_mismatch` with a bare `.` as the offending path.

  Two things were wrong. The delivery-closure fragment check asked whether the release fragment still existed on disk, but the release cut deletes fragments when it consumes them, so the check was permanently false for anything already shipped. And a submission whose commit had already reached the integration branch produced an empty range, which the scope validator reported as the repo root being out of scope.

  The fragment check is now split: the pre-submit gate still requires the fragment on disk, while a delivery closure only requires it in the delivery commit that added it. A submission already reachable from the integration branch is recognised as reconciled instead of refused. Grooming a ticket that still holds a pending submission now records that submission as delivered, provided the commit is reachable from the integration branch and preserves the submitted content.

## v3.469.0 (2026-08-16)

### model-gateway 0.48.7 → 0.48.8

#### Fixes

- Keep newer gateway shims ready (SQ-2178)
  Keep active sessions routing through newer healthy gateway shims and refresh stale Codex readiness.

### sidequest 4.50.7 → 4.50.8

#### Fixes

- Close reviewed delivered submissions (SQ-2169)
- Keep newer gateway shims ready (SQ-2178)
  Keep active sessions routing through newer healthy gateway shims and refresh stale Codex readiness.
- Keep shared-checkout git available to the integrating session (SQ-2181)

## v3.468.0 (2026-08-16)

### codebase-mapper 2.15.3 → 2.15.4

#### Fixes

- Repair Stop-veto teardown race (SQ-2137)
  Keep a releasing Stop lock from deleting a replacement generation.

### sidequest 4.50.6 → 4.50.7

#### Fixes

- Reject stale shared-tree submissions (SQ-2152)
- Stabilize exact-deadline descendant evidence (SQ-2168)

## v3.467.0 (2026-08-16)

### sidequest 4.50.5 → 4.50.6

#### Fixes

- Bind read-only review identity after target completion (SQ-2159)
  A read-only executor whose subagent start raced its own worktree creation used to run to completion with no hook-bound runtime identity, so a finished independent review could not satisfy the candidate review gate and integration refused it. Sidequest now rebinds that identity on the executor's next board call, which every run makes to claim and to close, and only the exact reserved worktree binds. The shared checkout, a sibling or foreign target, a foreign agent, an ambiguous or terminal attempt, a replaced checkout, and a changed revision all stay unbound.
- Preserve delayed phase exit during cleanup (SQ-2166)
  Sidequest now keeps one phase exit from an already-started phase valid while timeout cleanup is in progress. Other post-timeout control traffic remains a protocol error.

## v3.466.2 (2026-08-16)

Hotfix release cut from `main`.

### sidequest 4.50.4 → 4.50.5

#### Fixes

- Retry identity binding after worktree completion (SQ-2153) [`6b2ddb2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6b2ddb2c9584b054d370d0983be74cdba3981fb3)
  Retries a worktree-isolated runtime binding only after its exact completed target is observed.

## v3.466.1 (2026-08-16)

Hotfix release cut from `main`.

### sidequest 4.50.3 → 4.50.4

#### Fixes

- Bind parent-started isolated agents to completed targets (SQ-2150) [`8cd7a22`](https://github.com/Eigenwise/eigenwise-toolshed/commit/8cd7a22d16592e3ea12f5dd2678d4a3265223d82)

## v3.466.0 (2026-08-15)

### sidequest 4.50.2 → 4.50.3

#### Fixes

- Preserve Sidequest worktree path casing (SQ-2132)

## v3.465.0 (2026-08-15)

### sidequest 4.50.1 → 4.50.2

#### Fixes

- Stabilize owned-process deadline checks (SQ-2127)
  Stabilized the exact-deadline process ownership check so CI consistently verifies descendant cleanup without affecting unrelated processes.
- Isolate submission tests from gateway state (SQ-2128)
  Submission lifecycle tests now use a fixed available route instead of local Model Gateway readiness.

## v3.464.0 (2026-08-15)

### sidequest 4.50.0 → 4.50.1

#### Fixes

- Fix linked worktree dispatch (SQ-2129)
  Linked worktree dispatches now bind to the registered project board.

## v3.463.0 (2026-08-15)

### model-gateway 0.48.6 → 0.48.7

#### Fixes

- Self-heal the shared model proxy (SQ-1996)
  Model Gateway's shim supervisor now checks proxy readiness, recovers an unavailable proxy with bounded single-flight backoff, and records timestamped recovery evidence.

### observability 0.7.9 → 0.7.10

#### Fixes

- Keep local telemetry ingesting during dashboard recovery (SQ-1954)
  Keep the observer and SQLite ingestion running when Docker or Grafana is unavailable, and report dashboard port drift without changing the dashboard container.
- Preserve telemetry storage headroom (SQ-1963)
  Observability now preserves writable SQLite headroom before its database cap, reports pressure actions and unrecoverable storage failures, and checks free disk space before a full manual vacuum.
- Start local telemetry before optional dashboard checks (SQ-2125)
  Observability now starts its local observer and collector before checking dashboard availability. When Docker is unavailable, dashboard activity lookup and provisioning are skipped while local telemetry continues to start.

### quartermaster 0.5.2 → 0.5.3

#### Fixes

- Remove the retired retro runtime alias (SQ-1966)
  Quartermaster no longer accepts the retired `mark-retro` command. Use `mark-resupply`.

### sidequest 4.49.0 → 4.50.0

#### Features

- Centralize project-neutral lifecycle transitions (SQ-1915)
  Sidequest now runs dispatched, direct, Git-backed, and immutable source-revision work through explicit lifecycle paths. Projects without Git, processes, or worktrees can submit, verify, integrate, and close reviewed revisions without invoking those adapters.
- Replace split worktree ownership with one lease (SQ-1917)
  Sidequest now admits worktree cleanup only through a terminal, identity-bound lease for a canonical registered worktree. Unknown, live, locked, unregistered, and reparse-point worktrees stay protected.
- Bind revision facts to hydrated candidates (SQ-1947)
  Sidequest now admits Git and immutable source revisions through one kernel decision. Source-revision retries restore the checkpointed candidate before one server-owned capability call, bind unavailable and successful facts to that candidate and its dispatch baseline, and prevent stale resolver registrations from returning after teardown.
- Make review binding transactional (SQ-2038)
  Sidequest binds a `review-audit` ticket to the exact candidate it reviews through one transactional
  transition. `add` and `update` take a `reviewTarget` (reviewed ref plus the submitted commit or source
  revision) and the store commits the review's `reviewTarget` and the source submission's `review` mirror
  inside a single storage transaction, so a failure between the two writes leaves neither side bound. No
  generic field or patch can set, change, or clear the binding, and retargeting needs a fresh review ticket.

  A bound candidate is frozen: reclaim, amendment, `clearSubmission`, and supersede fail closed, including
  on a legacy one-sided binding, and integration waits for the bound review to terminally complete. Dispatch
  revalidates the binding and pins the review to that exact immutable commit in an isolated checkout.
  Confirming a defect with `rework --review-ref` (by an identity other than the submitter) rejects the
  candidate permanently and forces a fresh ticket, attempt, commit, and review for the repair.
- Remove public candidate rejection (SQ-2120)
  Sidequest no longer lets any public route permanently reject a candidate that is bound to a
  `review-audit` ticket. `recordSubmissionRejection`, `reworkSubmission`, raw MCP `rework`, CLI `rework`,
  and reconciliation of a matching pending rejection all return one pre-write `candidate_review_locked`
  refusal, whatever `by` or `reviewRef` says, and neither half of the binding changes. There is no
  authenticated release principal to check: a handler sees nothing but caller-supplied JSON, so `by`,
  session labels, and publish-lock strings are all forgeable and none of them can stand in for one.
  `reviewRef` is still accepted and is now ignored.

  A review that finds a real defect records its evidence on the review ticket and releases that review with
  `kind=oracle`. The source submission, its `review` mirror, the review's `reviewTarget`, and the candidate
  commit stay byte-identical, integration stays blocked, and repair goes through a fresh ticket, dispatch,
  claim, commit, review, and candidate. `rework` still bounces an UNBOUND candidate back to `todo` for its
  owner, and historical rejected records stay readable and keep blocking integration.

  Integration now reads both runtime identities from the immutable terminal dispatch attempts instead of the
  mutable current dispatch: the source's `submitted` attempt for that exact commit and the review's terminal
  `done` attempt. A later prepared dispatch cannot rewrite that selection. A missing attempt, a missing agent
  id on either side, or the same agent id on both leaves integration blocked with `candidate_review_required`.

#### Fixes

- Keep board watches project-local (SQ-1925)
  Board watches now keep their notifications scoped to the selected project, so unrelated board activity cannot wake a Claude session.
- Retire terminal Sidequest teammates (SQ-1952)
  Sidequest now retires completed native teammates after preserving their terminal board handoff, so finished work no longer stays in the session roster.
- Restore auto-release recovery guidance (SQ-1953)
  Sidequest now tells an executor whose claim was auto-released how to recover the preserved commit.
- Refuse stale Sidequest mutations (SQ-1956)
  Sidequest now refuses board writes before they create work from a stale loaded plugin, naming the loaded and installed versions and directing agents to `/reload-plugins`. Reads remain available for diagnosis.
- Fold sibling warning paths (SQ-1958)
  Fold repetitive same-basename sibling warnings while retaining the full path set through board context retrieval.
- Pin story decisions in dispatch briefings (SQ-1960)
  Dispatch briefings now carry the exact story decision-log revision prepared for the ticket and identify later changes correctly.
- Make Sidequest full gate gateway-independent (SQ-1965)
  Sidequest's full test gate now uses its own ready Model Gateway catalog fixture, so it does not depend on a live local gateway.
- Wait for active waves before integration (SQ-1967)
  Sidequest waits for live claims in a submitted story wave to finish before reminding the orchestrator to integrate.
- Bind isolated worktrees before mutation (SQ-1968)
  Sidequest now reserves an isolated checkout against its dispatch before Git creates it, verifies the host-reported checkout when the executor starts, and refuses writes from unbound lookalike worktrees.
- Resolve delivery reachability against the live integration revision (SQ-1970)
  Hand-delivered Sidequest closures now retain the exact integration revision they checked, including commits added after the board started.
- Emit unchanged board warnings once (SQ-1971)
  Board watches now avoid repeating unchanged warnings after unrelated ticket updates while still delivering changed warning facts.
- Refuse invalid child shared-tree dispatches (SQ-1973)
  Shared-tree dispatch now requires the real project checkout, and executor-held claims cannot start child dispatches or a second live claim.
- Recover pre-claim dispatch retries (SQ-1975)
  Recover terminal dispatches that stopped before claiming while preserving worktree candidates with real progress.
- Keep test fixture boards private (SQ-1976)
  Sidequest test runs now use a private board home, so fixture projects no longer appear in your dashboard.
- Bind leases to checkout instances (SQ-1978)
  Sidequest now binds each isolated worktree lease to the checkout instance created for its dispatch. Recreating a linked checkout at the same path no longer inherits write or cleanup authority.
- Make claim identity transport-neutral (SQ-1986)
  Sidequest claim admission now resolves token files once in the store and validates the exact prepared executor consistently for CLI and MCP claims.
- Repair merged typecheck blockers (SQ-1989)
  Sidequest's merged lifecycle code now typechecks after preserving nullable story-warning boundaries and the canonical active dispatch route name.
- Restore EnterWorktree repository folding (SQ-1994)
  Sidequest now anchors EnterWorktree checkouts to their owning repository.
- Keep Sidequest skill loading lean (SQ-1995)
  Ticket-authoring detail now loads on demand, keeping the always-loaded Sidequest skill within its session budget.
- Reject stale provider catalogs (SQ-2000)
  Sidequest only advertises ready Model Gateway routes from fresh catalogs, keeping routing and the live model list aligned.
- Canonicalize prepared executor identity (SQ-2003)
  Sidequest now hydrates one canonical prepared-dispatch executor identity across briefing, claim admission, guidance, and lifecycle adapters.
- Enforce terminal cleanup authority (SQ-2009)
  Sidequest now removes isolated checkouts only when the store recorded a terminal lifecycle transition and the checkout still matches its completed WorktreeCreate identity. Nonterminal, markerless, recreated, ambiguous sibling, and mismatched checkouts are preserved.
- Fix CLI delivery closure (SQ-2011)
  `groom-close --delivery-commit` now delegates delivery validation and closure to the shared store transition instead of crashing on a private helper.
- Align readonly dispatch checkout (SQ-2014)
  Read-only dispatches now default to an isolated checkout, so their Agent spawn and briefing agree when an orchestrator is already in a linked worktree.
- Accept merge delivery lineage (SQ-2016)
  Reviewed hand-delivered repairs now derive merge delivery paths from the first parent delta, so valid recovery supersession stays available.
- Enforce exact dispatch launch (SQ-2028)
  Dispatch executors now require the exact current prepared briefing command before their launch is recorded.
- Repair usable-route recovery guidance (SQ-2035)
  Sidequest now keeps unavailable routes inline and requires Board MCP reconnect and fresh dispatch for lifecycle recovery.
- Stop false unchecked CI events (SQ-2049)
  Sidequest's board watch now decides whether the tracked remote head is green only from completed successful runs for that exact SHA. A local branch ahead of its upstream cannot turn a terminal-green historical head into an actionable unchecked event.
- Document bounded build checks (SQ-2057)
  Sidequest's TypeScript rewrite contract now documents isolated generated-output checks and bounded build process cleanup.
- Fail cleanup signal errors (SQ-2070)
  Sidequest now treats owner cleanup signal failures as failed full-gate phases and rejects malformed, duplicate, or out-of-state diagnostics with `EPROTO`.
- Pin surgical planning before dispatch (SQ-2073)
  Sidequest now pins a visible surgical planning contract before substantial or ambiguous feature work dispatches, with bounded review and re-planning rules in its shipped guidance.
- Ban implementer self-review explicitly (SQ-2087)
  Sidequest implementation executors now explicitly leave review of their own candidates to the orchestrator, alongside the existing ban on controlling candidate review tickets.
- Preserve ignored path bytes (SQ-2095)
  Sidequest now keeps ignored paths NUL-delimited through linked-worktree visibility checks, including names with quotes and newlines.
- Refuse dirty integration targets (SQ-2105)
  Sidequest now refuses integration into targets with staged, unstaged, untracked, or unmerged checkout state.
- Close normalized delivered legacy scope (SQ-2108)
  Sidequest can close delivered legacy submissions with only an empty or normalized root scope, while preserving exact target reachability and concrete scope checks.

## v3.462.0 (2026-08-13)

### codebase-mapper 2.15.2 → 2.15.3

#### Fixes

- Permit bounded readonly artifacts (SQ-1843)
  Readonly artifact dispatches can write their declared map scope while Sidequest refuses every other project path.
- Stop lock teardown is race-safe (SQ-1903)
  Make Stop-veto lock release tolerate concurrent directory entries during teardown.

### observability 0.7.8 → 0.7.9

#### Fixes

- Cap dense Grafana charts (SQ-1909)
  Grafana usage dashboards now auto-size time buckets and cap dense cost and context charts at 120 points, so week-long views do not swamp the browser.

### quartermaster 0.5.1 → 0.5.2

#### Fixes

- Add approved optimization rounds (SQ-1908)
  Quartermaster now proactively offers a focused development-setup optimization round and waits for current approval unless the user has explicitly granted standing permission. Sidequest now keeps specific one-file and one-prompt requests inline by default, while requiring approval before proactive or expanded work unless standing permission covers it.

### sidequest 4.48.1 → 4.49.0

#### Features

- Warn before isolated dispatches fork stale main (SQ-1890)

#### Fixes

- Permit bounded readonly artifacts (SQ-1843)
  Readonly artifact dispatches can write their declared map scope while Sidequest refuses every other project path.
- Keep review dispatches on the shared checkout (SQ-1857)
  Executor briefings now name their local CLI fallback, review-audit dispatches use the shared checkout by default, and isolated executors can inspect it with read-only Git commands.
- Restore read-only external output dispatch (SQ-1874)
  Sidequest restores the read-only external-output dispatch route.
- Preserve control-plane comment authors (SQ-1892)
  Control-plane comments now retain their own author identity instead of appearing to come from an active executor.
- Clarify attestation artifact mismatch errors (SQ-1897)
  Attestation verify errors now show the expected artifact prefix and the submitted first segment.
- Name processes blocking worktree cleanup (SQ-1898)
  Worktree cleanup now identifies Windows processes that still reference a directory it could not remove.
- Stop terminal executor tool calls (SQ-1902)
  Terminal executor tool calls now stop with the board's recorded closeout evidence.
- Clarify board dispatch authorization (SQ-1904)
  Enabled Sidequest boards now explicitly authorize executor dispatch, require visible notice when substantive work stays inline, and allow a 4 KB SessionStart context so the full operating contract and prioritized workforce survive together.
- Parallel orchestration guidance (SQ-1905)
  Sidequest now tells orchestrators to split independent item sweeps into concurrent shard tickets while keeping dependent and shared-design work together.
- Watch GitHub CI (SQ-1906)
  `sidequest watch` now reports failed GitHub Actions runs and heads that have not reached a green run.
- Continue compatible dispatches after upgrades (SQ-1907)
  Sidequest sessions with claim self-heal now continue dispatching across a newer compatible installed version while recording and reporting the skew. Unknown, schema-incompatible, and older loaded versions still require a reload.
- Add approved optimization rounds (SQ-1908)
  Quartermaster now proactively offers a focused development-setup optimization round and waits for current approval unless the user has explicitly granted standing permission. Sidequest now keeps specific one-file and one-prompt requests inline by default, while requiring approval before proactive or expanded work unless standing permission covers it.

## v3.461.0 (2026-08-13)

### sidequest 4.48.0 → 4.48.1

#### Fixes

- Keep executor release fragment scope in sync (SQ-1845)
  Let dispatched executors create the release fragment their submission needs.
- Configure Python UTF-8 during dispatch (SQ-1862)
  Sidequest dispatch now configures UTF-8 Python output for Windows projects that contain Python sources.
- Ignore heredoc prose in Git safety guard (SQ-1869)
  Git safety checks now ignore commit-message heredoc bodies while continuing to block executable release commands.
- Explain shared-tree fallback for refused isolation spawns (SQ-1871)
  Dispatch guidance now names the deliberate shared-tree fallback when Claude Code refuses an isolated worktree, and reclaims untouched unclaimed worktrees before replacement dispatches.
- Allow bounded dispatch diagnostics (SQ-1872)
  Adds a read-only, three-turn diagnostic probe for checking the dispatch path when ticket dispatch is unavailable.
- Keep shared dispatch scope bindings grow-only (SQ-1873)
- Fix Sidequest submission range remedies (SQ-1875)
- Fix Sidequest hand-delivery closure guidance (SQ-1876)
- Restored sessions are told stale task reminders are stale (SQ-1877)
  The context-restored orchestrator briefing now says that a restored window replays background-task reminders which can name already-finished agents, so the board is the authority and those names are not worth an investigation round.
- Accept a body file on add and update, and refuse unsupported flags (SQ-1878)
  `sidequest add` and `sidequest update` now read a description from `--body-file`, the same way `comment`, `done`, and `submit` already did. Every command also refuses a flag it does not support instead of discarding it silently, so a misapplied flag can no longer leave a ticket written with a missing field.
- Preserve a SessionStart worktree from its own sweep (SQ-1879)
  SessionStart worktree cleanup now keeps the linked worktree running that session, even when the board resolves its project to the main checkout.
- Submit preserved work after worktree cleanup (SQ-1880)
  Submit now validates a reachable pinned commit from the board repository when its executor worktree has been swept. Its two remaining dead-end refusals, an undeclared file scope and a commit it cannot inspect, now name the handback an executor can actually perform instead of stopping at the diagnosis.
- Accept harness worktrees from linked sessions (SQ-1881)
  Sidequest now accepts an executor worktree that Claude Code creates under the invoking linked worktree.
- Keep verified work off user handoffs (SQ-1882)
  Executors now record evidence-backed blockers instead of handing commands to an absent user, and orchestrators are told how to deliver verified work when a board path refuses it.
- Heal version-skewed dispatch claims (SQ-1884)
  Token-valid dispatch claims now refresh a stale executor name after a Sidequest update.
- Watch actionable board events (SQ-1889)
  Adds `sidequest watch` for orchestrators to receive scope requests, blockers, liveness failures, and other actionable board events through Claude Code Monitor.
- Add executor survival guidance to briefings (SQ-1891)
  Executor briefings now tell routed workers to verify early, submit verified partial work, and commit before their run ends.

### workbench 0.88.1 → 0.88.2

#### Fixes

- Report stale worktree processes (SQ-1864)
  Toolshed Doctor now reports Windows processes whose command lines still reference a swept project or Sidequest worktree.

## v3.460.0 (2026-08-13)

### codebase-mapper 2.15.1 → 2.15.2

#### Fixes

- Refresh small maps inline (SQ-1858)
  Small codebase map refreshes now run inline. Large structural changes still use the map handoff.

### observability 0.7.7 → 0.7.8

#### Fixes

- Reliable hook spool draining (SQ-1849)
  Hook spool draining now has enough time for busy Windows runners and reports remaining entries if it times out.

### quartermaster 0.5.0 → 0.5.1

#### Fixes

- Learn repeated permission approvals (SQ-1859)
  Quartermaster can now opt into learning repeatedly approved safe permission rules for each project.

### sidequest 4.47.2 → 4.48.0

#### Features

- Oracle parking, a terminal state for human-verdict waits (SQ-1856)
  An executor that needs a human judgement call no longer has to sit on its claim waiting for
  one. `release` takes a new kind, `oracle`, which parks the ticket as `awaiting-oracle` and
  requires an ask stating what the human must decide; releasing with `oracle` and no ask is
  refused. The parked ask, and the verdict once it exists, ride along in the executor briefing
  on the next dispatch, and the release-kind guidance names the new option.

#### Fixes

- Refuse external declared files (SQ-1852)
  Sidequest now rejects declared files outside the repository before dispatch.
- Claim scope shedding (SQ-1853)
  Claim holders can remove incorrectly declared paths while their work is active.
- Ignore unbound dispatch retries (SQ-1854)
  Dispatch retries that never bound no longer trigger the repeat-failure guard, and now explain how to recover the binding.
- Board API friendlier arguments (SQ-1855)
  Board calls now accept common argument aliases, suggest close parameter names, and offer compact list output.
- Retry busy SQLite mutations (SQ-1860)
  Sidequest now waits longer for SQLite writers and retries bounded busy top-level mutations before surfacing a lock error.
- Report story contract byte overage (SQ-1861)
  Oversized story execution contracts now report their measured UTF-8 size and the number of bytes over capacity.
- Configurable dispatch worktree base (SQ-1863)
  Boards can now choose whether isolated dispatches start from origin/main or local main.
- Warn isolated agents about heredocs (SQ-1867)
  The harness refuses heredocs inside an isolated worktree, so a new PreToolUse guard catches
  one before the harness does and tells the agent to write the script to its scratchpad and run
  it by path. The CLI help stopped recommending heredocs for multi-line `-d`/`-m` values too; it
  now names `$'...\n...'` as the form that works everywhere.
- Preserve repeated CLI scope flags (SQ-1870)
  Repeated `--files` values now preserve every declared scope path.

## v3.459.0 (2026-08-12)

### sidequest 4.47.1 → 4.47.2

#### Fixes

- Fix briefing --token-file rejecting every executor with a missing nonce (SQ-1866)
  The token-file dispatch flow shipped in 4.47.0 never worked end to end: `briefing --token-file` validated the token, then rendered with the raw `--token` option, which is empty in token-file mode, so every executor's mandatory first command threw "dispatch briefing nonce is required". The briefing now renders with the token the store resolved from the file, and the regression test spawns the compiled CLI the way an executor does, which is the seam the old store-level test missed.

## v3.458.0 (2026-08-12)

### sidequest 4.47.0 → 4.47.1

#### Fixes

- Refuse irrecoverable unscoped dispatches (SQ-1846)
  Dispatch now refuses write-capable tickets with no declared files when the board has no automatic scope policy that can grant the executor's first request. Read-only work, explicit unscoped overrides, and boards with matching automatic scope policies keep working.
- Keep isolated dispatch worktrees bound to one ticket (SQ-1847)
  Concurrent isolated dispatches with the same runtime identity now refuse an ambiguous multi-bind instead of stamping one agent worktree on every ticket.
- Preserve dirty worktrees (SQ-1848)
  Worktree sweeps keep reachable worktrees with tracked uncommitted changes.
- Guard the patch-equivalent sweep branch against uncommitted work too (SQ-1850)
  The sweep learned to preserve a worktree holding uncommitted tracked edits, but only on the reachable branch. A worktree whose commits are already upstream by content, without its own commit being an ancestor, still went through the patch-equivalent branch and took the edits with it. Both settled-branch removals are guarded now.
- Stop local suite runs from borrowing the developer's Claude session (SQ-1851)
  A suite run started from inside Claude Code inherited a real session and agent id, and CI has neither. A claim that never passed `--session` bound off that ambient identity and went green locally while CI refused it as `unbound_dispatch`. The hermetic suite environment now strips `CLAUDE_CODE_SESSION_ID`, `CLAUDE_SESSION_ID`, `SIDEQUEST_SESSION` and `SIDEQUEST_AGENT`, so a local `npm run test:full` and the release cut both run identity-free like CI. A test that needs an identity sets its own.

## v3.457.0 (2026-08-12)

### observability 0.7.6 → 0.7.7

#### Fixes

- Declare the observability suite timeout in its manifest (SQ-1828)
  The observability suite can exceed Node's 120s per-file test timeout on Windows CI runners. The timeout is now declared as suiteTimeout in the plugin manifest, so every consumer of the suite resolver agrees: the CI matrix, the release cut's verification, and the board's verify command.

### sidequest 4.46.1 → 4.47.0

#### Features

- Pass dispatch credentials by token file (SQ-1834) [`07c96d9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/07c96d96)
  An executor no longer has to retype a dispatch token into a shell command. The credential is handed over by file, so a model that drops, reorders, or truncates a character in the command can no longer fail its own claim.

#### Fixes

- Show MCP tools/list budget use (SQ-1833)
  Sidequest now prints the MCP tools/list payload, reserve, remaining headroom, and per-tool byte use after a build. The dispatched tool schema again explains recovery evidence and labels the dispatch result.
- Say why a scope request was refused, and document --file (SQ-1846)
  A ticket that declares no files refuses every scope request it can ever make, because package scope is derived from the declared roots. The refusal comment used to name only the refused paths and tell the executor to hand back, so the run ended and the orchestrator re-derived the cause by hand. It now says the ticket declares no files and names the one command that fixes it.

  The CLI help for `add` and `update` never mentioned `--file`, though both have accepted it all along. An orchestrator reading `--help` concluded the CLI could not declare file scope at all and filed unscoped write tickets through it. Both usage lines now carry it, and `add` says what happens to a write ticket without it.

### workbench 0.88.0 → 0.88.1

#### Fixes

- Refuse unconfigured Python packages (SQ-1841)
  Workbench code intelligence now asks for a package virtual environment instead of using system Python for packages that declare dependencies.

## v3.456.0 (2026-08-12)

### quartermaster 0.4.1 → 0.5.0

#### Features

- Add C++ code intelligence (SQ-1840)
  Workbench can use clangd for C and C++ when the project supplies a current compile database.

### workbench 0.87.0 → 0.88.0

#### Features

- Add Python code intelligence (SQ-1837)
  Add Pyright code intelligence with package-aware Python interpreter resolution.
- Add C++ code intelligence (SQ-1840)
  Workbench can use clangd for C and C++ when the project supplies a current compile database.

## v3.455.0 (2026-08-12)

### quartermaster 0.4.0 → 0.4.1

#### Fixes

- Generalize code-intel tools across languages (SQ-1836) [`94e32b0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/94e32b07)
  Generalized the code-intel MCP tools from typescript_definition, typescript_references, and typescript_diagnostics to definition, references, and diagnostics; each call now selects its language server from the requested file extension. Client registry keys by (root, language) so one root can host several servers. Quartermaster setup reference updated to the new tool names.

### workbench 0.86.2 → 0.87.0

#### Features

- Generalize code-intel tools across languages (SQ-1836) [`94e32b0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/94e32b07)
  Generalized the code-intel MCP tools from typescript_definition, typescript_references, and typescript_diagnostics to definition, references, and diagnostics; each call now selects its language server from the requested file extension. Client registry keys by (root, language) so one root can host several servers. Quartermaster setup reference updated to the new tool names.

## v3.454.0 (2026-08-12)

### sidequest 4.46.0 → 4.46.1

#### Fixes

- Make dispatch tokens easier to copy (SQ-1830)
  Dispatch tokens now use grouped lowercase characters and explain how to recover from a transcription mistake.
- Recover unclaimed dispatches (SQ-1831)
  Dispatch can supersede a launched executor that never bound, claimed, or checkpointed when the orchestrator records the failed-claim evidence.
- Restore dispatch route labels (SQ-1832)
  Running executor rows again show the readable model and effort label.

## v3.453.0 (2026-08-11)

### sidequest 4.45.0 → 4.46.0

#### Features

- Agent-list rows stop showing raw route markers (SQ-1827)
  FleetView showed two kinds of executor labels: the readable "GPT-5.6 Sol, high · <title>" next to a raw "[sidequest-route ...]" tag. The board stored a proper description in both cases; Claude Code previews the prompt's first line for some rows, and the dispatch stub put the route marker there. The marker now rides at the end of the stub (the gateway's marker scan is position-independent, only the count matters), so any first-line preview shows "Implementation context:" and the ticket title. agentSpawn also strips markers embedded anywhere in a supplied label instead of only rejecting exact-match ones, falling back to the generic label only when nothing readable remains.

## v3.452.0 (2026-08-11)

### workbench 0.86.1 → 0.86.2

#### Fixes

- Doctor audit stops reporting a healthy model gateway as down (SQ-1826)
  The session-start audit parsed the model-gateway doctor's output with regexes that no longer matched its healthy phrasings: the proxy line says "answering /v1/models" (not "running"), and the version line carries the binary name before the number. Every healthy gateway reported "proxy or router is down" plus "proxy is missing or has no readable version". The parser now accepts the real phrasings, and a drift test pins them against the model-gateway source so a rewording fails the suite instead of shipping a false alarm.

## v3.451.0 (2026-08-11)

### sidequest 4.44.2 → 4.45.0

#### Features

- Scope grants now reach re-dispatches and post-release submits (SQ-1825)
  Files declared after an executor handback now enter the next dispatch's binding (the released binding is unioned with the current effective scope instead of replacing it), and the submit gate stops enforcing a terminal dispatch's frozen binding: once a dispatch is dead, admitted scope comes from the ticket's current files, matching what pulse already reports. Previously a path the orchestrator declared and granted mid-ticket stayed refused through every later submit and had to ship as an out-of-band commit (the-bot-resurrection SQ-825, three refused submits).

## v3.450.0 (2026-08-11)

### codebase-mapper 2.15.0 → 2.15.1

#### Fixes

- Stabilize Stop hook concurrency checks (SQ-1823)
  Made Codebase Mapper's concurrent Stop hook checks reliable on busy CI runners.

## v3.449.0 (2026-08-11)

### codebase-mapper 2.14.4 → 2.15.0

#### Features

- Mapper skills get the map committed, .map-state.json included (SQ-1824)
  Both skills now commit the map themselves (outside shared-tree artifact mode) instead of reminding the user, explicitly including `.map-state.json`, and detect the broad `.claude/*` gitignore that made `git add` warn and agents wrongly treat the map as local-only, adding the `.codebase-info` negations in the same commit.

## v3.448.0 (2026-08-11)

### quartermaster 0.3.0 → 0.4.0

#### Features

- Carry the capability-capture charter into every session and run resupply proactively (SQ-1822)
  The SessionStart hook now keeps the capability-capture charter in front of Claude (turn the task done three times into a skill, map entry, rule, or measurement, offered in the moment), stepping aside where setup seeded the per-prompt live rule. The resupply nudge has Claude run the pass at the next natural pause instead of merely suggesting it, and fires sooner: 4 sessions / 6 friction events / 24h cooldown.

## v3.447.0 (2026-08-11)

### observability 0.7.5 → 0.7.6

#### Fixes

- Drop idle projects from the Cost by project panel (SQ-1821)
  Projects with no priced usage in the window no longer render as permanent $0.00 rows in the Cost by project legend and tooltips.

## v3.446.0 (2026-08-11)

### observability 0.7.4 → 0.7.5

#### Fixes

- Keep recharge rollups responsive (SQ-1818)
  Keep session-end recharge rollups from blocking telemetry ingestion on long sessions.
- Resume partially drained hook spools (SQ-1819)
  Hook spool drains now keep committed rows out of later attempts and report drains that remain stuck past their deadline.

## v3.445.0 (2026-08-11)

### model-gateway 0.48.5 → 0.48.6

#### Fixes

- Refresh model gateway catalogs (SQ-1269)
  Model Gateway now advertises current Codex and Grok subscription models, using the Grok CLI cache when available.

### sidequest 4.44.1 → 4.44.2

#### Fixes

- Preserve retained continuation checkpoints during worktree sync (SQ-1745)

## v3.444.0 (2026-08-11)

### quartermaster 0.2.2 → 0.3.0

#### Features

- /quartermaster:retro becomes /quartermaster:resupply, and asks what would make the work easier (SQ-1815)
  **The command changed: `/quartermaster:retro` is now `/quartermaster:resupply`.** Your session tallies and decision ledger carry over untouched, including the timestamp of your last pass.

  The old skill was a friction hunt: count the denials, the corrections, the interrupts, the commands you kept retyping, then fix those. That misses the improvements that matter most, because the best ones leave no trace. When you need a measurement that doesn't exist yet, nothing errors, nothing gets denied, nobody corrects you, and you only do it once, so every "did this happen repeatedly" threshold skips right past it. Removing friction gets you back to the speed you already expected. Adding a capability moves that baseline.

  So the pass now starts from what you're actually trying to get done, then looks for what's missing against it, in value order: something you have no way to measure, work you keep doing by hand, knowledge you keep re-deriving, and only then the setup pushing back at you. Findings route to a new destination list that puts a measurement built as a committed skill at the top and permissions near the bottom, with a project-knowledge destination that didn't exist before.

  A goal phrased as a standard ("make it reliable", "make sure the output is correct") is the case this is really aimed at. You can't close one of those without a way to check it, so every fix underneath stays a guess and the same argument reopens a week later. That missing ruler is now the highest-value thing the skill can propose.

  Hence the name. A quartermaster keeps a unit supplied: `setup` outfits a new workspace, and `resupply` works out what an existing one is short of and gets it. "Retro" pointed backwards at what went wrong, which is exactly the frame this drops.

  The self-improvement live rule that quartermaster installs on every workspace got the same treatment, and both it and the skill now send new skills through skill-creator instead of suggesting it in passing. Hand-rolled skill files tend to encode the one example in front of you and end up too vague to trigger when you need them.

  Value order is where the pass *looks*, not the order it *proposes* in. A missing measurement leads only when the history actually attests it: a goal restated and never met, a check improvised dozens of times, one question answered two different ways. Read off a single session title plus a habit, it gets labelled as inference and ranks below the cheap fixes you can be sure about, and on a project holding no standard at all the honest answer is that there's nothing to build. That distinction came out of running the skill against three sandboxed histories: without it, a project shipping steadily against a working test suite got an invented measurement gap ranked first, above two well-evidenced fixes.

  Numbers quoted back at you are now the aggregate's numbers as it reports them, and nothing gets shown as a command that was run unless it was. The whole point of mining is that you don't have to take the pass on trust.

## v3.443.0 (2026-08-11)

### observability 0.7.3 → 0.7.4

#### Fixes

- Raise the observability database cap to 4GB (SQ-1813)
  The 1 GB cap was passed within two days on a machine writing about 625 MB of telemetry a day, and 30-day retention could never bring it back under. The default is now 4 GB, so size pruning starts roughly a week in rather than immediately, and it drops whole oldest days when it does.

## v3.442.0 (2026-08-11)

### observability 0.7.2 → 0.7.3

#### Fixes

- Keep observer hook-spool failures visible (SQ-1812)
  Observer hook-spool drain failures now log their cause, appear in health, yield between batches, and move repeated failures into a dated poison file.
- Prune the observability database by size, without stalling the observer (SQ-1813)
  Retention pruning could never bring a database back under its 1 GB cap, so the file only grew. Pruning now also drops the oldest days once the cap is passed, a few days per pass so it never blocks ingest, and `/toolshed-doctor` reports the storage block instead of skipping it. Reclaiming the file space runs `VACUUM`, which takes about a minute per 2 GB, so only the `prune-observability` CLI does that.

### workbench 0.86.0 → 0.86.1

#### Fixes

- Prune the observability database by size, without stalling the observer (SQ-1813)
  Retention pruning could never bring a database back under its 1 GB cap, so the file only grew. Pruning now also drops the oldest days once the cap is passed, a few days per pass so it never blocks ingest, and `/toolshed-doctor` reports the storage block instead of skipping it. Reclaiming the file space runs `VACUUM`, which takes about a minute per 2 GB, so only the `prune-observability` CLI does that.

## v3.441.0 (2026-08-10)

### quartermaster 0.2.1 → 0.2.2

#### Fixes

- Retire Codegraph (SQ-1812)
  Codegraph is gone: the plugin, its marketplace entry, its docs page, and its MCP server. It never earned its keep next to the tools already in the shed. Grep, LSP, and Codebase Mapper cover the same ground without a pinned Pyright, a pinned TypeScript, a SQLite graph, and a 16-second query.

  Nothing else depended on it. Quartermaster's setup skill no longer has to explain why not to recommend it.

  If you have it installed, remove it in `/plugin` and delete `~/.claude/codegraph` (the graph snapshots and the pinned runtimes, which run to a gigabyte or so). Nothing else on disk is left behind.

## v3.440.0 (2026-08-10)

### codegraph 0.3.0 → 0.4.0

#### Features

- Codegraph never indexes worktrees, nested checkouts, or virtual environments (SQ-1811)
  Codegraph indexes your project's source and nothing that merely sits inside it. An agent worktree, a nested clone, a submodule, or a virtual environment is now excluded by one shared policy that reaches project discovery, freshness, the Pyright config, and the TypeScript source filter.

  A worktree used to be skipped only because Pyright excludes dot-directories by default, so a worktree root at any other path would have landed in the graph as a second stale copy of every symbol. Worktrees are recognized two ways, because one is not enough: a `worktrees` or `.worktrees` directory by name, and any directory carrying its own `.git` file or directory. A copied worktree carries no git marker; a worktree placed outside the conventional directory carries no conventional name.

  Virtual environments are found by `pyvenv.cfg` rather than by name, so an environment called anything is still excluded. It remains a resolution input, so imports into installed packages still resolve, but its files never become graph nodes.

  Codegraph now passes its exclusions to Pyright explicitly, including the three Pyright would otherwise supply on its own, because supplying any exclusion silently drops those defaults. Your project's own `exclude` still applies and is added to, never replaced.

## v3.439.0 (2026-08-10)

### codegraph 0.2.0 → 0.3.0

#### Features

- Python indexing actually reaches the shipped MCP entrypoint (SQ-1730)
  Python support landed in 0.2.0 complete and unreachable: bin/codegraph-mcp.js was hand-written JavaScript beside a src/bin TypeScript copy that nothing compiled, and only the hand-written one shipped. It never registered PythonLanguageProvider, so a Python project indexed to an empty snapshot with no error. bin/ is now generated from src/bin, build-check hashes it, and the provider list moved to one factory both the source and the compiled artifact are tested against.

#### Fixes

- Freshness stops walking virtualenvs and build caches on every query (SQ-1808)
  Each language kept its own ignore list, so the TypeScript contributor re-walked a Python project's whole virtualenv on every status and every query. Both contributors now share one policy that probes for pyvenv.cfg rather than trusting directory names, while keeping their language-specific extras.

### model-gateway 0.48.4 → 0.48.5

#### Fixes

- Gateway setup no longer crashes when wiring lives outside the selected scope, and unwire keeps alias pins it never wrote (SQ-1806)
  isWired() and wiredMode() disagreed once a project wired itself in its own settings.local.json: setup threw 'Cannot read properties of null (reading scope)', and compat-mode sync silently stopped. wiredMode() now resolves through the same precedence and reports the file-backed definition a write can actually change. Separately, `env --remove` deleted every ANTHROPIC_DEFAULT_*_MODEL key by name; it now removes a pin only when it still holds a value the gateway wrote.

### sidequest 4.44.0 → 4.44.1

#### Fixes

- An empty dispatch binding no longer overrides the ticket's declared files (SQ-1807)
  A dispatch that captured no files was treated as an authoritative empty scope, because Array.isArray([]) is true. The commit gate then saw an empty effective scope beside a non-empty ticket.files, appended the release fragment, and demanded `.release/unreleased/<REF>.md` as the only path in scope, in projects with no such convention. A released dispatch also handed its empty binding to the next attempt, so re-dispatch never re-read the ticket and editing its files changed nothing. Cost three executor runs on one ticket before it was root-caused.

## v3.438.0 (2026-08-10)

### codegraph 0.1.7 → 0.2.0

#### Features

- Codegraph resolves Python imports through the project virtual environment (SQ-1792)
  Codegraph now hands the discovered Python dependency environment to Pyright, so imports from installed packages resolve to their declarations instead of stopping at the project edge. A project with a virtual environment produces resolved import, alias, and reference edges where it previously produced none.

#### Fixes

- Preserve Codegraph index failures across restarts (SQ-1788)
  Codegraph keeps a failed index status and its reason after an MCP server or session restart until a later index succeeds.

### quartermaster 0.2.0 → 0.2.1

#### Fixes

- Quartermaster setup explains what each Toolshed plugin is (SQ-1798)
  The setup skill now describes what each Toolshed plugin does before the reason to install it, so Claude can explain a proposal instead of only naming it. It also says plainly that every piece is independent and opt-in, and that Sidequest is the routing and executor system rather than a ticket tracker.

### sidequest 4.43.0 → 4.44.0

#### Features

- Give an already-delivered ticket a way to close (SQ-1794)
  A ticket whose work already landed on the integration branch could reach a state where every lifecycle call refused and named another that also refused. `groomClose` now accepts the delivery commit for work integrated by hand, and terminal-agent evidence for clearing a dead dispatch. The refusals that formed the ring name that exit, so an orchestrator finds it from the message it is already reading.

### workbench 0.85.0 → 0.86.0

#### Features

- Rename workbench-doctor to toolshed-doctor (SQ-1796)
  The health-check skill is now `/toolshed-doctor`. It checks every installed Toolshed plugin rather than Workbench alone, and it reads as a pair with `/update-toolshed`. The old `/workbench-doctor` name is gone with no alias, so the freshness guard no longer treats it as a maintenance command.

## v3.437.0 (2026-08-10)

### codegraph 0.1.6 → 0.1.7

#### Fixes

- Skip agent worktrees during Codegraph discovery (SQ-1780)
  Codegraph skips dot-directories such as Claude agent worktrees when discovering Python and TypeScript projects.
- Keep Codegraph from querying empty or failed indexes (SQ-1782)
  Codegraph now reports empty snapshots as missing, and a failed refresh reports the failure for the rest of that session instead of presenting the older snapshot as ready. The older snapshot is kept on disk. A failure is not yet remembered across a restart.
- Fix first-use TypeScript runtime install (SQ-1783)
  Codegraph now installs the pinned platform runtime package during a cold TypeScript runtime acquisition.
- Report project dependency environments (SQ-1784)
  Codegraph now reports configured, conventional, or absent dependency environments for each TypeScript and Python project.
- Silence Pyright index logs (SQ-1791)
  Python indexing no longer writes Pyright configuration and analysis logs to stdout.

### model-gateway 0.48.3 → 0.48.4

#### Fixes

- Rename the Sidequest route marker (SQ-1778)
  Sidequest dispatches now use the `sidequest-route` marker, and Model Gateway accepts only that marker.

### quartermaster 0.1.0 → 0.2.0

#### Features

- Add quartermaster; retire playbook and init-workspace (QM-1)
  quartermaster joins the shed: transcript-mining retros with a decision ledger and outcome verification, plus a history-grounded workspace setup skill that replaces workbench's init-workspace. playbook is retired; its verify-discipline skill moves into sidequest (executor skill pin updated to sidequest:verify-discipline).

### sidequest 4.42.6 → 4.43.0

#### Features

- Add quartermaster; retire playbook and init-workspace (QM-1)
  quartermaster joins the shed: transcript-mining retros with a decision ledger and outcome verification, plus a history-grounded workspace setup skill that replaces workbench's init-workspace. playbook is retired; its verify-discipline skill moves into sidequest (executor skill pin updated to sidequest:verify-discipline).

#### Fixes

- Serialize Sidequest delivery recovery (SQ-1743)
  Prevent concurrent delivery rollbacks from resetting another delivered change, and recover replayed submissions after a target reset.
- Guard Sidequest delivery ownership (SQ-1749)
  Prevent stale delivery locks from releasing a current owner, and refuse patch-id reconciliation when declared content differs.
- Rename the Sidequest route marker (SQ-1778)
  Sidequest dispatches now use the `sidequest-route` marker, and Model Gateway accepts only that marker.
- Ignore unrelated dirty files during Sidequest integration (SQ-1786)
  Sidequest integration now allows dirty files outside the submitted delivery while still refusing files the delivery would overwrite.
- Clarify blocked submission holds (SQ-1790)
  Sidequest now tells orchestrators to record a blocked integration on the ticket instead of attempting an unavailable checkpoint.

### workbench 0.84.0 → 0.85.0

#### Features

- Add quartermaster; retire playbook and init-workspace (QM-1)
  quartermaster joins the shed: transcript-mining retros with a decision ledger and outcome verification, plus a history-grounded workspace setup skill that replaces workbench's init-workspace. playbook is retired; its verify-discipline skill moves into sidequest (executor skill pin updated to sidequest:verify-discipline).

## v3.436.0 (2026-08-10)

### codegraph 0.1.5 → 0.1.6

#### Fixes

- Handle unreachable Python code during indexing (SQ-1773)
  Codegraph now keeps indexing Python files when Pyright omits declaration data for unreachable code, recording the affected references as unresolved.
- Avoid duplicate nodes for Python global rebindings (SQ-1774)
  Python global assignments no longer create duplicate graph nodes during indexing.
- Find the pinned Pyright manifest from the shipped plugin build (SQ-1775) [`031a244`](https://github.com/Eigenwise/eigenwise-toolshed/commit/031a2441)

### sidequest 4.42.5 → 4.42.6

#### Fixes

- Block executor-side ticket dispatch (SQ-1766)
  Executors with an active claim now file and report follow-up tickets instead of dispatching their own subagents.
- Require verification evidence that the changed behavior ran (SQ-1768)

## v3.435.0 (2026-08-10)

### codegraph 0.1.4 → 0.1.5

#### Fixes

- Prove Python relationships through Pyright (SQ-1750)
  Use Pyright evaluator results for Python inheritance and ambiguous relationship facts.
- Never report a resolved Python relationship without a target (SQ-1758) [`31b1b88`](https://github.com/Eigenwise/eigenwise-toolshed/commit/31b1b88)
- Python tests acquire the pinned Pyright runtime (SQ-1761) [`77faeae`](https://github.com/Eigenwise/eigenwise-toolshed/commit/77faeaed14bba7099cbbaa555d54487ba17cff85)
  Python semantic tests now acquire the pinned runtime instead of depending on a hand-run local install.
- Resolve npm CLI across Node runtime layouts (SQ-1764)
  Pyright runtime acquisition now finds npm from both Windows and Unix Node installations and reports failed install output.
- Make the Pyright runtime tree integrity check portable (SQ-1769) [`0789709`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0789709e)

## v3.434.0 (2026-08-10)

### sidequest 4.42.4 → 4.42.5

#### Fixes

- Preserve readable retained continuation worktrees (SQ-1737)
- Use switchboard route markers (SQ-1738)
  Sidequest dispatches now send the canonical switchboard route marker to model-gateway.
- Retry Windows registry lock contention (SQ-1742)
  Sidequest now retries Windows EPERM registry lock contention while writing installed plugin state.

## v3.433.0 (2026-08-10)

### codegraph 0.1.3 → 0.1.4

#### Fixes

- Add pluggable Codegraph language providers (SQ-1727)
  Codegraph now composes language providers through a deterministic registry while preserving TypeScript and JavaScript indexing.
- Add Python project discovery (SQ-1728)
  Codegraph finds Python source trees, Pyright configuration, and relevant freshness inputs.
- Pin the Pyright semantic runtime (SQ-1729)
  Codegraph acquires and verifies a pinned Pyright runtime behind an isolated compatibility adapter.

### sidequest 4.42.3 → 4.42.4

#### Fixes

- Stop continuation worktree double-isolation (SQ-1735)
  Retained Sidequest worktree continuations now start without a conflicting native Agent worktree.

## v3.432.0 (2026-08-10)

### codegraph 0.1.2 → 0.1.3

#### Fixes

- Exclude top-level loop variables from Codegraph (SQ-1725)
- Resolve overlapping Codegraph project ownership (SQ-1726)

## v3.431.0 (2026-08-10)

### codegraph 0.1.1 → 0.1.2

#### Fixes

- Make Codegraph index real projects (SQ-1724)

## v3.430.0 (2026-08-10)

### codebase-mapper 2.14.3 → 2.14.4

#### Fixes

- Fix Codebase Mapper Stop concurrency test cleanup (SQ-1721) [`ab64edf`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ab64edf6901a3641e8bc9b4151746591f5ac543c)
  Make the overlapping Stop test clean up its lock generation deterministically.

### codegraph 0.1.0 → 0.1.1

#### Fixes

- Fix Codegraph indexing through an aliased project root (SQ-1723)
  Resolve junctions, symlinks, and Windows 8.3 short names before comparing a project root against the paths TypeScript reports, so indexing and freshness work when a project is reached through an alias of its real directory.

## v3.429.0 (2026-08-10)

### codebase-mapper 2.14.2 → 2.14.3

#### Fixes

- Stop hooks bound cascading continuations (SQ-1645)
  Atomically deduplicate each unchanged Stop responsibility across overlapping hook processes, clean stale locks by exact generation without deleting live replacements, keep one map-update batch independent of optional prompt and transcript host metadata, match update-skill completion by session when Stop and PreToolUse prompt IDs differ, distinguish reopened Sidequest claims, rely on Claude's batched Stop protocol for one continuation per hook batch, reset prompt-less map warnings after their responsibility ends, and keep passive re-entry flushes silent while preserving pending-work and map-update gates.

### codegraph 0.0.0 → 0.1.0

#### Features

- Publish Codegraph semantic graph plugin (SQ-1692)
  Publish Codegraph for local TypeScript and JavaScript semantic graph indexing through seven MCP tools.

### observability 0.7.1 → 0.7.2

#### Fixes

- Stop hooks bound cascading continuations (SQ-1645)
  Atomically deduplicate each unchanged Stop responsibility across overlapping hook processes, clean stale locks by exact generation without deleting live replacements, keep one map-update batch independent of optional prompt and transcript host metadata, match update-skill completion by session when Stop and PreToolUse prompt IDs differ, distinguish reopened Sidequest claims, rely on Claude's batched Stop protocol for one continuation per hook batch, reset prompt-less map warnings after their responsibility ends, and keep passive re-entry flushes silent while preserving pending-work and map-update gates.

### sidequest 4.42.2 → 4.42.3

#### Fixes

- Stop reminders for released session tickets (SQ-1636)
- Greenfield integration skips locked dependency setup (SQ-1639)
  Run npm ci before a resolved package suite during integration.
- Stop hooks bound cascading continuations (SQ-1645)
  Atomically deduplicate each unchanged Stop responsibility across overlapping hook processes, clean stale locks by exact generation without deleting live replacements, keep one map-update batch independent of optional prompt and transcript host metadata, match update-skill completion by session when Stop and PreToolUse prompt IDs differ, distinguish reopened Sidequest claims, rely on Claude's batched Stop protocol for one continuation per hook batch, reset prompt-less map warnings after their responsibility ends, and keep passive re-entry flushes silent while preserving pending-work and map-update gates.
- Keep frozen contract page cursors bound to their handles (SQ-1651)
  Keep paginated frozen-contract retrievals on the handle and revision that produced them.
- Reclaim terminated executor claims immediately (SQ-1654)
  Terminal executor failures now immediately release the matching claim or pre-claim dispatch binding, while stale or incomplete runtime evidence stays protected.
- Keep Sidequest test registry writes atomic on Windows (SQ-1662)
- Keep rejected submission history recoverable (SQ-1667)
  Sidequest now validates CLI and MCP submissions through the same checks, preserves rejection records across interrupted writes, and requires repair executors to fetch the complete ordered rejection history.
- Keep live executors and friendly route labels (SQ-1671)

### workbench 0.83.4 → 0.84.0

#### Features

- Pull-only TypeScript code intelligence replaces the native LSP plugin (SQ-1647)
  New local `code-intel` MCP server: definition, references, and diagnostics pulled from the
  project's own TypeScript (native TS 7 LSP, or typescript-language-server for TS 5), bound
  per request to an explicit project root. Push diagnostics are discarded, a location is returned only when
  its native realpath (symlinks and junctions resolved) is an existing file inside the bound
  root (non-file URIs and missing targets are withheld and counted), cancelled calls stop
  their language-server work, and every response is size-bounded, so parallel isolated
  agents only ever receive results they asked for. A frame the server cannot answer honestly is
  refused inside those same bounds: a JSON-RPC id that would not come back as the same value, or a
  request line past the message limit, gets a small `-32600` error and never reaches a language server.

#### Fixes

- Fix code-intel teardown pipe errors (SQ-1719)
  Prevent code-intel shutdown races from leaving unhandled closed-pipe errors after requests end.

## v3.428.0 (2026-08-09)

### sidequest 4.42.1 → 4.42.2

#### Fixes

- Allow greenfield package verify commands (SQ-1635)

## v3.427.0 (2026-08-09)

### codebase-mapper 2.14.1 → 2.14.2

#### Fixes

- Rewrite Codebase Mapper and Playbook docs (SQ-1611)
  Rewrote the Codebase Mapper, Playbook, and experiment-loop guides around user outcomes, with concise plugin READMEs and symptom-based recovery steps.

### live-rules 2.10.1 → 2.10.2

#### Fixes

- Rewrite Workbench and Live-rules user docs (SQ-1610)
  Rewrote the Workbench and Live Rules setup guides and plugin READMEs around the current user flow: install the plugin, ask Claude to set up or manage it, and recover from common failures without running internal commands.

### model-gateway 0.48.2 → 0.48.3

#### Fixes

- Rewrite Model Gateway user docs (SQ-1603)
  Rewrote the Model Gateway setup guide and plugin README around the real user flow: install the plugin, ask Claude to set it up or repair it, and choose a model. Internal commands stay in the agent-facing reference.

### observability 0.7.0 → 0.7.1

#### Fixes

- Rewrite Observability user docs (SQ-1612)
  Rewrote the Observability guides and plugin README around installing the plugin, opting repositories in, reading the local dashboard, and recovering from empty or unavailable views. Added links to the committed synthetic dashboard captures without exposing internal setup details or real telemetry.

### playbook 0.4.1 → 0.4.2

#### Fixes

- Rewrite Codebase Mapper and Playbook docs (SQ-1611)
  Rewrote the Codebase Mapper, Playbook, and experiment-loop guides around user outcomes, with concise plugin READMEs and symptom-based recovery steps.

### sidequest 4.42.0 → 4.42.1

#### Fixes

- Suppress impossible readonly planning warnings (SQ-1600)
  Suppress generated-output and consumer-scope warnings for readonly tickets, and resolve submission-review anchors against their pinned ref or commit.
- Consolidate Sidequest Stop hooks (SQ-1601)
  Combine Sidequest's Stop policies into one handler, so each stop reads its payload once and emits at most one reminder.
- Repair end-to-end context budget benchmark (SQ-1602)
- Run every Luna route at high effort (SQ-1605)
  All Luna starter-profile routes now use high effort.
- Remove briefing and admin ceremony (SQ-1607)
  Executor briefings and spawn orientation now include frozen contracts and ticket inputs without raw story-log history. Sidequest guidance also keeps board-only admin changes out of ticket dispatch.
- Rewrite Sidequest user docs (SQ-1613)
  Rewrote the Sidequest getting-started guide and plugin README around installing Sidequest, planning work with Claude, using the local board, dispatching and integrating tickets, and recovering from common symptoms. Added the committed synthetic board and ticket-detail captures with descriptive captions.
- Route context budget benchmark through MCP paging (SQ-1614)
  Route the context budget benchmark through the production MCP context_page handler and verify its payload ceiling.
- Cut small-ticket executor latency (SQ-1619)
  Remove three optional executor board round trips while keeping stale-worktree protection, final verification evidence, scoped submission, and orchestrator-owned integration.
- Repair final public docs audit findings (SQ-1620)
  Fixed broken generated-reference links, qualified Observability's local-storage wording, corrected Sidequest marketplace capabilities, and added coverage for reference links and scoped skills.
- Scale Sidequest test budget to CI cores (SQ-1621)
  Scale the Sidequest full-suite hang budget with test concurrency so low-core CI runners keep enough time to finish while retaining bounded timeout detection and near-budget warnings.
- Prevent stale dispatch retries clearing fresh tokens (SQ-1622)
  Sidequest now waits for a launched executor to reach a terminal state before retrying dispatch, so an older attempt cannot clear a newer token.

### workbench 0.83.3 → 0.83.4

#### Fixes

- Rewrite Workbench and Live-rules user docs (SQ-1610)
  Rewrote the Workbench and Live Rules setup guides and plugin READMEs around the current user flow: install the plugin, ask Claude to set up or manage it, and recover from common failures without running internal commands.

## v3.426.0 (2026-08-09)

### sidequest 4.41.7 → 4.42.0

#### Features

- Add bounded story contract projections (SQ-1561)
- Bound Sidequest dynamic hook context (SQ-1564)
  Sidequest hook context now stays within explicit, deterministic budgets and sends compact recovery pointers instead of repeating board history.
- Add universal MCP context continuations (SQ-1575)

#### Fixes

- Bound executor briefing context (SQ-1562)
  Executor briefings now use one bounded context projection and point executors to omitted contract pages.
- Keep nested task labels (SQ-1567)
  Nested Sidequest Agent tasks now keep their human dispatch descriptions in FleetView.
- Validate attestation ticket fields (SQ-1568)
  Sidequest now describes and validates its coupled attestation verification fields.
- Normalize planning warning checks (SQ-1569)
  Planning warnings now understand directory globs, explicit readonly choices, punctuated anchors, and npm prefix verify commands.
- Document the native diagnostic boundary (SQ-1572)
  Sidequest now documents that Claude Code's native language-server pipeline can inject diagnostics from live and deleted foreign worktrees before project hooks run, including the measured upstream reproduction and required filter behavior.
- Keep terminal board state authoritative (SQ-1573)
  Completed work no longer gets retried after a contradictory task notification.
- Preserve derived release scope through submission (SQ-1576)
  Keep prepared release-fragment scope through continuation, commit, submission, and integration.
- Bind frozen contract retrieval (SQ-1577)
  Oversized executor contracts now page from the dispatch snapshot even after the live story changes.
- Preserve bounded hook recovery context (SQ-1580)
  Sidequest hook notices now avoid duplicate injected text, preserve worktree redispatch actions, and keep live claims first during compaction recovery.
- Fix universal continuation audit blockers (SQ-1581)
- Close repaired submissions with lineage proof (SQ-1584)
- Compose readonly dispatch with frozen briefings (SQ-1589)
  Zero-scope read-only dispatches use the bound shared checkout, and executor briefings retain their bounded frozen projection.
- Stop reconciliation reminders from creating reply loops (SQ-1590)
- Fix CI git config and Node 20 action warnings (SQ-1592)
  CI now provides each test job an empty writable git config before checkout and uses Node 24 action runtimes.
- Repair bounded Sidequest MCP model and category reads (SQ-1593)
  Bounded MCP model and category reads keep compatible details and context-page retrievals.
- Repair retained-worktree continuation on current main (SQ-1595)
- Upgrade the remaining Node 20 cache action (SQ-1596)
  The test workflow now uses the Node 24 `actions/cache@v5` runtime for its OpenTelemetry cache.
- Allow reviewed retirement in submission supersession (SQ-1597)

## v3.425.0 (2026-08-08)

### sidequest 4.41.6 → 4.41.7

#### Fixes

- Refuse a submission whose commit is a strict subset of the verified worktree (SQ-822) [`2854cea`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2854cea7)
  Scoped edits left unstaged were swept away with the worktree, so submit now refuses rather than accepting a partial commit.
- Prove the negative control exercised the new test (SQ-1386) [`54e7af3`](https://github.com/Eigenwise/eigenwise-toolshed/commit/54e7af34)
  A passing negative control only showed that some test caught the revert, not that the new one did, so a test that cannot fail could still ship.
- Warn when loaded plugin code is stale (SQ-1539)
  Warn before dispatching when Sidequest code loaded in the session is older than this project's installed plugin version.
- Accept an agent worktree under either isolation root (SQ-1546) [`ad4fa2a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ad4fa2a9)
  The isolation guard compared an executor's real linked worktree against a path built from sidequest's own worktree root, so a worktree provisioned by Claude Code's isolation:worktree never matched and every write was denied once the agent id was bound.

### workbench 0.83.2 → 0.83.3

#### Fixes

- Warn when loaded plugin code is stale (SQ-1539)
  Warn before dispatching when Sidequest code loaded in the session is older than this project's installed plugin version.

## v3.424.0 (2026-08-08)

### sidequest 4.41.5 → 4.41.6

#### Fixes

- Leave room for future Sidequest MCP tool arguments (SQ-936)
  Keep the MCP tool list compact while preserving its useful instructions and argument schemas.
- Report paths that block submission integration (SQ-1541)
  Show conflicted paths when a submission merge or replay fails.
- Warn about transitive in-package consumers together (SQ-1542)
  Show direct and transitive package consumers in one capped planning warning so ticket scope converges in one edit.

## v3.423.0 (2026-08-08)

### sidequest 4.41.4 → 4.41.5

#### Fixes

- Reject malformed verification commands (SQ-1227)
  Reject malformed verify values before submission or integration, and show executors the cmd.exe verify contract.
- Recognize Git Bash repository paths in the destructive Git guard (SQ-1459)
  Allow a held publish lock to authorize manual tag cleanup when Git Bash reports the repository as `/c/...`.
- Clarify foreign-worktree diagnostic guidance (SQ-1464)
  Clarify when diagnostics from foreign agent worktrees are stale noise and when they are actionable before integration.
- Provision isolated worktree dependencies before dispatch (SQ-1471)
  Sidequest now provisions configured dependency directories and setup commands before an isolated executor starts.

## v3.422.0 (2026-08-08)

### observability 0.6.1 → 0.7.0

#### Features

- Add recharge-weighted context accounting (SQ-1516)
  Add completed-session turn, tool-result byte, and recharge-weighted byte panels to the Grafana dashboard.

### sidequest 4.41.3 → 4.41.4

#### Fixes

- Run Sidequest tests at CI-safe concurrency (SQ-1537)
  Run the full Sidequest suite with available CPU parallelism and flag runs that approach the phase timeout.
- Keep verification evidence from blocking closeout (SQ-1538)
  Accept verification status evidence so completed checks and no-op closeouts are recorded.

## v3.421.0 (2026-08-08)

### sidequest 4.41.2 → 4.41.3

#### Fixes

- Document constrained MCP story log input (SQ-1255)
  Sidequest MCP schemas now document story-log prefixes and byte limits, with an actionable malformed-entry error.
- Preserve verified no-op release provenance (SQ-1529)
  Sidequest records verified no-op releases before isolated worktrees disappear, so they close as no-op work rather than grooming.
- Fix executor spawn instructions (SQ-1533)
  Executor definitions now tell orchestrators to pass the dispatch payload unchanged and let its route marker set the model and effort.

## v3.420.0 (2026-08-08)

### observability 0.6.0 → 0.6.1

#### Fixes

- Requeue exhausted observability deliveries (SQ-1526)
  The observer can requeue exhausted outbox records through its loopback API.

### sidequest 4.41.1 → 4.41.2

#### Fixes

- Move executor worktrees outside project roots (SQ-1425)
  New isolated worktrees live under the per-project Sidequest state root. Existing in-project worktrees remain sweepable while they drain.
- Reap stale Sidequest MCP servers (SQ-1491)
  Sidequest now stops superseded MCP servers from the same Claude process when a replacement starts.
- Validate MCP enum arguments (SQ-1527)
  Sidequest MCP tools now reject invalid enum argument values with the accepted values listed in the error.
- Deduplicate repeated planning warnings (SQ-1528)
  Planning warnings now appear once per ticket in a Claude session, with large warning sets capped and ranked.
- Keep executor scratch files in isolated worktrees (SQ-1530)
  Executor briefings now direct scratch files to the executor's own worktree instead of the shared session scratchpad.
- Make deferred sweep report draining race-safe (SQ-1531)
  Prevent deferred sweep reports from being replayed when a new worker writes a fresh report during session startup.
- Keep stale worktree cwd warnings after worktree relocation (SQ-1532)
  Stale board-server cwd warnings now recognize linked worktrees in the Sidequest state root, legacy project path, or another registered location.

### workbench 0.83.1 → 0.83.2

#### Fixes

- Make CI checks fail closed (SQ-1499)
  Workbench now waits for GitHub Actions runs and reports missing, failed, or inaccessible CI instead of treating silence as green.

## v3.419.0 (2026-08-08)

### sidequest 4.41.0 → 4.41.1

#### Fixes

- Validate complete verify commands (SQ-1306)
  Verify commands now reject unsafe tails, check each compound step, and cannot be changed to an unrunnable command while work is live.
- Classify unavailable verify commands (SQ-1487)
  Unavailable verify commands now report `could-not-run` instead of a failed test suite.
- Keep Sidequest tests off local services (SQ-1503)
  The full Sidequest suite now uses isolated home, board, and model-discovery state, so tests must provide any local service configuration they need.

## v3.418.0 (2026-08-08)

### sidequest 4.40.9 → 4.41.0

#### Features

- Add attestation verification oracles (SQ-1500)
  Not every ticket's real oracle is a command. When the board demanded one anyway, executors
  supplied whatever suite happened to pass, and the gate certified work that suite never
  touched.

  A ticket can now declare `verifyKind: attestation` with an `attestationArtifact` naming the
  specific URL, file, frame, or returned count that must be observed. The executor records
  what it actually saw as `attestation: <artifact> | <evidence produced> | <what it showed>`,
  and that becomes the reviewable oracle. Briefings say so explicitly, including that an
  unrelated passing suite is not a substitute.

#### Fixes

- Reject unknown Sidequest MCP arguments (SQ-926)
  Sidequest MCP tools now reject unknown arguments with the accepted keys, and category edits can update or clear routing fallbacks.
- Sync new executor worktrees to local integration main (SQ-1502)
  New isolated executor worktrees now synchronize to integrated local main commits before work starts.

## v3.417.0 (2026-08-08)

### observability 0.5.3 → 0.6.0

#### Features

- A stalled observer now reports unhealthy and steps aside (SQ-1524)
  An observer left over from a deleted worktree held the observer port for nine hours while
  delivering nothing, and answered `ok: true` the whole time. Its outbox had stopped
  retrying, and a `TypeError` in our own transport had counted against the retry budget as
  though the remote had rejected the batch.

  `/health` now returns 503 with `outbox_stalled` when records are pending and delivery
  attempts have stopped advancing, and with `plugin_version_outdated` when the running
  observer is older than the installed plugin. An outdated observer retires itself and frees
  the port instead of squatting on it. A transport-side `TypeError` no longer consumes a
  retry attempt, since it says nothing about whether the sink would have accepted the batch.

#### Fixes

- Collapse the spend query from 48 legs to 4 (SQ-1521)
  The Grafana spend panels priced tokens with one LogQL leg per (model, token type): 48
  `sum_over_time` legs sharing one unnarrowed selector, joined into a 12.7KB expression.
  Loki reread the whole stream once per leg, measured at 229MB and 433k lines to return a
  single number from a window holding about 5,500 entries. An open dashboard tab was worth
  roughly 8 cores.

  Prices now travel as a label, so one leg per token type covers every model. Same window,
  same cost figure (matching to 8.9e-16), 18MB read instead of 229MB.
- Stop a cosmetic probe from taking telemetry down (SQ-1525)
  `setup-observability` asked Prometheus which projects were recently active without
  supplying a start time, so the request sent `start=undefined` and Prometheus answered 400.
  That threw after the managed processes had already been stopped, leaving nothing listening
  on the observer port: a run meant to repair telemetry took it from degraded to fully down.

  The activity window now defaults to the last 30 days and rejects a non-timestamp instead
  of interpolating it into the query. Which per-project dashboards to provision is cosmetic,
  so a failed probe now degrades to the global dashboard and says so on stderr rather than
  aborting the run.

## v3.416.0 (2026-08-08)

### sidequest 4.40.8 → 4.40.9

#### Fixes

- Read comment updates incrementally (SQ-1515)
  `comments` can now return only entries added after a prior comment id or timestamp.
- Restore executor tools (SQ-1523)
  Executor definitions no longer emit a `tools:` allow-list. Since 4.40.6 every executor
  carried `tools: default, Skill(playbook:verify-discipline)`, and `default` is a CLI
  sentinel rather than a frontmatter tool name, so executors spawned with no Bash and no
  board tools and could not fetch their briefing. Skill preloading stays pinned by `skills:`.

## v3.415.0 (2026-08-08)

### sidequest 4.40.7 → 4.40.8

#### Fixes

- Compact successful integration verification results (SQ-1514)
- Recover terminal executor claims without redispatching (SQ-1518)
- Warn when ticket file scope omits likely module consumers (SQ-1519)

## v3.414.0 (2026-08-08)

### sidequest 4.40.6 → 4.40.7

#### Fixes

- Bind a dispatch to its executor from the claim token (SQ-1413)
  An isolated dispatch used to bind only when Claude Code's spawn interception could match the launch to a running agent. Concurrent spawns made that match ambiguous and resumed agents never passed through it at all, so the claim was refused as `unbound_dispatch` and the executor died having done nothing. Presenting the prepared dispatch's briefing token at claim now binds the claiming identity directly.
- Let the declared verify pass before the generated outputs are committed (SQ-1512)
  `build:check` used to fail on any uncommitted file under `bin`, `lib` or `hooks`, so an executor that edited TypeScript and then ran its declared verify was refused for outputs it had just regenerated correctly. There was no ordering of edit, verify and submit that passed. It now fails only on outputs the build itself changed, which still catches stale committed output in CI while letting correct work through mid-change.
- Report every independent completion refusal together (SQ-1513)
  Submit, add, and integrate now report all independently fixable validation failures in one response.

## v3.413.0 (2026-08-08)

### sidequest 4.40.5 → 4.40.6

#### Fixes

- Carry released executor checkpoints into continuation dispatches (SQ-1462)
- Preserve oracle verdict rounds when an executor asks for a ruling (SQ-1483)
- Bound executor skill loading (SQ-1495) [`df7ac03`](https://github.com/Eigenwise/eigenwise-toolshed/commit/df7ac0352287d26cc6366234ace5eb9c42f9c651)
- Explain rejected import-error negative controls (SQ-1498) [`0ee811d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0ee811dbd1827c2c22447ea7837e480d09b20429)
- Rule on scope requests immediately instead of pausing the executor (SQ-1504)
  Scope requests now rule immediately. Policy-allowed paths expand scope, while refused paths are handed back for orchestrator redispatch. Executors no longer wait on a pending ruling that may never arrive.
- Preserve continuation checkpoints on Windows short paths (SQ-1509)
  Continuation dispatches now keep committed handbacks when Windows path aliases resolve to the same repository.

## v3.412.0 (2026-08-07)

### observability 0.5.2 → 0.5.3

#### Fixes

- Unify dashboard spend across model backends (SQ-1501)
  Grafana now reports one reconciled spend total with unified model and project breakdowns across every backend. Project views include gateway-attributed spend, and the Codex routing stat no longer shows Grafana's query-reference label.

## v3.411.0 (2026-08-07)

### model-gateway 0.48.1 → 0.48.2

#### Fixes

- Gateway usage records now include their session project (SQ-1488)
  Gateway token-usage records now resolve their Claude Code session to a project
  and send that project as an OTLP resource attribute, so Codex spend appears in
  per-project dashboards.

### observability 0.5.1 → 0.5.2

#### Fixes

- Simplify Grafana dashboards and rebuild them from active telemetry (SQ-1492)
  Grafana dashboards now focus on cost, routing, failures, and source health with 15 mostly graphical panels instead of 39. Project dashboards rebuild from recent telemetry rather than the opt-in registry, and `setup-observability --reset-dashboards` clears generated dashboards until fresh activity returns.

### sidequest 4.40.4 → 4.40.5

#### Fixes

- Reserve executor verification budget (SQ-1400)
  Briefings tell executors to run declared verification early, plan around the observed tool-call cap, and report when verification was not reached.
- Refuse unscoped write dispatches (SQ-1485)
  Dispatch now refuses write tickets without declared file scope unless the caller explicitly overrides it.
- Wait for SQLite database contention (SQ-1493)
  Sidequest now waits through brief SQLite lock contention and reports an actionable error if the wait expires.
- Enforce Codex dispatch route markers (SQ-1494) [`ef2019d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ef2019d5742c7a72262a18ff4cbdd9a55e28821b)
  Sidequest now refuses a prepared Codex dispatch when its route marker is missing or a Claude executor class would run it on the wrong backend.
- Fix Windows verification capture timeouts and quoted paths (SQ-1496)
  Verification now stops timed-out Windows command trees and preserves quoted command paths.

## v3.410.0 (2026-08-07)

### observability 0.5.0 → 0.5.1

#### Fixes

- Recover stale observability observer ports (SQ-1479)
  Observability now replaces stale or unresponsive observer processes during upgrades and shows the owner details at session start.
- Keep Grafana telemetry flowing when the local observer stalls (SQ-1480)
  Collector sink pipelines now isolate local observer failures, and the model token panel also reads direct gateway telemetry.
- Prune observability storage automatically (SQ-1481)
  The observer now prunes expired telemetry on a schedule, checkpoints oversized WAL files, reports storage limits, and rotates managed logs.

### sidequest 4.40.3 → 4.40.4

#### Fixes

- Refuse executor self-dispatches and show unbound launches as stalled (SQ-1416)
  Executors now get an actionable release path when a dispatch is unbound, and the board shows launches that cannot be claimed as stalled.
- Keep claims held when dispatch.boundAt is null and reclaim missing worktrees (SQ-1450)
- Warn when worktree fixtures differ from integration (SQ-1454)
- Accept annotated negative-control evidence (SQ-1465)
  Negative-control markers now accept trailing context and explain malformed marker lines.
- Retry failed worktree quarantines after a daily delay (SQ-1466)
- Record oracle verdicts when the experiment round is missing (SQ-1467)
  Oracle verdicts now create their missing experiment-log round instead of leaving the ticket unable to resolve the ask.
- Let executor sessions compact under the veto policy (SQ-1468)
  Executor sessions no longer block automatic compaction while they hold their own Sidequest claim.
- Remove executor turn cap (SQ-1469)
  Sidequest executor definitions no longer impose a turn cap, preventing completed work from being terminated before it can be committed or handed back.
- Tell executors to regenerate paired outputs before verify (SQ-1472)
  Executor briefings now tell users to regenerate auto-paired tracked generated files before verifying.
- Stop treating slashed prose as anchor paths (SQ-1477)
  Anchor warnings now ignore slash-containing prose and resolve package-relative files.

## v3.409.0 (2026-08-07)

### live-rules 2.10.0 → 2.10.1

#### Fixes

- Scoped rules keep working when Windows hands us two spellings of the same path (SQ-1444)
  Windows can name one directory more than one way: a short 8.3 form like
  `C:\Users\RUNNER~1`, a different drive-letter case, a substituted drive. Claude
  Code hands the project root and the edited file path to a hook through different
  APIs, and those two can disagree about which spelling they use.

  When they disagreed, the relative path came out looking like it pointed outside
  the project, the hook decided the edit was somewhere else, and every glob- and
  directory-scoped rule quietly did not inject. No warning. Rules looked like they
  had simply never been written.

  Both sides are now resolved to a real canonical path before they are compared,
  so the spelling no longer decides whether your rules apply. Files that do not
  exist yet still work, which matters because edit hooks fire for new files.

### model-gateway 0.48.0 → 0.48.1

#### Fixes

- The secret-hazard check no longer misses in-project files on Windows (SQ-1446)
  Same Windows path-spelling problem as SQ-1444, in three more places.

  Playbook decides whether a written file is inside the project before warning you
  about an untracked sensitive file. When the project root and the file path came
  through with different spellings, a real in-project secret was dropped from the
  hazard report, which is the one thing that check exists to catch.

  Workbench compared installed-plugin and Sidequest install paths the same raw
  way, so project- and local-scoped installs could be reported missing or inactive
  and the freshness hook told you to set up something you already had.

  Model-gateway used a raw path as its project-wiring registry key, so one project
  could be recorded twice and reconciled twice against the same settings file.

  All three now canonicalize both sides before comparing.

### observability 0.4.0 → 0.5.0

#### Features

- The token report can now answer whether cost actually moved (SQ-1418)
  The board cost report had no time window, so it could tell you what executors
  cost in total and never whether that number went up or down after a change.
  `--since`, `--until` and `--compare-previous` now window it, and the comparison
  reports per-category average-token deltas between the two windows.

  The orchestrator/executor split used to label agent-id-absent traffic as the
  orchestrator. That was inference by absence: the gateway derives its role from
  the same header, so an absent agent id means unidentified, not main loop. That
  bucket is now called `orchestrator_or_unidentified` and says what it actually
  knows.

  The text report also printed the whole per-request ledger before any rollup, so
  the summary sat a few thousand lines below the raw data. Rollups come first now
  and the ledger is behind `--ledger`.
- Canonicalize observability project paths (SQ-1445)
  Observability now resolves filesystem aliases before deriving a telemetry `project_id`.
  Telemetry rows written under the old raw-path-derived ID remain in the local store, but
  are not read under the canonical project identity and will no longer appear in that
  project's dashboard. New events use the canonical ID.

### playbook 0.4.0 → 0.4.1

#### Fixes

- The secret-hazard check no longer misses in-project files on Windows (SQ-1446)
  Same Windows path-spelling problem as SQ-1444, in three more places.

  Playbook decides whether a written file is inside the project before warning you
  about an untracked sensitive file. When the project root and the file path came
  through with different spellings, a real in-project secret was dropped from the
  hazard report, which is the one thing that check exists to catch.

  Workbench compared installed-plugin and Sidequest install paths the same raw
  way, so project- and local-scoped installs could be reported missing or inactive
  and the freshness hook told you to set up something you already had.

  Model-gateway used a raw path as its project-wiring registry key, so one project
  could be recorded twice and reconciled twice against the same settings file.

  All three now canonicalize both sides before comparing.

### sidequest 4.40.2 → 4.40.3

#### Fixes

- Sidequest warns about diagnostics from other agents' worktrees (SQ-1420)
  Sidequest now warns when diagnostics point at another agent's embedded worktree.
  Those diagnostics can be stale or missing-dependency artifacts, including ones
  shown as errors, and previously flooded agents' context until two executors hit
  "Prompt is too long" before reading their briefings.

  The warning keeps diagnostics in the receiving agent's own checkout actionable
  and marks foreign-worktree diagnostics as non-actionable.
- Plugin submissions now require a release fragment (SQ-1427)
  Sidequest now refuses submissions that change a marketplace plugin without the
  matching release fragment. The refusal says where to create it, what frontmatter
  it needs, and that the executor must request scope for that path first.
- Negative-control submissions keep executor attribution (SQ-1435)
  Sidequest now accepts a real negative control recorded by the active executor instead of refusing the submission as if no control existed. When a control belongs to another executor, the refusal names the attribution mismatch.
- Let executors write their own release fragment (SQ-1440)
  Executors can commit their ticket's own release fragment without requesting scope. This removes the same scope round trip that blocked this fix and left other plugin fragments to be written by hand. Other tickets' fragments remain outside the grant.
- The release-fragment guard now covers both submit paths (SQ-1448)
  SQ-1427 made submit refuse a plugin change with no release fragment, but only
  through the MCP tool. There are two submit paths, and the CLI one, which is what
  inline and admin work uses, still let the change through.

  Both paths enforce it now.

  This matters because a plugin change that lands with no fragment never moves its
  version, and a version that never moves never reaches anyone's install. The work
  looks shipped and is not.
- Salvage old unintegrated Sidequest worktrees before removing them (SQ-1449)
  Sidequest now saves stale unintegrated worktrees to recovery refs before removing them.
- Executor verification resolves its capture script from the installed plugin (SQ-1453)
  Executor verification now uses the installed Sidequest plugin's own capture script path, so it works from projects that do not contain the Toolshed repository layout.
- Raise release suite timeout and allow plugin overrides (SQ-1460)
  Default test-directory suites now allow two minutes per test, so release cuts keep a useful timeout without treating normal filesystem and process I/O as a hung test. A plugin can set `suiteTimeout` in its `.claude-plugin/plugin.json` when its suite needs a different limit.
- Integration git commands cannot wait on configured editors forever (SQ-1461)
  Integration git commands now disable configured editors and time out after two minutes, so a hidden editor cannot leave a merge or replay blocked indefinitely.

### workbench 0.83.0 → 0.83.1

#### Fixes

- The secret-hazard check no longer misses in-project files on Windows (SQ-1446)
  Same Windows path-spelling problem as SQ-1444, in three more places.

  Playbook decides whether a written file is inside the project before warning you
  about an untracked sensitive file. When the project root and the file path came
  through with different spellings, a real in-project secret was dropped from the
  hazard report, which is the one thing that check exists to catch.

  Workbench compared installed-plugin and Sidequest install paths the same raw
  way, so project- and local-scoped installs could be reported missing or inactive
  and the freshness hook told you to set up something you already had.

  Model-gateway used a raw path as its project-wiring registry key, so one project
  could be recorded twice and reconciled twice against the same settings file.

  All three now canonicalize both sides before comparing.

## v3.408.0 (2026-08-07)

### observability 0.3.3 → 0.4.0

#### Features

- Telemetry retention, so the observability database stops growing forever (SQ-1423)
  Nothing ever pruned the local telemetry database. On a machine that had been
  running it for a few weeks it had reached 8.7 GB across 13.5M measurement rows,
  and a single grouped scan of the gateway usage rows took 111 seconds, which is
  why the token usage report had become unusable rather than merely slow.

  There is now a prune command with a 30-day default window, a configurable one,
  and indexes for the retention and usage-query filters. It runs in a transaction
  and is safe against a live observer.

  Running it reports what it would remove and how much space that reclaims;
  deleting anything needs `--apply`. It says up front that SQLite does not hand
  space back to the filesystem without `VACUUM`, which needs free space roughly
  equal to the database. `--help` lists every option and marks the destructive
  ones.

### sidequest 4.40.1 → 4.40.2

#### Fixes

- Executor verify no longer reports working code as red on Windows (SQ-1408)
  The wrapper that captures an executor's verify run was built around POSIX shell
  syntax, so on Windows it died with a syntax error before the suite ran. The
  executor read that as its own tests failing and reported a red that was really
  the harness breaking. On SQ-1406 that nearly got finished, working code thrown
  away.

  Verify capture now picks the shell per platform and reads the real exit status
  back from a marker the command itself writes, so a wrapper that cannot run is
  reported as `could-not-run` rather than as a failing suite. A red now means the
  tests failed.
- An executor can always undo its own uncommitted edits (SQ-1419)
  An executor that made a bad edit inside its own declared scope could not undo
  it. The write went through, the revert was refused because the acting agent id
  no longer resolved to an active ticket, and the executor released with the
  damage still sitting in the tree. In a shared checkout that leaves broken
  uncommitted code in the tree a running app builds from, which is how a mistake
  the executor had already caught became something a human had to find.

  Restoring a declared-scope file to its committed content is now always allowed.
  It cannot introduce anything the repository did not already contain, so there is
  nothing for scope enforcement to protect against. Writing new content to an
  unbound or out-of-scope path is refused exactly as before.
- A stale board-server cwd is now warned about under isolated dispatch too (SQ-1421)
  A board server left running from a leftover `.claude/worktrees` directory breaks
  dispatch, and the warning that says so only fired for shared-tree dispatch. That
  is the mode where the consequence is mildest. Under isolated dispatch, the same
  stale cwd made every dispatch fail to bind, and the warning stayed silent
  throughout while someone spent an hour finding it by hand.

  The check now runs for every dispatch, with wording per mode: shared-tree keeps
  its existing message, isolated gets one naming what actually goes wrong there and
  that restarting the session clears it.
- A worktree that cannot be removed is quarantined instead of retried forever (SQ-1422)
  Most executor worktrees remove cleanly. The ones that do not are the ones where
  an executor materialized native build artifacts inside them — a `.venv` with
  compiled extensions, `node_modules` with native addons — because Windows keeps
  handles on loaded binaries, and the processes holding them can outlive anything
  you are able to kill.

  The sweep used to retry those every session, which is why it started exceeding
  its own SessionStart budget. A worktree whose removal fails is now quarantined:
  recorded, moved aside, and never selected as a working directory or retried
  again.

  Stale MCP server processes were looked at as part of this and are not ours to
  reap — `claude.exe` owns their lifecycle.
- The scope-drift warning no longer fires on every dispatch (SQ-1432)
  Any repository with a `docs` directory got a scope-drift warning on every
  dispatch, because `docs/` is granted to every dispatch by policy and is never
  part of what a ticket declares. The two sets could not agree, so the warning
  fired on every pulse and told the reader to resync a scope that was already
  correct. Resyncing did not help either, since the next dispatch re-granted it.

  Always-in-scope paths are now excluded from the comparison, so the warning only
  appears when a dispatch really does enforce something the ticket did not declare
  — and it prints the declared casing, so the difference it names is the real one.

## v3.407.0 (2026-08-07)

### sidequest 4.40.0 → 4.40.1

#### Fixes

- Dispatch stopped binding when a ticket's text mentioned another ticket (SQ-1413)
  4.40.0 started carrying ticket title, description, and anchors in the spawn
  prompt. The Agent gate resolved a spawn's tickets by scanning that whole prompt
  for `SQ-` refs, so any ticket whose own text named another ticket suddenly
  looked like a multi-ticket batch. The gate then denied it as conflicting or
  not-found and recorded no launch, and the executor failed its claim with
  `unbound_dispatch`.

  The gate now takes the dispatched refs from the briefing command, where each ref
  is paired with its own token, and falls back to scanning only when no briefing
  command is present. Ticket prose can name whatever it likes.

## v3.406.0 (2026-08-07)

### sidequest 4.39.1 → 4.40.0

#### Features

- Carry implementation context into executor spawns (SQ-1265)
  Dispatch prompts now spend a bounded 1.2 KB on the ticket title, body excerpt, declared scope, anchors, and newest story finding before the token-gated fetch. Per-section caps keep the serialized spawn below the existing 2 KB ceiling even when one field is huge. The fetched briefing raises the newest-first story log window to 16 KB, enough for one maximum-size 16,000-byte handoff plus metadata. That small upfront packet replaces the 439-byte pointer without reintroducing full board payloads, and targets the measured 63-425 KB rediscovery runs.
- Scope inside a ticket's own package is granted without a ruling (SQ-1384)
  A scope request used to pause the executor and wait for a human ruling no matter
  what it asked for. That round trip is fatal rather than slow: an executor that
  pauses before its first edit has an unchanged worktree, and the runtime sweeps
  it when the process ends. Two of those cost 520,087 tokens for zero output in a
  single session.

  An audit of 2,243 tickets found 30 retained scope resolutions: 25 granted, 2
  partial, 3 denied. The three refusals share real boundaries, and those are what
  the new default is built from. Concrete paths inside the ticket's own package or
  plugin are granted at request time. Another package or plugin, protected control
  and release paths, wildcards, and read-only tickets still pause for a ruling, and
  the scope record still shows what was granted and why.

### workbench 0.82.0 → 0.83.0

#### Features

- The freshness guard checks the remote manifest for every plugin (SQ-1383)
  The prompt freshness guard used to compare two things that could both be stale,
  so it could report everything current while an installed plugin sat behind. It
  now checks the remote manifest for every active Toolshed plugin, through a cache
  so the check does not pay a network round trip on every prompt.

## v3.405.0 (2026-08-07)

### sidequest 4.39.0 → 4.39.1

#### Fixes

- Clarify shared-tree warnings and scoped pulse git fields (SQ-1405)
  Two outputs stated a conclusion without saying what they measured, and both were
  read as bugs by someone who then proposed fixes that would have broken working
  behavior.

  The stale-worktree-cwd warning now says it is about a shared-tree dispatch, that
  the executor has no worktree of its own, and which project root it should be
  running from. It only ever fired for shared-tree dispatches, because an isolated
  executor gets an absolute worktree path pinned in its briefing, but the old text
  said "spawned executors" and read like the gate was backwards.

  `pulse`'s `git.commit` and `git.dirty` are both scoped to the ticket's declared
  files, so the commit is usually older than HEAD and the dirty flag is not
  repository-wide. Both now carry a note field saying so.
- Recover unbound Sidequest dispatch claims (SQ-1406)
  Pulse now identifies claimed dispatches that never recorded a runtime identity.
  Those claims use the inactivity backstop instead of staying claimed forever.

## v3.404.0 (2026-08-06)

### sidequest 4.38.0 → 4.39.0

#### Features

- The feature skill is now the user-story skill (SQ-1402)
  `/sidequest:feature` is now `/sidequest:user-story`. The skill files a story and
  its backlog, and it drives more than features: subsystems, redesigns, refactors,
  multi-part bug work. Naming it after what it produces matches the board's own
  `US-n` vocabulary. The old name is gone, with no alias.

### workbench 0.81.1 → 0.82.0

#### Features

- The feature skill is now the user-story skill (SQ-1402)
  `/sidequest:feature` is now `/sidequest:user-story`. The skill files a story and
  its backlog, and it drives more than features: subsystems, redesigns, refactors,
  multi-part bug work. Naming it after what it produces matches the board's own
  `US-n` vocabulary. The old name is gone, with no alias.

## v3.403.0 (2026-08-06)

### codebase-mapper 2.14.0 → 2.14.1

#### Fixes

- Delete tests that pinned wording instead of behavior (SQ-1238)
  715 assertions across four plugins checked that documentation said something in
  one particular arrangement of words. They failed when a paragraph was rewrapped
  and passed when a claim was reworded away, so they cost suite time and release
  diagnoses without protecting anything. They are gone.

  17 assertions survive, and each guards something a user or caller actually
  depends on: a banned instruction that must never reappear, a threshold on a real
  cost, a contract a descriptor has to convey. Those now assert the mechanism
  rather than the sentence, matching whitespace-tolerantly where only text can
  express the claim.

  The worst habit this removes is not the wasted time. It is that shipped prose was
  being edited to satisfy a regex, which lets a test quietly start writing the
  documentation.

### observability 0.3.2 → 0.3.3

#### Fixes

- Delete tests that pinned wording instead of behavior (SQ-1238)
  715 assertions across four plugins checked that documentation said something in
  one particular arrangement of words. They failed when a paragraph was rewrapped
  and passed when a claim was reworded away, so they cost suite time and release
  diagnoses without protecting anything. They are gone.

  17 assertions survive, and each guards something a user or caller actually
  depends on: a banned instruction that must never reappear, a threshold on a real
  cost, a contract a descriptor has to convey. Those now assert the mechanism
  rather than the sentence, matching whitespace-tolerantly where only text can
  express the claim.

  The worst habit this removes is not the wasted time. It is that shipped prose was
  being edited to satisfy a regex, which lets a test quietly start writing the
  documentation.

### sidequest 4.37.0 → 4.38.0

#### Features

- Run one ticket on a different model without touching its category (SQ-1390)
  A ticket can now carry its own route override, so "run this one on a stronger
  model" no longer means editing the category route and silently repointing every
  later ticket that shares it. Set it through `add` or `update` on the MCP tool or
  the CLI; dispatch prefers it over the category route.

  The override goes through the same checks the category route already gets. It
  cannot cross providers, and an override naming a model that is not currently
  available refuses the dispatch rather than quietly falling back to a weaker one,
  because a silent downgrade defeats the reason for naming a model.

  The spawn-gate refusal now names the ticket's resolved route and points at the
  override, instead of only stating that the marker did not match.
- Work in your own repo while an executor integrates (SQ-1392)
  Integration used to refuse whenever the working tree was dirty, including files
  that had nothing to do with the ticket. Editing your own notes or settings while
  an agent worked would block it, and the agent's only way forward was to touch
  files it had correctly been told to leave alone.

  Integration now blocks only on dirty paths inside the ticket's declared scope or
  its submitted range. Everything else is reported as one informational line and
  left exactly as it is.

  Rollback got safer in the same pass. Both the post-verification path and the
  replay-conflict path now roll back with `--merge`, which refuses when it would
  overwrite a local edit, instead of a tree-wide hard reset that would delete it.
  A refused rollback is reported rather than silently swallowed.

#### Fixes

- Delete tests that pinned wording instead of behavior (SQ-1238)
  715 assertions across four plugins checked that documentation said something in
  one particular arrangement of words. They failed when a paragraph was rewrapped
  and passed when a claim was reworded away, so they cost suite time and release
  diagnoses without protecting anything. They are gone.

  17 assertions survive, and each guards something a user or caller actually
  depends on: a banned instruction that must never reappear, a threshold on a real
  cost, a contract a descriptor has to convey. Those now assert the mechanism
  rather than the sentence, matching whitespace-tolerantly where only text can
  express the claim.

  The worst habit this removes is not the wasted time. It is that shipped prose was
  being edited to satisfy a regex, which lets a test quietly start writing the
  documentation.
- Messaging a finished executor is refused before it wakes up (SQ-1391)
  Submitting is terminal: it releases the claim, and the executor that produced
  the work can no longer amend it. Asking it anyway used to wake the executor,
  spend a turn on it, and get the same answer the board already knew, before the
  idle hook shut it down.

  That message is now refused up front, and the refusal names the supported paths:
  file a follow-up ticket, or redispatch a ticket that was released without a
  pending submission. Executors that are still working are unaffected.

  The claim lifecycle is stated directly in the orchestrator guidance, because the
  tempting move is to reach for the executor that already has the context.

### workbench 0.81.0 → 0.81.1

#### Fixes

- Delete tests that pinned wording instead of behavior (SQ-1238)
  715 assertions across four plugins checked that documentation said something in
  one particular arrangement of words. They failed when a paragraph was rewrapped
  and passed when a claim was reworded away, so they cost suite time and release
  diagnoses without protecting anything. They are gone.

  17 assertions survive, and each guards something a user or caller actually
  depends on: a banned instruction that must never reappear, a threshold on a real
  cost, a contract a descriptor has to convey. Those now assert the mechanism
  rather than the sentence, matching whitespace-tolerantly where only text can
  express the claim.

  The worst habit this removes is not the wasted time. It is that shipped prose was
  being edited to satisfy a regex, which lets a test quietly start writing the
  documentation.

## v3.402.0 (2026-08-06)

### sidequest 4.36.0 → 4.37.0

#### Features

- The test suite runs in half the time, with nothing removed (SQ-1387)
  Two things were making every run slower than it needed to be, and neither was the number of tests.

  A hook latency benchmark sat inside the default suite costing 23.6 seconds, 12.7% of the total. An audit proved it could not do its job: injecting a 100ms delay into session-start raised the reported median from 244ms to 434ms and the test still passed. It has no threshold to fail. It now lives behind `npm run test:perf`, and the coverage it was genuinely providing, that every hook runs without crashing, moved to a smoke test that reads the hook list from `hooks.json` instead of a hardcoded set, so a new hook is covered the moment it is configured.

  The runner was pinned to 4-way concurrency on a machine with 32 cores. Measured across the whole suite: 106s at 4, 77s at 8, 83s at 12, 88s at 16. It gets worse past 8, because the heaviest files spawn git subprocesses and build real worktrees that then contend on the same disk. The setting is now derived from available cores with that cap, so a small CI runner gets a small number.

  Full gate wall clock: about 190 seconds down to 102.

  Separately, the MCP descriptor golden compared serialized bytes, which meant a diff on it told a reviewer only that something moved. Reversing the descriptor order was enough to fail it, and that changes no contract. It now asserts what callers actually depend on: removed tools stay absent, names stay unique, and the descriptions and schema properties that carry caller discipline still say what they need to say.

## v3.401.0 (2026-08-06)

### sidequest 4.35.0 → 4.36.0

#### Features

- Executors verify what they changed; the integrator runs the full suite (SQ-1381)
  Every executor was running the whole plugin suite before submitting, inside its own budget, in a worktree forked from `origin/main` when it was dispatched. The result could not be trusted: five executors in one session forked the same commit and four merges landed while they worked, so each one's "full suite passed" described a tree that no longer existed. The orchestrator re-ran the same suite on the merged tree anyway, and that is the run every decision was actually made on.

  So the suite was being paid for twice, and the copy nobody could believe was the expensive one. Worse, it was the last thing every run did, which made it exactly where a run died when it ran out of budget: one executor was stopped partway through its gate after 319,915 tokens.

  Executors now verify the surface they changed and submit. A submission whose verify command does not match the one the ticket declared is refused, so the scoped run cannot quietly become something else. The full suite runs once, on the merged tree, where it is the only place it means anything.
- Ticket authoring: establish the premise, and ask for behavior instead of a test count (SQ-1382)
  Two authoring rules, from watching the same mistake in two costumes: asserting instead of establishing, with the executor paying for it.

  An orchestrator filed a fix whose premise was a number it had never measured. Two executors in a row released with `contradiction`, each having done the work to show the premise was false. The measurement, run afterward, found the effect had the opposite shape. A claim a fix depends on now needs the command, its output, and where it ran, or a link to the read-only ticket that established it. Unmeasured means file the measurement first. A warning fires at add and at dispatch, and stays quiet when the evidence is cited or linked.

  The second rule is about coverage. Asking for "one test per fix" asks for a count, and a count is trivially satisfied by a golden that asserts bytes did not move. Tickets now state the behavior that must keep working, the input that would expose a break, and what a useful failure should identify. As many assertions as the contract needs, and no ceremony.

## v3.400.0 (2026-08-06)

### sidequest 4.34.0 → 4.35.0

#### Features

- The repeat-dispatch breaker stops counting correct pauses as failures (SQ-1340)
  Dispatching a ticket a third time was blocked with a diagnosis the board had never established: "Environment visibility is the leading hypothesis." It said that on every no-commit repeat, regardless of what the prior attempts actually were.

  The cause was one layer below the message. Release validation checked the kind and then dropped it: `scope_pause` and `handback` were accepted, confirmed valid, and returned as an empty result, so they never reached the attempt record. The breaker had nothing to discriminate on, so it counted every terminal attempt with no commit as a failure. A scope pause is the board working as designed, and it was accumulating toward a block.

  The validated kind now travels with the release, onto the terminal attempt, along with its reason and evidence. Scope pauses and handbacks no longer count toward the breaker at all. When it does block, it names the recorded attempts and their causes instead of asserting one hypothesis, and it only claims a worktree-shaped failure when the attempts carry that shape.

  Found the hard way: this ticket was blocked from dispatching by its own breaker, with the exact wrong diagnosis it exists to remove.
- Wrong anchors are caught when written, not when an executor hits them (SQ-1371)
  An anchor that points at a file or symbol that does not exist was only discovered by the executor, after it had already paid for a worktree, a briefing, and the reading it took to find out. The ticket looked fine on the board the whole time.

  Anchors are now checked at write time, so a bad one surfaces to whoever is filing the ticket while it is still cheap to fix. Executors are also told plainly that an anchor they find wrong can be corrected rather than treated as gospel or worked around.
- A scope pause no longer destroys the worktree it paused in (SQ-1377)
  An isolated worktree is removed when its agent finishes without changing anything. An executor that asks for scope before its first edit and then ends looks exactly like that, so the whole run is swept: one measured case cost 246,657 tokens for zero output, and the scope grant landed seconds after the executor gave up.

  There is no cheap recovery once the process ends. A held claim makes it look like the work survived, and it has not. So the fix has to land before the pause, not after it: requesting scope from a clean isolated worktree now writes an empty marker commit first, which is enough to stop it reading as untouched.

  The tests here cover our side, that the marker is written and the retention recorded. Whether the runtime sweeper spares a worktree whose only change is an empty commit is not something a test in this repo can observe. Every worktree carrying a real commit has survived so far, which is the evidence this rests on.
- Test assertions that measured the wrong thing become measurements (SQ-1380)
  Three assertions were shaping the code around numbers nobody had chosen deliberately.

  The MCP `tools/list` payload had a 17,500-byte ceiling written as a literal in our own test, and the payload was sitting 17,492 bytes: eight bytes of headroom. Two executors were told that ceiling was a real protocol constraint and spent effort contorting schemas to fit under it. It is now a reported measurement against a recorded baseline, so a size change is visible without being a failure.

  The CLI goldens compared a byte count and a sha256. A diff on those tells a reviewer nothing except that something moved, so the only available response was to regenerate them. They now assert the substrings the output must contain, which is the thing anyone actually cared about, and stay strict where the old golden was strict: an error case still has to print nothing to stdout.

  The hook latency test gated on absolute wall-clock ceilings, which cannot mean anything on a hosted runner shared with other work. It reports its numbers now. A hook that crashes still fails the test, because every sample asserts its exit status.

#### Fixes

- Regressions for the board API papercuts that had no coverage (SQ-1378)
  The four remaining papercuts from the earlier API pass turned out to be already fixed, with nothing asserting them. They have regressions now: MCP rejecting unknown parameters instead of silently ignoring them, `list` returning `verify` while keeping `executorVerify` for older callers, and `profile get` working as a CLI action with unknown actions failing loudly.

## v3.399.0 (2026-08-06)

### sidequest 4.33.0 → 4.34.0

#### Features

- Board API errors name the call that would have worked (SQ-1336)
  A batch of small API defects, each measured costing real retries across three consumer boards.

  `link` wanted `{from, verb, to}` and refused every natural guess with a bare `bad_type` that named neither the valid verbs nor the expected shape: 14 consecutive failures in ten seconds on one board, eleven more across four days on another, twice abandoned for the CLI. The MCP path now names the verbs and the parameter shape, the way the CLI already did. Inverting a dependency no longer requires removing both directions first; `link` replaces an existing opposite-direction edge.

  `groomClose`, `release`, and `done` revealed their requirements one refusal at a time, turning ten closures into roughly 25 tool calls. A refusal now lists every determinable missing parameter and flag at once.

  There was no way to read a single ticket, so an orchestrator piped whole-board JSON through filters 37 times. `sidequest show <ref>` returns one ticket in full.

  Story-log entries were refused past 280 bytes by a storage-side cap, while a separate cap already bounded what reaches an executor prompt; 22 refusals were observed. Storage is now generous and the briefing cap does the bounding, matching how comments already work. `--rotate` also refused the very `--by orchestrator` its own test passed, because the guard read a resolved default instead of the parsed option.

## v3.398.0 (2026-08-06)

### sidequest 4.32.0 → 4.33.0

#### Features

- Scope a new source file implies is granted without a round trip (SQ-1341)
  Scope-expansion round trips stalled executors on 17 distinct tickets across two boards in a week, and the overwhelmingly common request was for a file the work already in scope mechanically requires. A round trip is not cheap: an executor that pauses before its first edit loses its worktree when its process ends, so the whole run is unrecoverable. One measured 163k tokens for zero output.

  The recurring case: an executor extracts code into a new source file that IS in scope, then stalls because a new file cannot build without its build-registration entry. On Terge_VST that was `CMakeLists.txt`, and it cost two of one ticket's four attempts. That is not a judgement call and it is not scope creep.

  A scope request for the build-registration file governing a directory already in scope is now granted automatically, with a comment attributing the grant to the derived rule. The governing file is found by walking up from the in-scope source: `go.mod` for Go, `Cargo.toml` for Rust, `CMakeLists.txt` otherwise, plus barrel and re-export files. Only the single file the walk finds is granted, never a pattern, and if no governing file is found the request stays pending for a human.

  This is derived from the repository rather than configured, on purpose. The mechanism for turning knobs like this on has existed for weeks and the boards that needed it never got it, so a rule that requires a maintainer to pre-declare `CMakeLists.txt` would not have helped anyone.

  Boards can additionally opt into `autoApproveScope` glob patterns for cases that are not derivable, with mixed requests split so matching paths are granted and the rest stay pending. A repeat request identical to the current pending one returns that request with its age instead of firing again.

## v3.397.0 (2026-08-06)

### sidequest 4.31.0 → 4.32.0

#### Features

- A parked ticket cannot be restarted by a dispatch nobody made (SQ-1333)
  A ticket on another board was parked deliberately: status todo, no claim, dispatch released. A fifth dispatch was then prepared and claimed 23 seconds later with `agentId: null` and `boundAt: null`, with no orchestrator involved. The session's own account of it: "I didn't launch it. So the break I described didn't actually hold, and that's on the board's behavior, not something I chose."

  The forensics ruled out the obvious suspects rather than guessing. Sweeps only expire and release, and the recovery path was `recovery: null`, so neither prepared it. The transcript carries no dispatch tool use anywhere in the surrounding fifteen minutes while the record carries that session id. What remains is an un-attributed dispatch invocation followed by a claim accepted before any runtime identity existed to bind it to.

  Dispatch records now carry `preparedBy`: which session, and which surface prepared them. That turns the next investigation of this shape from an afternoon into a few minutes. Isolated claims require an existing agent binding rather than accepting a null one, so a claim can no longer attach itself to a dispatch that has no live executor behind it.

  The same null-binding pattern is what made scope requests on that board die `worktree_unavailable` all session.

## v3.396.0 (2026-08-06)

### observability 0.3.1 → 0.3.2

#### Fixes

- The real-Collector tests run in CI again, without downloading inside the test (SQ-1375)
  Two tests check that our generated collector config is accepted by the actual pinned Collector binary, and that it converts delta sums and forwards gateway usage logs. They are the only tests that catch our config drifting away from what the real binary accepts; everything else validates our config against our own expectations.

  They had been fetching that binary over the network from inside the suite, within a 30 second per-file budget, which intermittently timed out and turned main red. The previous fix removed CI from the condition that enables them. The flake went away and so did the coverage: they now skip everywhere unless a developer sets `WORKBENCH_OTELCOL_CONTRIB` by hand, which in practice is never.

  CI now provisions the pinned Collector as a workflow step, cached on the runner and keyed by version, and exports `WORKBENCH_OTELCOL_CONTRIB` for the observability job. The tests find a configured binary, skip the download path entirely, and finish well inside their budget. The download helper stays for local use.

  The cache key is derived from `COLLECTOR_VERSION` rather than written out. A hardcoded version would keep hitting the cache after a bump, find the old binary already present, skip the download, and quietly check the config against the wrong Collector.

## v3.395.0 (2026-08-06)

### sidequest 4.30.0 → 4.31.0

#### Features

- A dispatch that correctly changes nothing can now close itself (SQ-1339)
  A routed write dispatch that legitimately ends with nothing to commit had no legal way to close. `done` refused with `submission_required`. `submit` refused as `outside_scope` against the stale dispatch base. Pinning base equal to commit to prove emptiness refused as `empty_range`. The executor's only remaining move was to ask a human: "Someone with grooming/orchestrator authority needs to close this one manually."

  The surrounding refusals did not help either. Five separate runs hit "has routed dispatch history. Executors cannot close released repository work" without being told what they SHOULD do instead.

  `done` now accepts a routed write dispatch whose tree is clean since the dispatch base, recording the closure with explicit no-op evidence so grooming sees the truth rather than a fabricated change. `submit` gains an explicit no-op form that records an empty submission instead of refusing an empty range, for flows where the orchestrator wants something to integrate against. Refusals in this family now name the next legal action for the holder, and say what the orchestrator will do.

  The clean-since-base check shares delta semantics with shared-tree attribution, so a sibling executor's uncommitted work in the same tree does not block a no-op closure.

## v3.394.0 (2026-08-06)

### sidequest 4.29.0 → 4.30.0

#### Features

- A dispatch that cannot possibly work in a worktree now says so before it runs (SQ-1364)
  Some projects structurally cannot use linked worktrees. A docker stack that bind-mounts the main checkout will never see the worktree as the running app, and a project whose corpus is gitignored sees an empty directory there. Nothing detected either shape, so every new orchestrator rediscovered it the same way: by dispatching, watching the executor fail on a missing app, diagnosing it, and re-dispatching into the main checkout. One such round trip measured 3m55s and 80.8k tokens.

  The mechanism to turn worktree isolation off has existed since 2026-07-25. Two boards that needed it never got it, which is the recurring failure where a mechanism ships and the configuration step that makes it useful does not.

  Dispatch now checks for the shape before spawning and warns in the result, naming the likely failure and the one-line fix, when an isolated dispatch targets a repository that a compose or docker file bind-mounts, or whose declared paths are gitignored. Worktree isolation is also surfaced in the orchestrator-facing board summary so it is visible when planning a wave rather than buried in CLI help.

  The setting is not flipped automatically. Guessing wrong strands an executor in the shared tree, which is worse than the problem being solved, so the board warns precisely and leaves the decision to a human or orchestrator.

#### Fixes

- Hook tests no longer read whichever plugin version happens to be installed (SQ-1376)
  Hooks resolve their runtime store from `CLAUDE_PLUGIN_ROOT`. Spawned-hook tests did not pin that variable, so they inherited whatever the surrounding session had set, which in a Claude Code session is the INSTALLED plugin cache rather than the repo under test. The suite then exercised the installed version's code and reported on it as if it were the working tree.

  This turned a green suite into a coin flip that depends on which plugin version the developer has installed. Running the same commit with `CLAUDE_PLUGIN_ROOT` pointed at an installed 4.24.0 produced a failure in `quota-fallback.test.ts` that vanished the moment the variable was unset, with no code change in between. It also blocked the `integrate` preflight, which inherits the variable from the MCP server: four verified submissions had to be merged by hand because the preflight kept failing a test unrelated to any of them.

  The spawned-hook test setup now pins the plugin root to the repo, and an assertion fails the suite if any hook resolves a runtime outside it, so a leaked environment is a loud failure instead of a silently wrong result.

  Whether `runtimeModule()` should refuse a mismatched plugin root in production, rather than only in tests, is deliberately left open and tracked separately.

## v3.393.0 (2026-08-06)

### sidequest 4.28.0 → 4.29.0

#### Features

- Shared-tree submissions attribute changes to the run that made them (SQ-1328)
  On boards that cannot use worktrees — BMR bans them, contractify must share because its docai container mounts the main checkout — the submit and done gates evaluated the whole dirty working tree. An executor was therefore blocked by its siblings' in-flight edits and by anything the user had left lying around. On 2026-07-31 all three executors of a BMR wave hit `unscoped_paths` and none of them could ever have submitted; nothing an executor could do would have helped.

  4.23.0 covered the half a launch-time snapshot can see: paths already dirty when the run started are exempt while their content is unchanged. This covers the half it cannot, a sibling's edits landing during the run, by attributing changes to the dispatch delta and the submitted range rather than to whole-tree state.

  Refusals on both entry points now name what the executor can actually act on, since a refusal improved on only the MCP handler or only the CLI leaves the other quietly unchanged.
- Executor worktrees fork from the branch you actually integrate into (SQ-1334)
  Worktrees forked from `origin/main`, so on any board where the user does not push, every executor started from a stale tree. Cantizans, 2026-07-31: origin was 15 commits behind local main, one executor's worktree was missing directories three delivered tickets had created, and that run was wasted outright. Setting `integrationMode: local` did not change the fork point, which made the setting a lie.

  Dispatch now syncs the worktree to the configured local integration branch, so `integrationMode: local` means what it says and an executor starts from the tree its work will be merged into.
- Planning warnings stop crying wolf on greenfield boards (SQ-1358)
  On Terge_VST, a greenfield project, ticket writes produced 22 warnings the orchestrator knew were wrong and dismissed every time: 12 saying declared file scope does not exist in the repo, 6 about a verify command changing to a directory that does not exist, and 4 stamping a category without reading the taxonomy. A warning dismissed 22 times has stopped being a warning.

  The scope and verify-path warnings now account for paths a ticket is about to create, which is the normal case on a new project rather than an error. The taxonomy warning was a straight false positive: it tracked process-local state in the MCP layer, so it fired regardless of whether the taxonomy had been read.
- Ending a turn no longer counts as an executor dying (SQ-1374)
  `SubagentStop` fires when a background agent ends a TURN, not when it is gone, and a background executor ends a turn every time it reports or waits on a ruling. The board read that as an observed death: the claim was auto-released and the dispatch went terminal, which also cleared the dispatch token a resumed executor needs in order to submit.

  One ticket produced all four consequences in a single run. The executor ended a turn to ask for scope, so the board marked it died. A steer back to it was refused as "already died" and became a comment the agent never saw. A replacement dispatch could not claim, did nothing, and cost 38.6k tokens. The original resumed, finished the work, verified it green, and was then auto-released before it could hand in, forcing a manual integration.

  A turn boundary is now recorded as a turn boundary. Auto-release requires a recorded terminal Agent failure, the kind 4.28.0 started observing from `PostToolUseFailure`. Pulse reports such an executor as waiting and says plainly that it may resume and must not be re-dispatched or released without that evidence, and a steer is refused only for a real terminal failure.

## v3.392.0 (2026-08-06)

### observability 0.3.0 → 0.3.1

#### Fixes

- The observability suite stops downloading a Collector mid-test on CI (SQ-1373)
  Two tests validated our generated config against a real OpenTelemetry Collector, and they ran only on CI, where no binary is configured — so each run fetched one over the network inside the suite's 30-second per-file budget. It timed out intermittently, turned main red, and through the publish guard that blocked releases for plugins nobody had touched.

  They now run only when `WORKBENCH_OTELCOL_CONTRIB` names a binary. The suite passes four consecutive runs in about two seconds.

  This trades the flake for the coverage: on CI those two tests now skip. SQ-1375 restores them properly, by provisioning the pinned binary as a cached workflow step so the test finds it instead of downloading it.

## v3.391.0 (2026-08-06)

### sidequest 4.27.0 → 4.28.0

#### Features

- A dispatch that dies without a stop notification is now recorded (SQ-1356)
  4.16.0 records a `died` outcome from SubagentStop and the SessionEnd reconcile. A context-overflow death reaches neither: the agent is killed API-side mid-turn, so nothing stops and nothing reconciles. The board keeps showing a healthy claim on a corpse.

  It happened twice on this board while the ticket was open. SQ-1337's executor posted `[sidequest:verify-complete]` and then terminated with "Prompt is too long"; afterwards the dispatch still read `claimed`, `terminalAt` was null, and `claim.reclaimable` was null. Its finished work sat uncommitted in a worktree, found only because the harness told the orchestrator directly.

  The signal was already arriving and being ignored: `PostToolUseFailure` on `Agent` fires for exactly these failures, and the quota-fallback hook already parses the ref, the dispatch token, and the project out of the briefing prompt before returning early on anything that is not a quota error. A terminal Agent failure now records a `died` outcome through that same identity, so the claim becomes reclaimable and the sweep can act.

  Classification is deliberately narrow — context overflow, max tokens, and terminal agent shapes only. An error that cannot be classified confidently records nothing, because a missed death is recoverable by hand and a false death releases live work.

## v3.390.0 (2026-08-06)

### sidequest 4.26.1 → 4.27.0

#### Features

- Verify commands are validated when recorded, not at integrate time (SQ-1331)
  Stored verify commands were never checked, so garbage surfaced at integrate — the worst possible moment, after an executor had already spent its run. On the-bot-resurrection 23 distinct tickets hit `verify_failed` at integrate and 6 hit `replay_failed`, over shapes like prose pasted into the verify field feeding pytest a bare `-;`, a `<scratchpad>` placeholder that cmd.exe parsed as redirects, and chained suites whose runner received a stray `;` fragment.

  Malformed verify commands are now rejected where they are written, with the problem named, so the ticket is fixed before anyone is dispatched against it.
- Integrate verifies the merged result and rolls back a bad merge (SQ-1332)
  Integrate ran its verify as a preflight against the PRE-merge tree, so whole classes of legitimate ticket could never pass: a greenfield ticket whose verify target is created by the merge (six bare `verify_failed` results with no explanation on midi-to-score), a ticket that adds the very tool its verify invokes, and any ticket whose job is fixing a red main — its verify is guaranteed to fail before its own fix lands.

  Verification now runs after delivery, against the tree that will actually exist, and a post-merge failure rolls the merge back rather than leaving it in place. Both entry points are covered: the MCP handler and the CLI command, which would otherwise have silently kept the old behaviour on whichever one was missed.
- The full suite stops thrashing when several run at once (SQ-1345)
  The parallel-first dispatch directive and the heavy full gate worked against each other. Every executor ends its ticket by running the same expensive suite at whatever moment it finishes, and that suite spawns real git init, worktree, and push operations plus temp directories. With three executors live the box carried 123 node processes, and runs interfered with each other's fixtures.

  The suite now isolates its shared resources per run, so concurrent invocations no longer contend for the same temp roots and fixture remotes.

  This ticket demonstrated its own thesis on the way in: its first submission could not verify because the full gate timed out under exactly the contention it exists to fix. Held rather than force-integrated, it passed 844/844 once the box was quiet.

#### Fixes

- Hook latency gate declines to judge a busy machine (SQ-1372)
  4.23.1 made the ceilings absolute and asserted them only off hosted runners, reasoning that the local box is the calibrated machine. That holds for a quiet local box and fails for a busy one: with three executors running, SessionStart "failed" at 744.6ms against its 500ms ceiling while a bare `node -e ''` took 535.8ms against a 40ms idle reference. The sample described the load.

  An overloaded run now reports its numbers and asserts nothing, saying so plainly: `(machine busy, process start 535ms vs 40ms idle: reported, not asserted)`. This is not 4.22.1's approach of scaling the budget by that same control, which flaked anyway because the hooks are I/O-bound and process start is not. Declaring a sample invalid is a different claim from stretching a threshold until it fits.

  Neither guard subsumes the other. A hosted runner asserts nothing because its I/O is unpredictable even when its CPU is idle — the run that proved it had a healthy 46ms control and a 1478ms p95. A loaded local box asserts nothing because the control itself proves the contention. What remains is the case the budgets were written for: a quiet local machine.

## v3.389.0 (2026-08-06)

### sidequest 4.26.0 → 4.26.1

#### Fixes

- Declared hook sources grant their compiled output (SQ-1344)
  4.13.0 made a declared source path grant its compiled twin, derived from the build script rather than configured by hand. Hooks were left out: `packageBuildOutputs` discovers a package's outputs by looking for `nonBundledBuildDirectories`, `--outdir` flags, and `outdir:` keys, and `buildHooks` writes an `outfile` instead. So a ticket declaring `plugins/sidequest/src/hooks/` never got `plugins/sidequest/hooks/`, and every hook change had to stop and ask for scope on its own build output. SQ-1327 hit it live.

  The discovery now recognises the `outfile` shape too, so `src/hooks/x.ts` pairs with `hooks/x.js`. The pairing stays flat and stays one-way: `src/hooks/shared/**` is bundled into each hook rather than emitted, so it is deliberately not paired, and declaring compiled output still does not grant its source.

## v3.388.0 (2026-08-06)

### codebase-mapper 2.13.0 → 2.14.0

#### Features

- codebase-mapper ships its map-state writer instead of describing it (SQ-1360)
  update-codebase-map asked the model to rewrite `.map-state.json` with today's date, the current commit, the document list, and SHA-256 hashes of every document's exact final bytes. That is mechanical work described in prose, so every workspace wrote a script for it and got to reintroduce the same bugs. On Terge_VST the orchestrator wrote its own `write-map-state.js` and invoked it twelve times, hand-patching a hardcoded document list as documents changed.

  `plugins/codebase-mapper/scripts/write-map-state.js` now ships with the plugin, taking `--project <dir>` the way live-rules' `sync-atomic-rules.js` does. It discovers documents from the map directory rather than a hardcoded list, reads the current commit (null outside a repository), and replaces the state file last. Both map skills invoke it instead of describing the computation.

### sidequest 4.25.0 → 4.26.0

#### Features

- A scope-request timeout can no longer discard verified work (SQ-1370)
  An executor on contractify held a verified commit, could not submit because of a file it had never touched, filed a scope request, and released the ticket to todo when that request timed out. The commit survived only because someone went looking for it, and the steering that arrived moments later landed on a released ticket.

  Releasing is the one move that throws work away: it clears the claim, invalidates the dispatch token, and drops the ticket back into the ready pool where a fresh dispatch starts over on a tree that already holds the work. So `releaseTicket` now refuses when a scope request is unresolved and the run has work in hand, naming the commit and pointing at `checkpoint`. Work in hand is evidence rather than a guess: a checkpoint commit, a submission commit, or scoped commits past the dispatch baseline, read through the same `scopedWorkPending` and `dispatchDelta` the done-no-op path already used.

  Two things deliberately unchanged. A run with genuinely nothing to hand in still releases cleanly. And the claim sweep still auto-releases a dead executor holding a pending scope request — it carries its own liveness evidence and is not a scope timeout, which is a distinction the guard keeps and a test pins.

  Executor guidance now matches what the store enforces: a `timeout` ruling is a wait, so checkpoint and hold with a commit and say which ruling is pending.

## v3.387.0 (2026-08-06)

### codebase-mapper 2.12.3 → 2.13.0

#### Features

- Workspace rule templates stop producing a permanent manifest mismatch (SQ-1359)
  Two defects that hit every workspace `init-workspace` sets up, both found the hard way on Terge_VST.

  The live-rules reference doc's example manifest entry omitted `priority` and `include`. `sameManifestEntry` compares a missing `priority` as 0 against the rule's actual 95, so every entry written from our own template mismatched, and the workspace got a manifest-mismatch warning injected on every prompt. The template now carries the fields the comparison reads.

  Hashes were computed over raw bytes, so a CRLF checkout of the same rule file hashed differently from an LF one and the manifest never matched. Both live-rules and codebase-mapper now normalize line endings before hashing, which also means a map or manifest built on one platform still verifies on another.

  Fixture hook spawns in the live-rules tests now pin `CLAUDE_PROJECT_DIR` to the fixture directory. The hooks prefer that variable over the fixture cwd, so 13 tests read the real repository's rules and failed whenever it was set — invisible in CI, which never sets it, and a phantom red for anything run from inside a session.

### live-rules 2.9.1 → 2.10.0

#### Features

- Workspace rule templates stop producing a permanent manifest mismatch (SQ-1359)
  Two defects that hit every workspace `init-workspace` sets up, both found the hard way on Terge_VST.

  The live-rules reference doc's example manifest entry omitted `priority` and `include`. `sameManifestEntry` compares a missing `priority` as 0 against the rule's actual 95, so every entry written from our own template mismatched, and the workspace got a manifest-mismatch warning injected on every prompt. The template now carries the fields the comparison reads.

  Hashes were computed over raw bytes, so a CRLF checkout of the same rule file hashed differently from an LF one and the manifest never matched. Both live-rules and codebase-mapper now normalize line endings before hashing, which also means a map or manifest built on one platform still verifies on another.

  Fixture hook spawns in the live-rules tests now pin `CLAUDE_PROJECT_DIR` to the fixture directory. The hooks prefer that variable over the fixture cwd, so 13 tests read the real repository's rules and failed whenever it was set — invisible in CI, which never sets it, and a phantom red for anything run from inside a session.

### sidequest 4.24.0 → 4.25.0

#### Features

- Worktree sweep gets quieter, remembers, and surfaces orphan branches (SQ-1337)
  The session-start worktree sweep injected noise into unrelated sessions and retried impossible deletions forever, while staying silent about the one thing worth saying. Across the-bot-resurrection sessions it made 38 injections naming seven unrelated projects and cost roughly 300 tokens prepended per session; les-undetectables saw 8 budget overruns from it.

  Four changes:

  - Sweep reporting is scoped to the session's own project instead of every board sharing a Sidequest home.
  - A deletion that fails for a permanent reason is remembered in sweep state rather than retried on every session start.
  - A worktree owned by another live session is skipped, tracked through a registered-session file that SessionStart writes and SessionEnd clears.
  - Orphan worktree branches, the thing a sweep is actually well placed to notice, are surfaced with their subject line, capped so a large backlog cannot flood the report.

  Delivered by orchestrator recovery: the executor verified green and then died at max_tokens before it could commit, so the work was recovered from its worktree and re-verified on the merged result.

#### Fixes

- Verify commands may run from the repository root (SQ-1357)
  The verify-command validator demanded `cd <repo-relative-dir> && <command>` and rejected commands that legitimately run from the repository root. On Terge_VST it refused three `add` calls in a row, each re-sending a multi-kilobyte ticket payload, over `cmake -S . -B build && cmake --build build && ctest --test-dir build` — a command whose paths are already root-relative and which a cosmetic `cd .` does nothing for.

  A root-relative command is now accepted as written. The rule it was actually protecting stays: a command that depends on a subdirectory still has to say so.

### workbench 0.80.1 → 0.81.0

#### Features

- Workspace rule templates stop producing a permanent manifest mismatch (SQ-1359)
  Two defects that hit every workspace `init-workspace` sets up, both found the hard way on Terge_VST.

  The live-rules reference doc's example manifest entry omitted `priority` and `include`. `sameManifestEntry` compares a missing `priority` as 0 against the rule's actual 95, so every entry written from our own template mismatched, and the workspace got a manifest-mismatch warning injected on every prompt. The template now carries the fields the comparison reads.

  Hashes were computed over raw bytes, so a CRLF checkout of the same rule file hashed differently from an LF one and the manifest never matched. Both live-rules and codebase-mapper now normalize line endings before hashing, which also means a map or manifest built on one platform still verifies on another.

  Fixture hook spawns in the live-rules tests now pin `CLAUDE_PROJECT_DIR` to the fixture directory. The hooks prefer that variable over the fixture cwd, so 13 tests read the real repository's rules and failed whenever it was set — invisible in CI, which never sets it, and a phantom red for anything run from inside a session.

## v3.386.0 (2026-08-06)

### sidequest 4.23.1 → 4.24.0

#### Features

- Two guards stop reading progress as failure (SQ-1369)
  Both of these mistook "in progress" for "abandoned", which are opposite situations wanting opposite responses.

  The repeat-failure breaker refused a third dispatch with "two prior terminal dispatches without a commit" when attempt 2 had read its environment fine, reproduced every anchor, run the gate, committed, and checkpointed before running out of runway. It only skipped attempts whose outcome was `submitted`, so a checkpoint carrying a real commit still counted as a failure, and its environment-visibility remedy pointed at a hypothesis that attempt had already disproven. A terminal attempt now records the commit it produced, from the checkpoint or the submission, and an attempt carrying one is not a no-commit attempt.

  The Stop reminder read a running wave as unfinished business. Its exemption for live work required the dispatch's session id to match the session being reminded, and those diverge across a long orchestration, so an executor mid-run turned into "1 ticket still open. Update or close them before finishing" three times in one night. A ticket held by a claim that is not reclaimable, behind a dispatch that has not gone terminal, is now in progress regardless of which session prepared it. A direct claim with no live dispatch behind it is still the session's own to close and keeps its reminder, and pending submissions and scope requests are surfaced as before.

## v3.385.0 (2026-08-05)

### sidequest 4.23.0 → 4.23.1

#### Fixes

- Hook latency budgets assert only where they are calibrated (SQ-1368)
  4.22.1 scaled the hook latency ceilings by a measured process-start control so a slower runner got a bigger budget. It flaked again on the next run: SessionStart came in at 1478ms p95 against a 1161ms scaled tail with the control reporting a healthy 46ms median. The hooks are I/O-bound and the control is not, so process-start time says nothing about how long an unlucky SQLite read takes on a shared VM.

  What this test protects is wall-clock on a developer's machine, so the ceilings are back to absolute numbers and are asserted only where they mean something. A hosted runner measures and reports the same figures as diagnostics without asserting them. The release gate is unchanged and unweakened: `cut.mjs` runs this suite locally before every cut, against the same ceilings it always used.

## v3.384.0 (2026-08-05)

### sidequest 4.22.1 → 4.23.0

#### Features

- Shared-tree submissions stop gating on inherited working-tree dirt (SQ-1367)
  A shared tree is the user's own checkout, so it can already hold work that has nothing to do with the run. The submit gate treated every dirty path as the executor's: on contractify a screenshot the user had dropped in the repo root blocked a verified submission, the executor filed a scope request nobody could usefully rule on, the request timed out, and it released SQ-95 to todo with commit 8f5c22d9 still sitting there. The orchestrator's steering then arrived after the release and had to be recorded instead of applied.

  Every shared-tree dispatch now records what was already dirty at launch, with the same content-aware identity the artifact baseline uses. At submit, a reported out-of-scope path is exempt when its content is unchanged since that snapshot, and the exempted paths are recorded on the submission as `inheritedPaths`. Touching an inherited path puts it straight back under the gate, so this exempts what an executor found, never what it wrote. An unrecordable baseline means no exemption rather than a refused dispatch.

## v3.383.0 (2026-08-05)

### sidequest 4.22.0 → 4.22.1

#### Fixes

- Hook perf ceilings calibrate to the machine running them (SQ-1366)
  The hook latency budgets were absolute wall-clock numbers set on one Windows box, so on a hosted runner they measured the runner. SubagentStart came in at 1088ms p95 against a 750ms ceiling with nothing wrong in the hooks, and the same test had passed on the commit before it.

  Each measurement already timed a bare `node -e ''` alongside the hook and never used it. That control is now the calibration: the budget stretches by however much slower process startup is than the 40ms reference. The tail assertion moved to twice the median budget, because a p95 over 20 samples is the second-slowest run and one descheduled process owns it. A hook that starts doing real work moves its median, which is where the signal was all along.

## v3.382.0 (2026-08-05)

### sidequest 4.21.2 → 4.22.0

#### Features

- Test-scope auto-approval works in any repo layout (SQ-1365)
  Test-scope auto-approval now works in any repo layout. The detector was hardcoded to this marketplace's `plugins/<name>/test` shape, so every other project fell through to a full scope ruling: the executor stopped mid-run, the orchestrator woke up to approve `tests/`, and the round trip bought nothing that the commit-time scope check does not already catch. Terge_VST hit it three times in one session.

  A scope request is now auto-approved when every requested path sits in a test directory the ticket already reaches: an existing `test/`, `tests/`, `spec/`, `specs/`, or `__tests__/` beside a file the ticket declares, or beside any of its parents up to the repo root. A ticket owning `plugins/x/src/thing.ts` widens into `plugins/x/test/**`; one owning `src/synth.cpp` widens into the repo's `tests/**`; neither reaches the other's. The widening is recorded as a board comment and still reviewed at publish.

  The board flag is renamed `autoApproveTestScope` (`--no-auto-approve-test-scope`), and boards that explicitly set the old `autoApprovePluginTests` keep their setting.

## v3.381.0 (2026-08-05)

### sidequest 4.21.1 → 4.21.2

#### Fixes

- Temp cleanup recognises its own directories when an ancestor is aliased (SQ-1363)
  The worktree sweep and the temp-root cleanup were the last Windows CI failures, and they had a different shape from the earlier path bugs: the leaf directory matched fine, but an ANCESTOR of the temp root carried an 8.3 alias. Canonicalizing the path being examined was not enough when the root it was compared against was spelled the other way, so cleanup skipped roots it owned and the sweep failed to recognise its own candidates.

  Both now compare through the same canonicalization, and both carry a test that builds a real alias locally rather than relying on a hosted runner to expose it.

## v3.380.0 (2026-08-05)

### sidequest 4.21.0 → 4.21.1

#### Fixes

- Every worktree path comparison agrees on what a directory is called (SQ-1362)
  4.21.0 canonicalized worktree paths where the integration-advance code compares them, which fixed one family of failures and left the rest: commit and submit still refused an aliased worktree, and the sweeps still failed to recognise their own candidates. A directory reached by two spellings was still two directories to most of the code.

  The comparisons now run through one shared canonicalization instead of `path.resolve`, including the commit worktree-root check, which is the one that produced `worktree must name the git worktree root: C:\Users\RUNNER~1\...` while pointing at exactly the directory git had just named.

  The part worth keeping is the test. It builds a real 8.3 alias in the temp directory and drives a commit through it, so this class now fails on any machine instead of only on a hosted runner. It caught the incomplete fix immediately: the first round passed its own focused tests and still failed this one.

## v3.379.0 (2026-08-05)

### observability 0.2.2 → 0.3.0

#### Features

- Windows CI stops failing on paths that name the same directory twice (SQ-1353)
  Adding a Windows leg to CI turned up fourteen sidequest failures that pass on a local Windows machine, and they were all one bug. On the hosted runner git reports a temp worktree as `C:/Users/runneradmin/...` while Node keeps the 8.3 alias `C:\Users\RUNNER~1\...`. Those are the same directory, and `path.resolve` says they are not, so integration candidates looked ambiguous and shared-tree claims went unrecognised.

  Existing paths are now canonicalized before comparison, and every resolved drive root counts as protected rather than only the spelling the caller happened to use. This is production behavior, not a test accommodation: a machine whose temp directory carries a short-name alias was getting wrong answers about which checkout held a commit.

  Observability's Windows leg failed separately, on `EPERM` unlinking `otelcol-contrib.exe` while it was still locked. That one is genuinely test cleanup: the fixture now waits for the collector to exit before removing its runtime directory. It still runs a real collector and still proves it converted delta sums.

  None of this was visible from a developer machine. It took running the suite where it actually breaks.

### sidequest 4.20.1 → 4.21.0

#### Features

- Windows CI stops failing on paths that name the same directory twice (SQ-1353)
  Adding a Windows leg to CI turned up fourteen sidequest failures that pass on a local Windows machine, and they were all one bug. On the hosted runner git reports a temp worktree as `C:/Users/runneradmin/...` while Node keeps the 8.3 alias `C:\Users\RUNNER~1\...`. Those are the same directory, and `path.resolve` says they are not, so integration candidates looked ambiguous and shared-tree claims went unrecognised.

  Existing paths are now canonicalized before comparison, and every resolved drive root counts as protected rather than only the spelling the caller happened to use. This is production behavior, not a test accommodation: a machine whose temp directory carries a short-name alias was getting wrong answers about which checkout held a commit.

  Observability's Windows leg failed separately, on `EPERM` unlinking `otelcol-contrib.exe` while it was still locked. That one is genuinely test cleanup: the fixture now waits for the collector to exit before removing its runtime directory. It still runs a real collector and still proves it converted delta sums.

  None of this was visible from a developer machine. It took running the suite where it actually breaks.

## v3.378.0 (2026-08-05)

### sidequest 4.20.0 → 4.20.1

#### Fixes

- Generated executor definitions can write again (SQ-1361)
  A board using per-ticket generated executor definitions could not get an executor off the ground: three consecutive dispatches of the same ticket were refused on their first guarded write, zero lines written between them, while the orchestrator hunted a stale claim that was never there.

  4.17.1 taught the write guard to resolve a ticket from the dispatch's recorded `agentName` as well as its bound id. But a generated definition does not run under that name; it runs under a name derived from it, `a` + launch name + `-` + hash, so comparing the two for equality never matched. A single active ticket hid this, because an unowned actor falls back to the sole active ticket in the session. With two tickets live at once that fallback is correctly ambiguous, so every write was refused instead.

  Identity now accepts the derived form. The refusal for a genuinely unowned actor with several tickets in flight is unchanged, which is the borrowing case this guard exists to prevent.

  Worth recording for the next person: the first version of this fix's test passed against the broken code, because one active ticket let the fallback mask the failed match. It only reproduced once a second concurrent claim was added, which is exactly what the affected board had.

## v3.377.0 (2026-08-05)

### sidequest 4.19.0 → 4.20.0

#### Features

- A steer that arrives after the executor finished is kept, not lost (SQ-1355)
  Steering an executor that has just closed its ticket used to accomplish nothing. The teammate woke, the idle guard correctly refused to continue a terminal dispatch, and the instruction disappeared. The orchestrator found out by reading a transcript, and whatever it wanted to say had to be retyped somewhere durable.

  The race is unavoidable: the decision to steer is made from state that is already stale, and the executor can finish in between. So the message is now saved rather than merely detected. A `SendMessage` whose recipient resolves to a terminal dispatch writes the text to that ticket as an attributed comment, and the send is refused with the ticket ref, its outcome, and the next legal action: re-dispatch if the work itself has to change.

  Only recipients that resolve to a Sidequest dispatch are touched; ordinary teammate messages and steers to live executors pass through untouched. If the board cannot be read at all, the message is never blocked.

  This is the mirror of the scope-ruling delivery in 4.18.0, and the same principle decides both: the board is what survives, the mailbox is not.

## v3.376.0 (2026-08-05)

### sidequest 4.18.1 → 4.19.0

#### Features

- pulse shows the scope in force (SQ-1354)
  After granting scope, the obvious next question is whether the grant actually landed. `pulse` could not answer it: an orchestrator watching a wave had to shell out to `sidequest show <ref> --json` and filter the result through a python one-liner to read a ticket's files.

  `pulse` now carries a `scope` block: the file set commits are actually gated on, any pending request with the paths it asks for, and the last ruling with what it granted and refused. It is in the default compact read, not behind `detail`, because that is where the question gets asked. The declared list rides along only when it differs from what is enforced, which is exactly the case the existing scope-drift warning fires on.

## v3.375.0 (2026-08-05)

### sidequest 4.18.0 → 4.18.1

#### Fixes

- The running-agent line reads like a sentence instead of a debug tag (SQ-1352)
  A dispatched executor used to render as `sidequest-exec-dispatch([model=GPT-5.6 Terra effort=high] docai: emit dossiers_list blocks) claude-codex-auto`. It now reads `GPT-5.6 Terra, high · docai: emit dossiers_list blocks`.

  The trailing `claude-codex-auto` stays, and it is worth knowing why. That label is the Agent-call model resolved locally before launch; no provider response updates it, so for anything routed through the gateway it can only ever show the virtual id we dispatch with. Making it show the real backend would mean going back to one agent definition per model and effort combination, which was removed for good reason: the route marker overwrites their pinned effort anyway, leaving thousands of injected tokens per session describing configuration nothing reads.

  So the description is the only place the real route appears while a run is in flight, which makes a paraphrased one genuinely costly. The dispatch result now says so and tells the caller to copy `spawn.description` byte-for-byte.

## v3.374.0 (2026-08-05)

### sidequest 4.17.1 → 4.18.0

#### Features

- A scope ruling now reaches the executor waiting for it (SQ-1348)
  An executor that paused for a scope ruling had no way to learn the ruling arrived. It ended its turn, the orchestrator granted or denied seconds later, and the work sat frozen until someone noticed and hand-resumed the agent. That happened three times in a single session, each costing a stop, an orchestrator round trip, and a resume.

  `scopeRequest` now takes `wait: true` and returns the ruling on that same call: granted, partially granted, denied, superseded, or timeout, along with the effective scope it leaves in force. The wait holds no board lock, so rulings, commits, and other tickets carry on normally while it blocks. On timeout the request stays pending and the response says to checkpoint and name what it is waiting on. Briefings tell executors to always pass it.

  The first design gave this its own `scopeWait` tool, which recreated the original problem in miniature: a second call an executor can forget to make. Folding it into the request removes that possibility, and it also kept the MCP tool list inside its byte budget, which several published tool descriptions were trimmed to respect.

  When a ruling lands on a ticket whose executor has already stopped, `scopeDeny` and scope-resolving updates now name that ticket and agent and say to resume it, so the orchestrator is told rather than left to remember.

## v3.373.0 (2026-08-05)

### sidequest 4.17.0 → 4.17.1

#### Fixes

- Fix executors being refused every edit on boards using generated definitions (SQ-1351)
  4.16.0 made the write guard resolve a ticket from the acting agent's bound id and refuse rather than borrow a neighbour's scope. That was right for the case it fixed and wrong for two others, and it blocked a wave on a consumer board within a day.

  A per-ticket generated executor definition spawns under the dispatch's `agentName` as its own subagent type and never binds a runtime id, so matching on `agentId` alone found no owner and refused every write it attempted. Two executors on the same board failed identically, neither having touched a file. Identity now matches the dispatch's recorded name as well as its bound id.

  A helper spawned by an executor has the same problem from the other direction: its id belongs to no dispatch at all. It now inherits the sole active ticket in the session, which is unambiguous by construction. Two or more active tickets still refuse, which is the borrowing case 4.16.0 set out to stop.

## v3.372.0 (2026-08-04)

### sidequest 4.16.0 → 4.17.0

#### Features

- The test suite no longer needs a working gateway to pass, and CI runs on both platforms (SQ-1347) [`f5b4037`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f5b40370)
  CI had been red on every sidequest push for two days and nobody in the loop saw it, because every gate we run — executor verify, integrate, and the release cut — runs on Windows, where all 823 tests passed.

  Eight of the nine failures were one bug: fixtures that had nothing to do with routing were reaching a live model-gateway readiness probe through `prepareDispatch`. A machine with the gateway installed passed; CI and any fresh clone did not. Those fixtures no longer depend on an external binary. The ninth was a path comparison that chose case-sensitivity from `process.platform` instead of from the path in front of it. All nine were test-only: no shipped behavior was broken for non-Windows users, and the Linux suite now passes 823/823.

  Two changes make the gap unrepeatable. The plugin CI matrix runs Ubuntu and Windows, matching where the code actually gets developed. And the release cut now refuses to publish when the parent commit's Test workflow has not passed, so a red main cannot quietly become a release; local test remotes skip that GitHub-only check.

  Reproducing CI locally turns out to be cheap: pipe `git archive HEAD` into a `node:22` container, `git init` inside it so `build:check` has a repository, then run the suite.

## v3.371.0 (2026-08-04)

### sidequest 4.15.0 → 4.16.0

#### Features

- A dead executor now says so (SQ-1327) [`fbc4e2d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/fbc4e2d3)
  When a dispatched executor died mid-run, nothing on the board changed. The claim stayed live, `idleMs` counted up, and `pulse` reported `working: true` forever. On one board that meant an executor died right after posting BOOT and sat there for eighteen hours while a paid cloud pod kept billing, and another died before terminating its pod at all. The person watching became the death detector, and that board turned Sidequest off over it.

  A stop that leaves a live claim with no terminal board outcome now records a durable `died` outcome with its timestamp and last activity, from both the SubagentStop path and the SessionEnd reconcile. The orchestrator gets told which ticket died, when it went quiet, and what it left behind, instead of discovering it by hand-inspecting worktrees.

  `pulse` carries a real `liveness` reading rather than an idle counter that everyone misread as one. An active verify reads alive, because a verify-start with no verify-complete is positive evidence of a live process; waiting is reserved for a pending scope request or a steering hold; a stop observed during active verification records died. The repeat-dispatch breaker counts died rounds as the durable terminal outcomes they are.

  Briefings now tell executors to record billable external resources on the ticket as they create them and terminate them before any stop, including error paths, so a dead executor's cloud spend is reapable from the ticket thread.

  This one was written from a live specimen: the session running it crashed with four executors claimed, and every one of them sat at `working: true` with nothing to distinguish four dead processes from four thinking ones.
- Guards stop refusing work they were never meant to block (SQ-1330) [`0c4f680`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0c4f6805)
  Two guards were firing on things that were never dangerous.

  The scope guard refused helper writes to the harness's own scratchpad, the directory executors are told to use for temp files. The observed workaround is the whole problem: an executor refused the scratchpad path, then wrote the identical script into the repository working tree two tool calls later. Scratchpad paths are now always writable, and single-file deletes there are allowed.

  The recursive-delete guard, added after a real `$home` wipe, had drifted into matching the user-profile path prefix rather than an actual recursive delete. It blocked a plain `grep -n`, three heredoc writes, and one `rm -f` of a single scratchpad file, deleting nothing in any of them. It now requires both a genuine recursive delete verb and a target resolving to the profile or `.claude` root. The original incident's commands still block, pinned by fixture.

  The third complaint in this batch turned out to be already fixed: the worktree isolation guard no longer intercepts Bash commands at all, so the 220 refusals across 110 executor sessions came from an older build. That one ships as a fixture pinning the current behavior, not a change.
- Removed a dispatch warning that was wrong 180 times out of 180 (SQ-1335) [`2d29cd1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2d29cd1e)
  Dispatch used to warn when a symbol named in a ticket "does not appear on main". On one board it fired about 180 times over seven dispatch rounds and was never once correct. It flagged a Sidequest comment id as a missing code symbol, which by construction can never appear in a repository. Two executors released their tickets over it, and the orchestrator ended up telling every executor in its spawn prompt to ignore the warning, because otherwise each one burned a turn re-verifying a false alarm.

  The check and its supporting machinery are gone, and a test pins them gone.

  A signal that is wrong every time is worse than no signal: it costs a turn per dispatch and it teaches people to ignore the channel that carries the true warnings too. This is the same call as the oversized-skill guard: mechanisms that ask an agent to predict get removed, mechanisms that verify a fact stay.

### workbench 0.80.0 → 0.80.1

#### Fixes

- init-workspace tells you to resume after a restart, not start over (SQ-1346)
  Setting up telemetry needs a Claude Code restart, and the skill used to send you back in with a fresh `/workbench:init-workspace`. That works, but it starts the skill over and makes it recover your answers from the bootstrap plan.

  It now asks you to come back with `claude --continue` instead, so the run keeps its own answers across the restart. The reload-boundary fallback says the same thing for the same reason.

## v3.370.0 (2026-08-04)

### sidequest 4.14.0 → 4.15.0

#### Features

- The write guard stops refusing an executor's own file inside its worktree (SQ-1329) [`30ea9dd`](https://github.com/Eigenwise/eigenwise-toolshed/commit/30ea9ddf)
  An executor working in its own linked worktree could have its own declared file refused, with the refusal naming a completely different ticket. The guard was comparing the full worktree-prefixed path against repo-relative declared scope, and when that failed to match it fell through to whichever ticket's scope looked closest. On one board that cost two dispatches released with zero files changed, plus the workaround that follows from it: re-dispatch with `sharedTree: true` and throw away isolation entirely.

  The guard now resolves exactly one active ticket from the acting subagent's bound `agentId`, and strips `.claude/worktrees/<any name>/` before comparing paths. An unbound identity is refused outright rather than borrowing another ticket's scope, so a refusal can no longer name a ticket the executor isn't working on.

  Tests cover the observed non-`agent-*` worktree name, two concurrent tickets staying isolated from each other, and the unbound refusal.

#### Fixes

- Pin that read-only executors keep their board tools (SQ-1338) [`2974fdf`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2974fdfa)
  Two read-only executors on another board died at claim on 2026-08-01 with no board MCP tools reachable at all, and the workaround was to flip the tickets to writable and route them through the writing executor: changing what a ticket is allowed to do in order to dodge a plumbing problem.

  A live probe on current code settled it. A read-only executor claims fine today and sees the full board toolset. The August failure came from a short-lived allowlist that named board tools explicitly; SQ-1279 already replaced it with the deny-list shape, which restricts write, publish, and browser tools and leaves MCP attachment alone.

  What ships here is the guard against a repeat: a contract assertion that generated read-only definitions never deny a Sidequest board MCP tool. Read-only refers to the repository, never to the board.

## v3.369.0 (2026-08-04)

### workbench 0.79.0 → 0.80.0

#### Features

- Stale-plugin warnings stop eating your prompt (SQ-1342) [`8db3a54`](https://github.com/Eigenwise/eigenwise-toolshed/commit/8db3a543)
  When installed Toolshed plugins moved ahead of what a session had loaded, Workbench blocked the prompt: it echoed the text back and told you to reload. That fired seven times across four projects in a week, and one of those prompts carried an attached image, which the echo cannot return. The cost landed entirely on the person retyping.

  The prompt now goes through, carrying one session-scoped warning that the session is running stale plugin code and a reload is worth doing. One warning per session per version change, not per prompt. The blocking path is gone along with the automation and dev exemptions that existed only to soften it.

  Version drift almost never makes the current prompt unsafe to answer, so the advisory had no business being a gate.

## v3.368.0 (2026-08-04)

### sidequest 4.13.0 → 4.14.0

#### Features

- SharedTree briefings bind the working directory; dispatch warns when the session sits in a stale worktree (SQ-1325) [`291e166`](https://github.com/Eigenwise/eigenwise-toolshed/commit/291e166f)
  Spawned executors inherit the orchestrator session's working directory. When that session sits inside a stale leftover worktree (one the sweep cannot remove because a live session's cwd can't be deleted), every sharedTree executor starts its shell in the wrong tree. Observed on another board: an executor lost ~90 seconds discovering this, and the orchestrator resorted to hand-writing "cd here first, verify show-toplevel" prose into every dispatch message.

  The sharedTree briefing now carries that binding itself: the worktree-identity packet instructs the executor to `cd` to the shared checkout before any git or file operation, confirm `git rev-parse --show-toplevel` prints it, and stop and report if the mismatch persists rather than writing anything in the wrong tree. Isolated dispatches keep their existing self-check contract unchanged.

  Dispatch also gained a verifier: when the board server's own working directory lies inside a `.claude/worktrees/` path, the dispatch result warns the orchestrator that spawned executors will inherit a stale-worktree cwd, and the same warning reaches the executor's flagged-uncertainty packet. Detection only covers sessions launched inside a worktree; that partial coverage is deliberate, and it never blocks a dispatch.

## v3.367.0 (2026-08-03)

### sidequest 4.12.1 → 4.13.0

#### Features

- Declared source scope grants its compiled output, derived from the build itself (SQ-1320) [`ab07715`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ab07715b)
  Sidequest compiles `src/` to tracked output under `lib/` and `bin/`, and every ticket had to declare both sides of that mapping by hand. Forgetting the compiled twin was the single most common scope miss: four incidents in one day, including a scope request naming a compiled path that does not exist because CLI modules land in `bin/`, not `lib/`.

  Declared scope now expands through one resolver: declaring `src/lib/store.ts` grants `lib/store.js`, with the mapping derived from the build script's own exported layout rather than a second hardcoded copy. The dispatch snapshot, commit enforcement, the completion tree check, and every scope-edit path read the same expanded set, so they cannot disagree.

  The expansion is one-directional on purpose. Along the way the executor found that the existing `generatedPairs` machinery quietly granted sources from declared generated output, the exact backwards grant that lets someone edit compiled files without their source; that inverse path is removed, and declaring `lib/store.js` alone no longer reaches `src/lib/store.ts`.

## v3.366.0 (2026-08-03)

### sidequest 4.12.0 → 4.12.1

#### Fixes

- Briefings teach the foreground-verify closeout (SQ-1324) [`762ffc3`](https://github.com/Eigenwise/eigenwise-toolshed/commit/762ffc33)
  Three executors in one day stopped mid-verify the same way: they backgrounded the long final suite, their bounded turn ended while waiting, and the claim sat in verify-marker limbo until someone resumed them by hand with the same instruction each time. That instruction is now in every dispatch briefing with a verify command: run the declared verify in the foreground with a timeout sized to the command, kill any earlier backgrounded verify first so two builds never race in one tree, and do the whole closeout (verify-complete marker, negative control, submission, final report) in that same turn. An assertion pins the line so a briefing refactor cannot drop it silently.

## v3.365.0 (2026-08-03)

### sidequest 4.11.0 → 4.12.0

#### Features

- Worktree invisibility is a pre-dispatch warning and a repeat-failure circuit breaker (SQ-1318) [`6c6ef61`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6c6ef617)
  A dispatched executor's worktree holds tracked files only, so a ticket whose real work reads gitignored state (a data directory, local fixtures, an env file) dies the same environmental death on every attempt, and it presents as a vague failure rather than a missing-file error. One board burned three dispatches and 125k tokens on a single read-only ticket that way.

  Dispatch now warns up front: path-like tokens from the ticket's files, verify command, and description are tested with `git check-ignore`, and anything ignored AND absent from the tree gets named in a warning with the two remedies (`sharedTree: true`, or run it inline). Ignored-but-present paths like `npm ci`-installed `node_modules` stay silent, because a warning that fires on every JS ticket is noise that trains you to skip warnings. It stays a warning, never a refusal: the detection is heuristic.

  And a third dispatch after two durable terminal no-commit rounds is blocked, with environment visibility named as the leading hypothesis. Only durable terminal outcomes count — a still-claimed record whose stop hook never arrived proves nothing either way. `allowRepeatFailure` (CLI `--allow-repeat-failure`) overrides explicitly, and taking the override is recorded on the ticket.

## v3.364.0 (2026-08-03)

### sidequest 4.10.0 → 4.11.0

#### Features

- The oversized-skill guard is gone (SQ-1323) [`b12fa0e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b12fa0ee)
  The guard denied dispatched executors any bundled skill whose entry file crossed 256KB, pointing them at a targeted Read instead. In practice its one observed activation blocked a 262KB skill and the executor immediately pulled 278KB of the same material over WebFetch: a wasted turn and nothing prevented. A guard whose bypass is cheaper than its compliance doesn't shape behavior, it just adds friction and teaches executors that guards are noise. Removed outright, and the hook-registration test now asserts the Skill matcher stays gone.

## v3.363.0 (2026-08-03)

### sidequest 4.9.0 → 4.10.0

#### Features

- Scope requests fail open, resolve partially, and never desync the dispatch record (SQ-1321) [`d97b27d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d97b27d1)
  Every project running Sidequest was getting stuck on scope. Four incidents on the toolshed board in one day, plus a board where an unbound dispatch (`agentId: null, boundAt: null`) made every scope request fail `worktree_unavailable` for the executor and the orchestrator alike, on a live claim neither could fix.

  Four changes. The scope-request marker is now a best-effort recovery breadcrumb instead of a gate, so a request always files even when the worktree never bound. A files update by a distinct control-plane identity now rules on the pending request: requested paths inside the new scope are granted, the rest refused, with a comment naming both, so correcting one bad path in an otherwise good request no longer strands the run in a state where the request can neither be re-filed nor approved. `dispatch.declaredFiles`, which is what commit enforcement actually reads, now follows every successful files update and every denial, and `pulse` warns when a legacy record still diverges from the ticket. Denial comments state the scope actually in force instead of asserting it "remains unchanged" two lines under a ruling that changed it.

## v3.362.0 (2026-08-03)

### sidequest 4.8.0 → 4.9.0

#### Features

- Releasing a ticket as a contradiction now needs the probe and its output (SQ-1317) [`a23382d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/a23382d1)
  SQ-1313 made technical blockers carry the failing command, its exit code, and its output. Contradictions carried nothing, which is backwards: "the ticket names something that doesn't exist" is an assertion about the world, so it's the claim that most needs showing rather than describing.

  It was wrong twice in one day. One release claimed a plugin was absent; another claimed `src/lib/store.ts` and its symbols were absent, having checked with an exact path glob, a directory glob, and a content search. A second executor on the same ticket and the same base found every file exactly where the ticket said and committed the work. Each incident cost a full dispatch cycle plus an orchestrator re-deriving the claim by hand to find it false, and in both cases one line of real output would have settled it in seconds.

  So `contradiction` now requires `command` and `outputTail` through the same shared validator technical blockers already use. `exitCode` stays optional here, because a glob that legitimately matches nothing exits 0 and demanding non-zero would just push executors into misreporting. `scope_pause` and `handback` still need no evidence.

## v3.361.0 (2026-08-03)

### sidequest 4.7.0 → 4.8.0

#### Features

- Completion is refused when a change's own tests pass against the pre-change code (SQ-1315) [`38da216`](https://github.com/Eigenwise/eigenwise-toolshed/commit/38da2167)
  A green suite proves nothing if the tests never touch the code that changed. SQ-1294 shipped 151 passing tests over a bug that was still there, and neither of the existing gates caught it: the diff wasn't empty and no blocker was claimed.

  So when a completion's in-scope changes include both test-side and non-test-side files, the claim holder now has to record a negative control: revert the non-test paths to the dispatch base, re-run the changed tests, and report `[sidequest:negative-control] <command> failed=<n>`. `failed=0` is a refusal, because tests that pass against the pre-change code aren't testing the change. Refactors and coverage-only work take `[sidequest:negative-control] waived <reason>` at 20 characters or more, so skipping the control is a recorded statement rather than silence.

  The check only fires when it can see a test file in the changed scope, and the existing empty-diff refusal still comes first. Measured on two real commits before shipping: the SQ-1294 fix goes 20/0 to 18/2 under reversion, and SQ-1313 goes 107/0 to 104/3. Where build output is tracked, reverting every non-test path reverts source and compiled output together, so no rebuild is needed and the control costs about one extra scoped run.

## v3.360.0 (2026-08-03)

### sidequest 4.6.0 → 4.7.0

#### Features

- "I am blocked" carried no burden of proof (SQ-1313) [`30ea7cb`](https://github.com/Eigenwise/eigenwise-toolshed/commit/30ea7cb6)
  A completion claim eventually meets a verify. A blocker claim met nothing: `release --reason` was free text, so a run could end by asserting a build failure or a hung suite and the board would record the assertion verbatim. Every blocker claimed in one day's work turned out to be false. A plugin reported absent was present, a suite reported hung passed 800 tests in three and a half minutes, and generated-output drift exited clean on the very checkpoint that reported it. Each took under five minutes to disprove, which is the problem: a false blocker is indistinguishable from a real one until someone spends the five minutes, so every release had to be treated as suspect.

  Releases now carry a `kind`, and a `technical_blocker` must supply the failing command, its exit code, and an output tail. A scope pause, a ticket-versus-code contradiction, and a deliberate handback stay a single call with nothing to prove, because those are honest and making them expensive would train executors out of the one behavior that already works. MCP and the CLI share the same predicate, so neither surface can become the lenient one.

## v3.359.0 (2026-08-03)

### sidequest 4.5.6 → 4.6.0

#### Features

- A completion claim never met the tree, so "verified" survived a byte-identical diff (SQ-1312) [`27e524a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/27e524a0)
  `[sidequest:verify-complete]` was only ever a liveness marker, there to stop a long verify from being reclaimed. Nothing checked that the command ran, that it passed, or that anything changed. The real diff was computed from git, but only at submission, which shared-tree runs never reach. So an executor could report three corrections applied and post verification complete against a tree byte-identical to before it started, and the first thing to notice would be a human reading the diff. Across two projects in one day that happened five times, with the orchestrator manually checking the tree every time and saying so on the ticket.

  A write-scope ticket whose declared files show an empty diff since its dispatch base is now refused at completion, naming the files and offering `[sidequest:verify-complete] no-op` for the legitimately empty run. Read-only tickets are untouched, since delivering a comment and changing nothing is their whole job. Where a submission is genuinely missing, the existing refusal still wins: it names a more specific next action.

## v3.358.0 (2026-08-03)

### sidequest 4.5.5 → 4.5.6

#### Fixes

- Scope refusals told the orchestrator to act as its own executor (SQ-1309) [`ac738a3`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ac738a35)
  Refusing a scope change under a live claim pointed the caller at `scope-request --by <claim.by>`, which is the executor's identity, so an orchestrator following the message was impersonating the agent it had dispatched. The advice was not even needed: the guard already lets a caller through when it supplies a `by` of its own, and the orchestrator was only refused because it passed none. One run retried the same call three times and escalated to the CLI, pulling two full usage dumps into context, for something one field would have solved. The refusal now branches: with no `by` it names re-running under your own identity, and the scope-request path stays for the claim holder, where it is correct. The same audit removed a matching instruction to release as another agent.
- The browser/visual planning warning fired on any ticket whose prose mentioned a browser (SQ-1310) [`e8510ac`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e8510acb)
  The warning matched `browser|visual|screenshot|playwright|ui review|e2e` against a ticket's title and description, so a readonly ticket earned a "may need a driver script" warning for merely mentioning one of those words. A source-reading audit that said "PHP/frontend can render" got it; so did a stack-reproduction spike whose title contained "403 on click". Neither goes near a browser. The subject being the frontend is not the method being a browser, and prose cannot tell those apart. It now keys on the category that actually means "judged through screenshots", matching both the current `visual-evaluation` id and the legacy `visual-review` one, since boards seeded before the rename still carry the old id and nothing aliases them.
- Two Windows traps whose errors point away from their own cause (SQ-1311) [`698c50a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/698c50a4)
  `docker exec -w /app` fails with `Cwd must be an absolute path`, and `/app` is absolute: Git Bash's MSYS2 layer rewrites it before docker sees it, so the error blames the one argument that was correct. `Start-Process -FilePath "npm"` fails with `%1 is not a valid Win32 application`, which reads like a corrupt Node install when the real story is that npm is a `.cmd` shim. Both cost an agent a dead tool call and then send it hunting in the wrong direction. The existing Windows guard only caught `C:\...` paths going into Bash; these are the same hazard from angles it did not cover. Both now warn with the corrected command spelled out, and neither denies, because they are legitimate commands with a platform-specific spelling.

## v3.357.0 (2026-08-03)

### model-gateway 0.47.1 → 0.48.0

#### Features

- The shim worker binds its own port and reports it, instead of the supervisor guessing (SQ-1307) [`0e79ad4`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0e79ad46)
  The worker port was computed as 20000 + (supervisorPort % 20000), which is the identity function for every port in 20000-39999. On Linux, whose default ephemeral range overlaps that band, the worker was told to bind the port the supervisor already held, never started, and hung the suite until the six-hour CI job timeout. Windows never reached it because its dynamic range starts above 49152. No arithmetic fixes this: any computed port is a guess about what is free while the OS allocates from the same space, and a first attempt using supervisorPort + 1 traded the Linux failure for a Windows one. The worker now binds an ephemeral port and reports it to the supervisor over IPC. A missing report is a bounded, named startup failure rather than a silent fallback.

## v3.356.0 (2026-08-03)

### sidequest 4.5.4 → 4.5.5

#### Fixes

- Dispatch guard no longer mistakes a --test flag for the test glob (SQ-1308) [`b9fc515`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b9fc5155)
  The runnability check took the first token after --test as the file pattern, so once fallback suites gained --test-timeout it read the flag as a glob, matched nothing, and refused every ticket carrying the command the resolver itself derives. It now skips flags to find the glob, and the suggested replacement comes from the resolver rather than a second hardcoded copy that could drift.

## v3.355.0 (2026-08-03)

### sidequest 4.5.3 → 4.5.4

#### Fixes

- Approving a scope request left the executor blocked until it re-ran the check itself (SQ-1304) [`7456d60`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7456d600)
  Denying a scope request was one orchestrator call. Approving one was an update, a message to the executor, and a re-run by the executor, because adding the requested path to the declared files never cleared the pending request. The orchestrator could not finish its own approval either: `requestScope` refuses anyone but the claim holder, so trying to confirm an approval it had just granted came back `not_owner`, which reads like a denial. Measured on a real run, an executor sat blocked for about seven minutes on a file that had been approved the whole time, and the same round trip happened twice on one ticket. Declared-file updates now resolve a scope request they fully cover, and the refusal names the next legal action instead of only its precondition.

## v3.354.0 (2026-08-03)

### sidequest 4.5.2 → 4.5.3

#### Fixes

- A hanging test now names itself instead of stalling CI (SQ-1303) [`21f0134`](https://github.com/Eigenwise/eigenwise-toolshed/commit/21f0134e)
  Fallback suites run with node --test --test-timeout=30000, so a test that hangs fails with its own name and location instead of stalling silently. The affected-plugin CI job also gained timeout-minutes: 10; it previously had no timeout at all, so one hung test held the workflow concurrency slot for the GitHub six-hour default and every release queued behind it was evicted. Measured headroom: the slowest legitimate fallback test is 4.5s and the slowest whole suite 18.3s.

## v3.353.0 (2026-08-03)

### observability 0.2.1 → 0.2.2

#### Fixes

- Every Loki panel was empty because the bucket variable shipped an unresolvable auto value (SQ-1302) [`3370661`](https://github.com/Eigenwise/eigenwise-toolshed/commit/33706618)
  The `bucket` interval variable shipped with Grafana's legacy `$__auto_interval_bucket` auto value, and that string reached Loki verbatim: `not a valid duration string`. The same query with a real range selector returned six models, so the data and the queries were fine the whole time. Nine panels were dead on it, covering gateway routing, context-window growth, cache economics, and hook health, and they failed as "No data" rather than an error, so a broken panel looked exactly like a quiet day. Generation now refuses any dashboard still carrying a `$__auto_interval_*` value, alongside the existing check that every referenced variable is declared.

## v3.352.0 (2026-08-03)

### sidequest 4.5.1 → 4.5.2

#### Fixes

- The executor skill guard denied on a hardcoded guess, and readonly categories flagged their own artifact roots (SQ-1299) [`5309825`](https://github.com/Eigenwise/eigenwise-toolshed/commit/53098253)
  Two guards that fired on the wrong evidence.

  The oversized-skill guard summed a skill's entire directory tree against a 256 KiB budget, but skills load progressively, so the number it judged was a worst case that mostly never enters context. Worse, when it could not locate the skill directory it fell back to a hardcoded size and denied on that: an executor was blocked from `claude-api` by a constant, then pulled more than the budget through WebFetch instead. It now measures what actually loads and fails open when it cannot measure.

  Separately, a readonly category warned about write intent even when the ticket's declared scope sat entirely inside that category's own `artifactRoots`. `codebase-exploration` declares `.claude/.codebase-info` as an artifact root and its contract permits exactly that write, so the one flow the feature exists to serve was the flow that needed an override. The check now consults the roots it already declares.

## v3.351.0 (2026-08-03)

### codebase-mapper 2.12.2 → 2.12.3

#### Fixes

- The map update instruction told the model to end its turn, so the skill never ran (SQ-1295) [`be65277`](https://github.com/Eigenwise/eigenwise-toolshed/commit/be652774)
  The injected instruction said to "end with" the line announcing that the map update is running. A turn that has ended cannot contain the tool call that was supposed to follow, so sessions closed on "Running /codebase-mapper:update-codebase-map" and the map never got updated. It read as done to anyone skimming, which is how it survived. The announcement now comes before the action and says outright that announcing is not doing, and a Stop hook blocks the turn when the claim was made without the skill actually being invoked. The block skips subagents, skips the "no updates needed" ending, and won't fire twice in a row.

## v3.350.0 (2026-08-03)

### observability 0.2.0 → 0.2.1

#### Fixes

- Grafana setup mounted the template dashboards, so per-project boards never showed (SQ-1294) [`877dbdd`](https://github.com/Eigenwise/eigenwise-toolshed/commit/877dbddb)
  The container gets created two ways and only `ensure` mounted the generated dashboards. The setup path passed no `dashboardDir`, so it fell back to the plugin's static template folder, which only ever holds `claude-code-usage.json` — one dashboard in Grafana no matter how many projects opted in. It also never self-healed, because the "is this container current?" check looked at image, version labels and port bindings but not the mount, so a bad container survived every later `ensure`. Both paths now provision from the opted-in project registry and pass the generated directory, and a container whose dashboard mount doesn't match gets force-recreated.

## v3.349.0 (2026-08-03)

### model-gateway 0.47.0 → 0.47.1

#### Fixes

- Test listeners get real ephemeral ports instead of a shared fixed one (SQ-1292) [`ae349f9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ae349f99)
  Asking the shim for an ephemeral port did not give you one: the worker port was computed as 20000 + (port % 20000), so a requested port of 0 collapsed to a hardcoded 20000 for every caller. Parallel test files then collided on it, the shim failed to start, and the CI job either failed with EADDRINUSE or hung to the six-hour timeout. The worker port is now derived from the port the OS actually assigned, and both the supervisor and worker log the port they bound rather than the one they asked for.

## v3.348.0 (2026-08-03)

### sidequest 4.5.0 → 4.5.1

#### Fixes

- Hook latency budgets are absolute, not a ratio to process start (SQ-1290) [`edfc1de`](https://github.com/Eigenwise/eigenwise-toolshed/commit/edfc1de8)
  The perf test asserted each hook's median against 10x a bare process-start control measured on the same machine. Linux spawns a process in about 23ms and Windows in about 45ms, so the same hook cost passed locally and failed on CI: the faster the hardware, the tighter the budget. Budgets are now absolute wall-clock ceilings, and failures print the measured value, the applied ceiling, and the control.

## v3.347.0 (2026-08-03)

### sidequest 4.4.3 → 4.5.0

#### Features

- Dispatch refuses a verify command that cannot run (SQ-1288) [`361539d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/361539d7)
  A ticket whose verify command could never execute used to spawn an executor anyway, which explored, hit ENOENT, and released without doing any work. Dispatch now checks that the command after the cd can actually run (npm script present, test glob matching files) and refuses before spawning, naming the command derived from the tree instead. The resolver is shared with the release cut rather than duplicated. Malformed legacy verify strings stay advisory; only the provably-unrunnable class refuses.

## v3.346.0 (2026-08-03)

### model-gateway 0.46.4 → 0.47.0

#### Features

- One command updates the gateway, on every platform (SQ-1287) [`6911ac4`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6911ac41)
  The proxy binary is now swapped by renaming the old one aside rather than copying over it. A running executable cannot be overwritten (EBUSY) or deleted (EPERM) on Windows, and overwriting one on Linux gives ETXTBSY, but renaming works everywhere and the running process keeps serving from the renamed file. The upgrade no longer stops the proxy to swap the file, and a failed swap can restore the previous binary because the canonical path is free by then. A stable launcher means the documented command carries no plugin version and never goes stale.

### workbench 0.78.0 → 0.79.0

#### Features

- One command updates the gateway, on every platform (SQ-1287) [`6911ac4`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6911ac41)
  The proxy binary is now swapped by renaming the old one aside rather than copying over it. A running executable cannot be overwritten (EBUSY) or deleted (EPERM) on Windows, and overwriting one on Linux gives ETXTBSY, but renaming works everywhere and the running process keeps serving from the renamed file. The upgrade no longer stops the proxy to swap the file, and a failed swap can restore the previous binary because the canonical path is free by then. A stable launcher means the documented command carries no plugin version and never goes stale.

## v3.345.0 (2026-08-02)

### sidequest 4.4.2 → 4.4.3

#### Fixes

- submit refuses a verify string integration would later reject (SQ-1286) [`11845b2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/11845b25)
  The verify shape check ran only at integration time, reading the submission's copy. An executor could submit a green run with an unrunnable verify string, and by the time integrate refused it the executor was gone and editing the ticket's verify field had no effect. submit now applies the same predicate, so the executor is told while it can still resubmit.

## v3.344.0 (2026-08-02)

### sidequest 4.4.1 → 4.4.2

#### Fixes

- Publish-lock refusals name the expected and found session ids (SQ-1140) [`c047bc2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/c047bc2a)
- Dispatch executor defs no longer render effort: max (SQ-1285) [`9b8a888`](https://github.com/Eigenwise/eigenwise-toolshed/commit/9b8a8882)
  The two collapsed dispatch executor definitions rendered frontmatter `effort: max` so their maxTurns picked up the 250-turn backstop. Only the gateway's marker path rewrites effort, and that path requires the requested model to be `auto`; a request naming a concrete Claude model forwards effort untouched. WebSearch's internal call is such a request, so `max` reached Anthropic and 400'd on a thinking-disabled model. maxTurns is now derived independently of the rendered effort.

## v3.343.0 (2026-08-02)

### codebase-mapper 2.12.1 → 2.12.2

#### Fixes

- Subagents never update the codebase map (SQ-1259) [`2e6ee7a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2e6ee7a4)
  The mapper's SubagentStart hook was injecting the main session's update-the-map instruction into executors; subagents now get an explicit prohibition and hand-back, and the executor template carries the same rule.

### sidequest 4.4.0 → 4.4.1

#### Fixes

- Subagents never update the codebase map (SQ-1259) [`2e6ee7a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2e6ee7a4)
  The mapper's SubagentStart hook was injecting the main session's update-the-map instruction into executors; subagents now get an explicit prohibition and hand-back, and the executor template carries the same rule.

## v3.342.0 (2026-08-02)

### sidequest 4.3.0 → 4.4.0

#### Features

- Collapse the Codex dispatch executors to two (SQ-1281) [`f451be4`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f451be4b)
  Model and effort both ride the dispatch route marker, so the per-effort Codex defs carried dead frontmatter. 12 definitions and 1,280 injected tokens, from 27 and 8,402. Legacy names still classify so old dispatch records heal by redispatch.

## v3.341.0 (2026-08-02)

### sidequest 4.2.0 → 4.3.0

#### Features

- Express read-only executors as a deny list (SQ-1279) [`085c5ac`](https://github.com/Eigenwise/eigenwise-toolshed/commit/085c5ac6)
  The allow list named all 54 board tools to exclude three writers, hid every later-added tool, and blocked Playwright from visual-review. Injected frontmatter 7,616 -> 2,188 tokens.

## v3.340.0 (2026-08-02)

### sidequest 4.1.2 → 4.2.0

#### Features

- Restore the orchestration engine (SQ-1273) [`403d8e5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/403d8e5c)
  The strip was justified by md-bench, which measured single-context work; this repo's work routinely overflows the window, where executors amortize context instead of re-billing it every turn. Restored from v3.335.0; board and all 14 category routes survived intact.

## v3.339.0 (2026-08-02)

### sidequest 4.1.1 → 4.1.2

#### Fixes

- Revert the PreCompact continuity injection (SQ-1277) [`5193da0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5193da01)
  Countering a Claude Code summarization behavior with unmeasured prompt text was the wrong fix. The Stop-hook wording fix and the closed coverage gap both stay.

## v3.338.0 (2026-08-02)

### sidequest 4.1.0 → 4.1.1

#### Fixes

- Repair the MCP tools the orchestration strip broke (SQ-1272) [`0bf43ab`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0bf43ab6)
  done, plan and groomClose all threw on first call because their handlers still reached for deleted lib modules through an untyped require(); plan is removed, the other two repaired, and a surface test now exercises every advertised tool.

## v3.337.0 (2026-08-02)

### sidequest 4.0.0 → 4.1.0

#### Features

- Stop compaction summaries reading as a stop signal (SQ-1276) [`4895997`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4895997a)
  PreCompact always emits a continuity instruction so a summary cannot record context pressure as a decision or handoff; the Stop-hook suggestion now says checkpoint, not stopping point.

## v3.336.0 (2026-08-02)

### sidequest 3.56.1 → 4.0.0

#### Breaking changes

- Sidequest orchestration is removed; the board is a tracker (SQ-1271) [`a1306b2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/a1306b219af661aac0d8658cc0b011d019947870)
  Dispatch, routing, categories, executors, claims, submissions, scope enforcement, and worktree management are gone. 25,682 source lines to 10,107; 55 MCP tools to 16; 13 hook events to 5. The board still captures, tracks, links, and closes tickets, and Claude no longer picks work off it unprompted. Fan-out and model-selection guidance moved to the playbook plugin. Staying on orchestration means staying on 3.335.0.

### workbench 0.77.0 → 0.78.0

#### Features

- Sidequest orchestration is removed; the board is a tracker (SQ-1271) [`a1306b2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/a1306b219af661aac0d8658cc0b011d019947870)
  Dispatch, routing, categories, executors, claims, submissions, scope enforcement, and worktree management are gone. 25,682 source lines to 10,107; 55 MCP tools to 16; 13 hook events to 5. The board still captures, tracks, links, and closes tickets, and Claude no longer picks work off it unprompted. Fan-out and model-selection guidance moved to the playbook plugin. Staying on orchestration means staying on 3.335.0.

## v3.335.0 (2026-08-02)

### model-gateway 0.46.3 → 0.46.4

#### Fixes

- Observability is its own plugin, and skill-retro is now playbook (SQ-1270) [`110e82d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/110e82db5ff54644fef14c3f0f8dd779b79581bf)
  Workbench keeps setup, updates, and health. Telemetry, the statusline, and the Collector move to the new user-scoped observability plugin. skill-retro becomes playbook and gains fan-out, verify-discipline, and pick-model. Reinstall skill-retro@eigenwise-toolshed as playbook@eigenwise-toolshed.

### observability 0.1.0 → 0.2.0

#### Features

- Observability is its own plugin, and skill-retro is now playbook (SQ-1270) [`110e82d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/110e82db5ff54644fef14c3f0f8dd779b79581bf)
  Workbench keeps setup, updates, and health. Telemetry, the statusline, and the Collector move to the new user-scoped observability plugin. skill-retro becomes playbook and gains fan-out, verify-discipline, and pick-model. Reinstall skill-retro@eigenwise-toolshed as playbook@eigenwise-toolshed.

### playbook 0.3.2 → 0.4.0

#### Features

- Observability is its own plugin, and skill-retro is now playbook (SQ-1270) [`110e82d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/110e82db5ff54644fef14c3f0f8dd779b79581bf)
  Workbench keeps setup, updates, and health. Telemetry, the statusline, and the Collector move to the new user-scoped observability plugin. skill-retro becomes playbook and gains fan-out, verify-discipline, and pick-model. Reinstall skill-retro@eigenwise-toolshed as playbook@eigenwise-toolshed.

### sidequest 3.56.0 → 3.56.1

#### Fixes

- Observability is its own plugin, and skill-retro is now playbook (SQ-1270) [`110e82d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/110e82db5ff54644fef14c3f0f8dd779b79581bf)
  Workbench keeps setup, updates, and health. Telemetry, the statusline, and the Collector move to the new user-scoped observability plugin. skill-retro becomes playbook and gains fan-out, verify-discipline, and pick-model. Reinstall skill-retro@eigenwise-toolshed as playbook@eigenwise-toolshed.

### workbench 0.76.1 → 0.77.0

#### Features

- Observability is its own plugin, and skill-retro is now playbook (SQ-1270) [`110e82d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/110e82db5ff54644fef14c3f0f8dd779b79581bf)
  Workbench keeps setup, updates, and health. Telemetry, the statusline, and the Collector move to the new user-scoped observability plugin. skill-retro becomes playbook and gains fan-out, verify-discipline, and pick-model. Reinstall skill-retro@eigenwise-toolshed as playbook@eigenwise-toolshed.

## v3.334.0 (2026-08-02)

### sidequest 3.55.0 → 3.56.0

#### Features

- Dispatched executors are blocked from loading oversized bundled skills (SQ-1251) [`96597ca`](https://github.com/Eigenwise/eigenwise-toolshed/commit/96597cad)
  The bundled `claude-api` skill is 932 KB across 64 files. `shared/model-migration.md` alone is 176 KB, roughly 44k tokens, and a full load runs to about 230k. An executor that reached for it to check one SDK signature spent its whole context budget on reference material, which is the entire budget for a routed executor doing a small ticket.

  A PreToolUse guard now refuses a `Skill` call from a dispatched executor when the skill's directory exceeds 256 KB, and points at a targeted `Read` or a research ticket instead. It matches on the skill name rather than its location, since the bundled path is content-hashed per Claude Code version and would go stale on every upgrade, and it falls open on any error so a guard bug can never block work. The executor briefing says the same thing in prose, so the rule is visible before the refusal fires. Orchestrators and non-dispatched agents are unaffected.
- Scope requests can be denied over MCP, not only approved (SQ-1252) [`a40c7d3`](https://github.com/Eigenwise/eigenwise-toolshed/commit/a40c7d3f)
  An executor could ask to widen its scope, and an orchestrator over MCP had no way to say no. A pending request blocks the board `commit` tool, and the only things that cleared it were approving the exact paths you meant to refuse, or releasing the ticket and throwing away finished work. The CLI had a deny; MCP did not, and the refusal message named only the approve path. Denial was reachable only through an overload where omitting `files` and passing a `reason` to `scopeRequest` meant deny, which nothing documented and no caller would guess.

  `scopeDeny` is now its own tool taking `ref`, `by`, and a required `reason`, and it is in the executor read-only allowlist. `scopeRequest` requires `files` and no longer doubles as a denial. The `commit` refusal names both paths, so whoever reads it can approve or refuse without going to the source.

#### Fixes

- Plugin test suites run under the same hermetic git env as the release cut (SQ-1250) [`d1d06d2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d1d06d26)
  The release cut runs every plugin suite with `GIT_CONFIG_NOSYSTEM=1` and global/system gitconfig pointed at the null device, so a fixture that leaned on ambient git config behaved one way under `npm run test:full` and another way inside `cut.mjs`. On a box with `init.defaultBranch=main` in the system gitconfig, a bare `git init` yields `main` normally and `master` under the cut. That killed two v3.330.0 cuts while the same checkout tested green, and the cut is the worst place to find out: it aborts after bumping versions, so every attempt costs a rewound release commit and two tags.

  `test:full` now builds its environment from the cut's own `suiteEnvironment()`, and CI sets the same variables, so the three run identically. A new test asserts the env is actually in effect and that `git init` in a scratch repo produces `master`, which fails loudly if the wiring is ever dropped.
- A ticket waiting on scope approval is no longer counted as closeable (SQ-1260) [`5ae0ec7`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5ae0ec73)
  The stop-hook reminder counted every non-done ticket the session touched as something to update or close, with no exception for one blocked on a pending scope request. An executor that had filed a request and stopped to wait read that as instruction and released the ticket. A released dispatch cannot be resumed, so the work either needed hand-salvaging out of the worktree or was simply lost, and it always cost a full respawn. It hit three times in one evening, once on a complete uncommitted tree. The race makes it worse than a plain miscount: an executor waiting on approval is idle, and idle is exactly when the hook fires, so the blocked state is the one most likely to be counted.

  Tickets waiting on scope approval and submissions pending integration are now reported separately from actionable ones. The message names them as waits rather than work, and both the ordinary and escalated reminders now say to checkpoint and hold, never release.
- Committed build output pulls its own source into scope (SQ-1261) [`214ce98`](https://github.com/Eigenwise/eigenwise-toolshed/commit/214ce985)
  Scope already worked one way: declare `src/lib/store.ts` and the generated `lib/store.js` came along, because a generated pair says where the output lands. Going the other direction did nothing. An executor whose ticket scoped a tracked build output, or who reached one through a rebuild, had to file a scope request for the source and wait for an orchestrator to approve it, and a scope request costs a round trip while the executor sits idle.

  Worse, an executor that pushed through committed the output while its source stayed out of scope and uncommitted, so the commit's `lib/*.js` no longer matched its `src/*.ts`. The next build silently reverts it.

  `effectiveScope` now runs the generated pairs backwards too. A scoped path that is tracked, sits under a package's declared build output directory, and maps back to exactly one source under the reversed pair brings that source in with it. Ambiguous reverse matches are left alone, so a pair set that could resolve two ways still needs the request.
- Scope requests from an isolated executor no longer demand a worktree the MCP schema cannot express (SQ-1262) [`717b8c0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/717b8c0b)
  An executor running under worktree isolation called `scopeRequest` over MCP and got back `worktree_required`. There was nothing it could do about that. The tool's schema declares `ref`, `by`, `files`, and `project`, so `args.worktree` was structurally always undefined and the refusal could never be satisfied by any MCP caller. The path it needed was its own working directory, and it still had no way to hand it over.

  Under the isolation mode the skill recommends by default, that left one move: release the ticket. Which is correct, and costs a whole spawn to discover the escape hatch does not open.

  The worktree now comes from the dispatch record, which already stores it, so nothing has to be passed. Since SQ-1253 moved the marker into Sidequest's own assets directory the value is only used to confirm the caller really is isolated, and the dispatch record is a better source for that than a caller-supplied string anyway. A dispatch with no recorded worktree reports `worktree_unavailable`, which says what is actually wrong.

## v3.333.0 (2026-08-01)

### sidequest 3.54.1 → 3.55.0

#### Features

- Dispatch stops calling ordinary prose a missing code symbol (SQ-1244) [`e19edd0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e19edd0d)
  Dispatch warns when a ticket names a symbol that isn't on the integration branch. It was wrong often enough to be worse than useless: it searched only the ticket's declared scope, so any real symbol living elsewhere in the repo read as missing, and it treated anything in backticks as code. Board comment ids, `ALL_CAPS` constants, attribute expressions like `fractions.Fraction`, and plain prose words got flagged, including files the ticket was filed to create. Executors took the warnings at face value and released good tickets over them.

  The check now searches the whole tree, resolves against the current branch head instead of a stale upstream ref, skips anything the ticket declares as its own output, and only treats a bare snake_case word as a symbol when the sentence actually calls it one. The warning reads as context rather than an instruction, and the executor rule now says plainly that scope limits writes but never reads, so an out-of-scope path is context, not a contradiction.

## v3.332.0 (2026-08-01)

### sidequest 3.54.0 → 3.54.1

#### Fixes

- Scope-request markers stay out of your repo (SQ-1253) [`09e0294`](https://github.com/Eigenwise/eigenwise-toolshed/commit/09e02943)
  Asking to widen a ticket's scope used to drop a `.sidequest/scope-request-*.json` file into the executor's worktree and stage it, so it could ride along into a commit and land on main as a stray board artifact. The marker now lives in Sidequest's own asset directory. Nothing is written to your working tree and nothing is staged, so there's no `.gitignore` entry to discover after the fact.
- The high-stakes review advisory now tells you how to satisfy it (SQ-1257) [`e87cb07`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e87cb077)
  Integrating a high-stakes ticket without a review used to warn `high-stakes ticket integrated without a recorded review pass` and stop there, leaving you to guess the mechanism. The obvious guess is wrong: `verdict` belongs to the experiment loop and refuses with `no_oracle`. The advisory now names the exact way to close it, record a comment beginning `reviewed-by: <ref>`, and it resolves on its own when a completed `review-audit` ticket links to the one being integrated. The `no_oracle` refusal points at the review path too, instead of only saying no.

## v3.331.0 (2026-08-01)

### sidequest 3.53.2 → 3.54.0

#### Features

- A dispatch that dies now records why, not just that it stopped (SQ-1234) [`040acf7`](https://github.com/Eigenwise/eigenwise-toolshed/commit/040acf76)
  A terminal dispatch recorded only that it ended. Whether the executor ran out of quota, blew the context window, lost auth, or hit a dead backend all looked identical afterwards, so nothing downstream could react to the difference. Dispatches now classify the failure into a shape and persist it, and each attempt is kept with its route, executor, and outcome so the history survives past the current one.

## v3.330.0 (2026-08-01)

### sidequest 3.53.1 → 3.53.2

#### Fixes

- A failed integration verify now reports what it ran and what it printed (SQ-1248) [`84adecc`](https://github.com/Eigenwise/eigenwise-toolshed/commit/84adecc1)
  A refused integration returned a bare reason with no command and no output, so the only way to find out what broke was to read the board database by hand. The failure path now carries the same command, log path, and output tail the success path already reported.

## v3.329.0 (2026-08-01)

### sidequest 3.53.0 → 3.53.1

#### Fixes

- Document the story decision log and scope denial (SQ-1245) [`fc79ced`](https://github.com/Eigenwise/eigenwise-toolshed/commit/fc79ced7)
  The Sidequest README and the getting-started page now cover what the story decision log keeps, that a clear archives instead of deleting, how to read the full history, and how an orchestrator denies a scope request.

## v3.328.0 (2026-08-01)

### sidequest 3.52.0 → 3.53.0

#### Features

- Unbind the story decision log from the briefing budget (SQ-1240) [`623369a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/623369ae)
  Story logs no longer refuse an append at 4 KB. The 4 KB ceiling was always a briefing budget, and enforcing it as a storage limit meant the only escape was `story_log --clear`, which destroyed the history it was condensing. Storage now holds the full log, clearing archives instead of deleting, briefings still carry the newest entries inside 4 KB, and `sidequest story log --full` reads the whole thing.
- An orchestrator can now deny a scope request (SQ-1242) [`e2c8354`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e2c8354a)
  A pending scope request had exactly two outcomes: grant it, or throw the executor's work away. `scopeRequest` now takes a reason with no files, which denies the request, clears the pending state and the marker, and keeps the claim, the checkpoint, and the original scope intact. The reason comes back to the executor so it knows why. CLI: `sidequest scope-deny`.

#### Fixes

- Make the temp-cleanup and skill-retro CLI tests platform-independent (SQ-1241) [`ffd5e65`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ffd5e652)
  Two test fixtures assumed a POSIX filesystem and only ever ran green on one platform. They now assert the same behavior on Windows and POSIX alike.

### skill-retro 0.3.1 → 0.3.2

#### Fixes

- Make the temp-cleanup and skill-retro CLI tests platform-independent (SQ-1241) [`ffd5e65`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ffd5e652)
  Two test fixtures assumed a POSIX filesystem and only ever ran green on one platform. They now assert the same behavior on Windows and POSIX alike.

### workbench 0.76.0 → 0.76.1

#### Fixes

- Point users at the docs, loudly (SQ-1243)
  The root README and the init-workspace handover now say plainly that reading the docs matters for these plugins, and the handover names the specific page for each plugin just installed. People skip plugin docs by default, and these plugins route work to other models, write project config, and inject context on every prompt.

## v3.327.0 (2026-08-01)

### codebase-mapper 2.12.0 → 2.12.1

#### Fixes

- Point every plugin README at the docs site and state the right install scope (SQ-1219) [`40faeb1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/40faeb1b3168c01822cc50158cc529d95330d990)
  Each plugin README now opens with a link to its guide on the docs site, and says whether it installs at user scope or project scope. Model Gateway is user scope only: its wiring writes ~/.claude/settings.json and there is no project-scoped mode.

### live-rules 2.9.0 → 2.9.1

#### Fixes

- Point every plugin README at the docs site and state the right install scope (SQ-1219) [`40faeb1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/40faeb1b3168c01822cc50158cc529d95330d990)
  Each plugin README now opens with a link to its guide on the docs site, and says whether it installs at user scope or project scope. Model Gateway is user scope only: its wiring writes ~/.claude/settings.json and there is no project-scoped mode.

### model-gateway 0.46.2 → 0.46.3

#### Fixes

- Point every plugin README at the docs site and state the right install scope (SQ-1219) [`40faeb1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/40faeb1b3168c01822cc50158cc529d95330d990)
  Each plugin README now opens with a link to its guide on the docs site, and says whether it installs at user scope or project scope. Model Gateway is user scope only: its wiring writes ~/.claude/settings.json and there is no project-scoped mode.

### sidequest 3.51.0 → 3.52.0

#### Features

- Re-derive the starter routing profiles around required capability instead of artifact type (SQ-1222) [`5f19f73`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5f19f730b3122a39833a0589912593479f3f4a69)
  Starter categories were named after the thing produced, but a category only decides model and effort, so the axis that matters is what capability the work needs. Research split into a cheap lookup and a real investigation, testing became behavior-verification, ui-frontend became interaction-design-implementation, and the writing starter no longer ships a docs-writing category to projects with no docs. Existing boards migrate; the seed migration now keys on category id rather than on the old description text, which is what used to strand artifactRoots on upgrade.

#### Fixes

- Point every plugin README at the docs site and state the right install scope (SQ-1219) [`40faeb1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/40faeb1b3168c01822cc50158cc529d95330d990)
  Each plugin README now opens with a link to its guide on the docs site, and says whether it installs at user scope or project scope. Model Gateway is user scope only: its wiring writes ~/.claude/settings.json and there is no project-scoped mode.
- Restore the README claims that the plugin contract tests pin (SQ-1229) [`70daf4b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/70daf4b4f76a)
  The README rewrite dropped three claims the suites assert on and introduced an internal identifier one of them forbids.
- Stop the compaction policy tests inheriting SIDEQUEST_COMPACTION_POLICY from the shell (SQ-1230) [`ea34114`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ea341146e3eff3b6ab84d557e60915818a3a6fa5)
  The tests spawned the hook with the developer's own environment, so on a machine with the per-project veto setting the two default-policy tests got the veto policy and failed. That made the release gate red for anyone with a legitimate local setting.

### skill-retro 0.3.0 → 0.3.1

#### Fixes

- Point every plugin README at the docs site and state the right install scope (SQ-1219) [`40faeb1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/40faeb1b3168c01822cc50158cc529d95330d990)
  Each plugin README now opens with a link to its guide on the docs site, and says whether it installs at user scope or project scope. Model Gateway is user scope only: its wiring writes ~/.claude/settings.json and there is no project-scoped mode.

### workbench 0.75.0 → 0.76.0

#### Features

- init-workspace explains what it is doing while it runs (SQ-1220) [`661c213`](https://github.com/Eigenwise/eigenwise-toolshed/commit/661c21358a4bdeb02310fdc6b9a1f7449ddb7f91)
  The skill was written purely as agent instructions, so someone running it got a series of questions with no stated reason. It now orients you before the first question, gives every ask a one-line reason, says which files it writes including the one global settings exception for the compaction window, and ends Phase 5 as a handover rather than a silent stop.
- Build out the init-workspace rule templates for projects that are not codebases (SQ-1223) [`6c1572e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6c1572e824a12f23b267e635d7689c69595df522)
  The not-a-codebase section was a three-bullet stub sitting under about ten detailed code rules, so a knowledge vault got a thinner workspace than a Python repo. It now covers voice enforcement against the project's own guideline files, per-type frontmatter conformance, dating temporal claims, handling contradictions, link hygiene, and research sourcing. Generated rule text is also told to conform to the target project's own voice rules.
- init-workspace derives categories and rules from the project instead of cloning a starter (SQ-1225) [`02c6582`](https://github.com/Eigenwise/eigenwise-toolshed/commit/02c6582578da792eda1510d02e78863265925550)
  Phase 0 told the agent to propose a small delta from the closest starter, which anchored it on the template and made removing an inherited category feel abnormal. The flow now enumerates what capabilities the work actually needs, requires a per-category justification and a contract, and treats the starters and rule catalogs as reference rather than a base. A generated artifact that comes out byte-identical to a template block is stated as the signal it was copied rather than derived.

#### Fixes

- Point every plugin README at the docs site and state the right install scope (SQ-1219) [`40faeb1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/40faeb1b3168c01822cc50158cc529d95330d990)
  Each plugin README now opens with a link to its guide on the docs site, and says whether it installs at user scope or project scope. Model Gateway is user scope only: its wiring writes ~/.claude/settings.json and there is no project-scoped mode.
- Treat non-codebase projects as a real project class in the init-workspace stack reference (SQ-1224) [`f6c8e90`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f6c8e903e56cbd5238ce6bbfc88356508f93fa7c)
  stack-plugins.md gave non-codebase projects two lines and used them as the leftover bucket. They now get a proper section, so a vault or a writing project gets a considered plugin set instead of whatever did not match a language.
- Restore the README claims that the plugin contract tests pin (SQ-1229) [`70daf4b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/70daf4b4f76a)
  The README rewrite dropped three claims the suites assert on and introduced an internal identifier one of them forbids.

## v3.326.0 (2026-08-01)

### workbench 0.74.0 → 0.75.0

#### Features

- init-workspace configures the auto-compact window globally (per-project window writes removed) (SQ-1208)

## v3.325.0 (2026-08-01)

### model-gateway 0.46.1 → 0.46.2

#### Fixes

- Doctor guidance for CLAUDE_CODE_NO_MODEL_FALLBACK silent-fallback diagnosis (SQ-1204)

### sidequest 3.50.13 → 3.51.0

#### Features

- Add PreCompact compaction-policy hook (board-state pinning + gated veto) (SQ-1201)
- Brief-by-default board MCP read results (SQ-1203)

#### Fixes

- Fix compaction-policy hook registration (matcher never fired on 2.1.220) (SQ-1207)

### workbench 0.73.1 → 0.74.0

#### Features

- init-workspace compaction configuration step (window + policy) (SQ-1202)

## v3.324.0 (2026-08-01)

### model-gateway 0.46.0 → 0.46.1

#### Fixes

- Stop writing ineffective socket setting (SQ-1193)
- Document that Remote Control compatibility costs the Codex rows in the model picker (SQ-1194)

### workbench 0.73.0 → 0.73.1

#### Fixes

- Document that Remote Control compatibility costs the Codex rows in the model picker (SQ-1194)

## v3.323.0 (2026-08-01)

### model-gateway 0.45.0 → 0.46.0

#### Features

- Serve Remote Control through a local socket (SQ-1191)

## v3.322.0 (2026-08-01)

### model-gateway 0.44.4 → 0.45.0

#### Features

- Remove per-project gateway wiring mode so a project file cannot silently shadow the gateway URL (SQ-1190)

### workbench 0.72.0 → 0.73.0

#### Features

- Remove per-project gateway wiring mode so a project file cannot silently shadow the gateway URL (SQ-1190)

## v3.321.0 (2026-08-01)

### model-gateway 0.44.3 → 0.44.4

#### Fixes

- Correct model-gateway Remote Control and wiring documentation (SQ-1186)

## v3.320.0 (2026-08-01)

### model-gateway 0.44.2 → 0.44.3

#### Fixes

- Report effective gateway wiring precedence in doctor (SQ-1181)
- Adopt unmarked Remote Control loopback hosts mappings (SQ-1182)
- Cover the RC-compatibility catalog path (SQ-1183)
- Reconcile recorded project wiring when switching global (SQ-1184)
- Fix the Node 22 custom-lookup contract and a bodyless-request crash in the hosts-bypass path (SQ-1185)

### sidequest 3.50.12 → 3.50.13

#### Fixes

- Point the feature skill at the real orchestration reference and test that the path resolves (SQ-1187)
- Grant read-only executors concrete Sidequest board MCP tools (SQ-1188)

## v3.319.0 (2026-08-01)

### sidequest 3.50.11 → 3.50.12

#### Fixes

- Extract the ticket-warning factory and project store domains behind the unchanged facade (SQ-1174) [`2d5241b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2d5241b)

## v3.318.0 (2026-08-01)

### sidequest 3.50.10 → 3.50.11

#### Fixes

- Extract the path, cache, config, sweep, and server store domains behind the unchanged facade (SQ-1173) [`66c0aaa`](https://github.com/Eigenwise/eigenwise-toolshed/commit/66c0aaa)

## v3.317.0 (2026-08-01)

### sidequest 3.50.9 → 3.50.10

#### Fixes

- Extract the dispatch record store domain behind the unchanged facade (SQ-1170) [`6f66174`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6f66174)

## v3.316.0 (2026-08-01)

### sidequest 3.50.8 → 3.50.9

#### Fixes

- Extract the ticket lifecycle and submission store domains behind the unchanged facade (SQ-1165) [`9f29eb9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/9f29eb9)

## v3.315.0 (2026-08-01)

### sidequest 3.50.7 → 3.50.8

#### Fixes

- Extract the routing, category, and profile store domain behind the unchanged facade (SQ-1161) [`891f452`](https://github.com/Eigenwise/eigenwise-toolshed/commit/891f452)

## v3.314.0 (2026-08-01)

### sidequest 3.50.6 → 3.50.7

#### Fixes

- Extract the claim, lock, and pulse store domains behind the unchanged facade (SQ-1160) [`8f52ea6`](https://github.com/Eigenwise/eigenwise-toolshed/commit/8f52ea6)

## v3.313.0 (2026-08-01)

### sidequest 3.50.5 → 3.50.6

#### Fixes

- Extract the comment, plan, and board-read store domains behind the unchanged facade (SQ-1157) [`009dd6a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/009dd6a)

## v3.312.0 (2026-08-01)

### sidequest 3.50.4 → 3.50.5

#### Fixes

- Extract the story store domain behind the unchanged facade (SQ-1155) [`c33bc37`](https://github.com/Eigenwise/eigenwise-toolshed/commit/c33bc37)

## v3.311.0 (2026-08-01)

### sidequest 3.50.3 → 3.50.4

#### Fixes

- Extract the notification and worker-registry store domains behind the unchanged facade (SQ-1154) [`5c017c8`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5c017c8)

## v3.310.0 (2026-08-01)

### sidequest 3.50.2 → 3.50.3

#### Fixes

- Fail build:check on untracked generated output, not only modified files (SQ-1152) [`ccec59d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ccec59d)

## v3.309.0 (2026-08-01)

### sidequest 3.50.1 → 3.50.2

#### Fixes

- Split the CLI command handlers into per-domain modules behind an unchanged command surface (SQ-1146) [`f37c106`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f37c106)

## v3.308.0 (2026-08-01)

### model-gateway 0.44.1 → 0.44.2

#### Fixes

- Extract the request worker and remaining commands so the model-gateway entry point is wiring only (SQ-1149) [`bc828c0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/bc828c0)

### sidequest 3.50.0 → 3.50.1

#### Fixes

- Make the build discover nested sources and extract the first store domain module (SQ-1144) [`7ca873b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7ca873b)
- Split the MCP tool handlers into per-domain modules behind an unchanged tool surface (SQ-1147) [`efb00ae`](https://github.com/Eigenwise/eigenwise-toolshed/commit/efb00ae)

## v3.307.0 (2026-08-01)

### model-gateway 0.44.0 → 0.44.1

#### Fixes

- Extract pin management, process supervision, settings wiring, and remote control out of the model-gateway entry point (SQ-1145) [`8c9884e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/8c9884e)

## v3.306.0 (2026-08-01)

### sidequest 3.49.0 → 3.50.0

#### Features

- Warn at dispatch when a ticket names symbols or ticket refs that contradict the repo and board (SQ-1141) [`8482435`](https://github.com/Eigenwise/eigenwise-toolshed/commit/84824356eee9375d398fe2cb45aaa500add711fb)

## v3.305.0 (2026-08-01)

### sidequest 3.48.0 → 3.49.0

#### Features

- Refuse prose or environment-broken verify fields at authoring time and validate them before merge (SQ-1125) [`d36c9b5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d36c9b52f4f05af6d55f35e55ddbf8784e758e2f)
- Executors checkpoint findings to the board and request scope instead of shipping workarounds (SQ-1138) [`053e2ba`](https://github.com/Eigenwise/eigenwise-toolshed/commit/053e2bae5997c616797cc04b0c791b3d9313af9b)

## v3.304.0 (2026-07-31)

### sidequest 3.47.1 → 3.48.0

#### Features

- A green suite's full output was 43k tokens of nothing (SQ-1129) [`1e6d5a1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/1e6d5a1)
  Running the sidequest suite emitted 177,001 bytes across 4,788 lines. Executors run a gate several times, so a single ticket could spend well over 100k tokens ingesting TAP that says 'ok'. Two executors were killed by context exhaustion in one evening with this as the dominant cost.

  Verify discipline now redirects the full gate to a temporary log and prints only the exit status and the TAP summary counts, reading log ranges around a failure rather than dumping the file. Filtered green output is 110 bytes across 6 lines. The wrapper preserves the command's exit code, so filtering never weakens the submission gate, and a briefing can supply the wrapper with the ticket's exact command already filled in.

## v3.303.0 (2026-07-31)

### sidequest 3.47.0 → 3.47.1

#### Fixes

- Contended ticket-lock writers starved the lock holder under load (SQ-1133) [`226f257`](https://github.com/Eigenwise/eigenwise-toolshed/commit/226f257)
  The ticket lock's wait was a busy spin on Date.now(). On a loaded machine the waiting process consumed the CPU the lock holder needed to finish its transaction, so a concurrent close could fail rather than resolving into one idempotent and one non-idempotent winner. It surfaced as an intermittent test failure that only appeared when the machine was saturated, and it failed a release gate on a commit that could not have caused it.

  Contended writers now sleep instead of spinning. The abandoned-lock threshold also moved from 5s to 30s, so a live-but-starved holder is no longer mistaken for a crashed one; a genuinely crashed holder still releases its ticket rather than wedging it forever.

  The test's failure message now reports each call's exit status, signal, stdout and stderr. It previously interpolated stderr alone, so the release log recorded a bare 'done race failed:' with nothing after it.

## v3.302.0 (2026-07-31)

### sidequest 3.46.0 → 3.47.0

#### Features

- Read-only executors were locked out of every MCP but two hardcoded ones (SQ-1122) [`81a95e0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/81a95e0)
  Read-only executor agents now receive MCP tools by default (mcp__*) instead of an enumerated pair. The previous list named only the plugin-provided Playwright server, so a Playwright MCP configured directly in .mcp.json (mcp__playwright__*) was still blocked, as was every other server: Context7, chrome-devtools, a Notion or other data-source MCP. Each new one meant another hardcoded entry, and until someone noticed, executors improvised through Bash while the orchestrator invented per-ticket guardrails.

  The old list was also incoherent about its own purpose. It already granted Bash, which can modify anything, and the board's own MCP tools, which write board state. Blocking a read-only lookup while allowing Bash protected nothing. The contract is that a read-only executor does not modify the repository working tree, and MCP membership is unrelated to that.

  Boards that need to withhold a specific server can set readOnlyDeniedTools. The resolved per-board list feeds the agent-definition cache signature, so two boards with different denylists cannot collide on one cached definition.
- The pending-submission nudge fired once and never again (SQ-1123) [`815cb90`](https://github.com/Eigenwise/eigenwise-toolshed/commit/815cb90)
  A submitted ticket awaiting integration is the highest-value item on a board, and the Stop-hook reminder for it deduplicated on a signature of the open tickets. A submission that just sits there produces an identical signature every turn, so the nudge fired exactly once and stayed silent for every later stop. The board state that most needed escalation was precisely the one that was not changing, and recovery depended on a human noticing an idle orchestrator.

  Pending submissions now re-escalate after three consecutive stops on an unchanged board, naming the specific refs and the action to take rather than repeating the same line. The deduplication is kept for everything else, so a stable board still does not nag.

## v3.301.0 (2026-07-31)

### skill-retro 0.2.0 → 0.3.0

#### Features

- skill-retro amends an existing skill instead of only adding a new one (SQ-1130) [`3abb97b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/3abb97b24b9f3c754247ae2036085ecc0c3ecb4c)

## v3.300.0 (2026-07-31)

### model-gateway 0.43.0 → 0.44.0

#### Features

- Gateway context overflow was indistinguishable from a 32MB body cap (SQ-880) [`fbe245b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/fbe245b)
  The gateway returns HTTP 413 request_too_large when a Codex context crosses its compaction trigger, which is deliberate: that is what makes Claude Code compact and retry. But Claude Code renders any 413 of that type as 'Request too large (max 32MB). Accumulated images and attachments in the conversation pushed the request over the limit.' So an agent overflowing its own token window looked exactly like a byte-cap rejection caused by pasted screenshots, and the only thing saying otherwise was buried in errorDetails.

  The sentry message now identifies itself: 'Prompt is too long for the Codex context window; compact and retry. (<actual> tokens > <trigger> tokens)'. The status and error type are unchanged, so auto-compact still works.

  The orchestration guidance was wrong in the same way and is corrected. It told orchestrators that a 32MB launch failure was non-retryable inherited attachments from the parent and to compact the parent session. Measured wire data says otherwise: executor request bodies peaked at 1.37MB while the orchestrator peaked at 2.44MB, and there is no inherited attachment envelope. The rule now says diagnose first, and for the token signature dispatch one fresh executor with tighter scope rather than compacting the parent.

### sidequest 3.45.0 → 3.46.0

#### Features

- Gateway context overflow was indistinguishable from a 32MB body cap (SQ-880) [`fbe245b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/fbe245b)
  The gateway returns HTTP 413 request_too_large when a Codex context crosses its compaction trigger, which is deliberate: that is what makes Claude Code compact and retry. But Claude Code renders any 413 of that type as 'Request too large (max 32MB). Accumulated images and attachments in the conversation pushed the request over the limit.' So an agent overflowing its own token window looked exactly like a byte-cap rejection caused by pasted screenshots, and the only thing saying otherwise was buried in errorDetails.

  The sentry message now identifies itself: 'Prompt is too long for the Codex context window; compact and retry. (<actual> tokens > <trigger> tokens)'. The status and error type are unchanged, so auto-compact still works.

  The orchestration guidance was wrong in the same way and is corrected. It told orchestrators that a 32MB launch failure was non-retryable inherited attachments from the parent and to compact the parent session. Measured wire data says otherwise: executor request bodies peaked at 1.37MB while the orchestrator peaked at 2.44MB, and there is no inherited attachment envelope. The rule now says diagnose first, and for the token signature dispatch one fresh executor with tighter scope rather than compacting the parent.

## v3.299.0 (2026-07-31)

### model-gateway 0.42.0 → 0.43.0

#### Features

- The request-body guard measures the transcript instead of the request (SQ-879) [`a014120`](https://github.com/Eigenwise/eigenwise-toolshed/commit/a014120)
  The 32MB request-body warning read the whole transcript .jsonl and reported attachments plus 1.1x the rest. Measured against real wire data that overstated the request body by 15x to 40x: the guard reported 29-39MB on a session whose largest actual request was 2.30MB. It counted history discarded by compaction, per-record bookkeeping that never leaves the machine, and pasted images twice, and it went silent above a 36MB transcript, so it was dark on exactly the sessions that needed it. The remedy it printed, run /compact, could not move the number it reported.

  The gateway already computes the true size of every forwarded request, so it now keeps a small per-session high-water record and the hook reads that instead. The guard reflects the real body, works regardless of transcript size, and costs a sub-kilobyte read per spawn rather than a 175ms whole-file scan. The warning threshold is 24MB of the 32MB cap; the largest body ever measured in this project was 7.19MB.

### workbench 0.71.0 → 0.72.0

#### Features

- The request-body guard measures the transcript instead of the request (SQ-879) [`a014120`](https://github.com/Eigenwise/eigenwise-toolshed/commit/a014120)
  The 32MB request-body warning read the whole transcript .jsonl and reported attachments plus 1.1x the rest. Measured against real wire data that overstated the request body by 15x to 40x: the guard reported 29-39MB on a session whose largest actual request was 2.30MB. It counted history discarded by compaction, per-record bookkeeping that never leaves the machine, and pasted images twice, and it went silent above a 36MB transcript, so it was dark on exactly the sessions that needed it. The remedy it printed, run /compact, could not move the number it reported.

  The gateway already computes the true size of every forwarded request, so it now keeps a small per-session high-water record and the hook reads that instead. The guard reflects the real body, works regardless of transcript size, and costs a sub-kilobyte read per spawn rather than a 175ms whole-file scan. The warning threshold is 24MB of the 32MB cap; the largest body ever measured in this project was 7.19MB.

## v3.298.0 (2026-07-31)

### sidequest 3.44.0 → 3.45.0

#### Features

- Read-only executors can't drive Playwright, and their no-write promise is false (SQ-1113) [`bd64515`](https://github.com/Eigenwise/eigenwise-toolshed/commit/bd64515)
  Read-only executor agents now get the Playwright MCP tools, so a visual-review ticket can drive a browser through a sanctioned tool instead of improvising one from Bash. The role note also describes the real boundary now: don't modify the repo working tree, Bash is for inspection and tests, scratch goes in the session scratchpad, no installs into the project's package.json or node_modules. It previously claimed the tools could not change files at all, which was never true with Bash in the same allowlist.

## v3.297.0 (2026-07-31)

### live-rules 2.8.0 → 2.9.0

#### Features

- live-rules migration must remove the monolith it replaces (SQ-1105) [`7f311ed`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7f311ed)
  Migrating a project from .claude/live-rules.md to the atomic .claude/live-rules/ directory now finishes the job: it writes the atomic set, loads it back, compares every rule field for field, and removes the monolith only once they match. On any mismatch it keeps both files and says why. The retired monolith was still a live fallback the loader picked up whenever the manifest failed to parse, so leaving it behind meant a stale copy could silently win later. An explicit LIVE_RULES_PATH is left alone.

## v3.296.0 (2026-07-31)

### live-rules 2.7.3 → 2.8.0

#### Features

- live-rules injection header names the legacy monolith even when atomic rules are loaded (SQ-1104) [`8f873e9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/8f873e9)
  The injected Source line always printed .claude/live-rules.md, even when the atomic .claude/live-rules/ directory was the loader's actual source, so the header contradicted what was loaded. It now names the real source. Rules dropped from an atomic set are also surfaced by name instead of vanishing behind a bare stale flag.

## v3.295.0 (2026-07-31)

### sidequest 3.43.0 → 3.44.0

#### Features

- State resolved worktree identity in dispatch briefings (SQ-1091) [`2808252`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2808252)
  Executors opened by probing for where they were: git rev-parse --git-dir with --git-common-dir and status --short ran 98 times across 7 distinct executor types in four days, 230 runs of that family costing 22.9 minutes, for information dispatch already held when it wrote the briefing. The briefing now states the resolved worktree path, git-dir, and whether the checkout is linked or shared.

#### Fixes

- Retire the dead dev branch from CI and release tooling (SQ-1096) [`f15b6e0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f15b6e03f020ef9de699a5a8d475d6c285674c03)
  test.yml now runs on main pushes instead of the dead dev branch, which had left main pushes with no test coverage. cut.mjs drops the stale restore-the-invariant instruction and its unused integration-branch flag; release-guard no longer triggers on dev.

## v3.294.0 (2026-07-31)

### codebase-mapper 2.11.3 → 2.12.0

#### Features

- Inject the codebase map into work subagents at SubagentStart (SQ-1089) [`6216880`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6216880)
  Subagents started with no map and re-read it by hand: 851 orienting reads costing ~134 min and ~4.44M fresh tokens across 58 transcripts in four days, with modules.md itself among the most re-read files. The map is now injected at SubagentStart, matcher-scoped to work-executing agent types so cheap recon agents do not pay for context they will not use. Also stops the test suite inheriting CLAUDE_PROJECT_DIR, which had been silently pointing every temp-fixture test at the real repo whenever the variable was set.

### sidequest 3.42.4 → 3.43.0

#### Features

- Preload verify discipline into every dispatched executor (SQ-1090) [`4a68a9a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4a68a9a)
  Test and check commands were 284.5 of the 341 minutes of shell wall clock measured over four days, 566 of 693 runs by subagents, with test:full averaging 51.3s against 21.5s for a scoped run. A new verify-discipline skill is preloaded through the subagent skills: frontmatter field, which injects full skill content at startup and is the only route that reaches read-only executors, whose tool list omits Skill.

### skill-retro 0.1.0 → 0.2.0

#### Features

- Rank findings by elapsed time, not only occurrence count (SQ-1092) [`e52742b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e52742b)
  Ranking by count alone could not answer which repeated work actually costs anything: npm ci looked significant at 193 runs but only 16.9 minutes, while the verify loop was 284.5. Elapsed time now flows through from the transcript records and appears alongside occurrence count in the ranked table and per-finding detail.

#### Fixes

- Report an unavailable replay shell instead of calling the script broken (SQ-1093) [`f075bfb`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f075bfb)
  Salvage replay hardcoded bash -lc. Under cmd.exe, where bash is not on PATH, the spawn failure was reported as nonzero-exit, the same status a genuinely broken script gets, so a working salvaged script was labelled broken. An unavailable shell is now a distinct status. Present in 0.1.0 and hidden because CI runs on Linux and local runs use Git Bash.

## v3.293.0 (2026-07-31)

### skill-retro 0.0.0 → 0.1.0

#### Features

- Add skill-retro: mine transcripts for repeated work and route it to durable fixes (SQ-1088) [`19dc097`](https://github.com/Eigenwise/eigenwise-toolshed/commit/19dc09735f83a442fc5e41e42224004cab2c8006)
  Finds the work that keeps getting redone across recent sessions and proposes where each fix belongs: a skill, a bundled script, a live rule, a memory entry, a map edit, or nothing. It reads subagent transcripts too, which is where most of the work in an orchestrated repo actually happens, and the actor decides the route: a skill never reaches an executor, so repetition by executors goes to a script or a rule instead. Transcripts are streamed by a bundled CLI and never loaded into context. Workbench retro now points at it for anything spanning more than the current session.

### workbench 0.70.3 → 0.71.0

#### Features

- Add skill-retro: mine transcripts for repeated work and route it to durable fixes (SQ-1088) [`19dc097`](https://github.com/Eigenwise/eigenwise-toolshed/commit/19dc09735f83a442fc5e41e42224004cab2c8006)
  Finds the work that keeps getting redone across recent sessions and proposes where each fix belongs: a skill, a bundled script, a live rule, a memory entry, a map edit, or nothing. It reads subagent transcripts too, which is where most of the work in an orchestrated repo actually happens, and the actor decides the route: a skill never reaches an executor, so repetition by executors goes to a script or a rule instead. Transcripts are streamed by a bundled CLI and never loaded into context. Workbench retro now points at it for anything spanning more than the current session.

## v3.292.0 (2026-07-31)

### model-gateway 0.41.0 → 0.42.0

#### Features

- Picking a wiring mode now actually wires it (SQ-1085) [`ecb7a0e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ecb7a0ec0087636c988037476b6d45b4d4fde399)
  env --mode global recorded a preference and wrote nothing, so a machine could sit in global mode with unwired user settings and every project outside an explicitly-wired repo silently had no gateway models. doctor printed that state as a neutral line among healthy ones. Selecting a mode now completes the wiring, doctor treats an unwired active scope as a failure with the repair command and a nonzero exit, and it also names the case where a project env block masks global wiring.

## v3.291.0 (2026-07-31)

### sidequest 3.42.3 → 3.42.4

#### Fixes

- Stop hook stops nagging about tickets a live executor is working (SQ-1083) [`f790c9c`](https://github.com/Eigenwise/eigenwise-toolshed/commit/f790c9c6b602754aa30aae82788444f3ffd572ca)
  The board reconciliation reminder counted every ticket this session dispatched as debt, so a normal parallel wave nagged for its whole duration in one bucket or the other: 'N tickets in doing' while executors worked, 'N tickets still open' before they claimed. It now keys on dispatch liveness instead of status. A live dispatch is never debt. A dispatch that went terminal without a submission still is, which is the stranded-executor case the reminder is actually for.
- Executors are told to run gates in the foreground (SQ-1084) [`7593b20`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7593b2062ace6c93175e1045aa3b69ba828d9c2c)
  Two executors backgrounded their gate runs behind monitors of processes that were never started, then slept forever holding their claims while the board read healthy. Every dispatched executor prompt now carries the rule: foreground with a bounded timeout, never sleep on a monitor for your own work, and if a run must be backgrounded, confirm it started and poll in a bounded loop that fails loud.

## v3.290.0 (2026-07-31)

### sidequest 3.42.2 → 3.42.3

#### Fixes

- Do not reclaim a claim while its verify is still running (SQ-1082) [`caf24ba`](https://github.com/Eigenwise/eigenwise-toolshed/commit/caf24baf68867fd9a7948092e7dc9cf685461b07)
  An executor blocked on a long verify looked identical to a dead one, so its claim could be swept out from under it and its commit refused. Claims now carry a verification marker, pulse reports whether a claim is verifying, and a claim is not reclaimable while that marker is live. An uncompleted marker still releases at the existing abandon backstop, so a crashed executor cannot pin a claim forever.

## v3.289.0 (2026-07-30)

### sidequest 3.42.1 → 3.42.2

#### Fixes

- Warn about build output, read-only browser reviews, and unrunnable verify commands (SQ-1081) [`6c5ec3b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6c5ec3bf7bf43d040e24b969871eb8dae8b34779)
  Filing a ticket now warns when its scope changes source for a package whose build output is tracked but left out of scope, when a read-only ticket asks for browser or visual review work an executor with no write tool cannot do, and when a recorded verify command would not run from the directory it names. Adds short guidance that one ticket per wave owns a content-hashed build, and that a different test failing each run points at the runner rather than the tests.

## v3.288.0 (2026-07-30)

### sidequest 3.42.0 → 3.42.1

#### Fixes

- Dashboard tour and board menu follow-ups (SQ-1079) [`5e4daad`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5e4daad7bbe9326c22e0062e3b75a03918351212)
  The tour opens the most illustrative ticket rather than the first (SQ-1074), and ends by showing how to archive or delete a board, noting it comes back when an agent starts work there again (SQ-1079). Right-clicking a board opens its menu at the pointer, flipped and clamped to stay on screen (SQ-1078), and that menu now shows Archive and Delete for active boards instead of misreading an archived-ticket count as an archived board (SQ-1060).
- Stabilize the full test runner (SQ-1080) [`e7c4fe0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e7c4fe0d56317df1fc86f7896f2399dcc611c643)
  The runner handed every test file to Node's default 32-way concurrency while several of those files spawn their own Git, SQLite, dashboard and hook subprocesses, so unrelated tests failed at random under the load. It now sorts the file list and caps test-file concurrency at 4.

## v3.287.0 (2026-07-30)

### model-gateway 0.40.0 → 0.41.0

#### Features

- Catalog schema v4: provider-generic models and readiness (SQ-1070) [`e89a01c`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e89a01cd99adaacef3c3943aa8fe98722d1708e5)
  Catalog entries now carry a provider slug, Grok models are advertised alongside Codex, and a per-provider readiness map replaces the codex-only key (codexReadiness still mirrored for older readers).

### sidequest 3.41.0 → 3.42.0

#### Features

- Provider-generic dispatch readiness (SQ-1071) [`2b2a720`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2b2a72088d8229dafcc39b8966553acf037d5a9b)
  Dispatch readiness is no longer codex-only: the route's model resolves to its catalog provider and that provider's readiness is checked, refusing loudly on unknown or unready backends (Grok included). Schema 2/3 catalogs keep today's behavior.
- Interactive first-run tour for the dashboard (US-35) [`ef198e7`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ef198e70e50a213aa4a4e439bbeb74f7f4ddc057)
  Auto-starts once on a first visit and walks the board as read-first orientation: what each surface is and where to look, since agents file most tickets and people are mostly reading. Spotlights each target, opens a real ticket to show the comment thread, and remembers where you stopped. Replay it from Settings under Appearance, or press ?.

#### Fixes

- Cross-board Model routing settings table (SQ-1059) [`7a6ead9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7a6ead9)
  Replaced the single-board 'Routing enabled' toggle in Settings with a cross-board table (one row per board, per-row checkbox, Check all/Uncheck all).

### workbench 0.70.2 → 0.70.3

#### Fixes

- init-workspace wires the gateway mode it asks about, global now recommended (SQ-1061) [`9b03dfa`](https://github.com/Eigenwise/eigenwise-toolshed/commit/9b03dfa37b443ae7a3cf305a96f455e7e29420b8)
  init-workspace now recommends global gateway wiring (per-project wiring never reaches executor worktrees), runs env --write-project immediately when per-project is still chosen, and reports wiring status in the wrap-up. Docs prose updated to match.

## v3.285.0 (2026-07-29)

### sidequest 3.40.2 → 3.40.3

#### Fixes

- Publishing from a scratch worktree inside the OS temp dir fails Sidequest tests (SQ-891) [`3bc6e7f`](https://github.com/Eigenwise/eigenwise-toolshed/commit/3bc6e7f)
  Make the outside-temp cleanup fixture path-independent so release suites pass from clean scratch worktrees under the OS temp directory.
- Helper routing must prefer board categories before generic fallback (SQ-1045) [`2adc155`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2adc155)
  Require category-first board routing, allow safeguarded generic helpers only when no category applies, and route audit/review prompts through review-audit.
- Apply inline-safe gate before ticketing one-line housekeeping (SQ-1046) [`2389d92`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2389d92)
  Run the inline-safe check before solo-fit and ticket filing; exact one-line .gitignore housekeeping now stays inline.

## v3.284.0 (2026-07-29)

### sidequest 3.40.1 → 3.40.2

#### Fixes

- Mixed scope requests stay coherent through approval (SQ-1020) [`7e64ec2`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7e64ec2d1a4808b19a9c216efae4710aa11bad7c)
  A request mixing already-effective and pending paths reports exactly which paths need approval, keeps the full intended commit scope after approval, and can no longer produce a partial commit of only the pre-approved subset.

## v3.283.0 (2026-07-29)

### sidequest 3.40.0 → 3.40.1

#### Fixes

- Files-only ticket updates no longer emit stale unknown-ref warnings (SQ-1018) [`fb4387e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/fb4387ecc03becef7fbee9d4ee40a7b82c4c46b9)
  Reference warnings are derived only from the fields an update actually changed, so approving scope no longer resurfaces unknown refs quoted in older ticket text.

## v3.282.0 (2026-07-29)

### sidequest 3.39.1 → 3.40.0

#### Features

- Dispatch refuses GPT-routed tickets when Codex is down (SQ-1025) [`c3c66b8`](https://github.com/Eigenwise/eigenwise-toolshed/commit/c3c66b8bec14ed1072c238616fe2a83cee8f234c)
  prepareDispatch requires live provider readiness before preparing a token: a dead Codex backend refuses the dispatch with recovery steps, same-provider fallback records fallbackReason, and silent cross-provider substitution to a Claude model is no longer possible.

## v3.281.0 (2026-07-29)

### workbench 0.70.1 → 0.70.2

#### Fixes

- Updater migrates installed codex-gateway after the rename (SQ-1022) [`dd430c5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/dd430c56ed29731e16586919e81fe0e8d7e782c0)
  update-toolshed recognizes a recorded codex-gateway install, migrates it to model-gateway at the same scope, and documents the manual path.

## v3.280.0 (2026-07-29)

### sidequest 3.39.0 → 3.39.1

#### Fixes

- Stop-time board reminder now reaches the agent (SQ-1031) [`8f22a2d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/8f22a2d04c17064e76d273e80a9451720b6ab4ab)
  The reconciliation reminder emits Stop additionalContext the model acts on, guarded by stop_hook_active and a per-state ceiling, alongside the user-visible line.
- Helpers no longer cite the ticket's own strings as evidence (SQ-1032) [`1b77c02`](https://github.com/Eigenwise/eigenwise-toolshed/commit/1b77c024faa9bb980556bf06a0a7d9d8e9cd3135)
  Helper searches resolving into the current session's own transcripts are reported as self-reference, and executor guidance names the quoted-evidence trap.

## v3.279.0 (2026-07-29)

### sidequest 3.38.8 → 3.39.0

#### Features

- Integrate runs the recorded verify command and refuses done on failure (SQ-1035) [`46c7191`](https://github.com/Eigenwise/eigenwise-toolshed/commit/46c7191d65dded23b5f7e3e92d269ea6367749d3)
  Integration now machine-checks the submission's verify command against the delivered result: failure or timeout delivers but refuses done with exit code and output tail; skipping requires an explicit recorded flag.

## v3.278.0 (2026-07-29)

### sidequest 3.38.7 → 3.38.8

#### Fixes

- Dispatch worktrees honor integrationBranch (SQ-1034) [`4e68f71`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4e68f71e41fe5a9e0945dacbba78f59843ade144)
  An explicit integrationBranch now sets the executor worktree base and the delivery target; an unresolvable branch refuses the dispatch with the ref named instead of silently substituting the default base.

## v3.277.0 (2026-07-29)

### sidequest 3.38.6 → 3.38.7

#### Fixes

- Shared-tree gate no longer blocks done over unrelated dirty files (SQ-1033) [`a3b276b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/a3b276ba731085dd40938854bcd93b9f7ade06af)
  The done-path dirty check is scoped to the ticket's own files; bystander changes elsewhere in a shared checkout no longer strand finished, committed work in doing.

## v3.276.0 (2026-07-29)

### sidequest 3.38.5 → 3.38.6

#### Fixes

- Terminal executors cannot write after resurrection (SQ-1030) [`172817d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/172817dcc7057d3213ed3f9a0a42095db046aace)
  The worktree-isolation guard used to drop its record on submit/release, so a resumed executor fell through to the shared checkout. It now fails closed: a terminal ticket, a missing dispatch record, or a cross-project target all refuse the write.

## v3.275.0 (2026-07-29)

### sidequest 3.38.4 → 3.38.5

#### Fixes

- Constrain executor sub-delegation (SQ-1029) [`661f473`](https://github.com/Eigenwise/eigenwise-toolshed/commit/661f473538e358f1079caa53dec2bee380294d17)
  Executor helper spawns are limited to an allowlist, forced into the background so they stay steerable, denied a default model, and no longer isolated into a worktree that cannot see the parent's work.

## v3.274.0 (2026-07-29)

### model-gateway 0.39.0 → 0.40.0

#### Features

- Gateway: one Codex readiness predicate shared by ensure, doctor, and consumers (SQ-1024) [`d636ec5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d636ec5d2d554403ae48ac22b941ddad1eb45939)
  Adds an event-driven readiness signal covering binary, proxy, auth, shim, serving version, and a retained upstream-blocked state; ensure and doctor now read one predicate instead of re-deriving liveness.

## v3.273.0 (2026-07-29)

### sidequest 3.38.3 → 3.38.4

#### Fixes

- Sidequest blocks sub-delegation from generic subagents (SQ-1027) [`2ce5843`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2ce5843c92664e6f64e5dc203d216ead06f9fa24)
  The generic-Agent guard now keys on spawn depth, so an already-running subagent can sub-delegate; the main-loop deny is unchanged.

## v3.272.0 (2026-07-29)

### model-gateway 0.38.1 → 0.39.0

#### Features

- Streamline gateway model IDs (SQ-1004) [`e675027`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e675027)
  Advertises claude-gpt-* and claude-grok-4.5 while preserving legacy IDs and existing Sidequest catalog slugs.

### sidequest 3.38.2 → 3.38.3

#### Fixes

- Streamline gateway model IDs (SQ-1004) [`e675027`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e675027)
  Advertises claude-gpt-* and claude-grok-4.5 while preserving legacy IDs and existing Sidequest catalog slugs.

### workbench 0.70.0 → 0.70.1

#### Fixes

- Streamline gateway model IDs (SQ-1004) [`e675027`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e675027)
  Advertises claude-gpt-* and claude-grok-4.5 while preserving legacy IDs and existing Sidequest catalog slugs.

## v3.271.0 (2026-07-29)

### sidequest 3.38.1 → 3.38.2

#### Fixes

- Warn when a write-scope ticket is filed with no declared files (SQ-1009) [`8ae8f5d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/8ae8f5d757b6f1bc7e07cb289c3c9a9a67378a29)
- Releasing a ticket must clear its submission so redispatch works (SQ-1010) [`c778141`](https://github.com/Eigenwise/eigenwise-toolshed/commit/c778141508f317a72530b3b0fd7945cbaaa4e553)
- Give tickets a plan document: large storage, on-demand read, never inlined (SQ-1015) [`2dc8ae5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2dc8ae5ea45bb7221f6e6e0a3372f6bdc6378914)
- Dispatch must refuse before spawning when the target project has no Sidequest MCP install (SQ-1017) [`641ceb3`](https://github.com/Eigenwise/eigenwise-toolshed/commit/641ceb36600bf92c32ed127b2667d3ff5b195c78)

## v3.270.0 (2026-07-29)

### sidequest 3.38.0 → 3.38.1

#### Fixes

- Executor stops after Monitor timeout while its required background job keeps running (SQ-1016) [`41459b5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/41459b5b2504e302db3b917c51f874bc3e0722d4)

## v3.269.0 (2026-07-28)

### sidequest 3.37.1 → 3.38.0

#### Features

- Partial submissions can no longer report themselves ready for integration (SQ-1008) [`0b2605d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0b2605d3d81e9f9b39fbcc47114af512c20bb8ea)

#### Fixes

- Hook byte-budget tests no longer measure the repo's own path (SQ-1011) [`7c1bdc0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7c1bdc0c23b515d087366b40d4c1755e67a522c9)
- The pinned test plugin root is per-checkout, so concurrent worktrees stop sharing one junction (SQ-1013) [`e98b876`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e98b876ef10210a99e83cf22f60f5e1683b6a401)

## v3.268.0 (2026-07-28)

### model-gateway 0.38.0 → 0.38.1

#### Fixes

- Docs moved to the model-gateway name, with redirects for the old slugs (SQ-1002) [`2cc5824`](https://github.com/Eigenwise/eigenwise-toolshed/commit/2cc5824c3b69835343df94d285949014b7ce47c7)
- The CLI no longer tells users to run a slash command that was renamed away (SQ-1007) [`d021499`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d0214990710a76e0844bc3d38e6f30e06f133edd)

## v3.267.0 (2026-07-28)

### model-gateway 0.37.0 → 0.38.0

#### Features

- Renamed the codex-gateway plugin to model-gateway (SQ-1001) [`19e36c0`](https://github.com/Eigenwise/eigenwise-toolshed/commit/19e36c0987cad1b1b341eb5d5f2cfa154de68885)

## v3.266.0 (2026-07-28)

### codex-gateway 0.36.3 → 0.37.0

#### Features

- WebSearch works on Grok via its native server-side web_search tool (SQ-1000) [`6e004bd`](https://github.com/Eigenwise/eigenwise-toolshed/commit/6e004bdddf741b5be8e902cc45e9d4e0e3f1242a)

## v3.265.0 (2026-07-28)

### codex-gateway 0.36.2 → 0.36.3

#### Fixes

- Grok Build no longer sends reasoning effort it cannot accept (SQ-998) [`e7babd4`](https://github.com/Eigenwise/eigenwise-toolshed/commit/e7babd409150f3a5f3d00eea00bdc04b92adbb25)

## v3.264.0 (2026-07-28)

### codex-gateway 0.36.1 → 0.36.2

#### Fixes

- Fix Grok streaming tool calls losing their name and call id (SQ-995) [`679c65b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/679c65bc3d20f5679d1d4c7b0e448612dc0f78e2)
- Enforce a single gateway supervisor and report the serving version (SQ-996) [`52e6b8f`](https://github.com/Eigenwise/eigenwise-toolshed/commit/52e6b8f8be8e89a657eb2960f2b8826dc927ee48)
- Stop gateway-usage temp-dir teardown flaking on Windows (SQ-997) [`1b838a9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/1b838a9be70ff5c945e108b30838083ee3f5920e)

## v3.263.0 (2026-07-28)

### codex-gateway 0.36.0 → 0.36.1

#### Fixes

- Fix Grok 422 on transcripts containing tool calls (SQ-994) [`29afd90`](https://github.com/Eigenwise/eigenwise-toolshed/commit/29afd9017ef22ef2bbf6e4da43aa1f0fa5018861)

## v3.262.0 (2026-07-28)

### codex-gateway 0.35.1 → 0.36.0

#### Features

- Grok subscription backend via cli-chat-proxy.grok.com (SQ-992) [`41e98e5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/41e98e57dee92ef2ed550d3e815eb4ff880e5bab)

## v3.261.0 (2026-07-28)

### sidequest 3.37.0 → 3.37.1

#### Fixes

- Worktree sweep bounds its orphan-branch scan (SQ-990) [`cf04a72`](https://github.com/Eigenwise/eigenwise-toolshed/commit/cf04a72)

## v3.260.0 (2026-07-28)

### sidequest 3.36.0 → 3.37.0

#### Features

- SessionStart no longer blocks on worktree sweep (SQ-988) [`ebf9c7a`](https://github.com/Eigenwise/eigenwise-toolshed/commit/ebf9c7a)

## v3.259.0 (2026-07-28)

### sidequest 3.35.1 → 3.36.0

#### Features

- Integrator delivery modes: merge, replay, apply (SQ-980) [`dcbe1a7`](https://github.com/Eigenwise/eigenwise-toolshed/commit/dcbe1a7)

### workbench 0.69.2 → 0.70.0

#### Features

- Honest dispatch cost: codex-auto exclusion and gateway cost panel (SQ-984) [`dcbe1a7`](https://github.com/Eigenwise/eigenwise-toolshed/commit/dcbe1a7)

## v3.258.0 (2026-07-28)

### workbench 0.69.1 → 0.69.2

#### Fixes

- otel-collector sample config includes gateway logs (SQ-985) [`4b030a9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/4b030a9)

## v3.257.0 (2026-07-28)

### workbench 0.69.0 → 0.69.1

#### Fixes

- Haiku 4.5 priced in the usage dashboard (SQ-981) [`9f763e6`](https://github.com/Eigenwise/eigenwise-toolshed/commit/9f763e6)

## v3.256.0 (2026-07-28)

### sidequest 3.35.0 → 3.35.1

#### Fixes

- Stronger agent-teams usage directive (SQ-979) [`7b99395`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7b99395)

## v3.255.0 (2026-07-28)

### sidequest 3.34.0 → 3.35.0

#### Features

- Direct-ok ceremony replaced by inline-safe allowlist (SQ-976) [`02bd413`](https://github.com/Eigenwise/eigenwise-toolshed/commit/02bd413)

## v3.254.0 (2026-07-28)

### sidequest 3.33.0 → 3.34.0

#### Features

- Submission rejection preserves verified work: quarantine ref + needs-rebase recovery; parent-history merge commits no longer invalidate ranges (dispatch baseline) (SQ-971) [`3448b9e`](https://github.com/Eigenwise/eigenwise-toolshed/commit/3448b9ee9c16a6be001557005edec3dea6d67915)

## v3.253.0 (2026-07-28)

### sidequest 3.32.0 → 3.33.0

#### Features

- Parallel-first orchestration: maximize the ready set; same-file overlap is assessed, never auto-serialized; teammate shape preferred when agent teams is on (SQ-973) [`c39e1f1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/c39e1f1f19c464f99697a857ff7b2c72c6cef6cf)

### workbench 0.68.1 → 0.69.0

#### Features

- init-workspace enables the agent-teams flag per project; workbench-doctor flags global-env masking (SQ-972) [`c39e1f1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/c39e1f1f19c464f99697a857ff7b2c72c6cef6cf)

## v3.252.0 (2026-07-28)

### sidequest 3.31.0 → 3.32.0

#### Features

- Guard refusals and guidance close the reroute: blocked steps gate dependent actions (PR/merge/ship) (SQ-968) [`34c20c7`](https://github.com/Eigenwise/eigenwise-toolshed/commit/34c20c79a5c7f89f685394fb7c1064d3a81c5666)

## v3.251.0 (2026-07-28)

### sidequest 3.30.0 → 3.31.0

#### Features

- Shared-tree artifact dispatches work again: artifact-mode briefing and executor shape reconciled with scope hardening (SQ-966) [`c5e4479`](https://github.com/Eigenwise/eigenwise-toolshed/commit/c5e4479732a4cb1456953a1c8c7acb4285d62c8c)

## v3.250.0 (2026-07-28)

### sidequest 3.29.0 → 3.30.0

#### Features

- Board-config generatedPairs: declared sources auto-pair their tracked compiled outputs across all scope gates (SQ-958) [`190684d`](https://github.com/Eigenwise/eigenwise-toolshed/commit/190684dfa9eb964d67a9dd7eef9e18c1ac926c3c)

## v3.249.0 (2026-07-28)

### sidequest 3.28.0 → 3.29.0

#### Features

- Done closures inspect the full dispatch-base delta; PreToolUse guard blocks raw git commit in shared-tree dispatches (US-28 part C) (SQ-956) [`5826e26`](https://github.com/Eigenwise/eigenwise-toolshed/commit/5826e26456d5af444dbcb671b3ef209fa94fb508)
- Helper subagent writes bound to the parent ticket's scope (US-28 part D) (SQ-957) [`7742fb5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7742fb54b0ab1bcb3a29f254bedcaf967c22aee0)

#### Fixes

- Story log: orchestrator no-ref append works; refusal messages carry real refs (SQ-964) [`7742fb5`](https://github.com/Eigenwise/eigenwise-toolshed/commit/7742fb54b0ab1bcb3a29f254bedcaf967c22aee0)

## v3.248.0 (2026-07-28)

### sidequest 3.27.0 → 3.28.0

#### Features

- Fail-closed scope validation at queue admission and integration closure (US-28 scope hardening, part B) (SQ-955) [`915c7e1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/915c7e10e9c2d9d6136ce48fd6d8db0e654dd3fa)
- End-of-turn board reconciliation reminder hook, silent on quiet boards (SQ-963) [`915c7e1`](https://github.com/Eigenwise/eigenwise-toolshed/commit/915c7e10e9c2d9d6136ce48fd6d8db0e654dd3fa)

## v3.247.0 (2026-07-28)

### sidequest 3.26.5 → 3.27.0

#### Features

- Story decision log: executor-appendable shared memory per story, story-first wave orchestration, scope-expansion control-plane gate (US-27) [`619e96b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/619e96bd149c8f1ce517ba5cd29aa8531cee7f91)

### workbench 0.68.0 → 0.68.1

#### Fixes

- retro files an improvement story instead of applying fix lists inline when a board is active (SQ-951) [`619e96b`](https://github.com/Eigenwise/eigenwise-toolshed/commit/619e96bd149c8f1ce517ba5cd29aa8531cee7f91)

## v3.246.0 (2026-07-27)

### sidequest 3.26.4 → 3.26.5

#### Fixes

- Executor briefings: mid-task cheap sub-work goes to explicitly cheap subagents, never gateway web research (SQ-945) [`678da44`](https://github.com/Eigenwise/eigenwise-toolshed/commit/678da440f729c2dd3906a00e75f910da4ef90347)

## v3.245.0 (2026-07-27)

### workbench 0.67.0 → 0.68.0

#### Features

- Managed LGTM container supports telemetry deletes: Prometheus admin API and Loki delete endpoint enabled (SQ-942) [`b24b5a7`](https://github.com/Eigenwise/eigenwise-toolshed/commit/b24b5a75108293aa2b9c3ffc0a778d9346bf40a5)

## v3.244.0 (2026-07-27)

### sidequest 3.26.3 → 3.26.4

#### Fixes

- Bookend supervision: two touches per ticket, integrate by oracle, never by reading the diff (SQ-944) [`9992e18`](https://github.com/Eigenwise/eigenwise-toolshed/commit/9992e18c9a48d6b9fad9a2272bc76c003433a1df)

## v3.243.0 (2026-07-27)

### sidequest 3.26.2 → 3.26.3

#### Fixes

- Upfront backlog before first dispatch; evidence-gated unpinnable-contract branch (SQ-943) [`0b598be`](https://github.com/Eigenwise/eigenwise-toolshed/commit/0b598be477a6619a87cbb539ed90f384c2a02064)

## v3.242.0 (2026-07-27)

### sidequest 3.26.1 → 3.26.2

#### Fixes

- Solo-fit gate v2: never-inline invariant, contract-first parallel waves, restored economy guards (SQ-941) [`1849c79`](https://github.com/Eigenwise/eigenwise-toolshed/commit/1849c7952febb11daf75bbe78b236c5c36c9e9ef)

## v3.241.0 (2026-07-27)

### sidequest 3.26.0 → 3.26.1

#### Fixes

- Right-size ticket decomposition: solo-fit gate, deterministic-verify audit skip, wave-batched integration (SQ-938) [`d0ca9d9`](https://github.com/Eigenwise/eigenwise-toolshed/commit/d0ca9d958c556debc49eff898a95a3947e615908)
