// No Node built-ins here: the plugin's hooks module imports this file, and that environment has no Node.

/** When a prompt rule applies, for Claude to judge: its `when`, or the words of a file that has only `prompt`. */
export function whenItApplies(data) {
  const when = onOneLine(data.when);
  if (when !== "") return when;
  const words = onOneLine(data.prompt);
  return words === "" ? undefined : `about ${words}`;
}

export function onOneLine(declared) {
  return [declared]
    .flat()
    .filter((entry) => typeof entry === "string" || typeof entry === "number")
    .map((entry) => String(entry).trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join(", ");
}
