const lowered = (entries) => entries.map((entry) => entry.name.toLowerCase());

// The host writes a hyphen as an underscore in a tool name, so `mcp__plugin_my_tool_server__x` belongs to `my-tool`.
const underscored = (name) => name.toLowerCase().replaceAll('-', '_');

function connectorBelongsTo(connector, plugin) {
  const wanted = underscored(plugin);
  const name = connector.toLowerCase().replaceAll('-', '_');
  return name === wanted || name.startsWith(`plugin:${wanted}:`) || name.startsWith(`plugin_${wanted}_`);
}

const startsWithPluginName = (name, plugin) => name.startsWith(`${plugin.toLowerCase()}:`);

/**
 * Whether anything in the mined use points at this plugin: it carried tool calls, one of its skills or slash commands was
 * started, or one of its connectors was called. A person may switch a plugin off on the word that it was not used, so every
 * doubtful match counts as used.
 */
export function pluginWasUsed(plugin, attribution) {
  const startedNames = lowered([...attribution.skillsInvoked, ...attribution.slashCommands, ...attribution.skills]);
  return (
    lowered(attribution.plugins).includes(plugin.toLowerCase()) ||
    startedNames.some((name) => startsWithPluginName(name, plugin)) ||
    lowered(attribution.connectors ?? []).some((connector) => connectorBelongsTo(connector, plugin))
  );
}

/** A skill counts as used when it was started or attributed by its own name or as `<plugin>:<name>`. */
export function skillWasUsed(skill, attribution) {
  const wanted = skill.toLowerCase();
  const startedNames = lowered([...attribution.skillsInvoked, ...attribution.slashCommands, ...attribution.skills]);
  return startedNames.some((name) => name === wanted || name.endsWith(`:${wanted}`));
}
