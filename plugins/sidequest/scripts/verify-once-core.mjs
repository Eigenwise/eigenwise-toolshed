import { createHash } from "node:crypto";

export const STALE_EXIT_CODE = 3;
export const STILL_RUNNING_EXIT_CODE = 4;

const POLL_INTERVAL_MILLISECONDS = 2000;

// Seen in a review: a claim left by a killed run, whose process id the system had given to another program, was
// waited on with no end. No suite this is for runs this long, so past it the wait is given up and said.
export const LONGEST_JOIN_MILLISECONDS = 3 * 60 * 60 * 1000;

export function candidateKey({ tree, command, stage, fingerprintParts }) {
  return createHash("sha256").update(JSON.stringify([tree, command, stage, ...fingerprintParts])).digest("hex");
}

const answer = (outcome, exitCode, lines) => ({ outcome, exitCode, lines });

const timeOf = (milliseconds) => new Date(milliseconds).toISOString();

export function durationText(milliseconds) {
  const seconds = Math.round(milliseconds / 1000);
  return seconds < 60 ? `${seconds} seconds` : `${Math.floor(seconds / 60)} minutes ${seconds % 60} seconds`;
}

const howItEnded = (exitCode) => (exitCode === 0 ? "passed" : `failed with exit code ${exitCode}`);

const coveredAnswer = (record) =>
  answer("covered", 0, [
    `Covered: "${record.command}" passed on this candidate at ${timeOf(record.startedAt)} and took ${durationText(record.durationMilliseconds)}. The tree (${record.tree}), the command, the stage (${record.stage}) and the environment all match, so it did not run again.`,
  ]);

const failedBeforeAnswer = (record) =>
  answer("failed-before", record.exitCode, [
    `"${record.command}" failed with exit code ${record.exitCode} on this same candidate (tree ${record.tree}, stage ${record.stage}) at ${timeOf(record.startedAt)}. Read that failure before running it again. --again runs it once more.`,
  ]);

const joinedAnswer = (record) =>
  answer("joined", record.exitCode, [
    `Joined: another run of "${record.command}" on this same candidate was already in flight, started at ${timeOf(record.startedAt)}, and it ${howItEnded(record.exitCode)} after ${durationText(record.durationMilliseconds)}. No second run started, this is that run's result.`,
  ]);

const finishedAnswer = (record) =>
  answer(record.exitCode === 0 ? "passed" : "failed", record.exitCode, [
    `"${record.command}" ${howItEnded(record.exitCode)} on tree ${record.tree}, stage ${record.stage}, in ${durationText(record.durationMilliseconds)}. Recorded, so asking again for this same candidate answers with this result instead of running it.`,
  ]);

const MOST_CHANGES_NAMED = 5;

function changesNamed(changedPaths) {
  const more = changedPaths.length > MOST_CHANGES_NAMED ? ` and ${changedPaths.length - MOST_CHANGES_NAMED} more` : "";
  return `${changedPaths.slice(0, MOST_CHANGES_NAMED).join(", ")}${more}`;
}

// A suite that writes into the tree it tests would end stale every time, so the answer names what changed and how to
// keep the command's own output out of the candidate.
const staleAnswer = (context, treeAfter, exitCode, changedPaths) =>
  answer("stale", STALE_EXIT_CODE, [
    `Stale: the tree changed while "${context.request.command}" ran (it ${howItEnded(exitCode)}). It started on tree ${context.tree} and the folder is now tree ${treeAfter}. This is not a pass and nothing was recorded.`,
    `What changed: ${changesNamed(changedPaths)}. If the command itself writes these, list them in .gitignore or pass --ignore=<path>, and they are no part of the candidate.`,
    "Run it once more on the tree as it is now.",
  ]);

function answerFromRecord(record, isRunAgainAsked) {
  if (record === undefined) return undefined;
  if (record.exitCode === 0) return coveredAnswer(record);
  return isRunAgainAsked ? undefined : failedBeforeAnswer(record);
}

async function recordFor(records, key) {
  const record = await records.read(key);
  return record?.key === key ? record : undefined;
}

