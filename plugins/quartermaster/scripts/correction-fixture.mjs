// One list of prompts for both copies of the correction patterns: hooks/corrections.ts and scripts/mine-text.mjs.
export const CORRECTIONS = [
  'no, use the other file',
  "No, don't push to main, I told you to open a branch",
  'stop, that is wrong',
  "don't commit yet",
  'I already told you to use the other tool',
  "that's not what I asked",
  'revert that',
  'why did you delete it',
  'Hmm, that is not what I meant at all',
  'Why did you only change one test?',
  'actually, use the other file',
];

export const NOT_CORRECTIONS = [
  'No',
  'no problem, thanks',
  'no, thanks',
  'actually that looks great',
  'never mind, it works',
  "Don't worry about it",
  'No such file or directory: x',
  'I said that already works',
  'Add a retry to the upload, it actually fails a lot',
  'Looks good, ship it',
  'no thanks',
  'not now',
  'later',
  'no, not now',
  'No, maybe later.',
  'no, skip it',
  'skip it',
];

export const THEMES = [
  ["No, don't push to main, I told you to open a branch", 'commit/git'],
  ['Why did you only change one test?', 'scope'],
  ['Hmm, that is not what I meant at all', 'other'],
];
