import { expect, test } from 'claude-code/testing'

import { forYouText, parseForYou } from './for-you'
import { reviewReadsAsPassed, reviewStandingLine, reviewStandingOf } from './review-standing'
import { newTicket } from './tickets'
import { ticketDetail } from './views/board-view'

const STAMP = '2026-11-24T10:02Z'
const FAIL = 'note review fail: a required field is missing from the test payload, plus two style points'
const REVIEWER_RETURN = 'returned review run after 2m, agent a1b2'

const ticketWith = (...lines: string[]) => ({ ...newTicket('SQ-1', { title: 'Retry uploads' }, STAMP), log: lines.map(line => `${STAMP} ${line}`) })

test('a pass with no fail before it passed', () => {
  const ticket = ticketWith('note review pass: as asked')

  expect(reviewStandingLine(ticket)).toBe('The review passed.')
  expect(reviewReadsAsPassed(ticket)).toBe(true)
})

test('a pass after a fail with a reviewer returned between them passed on a second read', () => {
  const ticket = ticketWith(FAIL, 'note review fixed: added the field', REVIEWER_RETURN, 'note review pass: the finding is gone')

  expect(reviewStandingLine(ticket)).toBe('The review passed on a second read, after a fix.')
  expect(reviewReadsAsPassed(ticket)).toBe(true)
})

test('a pass only the session wrote after a fail is a fix nobody read again', () => {
  const ticket = ticketWith(FAIL, 'note review pass: after these fixes nothing of the finding is left')

  expect(reviewStandingLine(ticket)).toBe(
    'The review failed: a required field is missing from the test payload, plus two style points. Fixed after, not reviewed again.',
  )
  expect(reviewReadsAsPassed(ticket)).toBe(false)
})

test('a review fixed note after a fail is a fix nobody read again', () => {
  const ticket = ticketWith(FAIL, 'note review fixed: added the field and renamed two things')

  expect(reviewStandingOf(ticket).kind).toBe('fixed-without-second-read')
  expect(reviewStandingLine(ticket)).toMatch(/^The review failed: .*\. Fixed after, not reviewed again\.$/)
  expect(reviewReadsAsPassed(ticket)).toBe(false)
})

test('a reviewer that was cut off does not count as a second read', () => {
  const ticket = ticketWith(FAIL, 'returned review run, interrupted after 10s, agent a1b2', 'note review pass: fixed it myself')

  expect(reviewStandingOf(ticket).kind).toBe('fixed-without-second-read')
})

test('a reviewer returned before the fail does not count as a second read', () => {
  const ticket = ticketWith(REVIEWER_RETURN, FAIL, 'note review pass: fixed it myself')

  expect(reviewStandingOf(ticket).kind).toBe('fixed-without-second-read')
})

test('a fail with nothing after it failed, and a long finding is cut to one line', () => {
  const long = `note review fail: ${'the retry count is never reset '.repeat(8)}`

  expect(reviewStandingLine(ticketWith(FAIL))).toBe('The review failed: a required field is missing from the test payload, plus two style points.')
  expect(reviewStandingLine(ticketWith(long))).toMatch(/^The review failed: the retry count is never reset .*[^.]\.\.\.$/)
  expect(reviewReadsAsPassed(ticketWith(FAIL))).toBe(false)
})

test('a skipped review says so, and no review says nothing', () => {
  expect(reviewStandingLine(ticketWith('note review skipped: quick'))).toBe('The review was skipped.')
  expect(reviewStandingLine(ticketWith('started by the session'))).toBe('')
  expect(reviewReadsAsPassed(ticketWith('note review skipped: quick'))).toBe(false)
})

test('a reviewer returned after the pass does not make the pass a second read', () => {
  const ticket = ticketWith(FAIL, 'note review pass: fixed it myself', REVIEWER_RETURN)

  expect(reviewStandingOf(ticket).kind).toBe('fixed-without-second-read')
  expect(reviewReadsAsPassed(ticket)).toBe(false)
})

test('a fail note without a colon is drawn from its finding alone', () => {
  expect(reviewStandingLine(ticketWith('note review fail on one point, with six runs'))).toBe('The review failed: on one point, with six runs.')
  expect(reviewStandingLine(ticketWith('note review fail, from reading the diff'))).toBe('The review failed: from reading the diff.')
  expect(reviewStandingLine(ticketWith('note review fail (second): five of seven points'))).toBe('The review failed: five of seven points.')
  expect(reviewStandingLine(ticketWith('note review fail - the field is missing'))).toBe('The review failed: the field is missing.')
  expect(reviewStandingLine(ticketWith('note review fail. On one system the path breaks'))).toBe('The review failed: On one system the path breaks.')
  expect(reviewStandingLine(ticketWith('note review fail (second):'))).toBe('The review failed.')
})

