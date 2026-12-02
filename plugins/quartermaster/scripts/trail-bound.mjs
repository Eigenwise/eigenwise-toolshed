// A small model reads every trail of a round, so each trail and the whole output have a size they never pass. What goes
// first is the least repeated episode; what was dropped is said in the output.
export const TRAIL_BUDGET_BYTES = 4096;
export const TRAILS_OUTPUT_BUDGET_BYTES = 81920;
export const EPISODES_PER_TRAIL = 6;

function bytesOf(value) {
  return Buffer.byteLength(JSON.stringify(value));
}

function withDroppedEpisodes(trail, episodes) {
  const dropped = (trail.droppedEpisodes ?? 0) + trail.episodes.length - episodes.length;
  return { ...trail, episodes, droppedEpisodes: dropped };
}

function withoutCode(trail) {
  return { ...trail, episodes: trail.episodes.map(({ code: _code, ...episode }) => episode) };
}

function withoutAgentWords(trail) {
  return { ...trail, episodes: trail.episodes.map(({ agentSaid: _agentSaid, lookedUp: _lookedUp, ...episode }) => episode) };
}

function withoutStackDetail(trail) {
  return { ...trail, stack: { fileKinds: trail.stack.fileKinds, checks: trail.stack.checks } };
}

const SHRINK_STEPS = [withoutCode, withoutAgentWords, withoutStackDetail];

/** A trail cut to six episodes and to its byte budget: least repeated episodes first, then the code, the agent's words and the stack's detail. */
export function boundTrail(trail, budgetBytes = TRAIL_BUDGET_BYTES) {
  let bounded = withDroppedEpisodes(trail, trail.episodes.slice(0, EPISODES_PER_TRAIL));
  while (bytesOf(bounded) > budgetBytes && bounded.episodes.length > 1) bounded = withDroppedEpisodes(bounded, bounded.episodes.slice(0, -1));
  for (const shrink of SHRINK_STEPS) {
    if (bytesOf(bounded) > budgetBytes) bounded = shrink(bounded);
  }
  return bounded;
}

function leastRepeatedLast(trails) {
  const timesOfLast = (trail) => trail.episodes.at(-1)?.times ?? Infinity;
  return trails.reduce((least, trail) => (timesOfLast(trail) < timesOfLast(least) ? trail : least), trails[0]);
}

function dropLeastRepeatedEpisode(output) {
  const trail = leastRepeatedLast(output.trails);
  trail.episodes.pop();
  trail.droppedEpisodes += 1;
  output.dropped.episodes += 1;
  if (trail.episodes.length > 0) return;
  output.trails = output.trails.filter((kept) => kept !== trail);
  output.dropped.trails += 1;
}

/** The output cut to its byte budget by dropping the least repeated episode across all trails, then any trail left with none. */
export function boundOutput(output, budgetBytes = TRAILS_OUTPUT_BUDGET_BYTES) {
  const bounded = { ...output, trails: output.trails.map((trail) => ({ ...trail, episodes: [...trail.episodes] })), dropped: { episodes: 0, trails: 0 } };
  while (bytesOf(bounded) > budgetBytes && bounded.trails.length > 0) dropLeastRepeatedEpisode(bounded);
  return bounded;
}
