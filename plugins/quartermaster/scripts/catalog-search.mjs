export const DEFAULT_LIMIT = 8;
export const MAXIMUM_LIMIT = 15;
export const MAXIMUM_TERMS = 6;
const DESCRIPTION_LIMIT = 240;
const NAME_MATCH_POINTS = 5;
const DETAIL_MATCH_POINTS = 2;
const INSTALL_BONUS_CEILING = 4;

export function termsOf(query) {
  return String(query ?? "")
    .toLowerCase()
    .split(/[\s,]+/)
    .filter((term) => term !== "")
    .slice(0, MAXIMUM_TERMS);
}

const detailTextOf = (plugin) => `${plugin.description} ${plugin.keywords.join(" ")} ${plugin.category}`.toLowerCase();

// Popularity only breaks ties: log-scaled, so ten times the installs adds one point, and a plugin matching no term never scores.
function installBonus(installs) {
  if (!installs || installs < 1) return 0;
  return Math.min(INSTALL_BONUS_CEILING, Math.log10(installs));
}

export function scorePlugin(plugin, terms) {
  const name = plugin.name.toLowerCase();
  const detail = detailTextOf(plugin);
  let score = 0;
  for (const term of terms) {
    if (name.includes(term)) score += NAME_MATCH_POINTS;
    if (detail.includes(term)) score += DETAIL_MATCH_POINTS;
  }
  return score === 0 ? 0 : score + installBonus(plugin.installs);
}

const clipped = (text) => (text.length > DESCRIPTION_LIMIT ? `${text.slice(0, DESCRIPTION_LIMIT - 3)}...` : text);

export const installCommandOf = (plugin) => `claude plugin install ${plugin.name}@${plugin.marketplace} --scope project`;

function resultOf(plugin, score) {
  return {
    name: plugin.name,
    marketplace: plugin.marketplace,
    description: clipped(plugin.description),
    installs: plugin.installs,
    score: Math.round(score * 10) / 10,
    installCommand: installCommandOf(plugin),
  };
}

export function searchPlugins({ plugins, installedIds, terms, limit }) {
  const bounded = Math.min(Math.max(limit, 1), MAXIMUM_LIMIT);
  return plugins
    .filter((plugin) => !installedIds.has(`${plugin.name}@${plugin.marketplace}`))
    .map((plugin) => ({ plugin, score: scorePlugin(plugin, terms) }))
    .filter(({ score }) => score > 0)
    .sort((first, second) => second.score - first.score)
    .slice(0, bounded)
    .map(({ plugin, score }) => resultOf(plugin, score));
}
