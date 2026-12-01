import { join } from "node:path";
import { readJsonOrEmpty } from "./upgrade-scan.mjs";

const ROUTING_KILLERS = ["CLAUDE_CODE_EFFORT_LEVEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE"];
const MOST_MODELS_SHOWN = 20;
const LONGEST_VALUE = 80;

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const clipped = (value) => String(value).slice(0, LONGEST_VALUE);

function setValuesOf(source) {
  const values = {};
  for (const name of ROUTING_KILLERS) if (isRecord(source) && source[name] !== undefined) values[name] = clipped(source[name]);
  return values;
}

function settingsFacts(label, file, readSettings) {
  const settings = readSettings(file);
  const facts = { source: label, file, ...setValuesOf(settings.env) };
  if (Array.isArray(settings.availableModels)) facts.availableModels = settings.availableModels.slice(0, MOST_MODELS_SHOWN).map(clipped);
  return facts;
}

const isWorthReporting = (facts) => Object.keys(facts).length > 2;

export function routingFacts({ environment, configDirectory, project, readSettings = readJsonOrEmpty }) {
  const files = [
    ["user settings", configDirectory === undefined ? undefined : join(configDirectory, "settings.json")],
    ["project settings", join(project, ".claude", "settings.json")],
    ["local project settings", join(project, ".claude", "settings.local.json")],
  ];
  return {
    processEnvironment: setValuesOf(environment),
    settingsFiles: files.filter(([, file]) => file !== undefined).map(([label, file]) => settingsFacts(label, file, readSettings)).filter(isWorthReporting),
  };
}
