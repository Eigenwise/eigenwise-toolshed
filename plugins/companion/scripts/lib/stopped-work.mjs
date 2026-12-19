// Whether a task's work stopped: it is still being built by its status, and the last agent run on its log ended
// interrupted, on an error or on a refusal, with no agent started or resumed since. Read from the ticket file alone,
// with no transcript and no process, so it says only what the log says. Pure.

const SPAWN_LINE = /^\S+ agent \S+ /;
const RETURN_LINE = /^\S+ returned \S+ run\b/;
const ENDED_UNFINISHED = /^\S+ returned \S+ run, (?:interrupted|on an error|on a refusal) after /;

const isRunLine = (line) => SPAWN_LINE.test(line) || RETURN_LINE.test(line);

/** @param {{ status: string, log: string[] }} ticket */
export function isStopped(ticket) {
  if (ticket.status !== "doing") return false;
  return ENDED_UNFINISHED.test(ticket.log.findLast(isRunLine) ?? "");
}
