// One size bound for the whole aggregate, so the round's reader takes a fixed few thousand tokens however heavy the month was.
export const OUTPUT_BUDGET_BYTES = 24576;

const TRIMMABLE_LISTS = [
  ['sessions'],
  ['purpose', 'goals', 'samples'],
  ['purpose', 'areas'],
  ['friction', 'corrections', 'samples'],
  ['friction', 'denials', 'byTool'],
  ['friction', 'denials', 'byKind'],
  ['friction', 'denials', 'hookBlocks'],
  ['friction', 'toolErrors', 'byTool'],
  ['friction', 'hookErrors'],
  ['attribution', 'plugins'],
  ['attribution', 'skills'],
  ['attribution', 'connectors'],
  ['attribution', 'skillsInvoked'],
  ['attribution', 'slashCommands'],
  ['habits', 'commands'],
  ['habits', 'hostnames'],
  ['decisions', 'applied'],
  ['decisions', 'rolledBack'],
  ['decisions', 'rejected'],
];

function listAt(summary, keys) {
  const found = keys.reduce((node, key) => node?.[key], summary);
  return Array.isArray(found) ? found : [];
}

function longestList(summary) {
  return TRIMMABLE_LISTS.map((keys) => listAt(summary, keys)).reduce((longest, list) => (list.length > longest.length ? list : longest), []);
}

/** Drops the last entry of whichever list is longest, one at a time, until the text fits. Lists are ordered best first, so the tail goes. */
export function renderWithinBudget(summary, budgetBytes = OUTPUT_BUDGET_BYTES) {
  const trimmed = structuredClone(summary);
  let text = JSON.stringify(trimmed);
  for (let list = longestList(trimmed); Buffer.byteLength(text) > budgetBytes && list.length > 0; list = longestList(trimmed)) {
    list.pop();
    text = JSON.stringify({ ...trimmed, truncated: true });
  }
  return text;
}
