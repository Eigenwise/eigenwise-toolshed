export const TOOLSHED_MARKETPLACE = "eigenwise-toolshed";

function splitPluginId(id) {
  const at = id.lastIndexOf("@");
  return { name: id.slice(0, at), marketplace: id.slice(at + 1) };
}

const recordOf = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? value : {});

function entryOf(id) {
  return (entry) => {
    const fields = recordOf(entry);
    return {
      id,
      ...splitPluginId(id),
      scope: fields.scope,
      projectPath: fields.projectPath,
      installPath: fields.installPath,
      version: fields.version,
    };
  };
}

const isFromTheToolshed = (id) => splitPluginId(id).marketplace === TOOLSHED_MARKETPLACE;

export function toolshedInstallsOf(record) {
  return Object.entries(recordOf(recordOf(record).plugins))
    .filter(([id, entries]) => isFromTheToolshed(id) && Array.isArray(entries))
    .flatMap(([id, entries]) => entries.map(entryOf(id)));
}
