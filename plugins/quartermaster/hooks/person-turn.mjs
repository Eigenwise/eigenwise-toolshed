// The one rule for whose turn it was, shared by the hooks (a prompt as it is submitted) and the mining (a user record in a
// transcript). The transcript stamps a turn the person typed "human" and the hook calls the same two cases "composer" (typed
// here) and "bridge" (sent from a phone). "sdk" is a run through the SDK or `claude -p`: nobody typed it, and the desktop app
// stamps what its person typed as human, so it is not the person either.
const ANOTHER_SESSION_LINE = /^\s*Another Claude session sent a message:/;
const STAMPED_AS_PERSON = new Set(['human', 'composer', 'bridge']);

/** A stamped turn is the person's when the stamp says so, whatever it says. An unstamped one is, unless it opens with the line that marks another session's message. */
export function isPersonsTurn(stamp, text) {
  if (stamp === undefined || stamp === null) return !ANOTHER_SESSION_LINE.test(String(text ?? ''));
  return STAMPED_AS_PERSON.has(stamp);
}
