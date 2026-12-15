export function formatAuditTable(report) {
  const lines = [`Rules in ${report.rulesDirectory}`, ""];
  if (report.rules.length === 0) lines.push("No rule files found.");
  else lines.push(...formatRuleRows(report.rules), "", ...formatFindings(report.rules));
  if (report.promptRules.length > 0) lines.push("", `Prompt rules in ${report.promptRulesDirectory}`, "", ...formatRuleRows(report.promptRules), "", ...formatFindings(report.promptRules));
  lines.push("", formatTotals(report));
  return lines.join("\n");
}

function formatRuleRows(rules) {
  const fileWidth = Math.max(4, ...rules.map((rule) => rule.file.length));
  const header = `${"FILE".padEnd(fileWidth)}  ${"SCOPE".padEnd(10)}  ${"BYTES".padStart(6)}  FINDINGS`;
  const rows = rules.map(
    (rule) => `${rule.file.padEnd(fileWidth)}  ${rule.scope.padEnd(10)}  ${String(rule.bodyBytes).padStart(6)}  ${rule.findings.length}`,
  );
  return [header, ...rows];
}

function formatFindings(rules) {
  return rules.flatMap((rule) =>
    rule.findings.flatMap((finding) => [`${finding.severity.toUpperCase()} ${rule.file}: ${finding.message}`, `  fix: ${finding.fix}`]),
  );
}

function formatTotals(report) {
  const globNote = report.globCheck === "skipped" ? " Glob matching was skipped." : "";
  return (
    `Always loaded: ${report.alwaysLoadedRuleCount} rules, ${report.alwaysLoadedBytes} bytes. ` +
    `${report.errorCount} errors, ${report.warningCount} warnings.${globNote}`
  );
}
