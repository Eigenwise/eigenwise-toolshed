const SESSION_UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const legacyTrailSessionId = (id) => id.slice(0, 8);

// Nonstandard transcript filenames can contain personal text. Keep the existing clipping for those names.
export const trailSessionId = (id) => SESSION_UUID.test(id) ? id : legacyTrailSessionId(id);
