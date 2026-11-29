"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var integration_quality_exports = {};
__export(integration_quality_exports, {
  DEFAULT_QUALITY_POLICY: () => DEFAULT_QUALITY_POLICY,
  GATE_SOURCE: () => GATE_SOURCE,
  configuredIntegrationGate: () => configuredIntegrationGate,
  configuredProjectQualityPolicy: () => configuredProjectQualityPolicy,
  runIntegrationQuality: () => runIntegrationQuality
});
module.exports = __toCommonJS(integration_quality_exports);
var import_node_fs = __toESM(require("node:fs"));
var import_node_os = __toESM(require("node:os"));
var import_node_path = __toESM(require("node:path"));
var import_node_url = require("node:url");
var import_process = require("./ports/process.js");
const DEFAULT_QUALITY_POLICY = Object.freeze({
  threshold: 6,
  legacyRatchet: "not-worse",
  unverifiedHandling: "debt",
  debtTicketMode: "standing-per-boundary",
  installMode: "local"
});
const qualityPolicyChoices = {
  threshold: [6],
  legacyRatchet: ["not-worse"],
  unverifiedHandling: ["debt", "block"],
  debtTicketMode: ["standing-per-boundary", "per-delivery", "none"],
  installMode: ["local"]
};
function qualityPolicyObject(value) {
  if (Object.prototype.toString.call(value) !== "[object Object]") throw new Error("Quality Gate config and policy must be JSON objects");
}
function qualityPolicyOrDefault(project) {
  const configuration = import_node_path.default.join(project, ".claude/quality-gate/crap.json");
  if (!import_node_fs.default.existsSync(configuration)) return { ...DEFAULT_QUALITY_POLICY, source: "default" };
  const contents = JSON.parse(import_node_fs.default.readFileSync(configuration, "utf8"));
  qualityPolicyObject(contents);
  const policy = contents.policy === void 0 ? {} : contents.policy;
  qualityPolicyObject(policy);
  for (const [name, value] of Object.entries(policy)) validateQualityPolicyChoice(name, value);
  return { ...DEFAULT_QUALITY_POLICY, ...policy, source: "project" };
}
function validateQualityPolicyChoice(name, value) {
  if (!Object.hasOwn(qualityPolicyChoices, name)) throw new Error("Unknown quality policy field: " + name);
  if (!qualityPolicyChoices[name].includes(value)) throw new Error("policy." + name + " must be one of: " + qualityPolicyChoices[name].join(", "));
}
function debtTicketInstruction(policy) {
  return {
    "standing-per-boundary": "Reuse one standing measurement-debt ticket per unsupported capture boundary; append affected deliveries to that ticket. Create it only when none exists.",
    "per-delivery": "File one measurement-debt ticket for this delivery.",
    none: "Report measurement debt in the delivery evidence without creating a debt ticket."
  }[policy.debtTicketMode];
}
function configuredProjectQualityPolicy(project, registeredProject = project) {
  const gate = configuredIntegrationGate(registeredProject);
  if (!gate && !import_node_fs.default.existsSync(import_node_path.default.join(project, ".claude/quality-gate/crap.json"))) return void 0;
  if (!gate) throw new Error("Project quality policy exists but Quality Gate is not installed for this project");
  const ownerPath = import_node_path.default.join(gate, "lib", "policy.cjs");
  const owner = import_node_fs.default.existsSync(ownerPath) ? require(ownerPath) : { qualityPolicyOrDefault, debtTicketInstruction };
  const policy = owner.qualityPolicyOrDefault(project);
  return { policy, debtInstruction: owner.debtTicketInstruction(policy) };
}
function sameProject(left, right) {
  return import_node_path.default.resolve(left).replaceAll("\\", "/").toLowerCase() === import_node_path.default.resolve(right).replaceAll("\\", "/").toLowerCase();
}
function applicableInstall(install, project) {
  if (install.scope === "user") return true;
  return typeof install.projectPath === "string" && sameProject(install.projectPath, project);
}
function configuredIntegrationGate(project) {
  const home = process.env.SIDEQUEST_CLAUDE_HOME || import_node_path.default.join(import_node_os.default.homedir(), ".claude");
  const registryPath = import_node_path.default.join(home, "plugins", "installed_plugins.json");
  if (!import_node_fs.default.existsSync(registryPath)) return void 0;
  const registry = JSON.parse(import_node_fs.default.readFileSync(registryPath, "utf8"));
  const installs = registry.plugins?.["quality-gate@eigenwise-toolshed"] ?? [];
  return installs.find((install) => applicableInstall(install, project))?.installPath;
}
function quoteArgument(value) {
  if (process.platform === "win32") return '"' + value.replaceAll('"', '""') + '"';
  return "'" + value.replaceAll("'", "'\\''") + "'";
}
function runNativeReport(gate, input, command, name) {
  const output = import_node_path.default.join(input.directory, name + ".json");
  const invocation = [process.execPath, import_node_path.default.join(gate, "bin", "quality-gate.js"), ...command].map(quoteArgument).join(" ");
  const result = (0, import_process.runProcessVerification)({ kind: "command", command: invocation + " > " + quoteArgument(output), evidenceContract: "Native quality-gate report" }, {
    cwd: input.project,
    timeoutMilliseconds: input.timeoutMilliseconds,
    logPath: import_node_path.default.join(input.directory, name + ".log")
  });
  if (result.status !== "passed" && result.status !== "failed_suite") throw new Error(result.evidence);
  const report = JSON.parse(import_node_fs.default.readFileSync(output, "utf8"));
  if (!Array.isArray(report.failures) || !Array.isArray(report.unverified)) throw new Error("Native quality-gate report has no failures/unverified rows");
  return report;
}
function generatedCounterpart(file, files) {
  const source = file.replace(/\/(lib|bin)\//, "/src/$1/").replace(/\.js$/, ".ts");
  return source !== file && files.includes(source);
}
const GATE_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|py|php|vue|rs|go|kt|kts|java|c|cc|cpp|cxx|h|hh|hpp|hxx|swift|rb|cs|scala|sc|m|mm|lua|pl|pm|r|gd|ttcn|ttcn3|sol)$/i;
const V8_SOURCE = /\.[cm]?[jt]sx?$/;
function changedSourceFiles(input, measurable) {
  return input.changedPaths.filter((file) => measurable.test(file)).filter((file) => !generatedCounterpart(file, input.changedPaths)).filter((file) => import_node_fs.default.existsSync(import_node_path.default.resolve(input.project, file)));
}
function sourceFiles(input, producer) {
  return changedSourceFiles(input, producer ? GATE_SOURCE : V8_SOURCE);
}
function coverageCommandHint(unmeasured) {
  return "the measure path reads JavaScript and TypeScript only; set coverageCommand in .claude/quality-gate/crap.json to measure " + unmeasured.join(", ");
}
function emptyQuality(status) {
  return { status, enforced: 0, failures: [], unverified: [], branches: [] };
}
function skippedQuality(input) {
  const unmeasured = changedSourceFiles(input, GATE_SOURCE);
  const reason = unmeasured.length ? coverageCommandHint(unmeasured) : "no changed source file the quality gate measures";
  return { ...emptyQuality("skipped"), measurementSummary: "nothing measured: " + reason };
}
function withFilesLeftOut(quality, leftOut) {
  if (!leftOut.length) return quality;
  const measurementSummary = [quality.measurementSummary, "partly measured: " + coverageCommandHint(leftOut)].filter(Boolean).join("; ");
  return { ...quality, measurementSummary, status: quality.status === "measured" ? "skipped" : quality.status };
}
function unverifiedQuality(error) {
  return { ...emptyQuality("unverified"), unverified: [{ name: "integration measurement", unverified: String(error) }] };
}
function wholeRunCaptureGap(report) {
  const reason = report.unverified[0]?.unverified;
  if (!reason?.startsWith("no suite loaded this file, so it has no coverage record")) return void 0;
  const rows = report.changedMetrics ?? [];
  if (!rows.length) return void 0;
  return rows.every((row) => row.unverified === reason) ? reason : void 0;
}
function unverifiedRows(report) {
  const rows = [...report.unverified, ...(report.changedMetrics ?? []).filter((row) => row.unverified)];
  return [...new Map(rows.map((row) => [`${row.relativePath}:${row.line}:${row.name}`, row])).values()];
}
function reportQuality(report, base, threshold) {
  const enforced = (report.changedMetrics ?? []).filter((row) => row.classification !== "legacy-unchanged");
  const floorFailures = enforced.filter((row) => (row.complexity ?? 0) >= threshold).map((row) => `${row.relativePath}:${row.line} ${row.name} cc=${row.complexity} (complexity floor)`);
  const failures = [...report.failures, ...floorFailures];
  const unverified = unverifiedRows(report);
  const measured = { ...emptyQuality("measured"), baseline: base, enforced: enforced.length, failures, unverified, sourceMapTranslations: report.sourceMapTranslations, sourceMapRefusals: report.sourceMapRefusals };
  return {
    ...measured,
    captureGap: wholeRunCaptureGap(report),
    status: qualityStatus(failures, unverified),
    worstBody: enforced.slice().sort((left, right) => (right.crap ?? -1) - (left.crap ?? -1))[0],
    branches: enforced.map((row) => ({ file: row.relativePath, name: row.name, conditions: row.branches ?? [] }))
  };
}
function qualityStatus(failures, unverified) {
  if (failures.length) return "failed";
  return unverified.length ? "unverified" : "measured";
}
function coverageProducer(input) {
  const configuration = import_node_path.default.join(input.project, ".claude/quality-gate/crap.json");
  if (import_node_fs.default.existsSync(configuration)) {
    const config = JSON.parse(import_node_fs.default.readFileSync(configuration, "utf8"));
    if (config.coverageCommand) return { command: config.coverageCommand, base: config.lcovBase };
  }
  return pluginCoverageProducer(input);
}
function pluginCoverageProducer(input) {
  const directories = [...new Set(input.changedPaths.map((file) => file.match(/^plugins\/[^/]+\//)?.[0]).filter((directory2) => Boolean(directory2)))];
  if (directories.length !== 1) return void 0;
  const directory = directories[0];
  const manifest = import_node_path.default.join(input.project, directory, "package.json");
  if (!import_node_fs.default.existsSync(manifest)) return void 0;
  const plugin = JSON.parse(import_node_fs.default.readFileSync(manifest, "utf8"));
  if (!plugin.scripts?.["coverage:lcov"]) return void 0;
  return { command: "npm --prefix " + quoteArgument(directory) + " run coverage:lcov", base: directory };
}
function measurementCommand(input, files, captureDirectory, producer) {
  if (!producer) return ["measure", "--json", "--project", input.project, "--base", input.base, "--coverage", captureDirectory, ...files];
  const command = ["crap", "--json", "--project", input.project, "--base", input.base, "--receipts-dir", input.directory, "--coverage-command", producer.command, "--coverage-timeout-ms", String(input.timeoutMilliseconds)];
  if (producer.base) command.push("--lcov-base", producer.base);
  return command.concat(files.flatMap((file) => ["--source", file]));
}
function measuredQuality(gate, input, captureDirectory) {
  const configured = configuredProjectQualityPolicy(input.project, input.registeredProject);
  if (!configured) return emptyQuality("none");
  const producer = coverageProducer(input);
  const files = sourceFiles(input, producer);
  if (!files.length) return skippedQuality(input);
  const command = measurementCommand(input, files, captureDirectory, producer);
  const report = runNativeReport(gate, input, command, command[0]);
  const quality = reportQuality(report, input.base, configured.policy.threshold);
  const measurementPath = command[0] === "crap" ? "crap" : "measure";
  const scored = report.changedMetrics?.length ? quality : missingMeasurement(gate, input, files, report, quality, configured.policy.threshold);
  const leftOut = changedSourceFiles(input, GATE_SOURCE).filter((file) => !files.includes(file));
  return withFilesLeftOut({ ...scored, measurementPath }, leftOut);
}
function missingMeasurement(gate, input, files, report, quality, threshold) {
  const inventory = runNativeReport(gate, input, ["crap", "--json", "--project", input.project, "--base", input.base, "--cc-only", "--receipts-dir", input.directory, ...files.flatMap((file) => ["--source", file])], "complexity");
  const count = inventory.changedMetrics?.length ?? 0;
  const reason = report.nothingToScoreReason ?? report.unverified[0]?.unverified ?? "Native coverage report returned no changed bodies";
  const measurementSummary = `0 of ${count} changed bodies measured: ${reason}`;
  if (!count) return { ...quality, measurementSummary };
  return { ...reportQuality(inventory, input.base, threshold), status: "failed", measurementSummary, failures: [measurementSummary], unverified: inventory.changedMetrics.map((row) => ({ ...row, crap: void 0, unverified: reason })) };
}
function persistQuality(input, quality) {
  const receipt = import_node_path.default.join(input.directory, "receipt.json");
  const coverageSupport = quality.measurementPath === "measure" ? { coverageSupport: "Vitest-run projects get no measurement until quality-gate supports Vitest workers." } : {};
  const recorded = { ...quality, receipt, ...coverageSupport };
  import_node_fs.default.writeFileSync(receipt, JSON.stringify(recorded, null, 2) + "\n");
  return recorded;
}
function captureEnvironment(gate, directory, environment) {
  const preload = "--import=" + (0, import_node_url.pathToFileURL)(import_node_path.default.join(gate, "lib", "core.mjs")).href;
  return { ...environment, NODE_OPTIONS: [environment.NODE_OPTIONS, preload].filter(Boolean).join(" "), QUALITY_GATE_V8_CAPTURE: import_node_path.default.join(directory, "coverage") };
}
function participantQuality(gate, input, captureDirectory, mode) {
  import_node_fs.default.mkdirSync(input.directory, { recursive: true });
  let quality;
  try {
    quality = measuredQuality(gate, input, captureDirectory);
    const configured = configuredProjectQualityPolicy(input.project, input.registeredProject);
    if (configured) quality = applyQualityPolicy(quality, configured);
  } catch (error) {
    quality = unverifiedQuality(error);
  }
  return persistQuality(input, { ...quality, mode });
}
function applyQualityPolicy(quality, configured) {
  const recorded = { ...quality, policy: configured.policy };
  if (!quality.unverified.length) return recorded;
  const debtTicketNote = configured.debtInstruction;
  if (configured.policy.unverifiedHandling === "debt") return { ...recorded, debtTicketNote };
  return { ...recorded, debtTicketNote, status: "failed", failures: [...quality.failures, "Project quality policy blocks UNVERIFIED measurement"] };
}
function unavailableQuality(inputs, verify, error, environment, mode) {
  const quality = inputs.map((input) => {
    import_node_fs.default.mkdirSync(input.directory, { recursive: true });
    return persistQuality(input, { ...unverifiedQuality(error), mode });
  });
  return { ...verify(environment), quality };
}
function captureQuality(gate, inputs, verify, environment, options) {
  const primary = inputs[0];
  const captureDirectory = import_node_path.default.join(primary.directory, "coverage");
  import_node_fs.default.mkdirSync(captureDirectory, { recursive: true });
  try {
    const verification = verify(captureEnvironment(gate, primary.directory, environment));
    const quality = inputs.map((input) => participantQuality(gate, input, captureDirectory, options.mode ?? "enforce"));
    return { ...verification, quality };
  } finally {
    if (!options.keepCapture) import_node_fs.default.rmSync(captureDirectory, { recursive: true, force: true });
  }
}
function runIntegrationQuality(inputs, verify, environment = process.env, options = {}) {
  const mode = options.mode ?? "enforce";
  if (mode === "off") return { ...verify(environment), quality: inputs.map(() => emptyQuality("none")) };
  const primary = inputs[0];
  let gate;
  try {
    gate = configuredIntegrationGate(primary.registeredProject);
  } catch (error) {
    return unavailableQuality(inputs, verify, error, environment, mode);
  }
  if (!gate) return { ...verify(environment), quality: inputs.map(() => emptyQuality("none")) };
  const result = captureQuality(gate, inputs, verify, environment, options);
  return enforceQuality(result, mode);
}
function enforceQuality(result, mode) {
  if (mode === "report") return result;
  const failures = result.quality.flatMap((quality) => quality.failures);
  if (!failures.length) return result;
  return { ...result, status: "failed_check", evidence: "Native quality gate refused delivery: " + failures.map((row) => JSON.stringify(row)).join("; "), failureIdentities: ["quality:measured-failure"] };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_QUALITY_POLICY,
  GATE_SOURCE,
  configuredIntegrationGate,
  configuredProjectQualityPolicy,
  runIntegrationQuality
});
