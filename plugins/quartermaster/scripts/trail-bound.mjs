// A small model reads every trail of a round, so each trail and the whole output have a size they never pass. What goes
// first is the least repeated episode, and a conversation is cut to its twelve newest turns before any episode goes; what was dropped is said in the output.
export const TRAIL_BUDGET_BYTES = 16384;
export const TRAILS_OUTPUT_BUDGET_BYTES = 327680;
export const EPISODES_PER_TRAIL = 6;
export const SHOWN_WHEN_CUT = 12;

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

function withShownCutTo(trail, count) {
  const shown = trail.conversation?.shown ?? [];
  if (shown.length <= count) return trail;
  const droppedShown = (trail.conversation.droppedShown ?? 0) + shown.length - count;
  return { ...trail, conversation: { ...trail.conversation, shown: shown.slice(-count), droppedShown } };
}

function withNewestShownOnly(trail) {
  return withShownCutTo(trail, SHOWN_WHEN_CUT);
}

function withoutAgentHadSaid(trail) {
  if (!trail.conversation) return trail;
  const shown = trail.conversation.shown.map(({ agentHadSaid: _agentHadSaid, ...turn }) => turn);
  return { ...trail, conversation: { ...trail.conversation, shown } };
}

function withoutStackDetail(trail) {
  return { ...trail, stack: { fileKinds: trail.stack.fileKinds, checks: trail.stack.checks } };
}

const SHRINK_STEPS = [withoutCode, withoutAgentWords, withNewestShownOnly, withoutAgentHadSaid, withoutStackDetail];

function withoutOldestShownTurn(trail) {
  return withShownCutTo(trail, trail.conversation.shown.length - 1);
}

const EPISODE_DETAIL = ['error', 'personSaid', 'lookedUp', 'gapAdmitted'];

const hasDetail = (episode) => EPISODE_DETAIL.some((field) => field in episode);

const withoutDetail = (episode) => Object.fromEntries(Object.entries(episode).filter(([field]) => !EPISODE_DETAIL.includes(field)));

function oldestWithDetail(episodes) {
  const detailed = episodes.filter(hasDetail);
  return detailed.reduce((oldest, episode) => (String(episode.at) < String(oldest.at) ? episode : oldest), detailed[0]);
}

function withoutOldestEpisodeDetail(trail) {
  const oldest = oldestWithDetail(trail.episodes);
  return { ...trail, episodes: trail.episodes.map((episode) => (episode === oldest ? withoutDetail(episode) : episode)) };
}

const canDropAShownTurn = (trail) => (trail.conversation?.shown.length ?? 0) > 1;

// The limits count characters and the budget bytes, so text outside Latin script can still be over after every step.
function withinBytes(trail, budgetBytes) {
  let bounded = trail;
  while (bytesOf(bounded) > budgetBytes && canDropAShownTurn(bounded)) bounded = withoutOldestShownTurn(bounded);
  while (bytesOf(bounded) > budgetBytes && bounded.episodes.some(hasDetail)) bounded = withoutOldestEpisodeDetail(bounded);
  return bounded;
}

/** A trail cut to six episodes and to its byte budget: least repeated episodes first, then the code, the agent's words, the conversation to its twelve newest turns without what the agent had said, the stack's detail, then the oldest turn one by one down to one, then each episode's detail from the oldest. */
export function boundTrail(trail, budgetBytes = TRAIL_BUDGET_BYTES) {
  let bounded = withDroppedEpisodes(trail, trail.episodes.slice(0, EPISODES_PER_TRAIL));
  while (bytesOf(bounded) > budgetBytes && bounded.episodes.length > 1) bounded = withDroppedEpisodes(bounded, bounded.episodes.slice(0, -1));
  for (const shrink of SHRINK_STEPS) {
    if (bytesOf(bounded) > budgetBytes) bounded = shrink(bounded);
  }
  return withinBytes(bounded, budgetBytes);
}

function leastRepeatedLast(trails) {
  const timesOfLast = (trail) => trail.episodes.at(-1)?.times ?? Infinity;
  return trails.reduce((least, trail) => (timesOfLast(trail) < timesOfLast(least) ? trail : least), trails[0]);
}

function dropTrail(output, trail) {
  output.trails = output.trails.filter((kept) => kept !== trail);
  output.dropped.trails += 1;
}

function dropLeastRepeatedEpisode(output, trailsWithEpisodes) {
  const trail = leastRepeatedLast(trailsWithEpisodes);
  trail.episodes.pop();
  trail.droppedEpisodes += 1;
  output.dropped.episodes += 1;
  if (trail.episodes.length === 0 && !trail.conversation) dropTrail(output, trail);
}

// A trail with a conversation and no episode is dropped only when nothing else is left to give up.
function dropOne(output) {
  const trailsWithEpisodes = output.trails.filter((trail) => trail.episodes.length > 0);
  if (trailsWithEpisodes.length > 0) dropLeastRepeatedEpisode(output, trailsWithEpisodes);
  else dropTrail(output, output.trails.at(-1));
}

function cutEveryConversation(output) {
  output.trails = output.trails.map((trail) => {
    const cut = withShownCutTo(trail, SHOWN_WHEN_CUT);
    output.dropped.shown += (cut.conversation?.droppedShown ?? 0) - (trail.conversation?.droppedShown ?? 0);
    return cut;
  });
}

/** The output cut to its byte budget: every conversation to its twelve newest turns, then the least repeated episode across all trails, then any trail left with neither. */
export function boundOutput(output, budgetBytes = TRAILS_OUTPUT_BUDGET_BYTES) {
  const bounded = { ...output, trails: output.trails.map((trail) => ({ ...trail, episodes: [...trail.episodes] })), dropped: { episodes: 0, trails: 0, shown: 0 } };
  if (bytesOf(bounded) > budgetBytes) cutEveryConversation(bounded);
  while (bytesOf(bounded) > budgetBytes && bounded.trails.length > 0) dropOne(bounded);
  return bounded;
}
