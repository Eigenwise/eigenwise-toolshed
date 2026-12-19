// What a plan asks, as two short hashes. The round covers the open questions alone; the revision also covers whether a
// yes is asked, the destination and every proposed ticket's title, text, check and blockers. So an answer given at an
// old revision can say whether the questions moved or only the scope under them.
import { createHash } from "node:crypto";

const shortHashOf = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

/** @param {import("./story-parts.mjs").Question[]} questions */
export const roundOf = (questions) => shortHashOf(questions);

/**
 * @param {{ questions: import("./story-parts.mjs").Question[], awaitsYes?: true, destination: string }} story
 * @param {{ id: string, title: string, what: string, doneWhen: string, blockedBy: string[] }[]} tickets
 */
export function revisionOf(story, tickets) {
  return shortHashOf({
    questions: story.questions,
    awaitsYes: story.awaitsYes === true,
    destination: story.destination,
    tickets: tickets.map((ticket) => ({ id: ticket.id, title: ticket.title, what: ticket.what, doneWhen: ticket.doneWhen, blockedBy: ticket.blockedBy })),
  });
}
