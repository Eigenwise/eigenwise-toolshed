import { join } from "node:path";
import { isCommandSafeName, plainLine } from "./plain-text.mjs";
import { isSamePath, readJsonOrEmpty } from "./host-records.mjs";

const SCOPES_WITH_A_PROJECT = ["project", "local"];

const asArray = (value) => (Array.isArray(value) ? value : []);

function splitPluginId(pluginId) {
  const separator = pluginId.lastIndexOf("@");
  if (separator <= 0) return { name: pluginId, marketplace: null };
  return { name: pluginId.slice(0, separator), marketplace: pluginId.slice(separator + 1) };
}

const keywordsOf = (manifestEntry) => asArray(manifestEntry.tags ?? manifestEntry.keywords);

const installsOf = (cacheEntry) => (typeof cacheEntry.unique_installs === "number" ? cacheEntry.unique_installs : null);

function fromCatalogCache(cacheEntry, pluginId) {
  const manifestEntry = cacheEntry.marketplace_entry ?? {};
  return {
    ...splitPluginId(pluginId),
    description: plainLine(manifestEntry.description),
    category: plainLine(manifestEntry.category),
    keywords: keywordsOf(manifestEntry),
    installs: installsOf(cacheEntry),
  };
}

function fromMarketplaceManifest(plugin, marketplace) {
  return {
    name: plugin.name,
    marketplace,
    description: plainLine(plugin.description),
    category: plainLine(plugin.category),
    keywords: asArray(plugin.keywords ?? plugin.tags),
    installs: null,
  };
}

const idOf = (plugin) => `${plugin.name}@${plugin.marketplace}`;

function readManifestPlugins(marketplace, record) {
  const manifestPath = join(String(record?.installLocation ?? ""), ".claude-plugin", "marketplace.json");
  const manifest = readJsonOrEmpty(manifestPath);
  return asArray(manifest.plugins)
    .filter((plugin) => typeof plugin?.name === "string")
    .map((plugin) => fromMarketplaceManifest(plugin, marketplace));
}

function readCachePlugins(pluginsDirectory) {
  const cache = readJsonOrEmpty(join(pluginsDirectory, "plugin-catalog-cache.json"));
  return Object.entries(cache.catalog?.plugins ?? {}).map(([pluginId, cacheEntry]) => fromCatalogCache(cacheEntry ?? {}, pluginId));
}

// The catalog cache comes first because it is the only source with install counts; a manifest adds what the cache lacks.
// A name that is not made of command-safe characters is left out whole and counted: it would be pasted into an install line.
const hasUsableName = (plugin) => isCommandSafeName(plugin.name) && isCommandSafeName(plugin.marketplace);

export function readAvailablePlugins(pluginsDirectory) {
  const marketplaces = readJsonOrEmpty(join(pluginsDirectory, "known_marketplaces.json"));
  const manifestPlugins = Object.entries(marketplaces).flatMap(([marketplace, record]) => readManifestPlugins(marketplace, record));
  const everyPlugin = [...readCachePlugins(pluginsDirectory), ...manifestPlugins];
  const available = new Map();
  for (const plugin of everyPlugin.filter(hasUsableName)) {
    if (!available.has(idOf(plugin))) available.set(idOf(plugin), plugin);
  }
  const leftOutForName = everyPlugin.filter((plugin) => !hasUsableName(plugin)).length;
  return { plugins: [...available.values()], marketplaceCount: Object.keys(marketplaces).length, leftOutForName };
}

function appliesToProject(installation, projectPath) {
  if (installation.scope === "user") return true;
  if (!SCOPES_WITH_A_PROJECT.includes(installation.scope)) return false;
  return typeof installation.projectPath === "string" && isSamePath(installation.projectPath, projectPath);
}

export function readInstalledPlugins(pluginsDirectory, projectPath) {
  const record = readJsonOrEmpty(join(pluginsDirectory, "installed_plugins.json"));
  return Object.entries(record.plugins ?? {}).flatMap(([pluginId, installations]) =>
    asArray(installations).filter(() => isCommandSafeName(pluginId)).map((installation) => {
      const scope = installation.scope ?? "user";
      return { id: pluginId, scope, appliesToProject: appliesToProject({ ...installation, scope }, projectPath) };
    }),
  );
}
