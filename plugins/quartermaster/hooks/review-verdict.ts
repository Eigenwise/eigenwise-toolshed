// Older proposals can carry the verdict line without a dated review heading.
const VERDICT = /^Verdict:[ \t]+(keep|improve|roll back)(?=[.,;:(]|[ \t]+[-\u2013\u2014]|[ \t]*$)/gim
const REVIEW_DAY = /^## Review, (\d{4}-\d{2}-\d{2})\b/gm

export const lastReviewVerdict = (body: string): { choice: string; day?: string } | undefined => {
  // A proposal can show an example verdict in the code or diff it suggests.
  const prose = body.split(/^ {0,3}(?:`{3,}|~{3,})[^\n]*$/gm).filter((_, index) => index % 2 === 0).join('\n')
  const verdict = [...prose.matchAll(VERDICT)].at(-1)
  if (verdict?.[1] === undefined) return undefined
  const day = [...prose.slice(0, verdict.index).matchAll(REVIEW_DAY)].at(-1)?.[1]

  return { choice: verdict[1].toLowerCase(), day }
}
