// What a trail masks in every text field on top of the shared secret shapes: a secret written as an ordinary word in a
// sentence, a credential after the word `basic` or `bearer`, a key with a well-known prefix however short, an IPv4 address and
// the name of a host that is plainly inside someone's network. Each pattern is one pass over a text of at most 4,000 characters
// and can only start where a word starts, so none of them backtracks over a long run of one kind of character.
import { MASKED } from './secret-masking.mjs';

const VALUE = String.raw`(?:"[^"\n]*"|'[^'\n]*'|[^\s"',;]+)`;
const PLAIN_WORD_SECRETS = [
  new RegExp(String.raw`(\b(?:password|passphrase)[ \t]+is[ \t]*(?:[:=][ \t]*)?)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:password|passphrase)[ \t]*[:=][ \t]*)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:password|passphrase)[ \t]+)(?!is\b|<)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:pw|pwd|passwd)\b[ \t]*(?:[:=][ \t]*)?)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:token|secret|key)[ \t]+is[ \t]*(?:[:=][ \t]*)?)${VALUE}`, 'gi'),
  new RegExp(String.raw`(\b(?:basic|bearer)[ \t]+(?:(?:auth|authorization|token)[ \t]+)?)${VALUE}`, 'gi'),
];
const PREFIXED_KEY = /\b(?:(?:sk|pk|rk)_(?:live|test)|whsec)_[A-Za-z0-9_]*/g;
const IPV4_ADDRESS = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
// Starting only after a character that cannot be part of a name keeps a run of letters from being tried from every position.
const HOST_NAME = /(?<![A-Za-z0-9.-])[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const INTERNAL_SUFFIXES = new Set(['internal', 'local', 'lan', 'corp', 'intranet']);
const INTERNAL_LABELS = new Set(['internal', 'intranet', 'staging', 'corp']);

function isInternalHost(hostName) {
  const labels = hostName.toLowerCase().split('.');
  return INTERNAL_SUFFIXES.has(labels.at(-1)) || labels.some((label) => INTERNAL_LABELS.has(label));
}

/** Text with the words after `password is`, `pw`, `token is`, `basic` and the like, and keys with a well-known prefix, masked. */
export function withoutPlainSecrets(text) {
  return PLAIN_WORD_SECRETS.reduce((masked, pattern) => masked.replace(pattern, `$1${MASKED}`), text).replace(PREFIXED_KEY, MASKED);
}

// Run after paths are reduced: a file named `corp.ts` is part of a path, not a host.
/** Text with IPv4 addresses and the names of hosts inside a network (`.internal`, `.local`, a `staging` label) masked. */
export function withoutNetworkAddresses(text) {
  return text.replace(IPV4_ADDRESS, '<ip>').replace(HOST_NAME, (hostName) => (isInternalHost(hostName) ? '<internal host>' : hostName));
}