async function runAndRecord(context) {
  const { effects, request } = context;
  const startedAt = await effects.now();
  const exitCode = await effects.runCommand(request.command);
  const durationMilliseconds = (await effects.now()) - startedAt;
  const treeAfter = await effects.candidateTree();
  if (treeAfter !== context.tree) return staleAnswer(context, treeAfter, exitCode, await effects.changedPaths(context.tree, treeAfter));
  const record = { key: context.key, tree: context.tree, command: request.command, stage: request.stage, exitCode, startedAt, durationMilliseconds };
  await effects.records.write(context.key, record);
  return finishedAnswer(record);
}

// Another run can finish between the first look at the records and getting the claim, so the records are read once
// more while holding it: that run's result answers instead of a second run of the same candidate.
async function runClaimed(context) {
  try {
    const recordedMeanwhile = answerFromRecord(await recordFor(context.effects.records, context.key), context.request.isRunAgainAsked);
    return recordedMeanwhile ?? (await runAndRecord(context));
  } finally {
    await context.effects.records.release(context.key);
  }
}

const stillRunningAnswer = (context, holder) =>
  answer("still-running", STILL_RUNNING_EXIT_CODE, [
    `A run of "${context.request.command}" on this same candidate, started at ${timeOf(holder.startedAt)}, has not ended after ${durationText(LONGEST_JOIN_MILLISECONDS)}. Nothing started here and this is not a result.`,
    "If that run is gone, delete its claim file in the repository's sidequest-verify folder and run again.",
  ]);

const isSameClaim = (current, holder) => current !== undefined && JSON.stringify(current) === JSON.stringify(holder);

const isRecordOfThatRun = (record, holder) => record !== undefined && record.startedAt >= holder.startedAt;

async function isStillHeldAlive(context, holder) {
  const current = await context.effects.records.readClaim(context.key);
  return isSameClaim(current, holder) && (await context.effects.isClaimAlive(current));
}

// The claim is looked at before the record: the holder writes its record before it lets go of the claim, so a claim
// seen gone means the record read after it is final.
async function joinRunInFlight(context, holder) {
  for (;;) {
    const isStillHeld = await isStillHeldAlive(context, holder);
    const record = await recordFor(context.effects.records, context.key);
    if (isRecordOfThatRun(record, holder)) return joinedAnswer(record);
    if (!isStillHeld) return undefined;
    if ((await context.effects.now()) - holder.startedAt > LONGEST_JOIN_MILLISECONDS) return stillRunningAnswer(context, holder);
    await context.effects.wait(POLL_INTERVAL_MILLISECONDS);
  }
}

async function joinSayingSo(context, holder) {
  await context.effects.say(`Another run of this same candidate started at ${timeOf(holder.startedAt)}: waiting for its result, no second run starts.`);
  return joinRunInFlight(context, holder);
}

// Two callers can find the same dead claim; the one that comes second must not remove the fresh claim of the first.
async function releaseIfUnchanged(context, holder) {
  const current = await context.effects.records.readClaim(context.key);
  if (isSameClaim(current, holder)) await context.effects.records.release(context.key);
}

async function answerWhileClaimed(context) {
  const holder = await context.effects.records.readClaim(context.key);
  if (holder === undefined) return undefined;
  if (await context.effects.isClaimAlive(holder)) return joinSayingSo(context, holder);
  await releaseIfUnchanged(context, holder);
  return undefined;
}

async function runOrJoin(context) {
  for (;;) {
    const claim = { key: context.key, startedAt: await context.effects.now() };
    if (await context.effects.records.claim(context.key, claim)) return runClaimed(context);
    const answerOfAnotherRun = await answerWhileClaimed(context);
    if (answerOfAnotherRun !== undefined) return answerOfAnotherRun;
  }
}

export async function verifyOnce(request, effects) {
  const tree = await effects.candidateTree();
  const fingerprintParts = await effects.fingerprintParts();
  const key = candidateKey({ tree, command: request.command, stage: request.stage, fingerprintParts });
  const recorded = answerFromRecord(await recordFor(effects.records, key), request.isRunAgainAsked);
  return recorded ?? runOrJoin({ request, effects, tree, key });
}
