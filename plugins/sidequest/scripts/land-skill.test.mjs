import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_FOLDER = path.join(PLUGIN_FOLDER, "skills", "land");
const SKILL = readFileSync(path.join(SKILL_FOLDER, "SKILL.md"), "utf8");
const reference = (name) => readFileSync(path.join(SKILL_FOLDER, "references", name), "utf8");
const landPages = () => [
  { name: "SKILL.md", text: SKILL },
  ...readdirSync(path.join(SKILL_FOLDER, "references")).map((name) => ({ name, text: reference(name) })),
];

const ADVANCE_COMMAND = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/advance-branch.mjs" --branch=<branch> --seen=<the sha step 2 noted> --result=<landing head sha>';

// Seen with two sessions on one checkout: the second merged onto the branch seven times and the first only found out
// when it went to commit. A step that moves a branch any other way than git's fast-forward or compare and swap leaves
// a moment where a branch that moved gets through. The one merge the landing may do is into its own integration branch.
const REFSPEC_AFTER_COLON = String.raw`\s(?![a-z]+:\/\/)[^\s:@-][^\s:@]*:\S+`;
const BRANCH_MOVING_COMMANDS = [
  /^git reset\b/,
  /^git rebase\b/,
  /^git cherry-pick\b/,
  /^git revert\b/,
  /^git pull\b/,
  /^git update-ref\b/,
  /^git branch\b.*\s(-f|--force|-M|-C)\b/,
  /^git (checkout|switch)\b.*\s(-B|-C|--force-create)\b/,
  /^git push\b.*(\s--force|\s-f\b|\s\+)/,
  new RegExp(String.raw`^git (push|fetch)\b.*${REFSPEC_AFTER_COLON}`),
  /^git merge\b/,
];
const INTEGRATION_MERGE = "git merge --no-ff <new head>";
const INTO_THE_LANDING_BRANCH = /into the (landing|integration) branch/i;
const MERGE_INTO_THE_TARGET_IN_WORDS = [
  /\bmerge\b[^.\n`]*\binto (main|master)\b/i,
  /\bmerge\b[^.\n`]*\binto the (default|target|base) branch/i,
  /\bmerge\b[^.\n`]*\binto the branch the work (started from|ends up on)/i,
  /up-to-date default branch/i,
];

const FENCE = /^ *```.*\n([\s\S]*?)^ *``` *$/gm;
const COMMAND_SEPARATOR = /\s*(?:&&|\|\||[;|])\s*/;
const GLOBAL_GIT_OPTIONS = /^git\s+(?:(?:-C|-c)\s+\S+\s+|--[\w-]+(?:=\S+)?\s+)*/;

const normalized = (command) => command.trim().replace(/\s+/g, " ").replace(GLOBAL_GIT_OPTIONS, "git ");

const gitCommandsIn = (command) => command.split(COMMAND_SEPARATOR).map(normalized).filter((one) => one.startsWith("git "));

const inlineCommandsOf = (line) => [...line.matchAll(/`([^`]+)`/g)].map((match) => ({ command: match[1], at: match.index }));

const sentenceBefore = (line, at) => line.slice(0, at).replace(/`[^`]*`/g, "`").split(/(?<=[.:;!?])\s+/).at(-1);

const isProhibited = (line, at) => /\bnever\b/i.test(sentenceBefore(line, at));

const isAllowedMerge = (command, line) => command === INTEGRATION_MERGE && INTO_THE_LANDING_BRANCH.test(line);

const movesTheBranch = (command, line) => BRANCH_MOVING_COMMANDS.some((pattern) => pattern.test(command)) && !isAllowedMerge(command, line);

const movesInLine = (line) =>
  inlineCommandsOf(line)
    .filter(({ at }) => !isProhibited(line, at))
    .flatMap(({ command }) => gitCommandsIn(command))
    .filter((command) => movesTheBranch(command, line));

const withoutPrompt = (line) => line.replace(/^\s*\$\s*/, "").replace(/\s#.*$/, "");

const movesInFencedBlocks = (text) =>
  [...text.matchAll(FENCE)]
    .flatMap((block) => block[1].split("\n").flatMap((line) => gitCommandsIn(withoutPrompt(line))))
    .filter((command) => movesTheBranch(command, ""));

export function branchMovesIn(text) {
  const prose = text.replace(FENCE, "");
  const commandMoves = [...prose.split("\n").flatMap(movesInLine), ...movesInFencedBlocks(text)];
  const wordedMoves = MERGE_INTO_THE_TARGET_IN_WORDS.filter((pattern) => pattern.test(prose)).map(String);
  return [...commandMoves, ...wordedMoves];
}

test("no step of the landing moves the branch the work ends up on by any other command than advance-branch.mjs", () => {
  const found = landPages().flatMap(({ name, text }) => branchMovesIn(text).map((move) => `${name}: ${move}`));

  assert.deepEqual(found, []);
});

test("the check catches a merge, a reset, a pull, a force push and a moved ref, and lets a prohibition and the integration merge through", () => {
  assert.deepEqual(branchMovesIn("Then run `git merge story` in the main checkout."), ["git merge story"]);
  assert.deepEqual(branchMovesIn("Bring it up to date with `git pull`."), ["git pull"]);
  assert.deepEqual(branchMovesIn("Move it with `git reset --hard landing`."), ["git reset --hard landing"]);
  assert.deepEqual(branchMovesIn("Push it with `git push --force origin main`."), ["git push --force origin main"]);
  assert.deepEqual(branchMovesIn("Or `git update-ref refs/heads/main <sha>`."), ["git update-ref refs/heads/main <sha>"]);
  assert.deepEqual(branchMovesIn("Or `git branch -f main landing`."), ["git branch -f main landing"]);
  assert.equal(branchMovesIn("Without a remote that merge goes into the branch the work started from.").length, 1);
  assert.deepEqual(branchMovesIn("Never `git reset --hard` a branch that can hold unpushed merges."), []);
  assert.deepEqual(branchMovesIn("Merge the new head into the landing branch: `git merge --no-ff <new head>`."), []);
});

// Seen in review: each of these got through the first version of the check.
const FENCED = "```";
const WAYS_TO_MOVE_THE_BRANCH = {
  "two spaces": ["Run `git  merge story`.", ["git merge story"]],
  "a change of folder first": ["Run `cd repo && git merge story`.", ["git merge story"]],
  "a folder option": ["Run `git -C repo merge story`.", ["git merge story"]],
  "checking the branch out first": ["Run `git checkout main && git merge land`.", ["git merge land"]],
  "a merge that keeps its commit, option first": ["Run `git merge --no-ff land` there.", ["git merge --no-ff land"]],
  "a merge that keeps its commit, option last": ["Run `git merge land --no-ff` there.", ["git merge land --no-ff"]],
  "the integration merge, said of another branch": ["Merge the new head into main: `git merge --no-ff <new head>`.", ["git merge --no-ff <new head>", String(MERGE_INTO_THE_TARGET_IN_WORDS[0])]],
  "a fenced block": [`Do this:\n${FENCED}\ngit merge land\n${FENCED}\n`, ["git merge land"]],
  "a fenced block with a prompt and a chain": [`${FENCED}bash\n$ cd repo && git merge land\n${FENCED}\n`, ["git merge land"]],
  "a fetch into a branch of its own repository": ["Run `git fetch . land:main`.", ["git fetch . land:main"]],
  "a push of a local branch onto another": ["Run `git push origin land:main`.", ["git push origin land:main"]],
  "a revert": ["Run `git revert HEAD`.", ["git revert HEAD"]],
  "the landing branch merged into main, in words": ["Merge the landing branch into main.", [String(MERGE_INTO_THE_TARGET_IN_WORDS[0])]],
  "the landing branch merged into the branch the work started from, in words": [
    "Merge the landing branch into the branch the work started from.",
    [String(MERGE_INTO_THE_TARGET_IN_WORDS[2])],
  ],
};

for (const [way, [text, expected]] of Object.entries(WAYS_TO_MOVE_THE_BRANCH)) {
  test(`the check catches a move by ${way}`, () => {
    assert.deepEqual(branchMovesIn(text), expected);
  });
}

test("the check lets through what the landing does need", () => {
  assert.deepEqual(branchMovesIn("Push the integration branch with `git push origin landing-branch`, never forced."), []);
  assert.deepEqual(branchMovesIn("Cut it from `<remote>/<branch>` after a `git fetch`."), []);
  assert.deepEqual(branchMovesIn("Look with `git fetch https://example.com/repo.git`."), []);
  assert.deepEqual(branchMovesIn("Merge the new head into the landing branch, in its worktree: `git -C landing merge --no-ff <new head>`."), []);
});

test("without a remote the branch moves through the script, run alone, after reading the page that says what a refusal means", () => {
  const deliver = SKILL.split(/^7\. /m)[1] ?? "";

  assert.ok(deliver.includes(`\`${ADVANCE_COMMAND}\`, run alone from the main checkout`));
  assert.match(deliver, /read `references\/onto-the-branch\.md` first, and record the sha it advanced to/);
  assert.ok(reference("onto-the-branch.md").includes(`\`${ADVANCE_COMMAND}\``));
  assert.ok(existsSync(path.join(PLUGIN_FOLDER, "scripts", "advance-branch.mjs")));
  assert.match(SKILL, /locally only `advance-branch\.mjs` moves it/);
});

test("the head the landing started from is noted on the board where the delivery reads it", () => {
  assert.match(SKILL, /Without a remote, note on each ticket `landing from <branch> at <sha>`, its head now \(`git rev-parse <branch>`\)\./);
  assert.match(SKILL, /--seen=<the sha step 2 noted>/);
  assert.match(SKILL, /`<remote>\/<branch>` after a `git fetch`, never a pull into the local one/);
});

test("each way the script ends is told apart, with what to do and what never to do", () => {
  const onto = reference("onto-the-branch.md");

  assert.match(onto, /Exit 1, first line `<branch> moved under the landing:`/);
  assert.match(onto, /Exit 3, first line `git could not move <branch>, which is still at <sha>\.`/);
  assert.match(onto, /Exit 2: the script did not run/);
  assert.match(onto, /ends with one line of JSON/);
  assert.match(onto, /There is no new head to merge\. Never run the script again as if the branch had moved/);
  assert.match(onto, /full commit ids/);
});

test("a branch that moved is said with both heads, merged in, verified again and tried once more, never forced", () => {
  const onto = reference("onto-the-branch.md");

  assert.match(onto, /Say it to the person in one line: both heads and those commits, as printed\./);
  assert.match(onto, /Merge the new head into the landing branch, in the landing's worktree: `git merge --no-ff <new head>`\./);
  assert.match(onto, /Verify again, as step 4 says\./);
  assert.match(onto, /run the script once more with `--seen=<new head>`/);
  assert.match(onto, /A second refusal stops the landing/);
  assert.match(onto, /Never force, reset, rebase or cherry-pick that branch, never pull or merge into it, and never drop the commits that arrived\./);
});
