// Child processes for tests, with every wait bounded: a wait that runs out fails the test with what it waited for, and a
// child that exits before it was expected fails with its exit code and what it printed. Each child is stopped by its own
// process id and proven gone.
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { isProcessAlive } from "../lib/desktop-instance.mjs";

const POLL_MILLISECONDS = 50;
const DEFAULT_WAIT_MILLISECONDS = 15000;

/** The promise's value, or a failure naming what was waited for once the time is up. */
export function within(milliseconds, what, promise) {
  let timer;
  const expiry = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${milliseconds} ms waiting for ${what}.`)), milliseconds);
  });
  return Promise.race([promise, expiry]).finally(() => clearTimeout(timer));
}

/** Starts a node script as a child of the test; `stop` ends it by its process id and proves it is gone. */
export function spawnNode(args, environment) {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"], env: environment, windowsHide: true });
  const printed = { out: "", err: "" };
  child.stdout.setEncoding("utf8").on("data", (text) => (printed.out += text));
  child.stderr.setEncoding("utf8").on("data", (text) => (printed.err += text));
  const exited = new Promise((resolveExit) => child.once("exit", (code) => resolveExit(code ?? -1)));
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await within(5000, `child ${child.pid} to exit after it was stopped`, exited);
    if (isProcessAlive(child.pid)) throw new Error(`Child ${child.pid} is still running after it was stopped.`);
  };
  return { child, pid: child.pid, printed, exited, stop };
}

/** The exit code and output of a command that ends by itself, failing when it runs past the time given. */
export async function runToExit(args, environment, { milliseconds = 60000 } = {}) {
  const run = spawnNode(args, environment);
  try {
    const code = await within(milliseconds, `\`${args.join(" ")}\` to exit`, run.exited);
    return { code, output: run.printed.out + run.printed.err };
  } finally {
    await run.stop();
  }
}

/** Polls `check` until it gives a value, failing when the time runs out or the child exits first. */
export async function waitFor(what, check, { child, milliseconds = DEFAULT_WAIT_MILLISECONDS } = {}) {
  const deadline = Date.now() + milliseconds;
  while (Date.now() < deadline) {
    if (child !== undefined && child.child.exitCode !== null) throw new Error(`The child exited with code ${child.child.exitCode} while waiting for ${what}. It printed: ${child.printed.out}${child.printed.err}`);
    const value = await check();
    if (value) return value;
    await delay(POLL_MILLISECONDS);
  }
  throw new Error(`Timed out after ${milliseconds} ms waiting for ${what}.`);
}

/** Whether the port answers GET /api/instance as this instance. */
export async function answersAsInstance(port, instanceId) {
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/api/instance`, { signal: AbortSignal.timeout(1000) });
    return (await answer.json()).instanceId === instanceId;
  } catch {
    return false;
  }
}