test('a finding that ends in a question keeps its own ending', () => {
  expect(reviewStandingLine(ticketWith('note review fail: is the field required?'))).toBe('The review failed: is the field required?')
})

test('a finding whose sentence ends right where it is cut ends in three dots, never four', () => {
  const endsAtTheCut = 'note review fail: the required field is missing from the test payload and the retry count is never reset. Two style points are open.'

  expect(reviewStandingLine(ticketWith(endsAtTheCut))).toBe(
    'The review failed: the required field is missing from the test payload and the retry count is never reset...',
  )
})

test('a fix noted after the reviewer returned was not read by that reviewer', () => {
  const ticket = ticketWith(FAIL, REVIEWER_RETURN, 'note review fixed: one more change', 'note review pass: fixed it myself')

  expect(reviewStandingOf(ticket).kind).toBe('fixed-without-second-read')
  expect(reviewReadsAsPassed(ticket)).toBe(false)
})

test('a cut finding ends in three dots only, also when a fix after it was not read again', () => {
  const long = `note review fail: ${'the retry count is never reset '.repeat(8)}`

  expect(reviewStandingLine(ticketWith(long, 'note review fixed: done'))).toMatch(/[^.]\.\.\. Fixed after, not reviewed again\.$/)
})

const OPUS_REVIEWER = 'agent o1 review requested opus/high resolved claude-opus-5-5'
const OPUS_ANSWERED = 'returned review run after 10m, agent o1'
const SONNET_REVIEWER = 'agent s1 review requested sonnet/medium resolved claude-sonnet-5'

const withReviewFound = (reviewFound: string): string => {
  const empty = parseForYou('')

  return forYouText({ ...empty, sayingYesTo: { ...empty.sayingYesTo, reviewFound } })
}

const headingsOf = (ticket: ReturnType<typeof ticketWith>, reviewFound: string): string[] =>
  ticketDetail({ ...ticket, forYou: withReviewFound(reviewFound) }).sayingYesTo.map(part => part.heading)

test('the review line names the model of the reviewer that answered before the verdict, and so does the heading over what it found', () => {
  const passed = ticketWith(OPUS_REVIEWER, OPUS_ANSWERED, 'note review pass: as asked')
  const failed = ticketWith('agent a1b2 review requested sonnet/medium resolved claude-sonnet-5. routed as review', REVIEWER_RETURN, FAIL)

  expect(reviewStandingLine(passed)).toBe('The opus review passed.')
  expect(reviewStandingLine(failed)).toBe('The sonnet review failed: a required field is missing from the test payload, plus two style points.')
  expect(headingsOf(passed, 'Nothing to change.')).toEqual(['What the opus review found'])
})

test('a second read names the reviewer that read the fix, never the one that found the fail', () => {
  const ticket = ticketWith(
    OPUS_REVIEWER,
    OPUS_ANSWERED,
    'note review fail: X broke',
    'note review fixed: X mended',
    SONNET_REVIEWER,
    'returned review run after 3m, agent s1',
    'note review pass: X is gone',
  )

  expect(reviewStandingLine(ticket)).toBe('The sonnet review passed on a second read, after a fix.')
})

test('a reviewer cut off, errored, or answering for an earlier verdict names no model for this one', () => {
  const cutOff = ticketWith(OPUS_REVIEWER, 'returned review run, interrupted after 1m, agent o1', 'note review pass: read by the session')
  const errored = ticketWith(OPUS_REVIEWER, OPUS_ANSWERED, 'note review fail: X broke', SONNET_REVIEWER, 'returned review run, on an error after 1m, agent s1', 'note review fixed: X mended')
  const earlierVerdict = ticketWith(OPUS_REVIEWER, OPUS_ANSWERED, 'note review pass: as asked', 'note review fail: the session found Y on its own read')

  expect(reviewStandingLine(cutOff)).toBe('The review passed.')
  expect(reviewStandingLine(errored)).toBe('The opus review failed: X broke. Fixed after, not reviewed again.')
  expect(reviewStandingLine(earlierVerdict)).toBe('The review failed: the session found Y on its own read.')
})

test('a verdict with no reviewer before it names no model, and a reviewer that answered after the verdict is not taken for it', () => {
  expect(reviewStandingLine(ticketWith('note review pass: as asked'))).toBe('The review passed.')
  expect(reviewStandingLine(ticketWith('note review pass: as asked', OPUS_REVIEWER, OPUS_ANSWERED))).toBe('The review passed.')
  expect(headingsOf(ticketWith('note review pass: as asked'), 'Fine.')).toEqual(['What the review found'])
})
