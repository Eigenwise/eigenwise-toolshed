// The round of a plan's open questions with the web's own hashing, for the hooks module, which has no Node. It is the
// same short hash plan-revision.mjs gives, and a test holds the two together.

const hexOf = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** @param {import("./story-parts.mjs").Question[]} questions @returns {Promise<string>} */
export async function roundOfQuestions(questions) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(questions)));
  return hexOf(digest).slice(0, 16);
}
