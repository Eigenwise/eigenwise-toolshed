import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VerificationResult } from './kernel/verification.js';
import { runProcessVerification } from './ports/process.js';

export interface ProjectQualityPolicy {
  threshold: number;
  legacyRatchet: 'not-worse';
  unverifiedHandling: 'debt' | 'block';
  debtTicketMode: 'standing-per-boundary' | 'per-delivery' | 'none';
  installMode: 'local';
  source: 'project' | 'default';
}

export const DEFAULT_QUALITY_POLICY = Object.freeze({
  threshold: 6,
  legacyRatchet: 'not-worse',
  unverifiedHandling: 'debt',
  debtTicketMode: 'standing-per-boundary',
  installMode: 'local',
} as const);

const qualityPolicyChoices: Record<string, readonly unknown[]> = {
  threshold: [6],
  legacyRatchet: ['not-worse'],
  unverifiedHandling: ['debt', 'block'],
  debtTicketMode: ['standing-per-boundary', 'per-delivery', 'none'],
  installMode: ['local'],
};

function qualityPolicyObject(value: unknown): asserts value is Record<string, unknown> {
  if (Object.prototype.toString.call(value) !== '[object Object]') throw new Error('Quality Gate config and policy must be JSON objects');
}

function qualityPolicyOrDefault(project: string): ProjectQualityPolicy {
  const configuration = path.join(project, '.claude/quality-gate/crap.json');
  if (!fs.existsSync(configuration)) return { ...DEFAULT_QUALITY_POLICY, source: 'default' };
  const contents: unknown = JSON.parse(fs.readFileSync(configuration, 'utf8'));
  qualityPolicyObject(contents);
  const policy = contents.policy === undefined ? {} : contents.policy;
  qualityPolicyObject(policy);
  for (const [name, value] of Object.entries(policy)) validateQualityPolicyChoice(name, value);
  return { ...DEFAULT_QUALITY_POLICY, ...policy, source: 'project' };
}

function validateQualityPolicyChoice(name: string, value: unknown): void {
  if (!Object.hasOwn(qualityPolicyChoices, name)) throw new Error('Unknown quality policy field: ' + name);
  if (!qualityPolicyChoices[name]!.includes(value)) throw new Error('policy.' + name + ' must be one of: ' + qualityPolicyChoices[name]!.join(', '));
}

function debtTicketInstruction(policy: ProjectQualityPolicy): string {
  return {
    'standing-per-boundary': 'Reuse one standing measurement-debt ticket per unsupported capture boundary; append affected deliveries to that ticket. Create it only when none exists.',
    'per-delivery': 'File one measurement-debt ticket for this delivery.',
    none: 'Report measurement debt in the delivery evidence without creating a debt ticket.',
  }[policy.debtTicketMode];
}

interface QualityPolicyOwner {
  qualityPolicyOrDefault(project: string): ProjectQualityPolicy;
  debtTicketInstruction(policy: ProjectQualityPolicy): string;
}

export function configuredProjectQualityPolicy(project: string, registeredProject = project): { policy: ProjectQualityPolicy; debtInstruction: string } | undefined {
  const gate = configuredIntegrationGate(registeredProject);
  if (!gate && !fs.existsSync(path.join(project, '.claude/quality-gate/crap.json'))) return undefined;
  if (!gate) throw new Error('Project quality policy exists but Quality Gate is not installed for this project');
  const ownerPath = path.join(gate, 'lib', 'policy.cjs');
  const owner: QualityPolicyOwner = fs.existsSync(ownerPath) ? require(ownerPath) : { qualityPolicyOrDefault, debtTicketInstruction };
  const policy = owner.qualityPolicyOrDefault(project);
  return { policy, debtInstruction: owner.debtTicketInstruction(policy) };
}

interface GateInstall {
  scope?: string;
  projectPath?: string;
  installPath: string;
}

interface QualityRow {
  relativePath?: string;
  line?: number;
  name?: string;
  complexity?: number;
  crap?: number;
  classification?: string;
  unverified?: string;
  branches?: unknown[];
}

interface NativeReport {
  sourceMapTranslations?: unknown[];
  sourceMapRefusals?: unknown[];
  nothingToScoreReason?: string;
  changedMetrics?: QualityRow[];
  failures: unknown[];
  unverified: QualityRow[];
}

export interface IntegrationQuality {
  status: 'none' | 'skipped' | 'measured' | 'failed' | 'unverified';
  receipt?: string;
  measurementPath?: 'crap' | 'measure';
  sourceMapTranslations?: unknown[];
  sourceMapRefusals?: unknown[];
  measurementSummary?: string;
  baseline?: string;
  enforced: number;
  failures: unknown[];
  unverified: QualityRow[];
  captureGap?: string;
  debtTicketNote?: string;
  policy?: ProjectQualityPolicy;
  coverageSupport?: string;
  mode?: IntegrationQualityMode;
  worstBody?: QualityRow;
  branches: { file?: string; name?: string; conditions: unknown[] }[];
}

export type IntegrationQualityMode = 'enforce' | 'report' | 'off';

export interface IntegrationQualityOptions {
  mode?: IntegrationQualityMode;
  keepCapture?: boolean;
}

export interface QualityInput {
  project: string;
  registeredProject: string;
  directory: string;
  base: string;
  changedPaths: string[];
  timeoutMilliseconds: number;
}

function sameProject(left: string, right: string): boolean {
  return path.resolve(left).replaceAll('\\', '/').toLowerCase() === path.resolve(right).replaceAll('\\', '/').toLowerCase();
}

function applicableInstall(install: GateInstall, project: string): boolean {
  if (install.scope === 'user') return true;
  return typeof install.projectPath === 'string' && sameProject(install.projectPath, project);
}

export function configuredIntegrationGate(project: string): string | undefined {
  const home = process.env.SIDEQUEST_CLAUDE_HOME || path.join(os.homedir(), '.claude');
  const registryPath = path.join(home, 'plugins', 'installed_plugins.json');
  if (!fs.existsSync(registryPath)) return undefined;
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as { plugins?: Record<string, GateInstall[]> };
  const installs = registry.plugins?.['quality-gate@eigenwise-toolshed'] ?? [];
  return installs.find((install) => applicableInstall(install, project))?.installPath;
}

function quoteArgument(value: string): string {
  if (process.platform === 'win32') return '"' + value.replaceAll('"', '""') + '"';
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

function runNativeReport(gate: string, input: QualityInput, command: string[], name: string): NativeReport {
  const output = path.join(input.directory, name + '.json');
  const invocation = [process.execPath, path.join(gate, 'bin', 'quality-gate.js'), ...command].map(quoteArgument).join(' ');
  const result = runProcessVerification({ kind: 'command', command: invocation + ' > ' + quoteArgument(output), evidenceContract: 'Native quality-gate report' }, {
    cwd: input.project,
    timeoutMilliseconds: input.timeoutMilliseconds,
    logPath: path.join(input.directory, name + '.log'),
  });
  if (result.status !== 'passed' && result.status !== 'failed_suite') throw new Error(result.evidence);
  const report = JSON.parse(fs.readFileSync(output, 'utf8')) as NativeReport;
  if (!Array.isArray(report.failures) || !Array.isArray(report.unverified)) throw new Error('Native quality-gate report has no failures/unverified rows');
  return report;
}

function generatedCounterpart(file: string, files: string[]): boolean {
  const source = file.replace(/\/(lib|bin)\//, '/src/$1/').replace(/\.js$/, '.ts');
  return source !== file && files.includes(source);
}

// Same list as quality-gate lib/crap-inputs.mjs SOURCE. The crap path scores all of these; the V8 measure path only JS/TS.
export const GATE_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx|py|php|vue|rs|go|kt|kts|java|c|cc|cpp|cxx|h|hh|hpp|hxx|swift|rb|cs|scala|sc|m|mm|lua|pl|pm|r|gd|ttcn|ttcn3|sol)$/i;
const V8_SOURCE = /\.[cm]?[jt]sx?$/;

function changedSourceFiles(input: QualityInput, measurable: RegExp): string[] {
  return input.changedPaths.filter((file) => measurable.test(file))
    .filter((file) => !generatedCounterpart(file, input.changedPaths))
    .filter((file) => fs.existsSync(path.resolve(input.project, file)));
}

function sourceFiles(input: QualityInput, producer: CoverageProducer | undefined): string[] {
  return changedSourceFiles(input, producer ? GATE_SOURCE : V8_SOURCE);
}

function coverageCommandHint(unmeasured: string[]): string {
  return 'the measure path reads JavaScript and TypeScript only; set coverageCommand in .claude/quality-gate/crap.json to measure ' + unmeasured.join(', ');
}

function emptyQuality(status: IntegrationQuality['status']): IntegrationQuality {
  return { status, enforced: 0, failures: [], unverified: [], branches: [] };
}

function skippedQuality(input: QualityInput): IntegrationQuality {
  const unmeasured = changedSourceFiles(input, GATE_SOURCE);
  const reason = unmeasured.length ? coverageCommandHint(unmeasured) : 'no changed source file the quality gate measures';
  return { ...emptyQuality('skipped'), measurementSummary: 'nothing measured: ' + reason };
}

// A clean pass on the files the measure path read says nothing about the ones it dropped, so the
// candidate as a whole reads not measured, the same as when it drops every file.
function withFilesLeftOut(quality: IntegrationQuality, leftOut: string[]): IntegrationQuality {
  if (!leftOut.length) return quality;
  const measurementSummary = [quality.measurementSummary, 'partly measured: ' + coverageCommandHint(leftOut)].filter(Boolean).join('; ');
  return { ...quality, measurementSummary, status: quality.status === 'measured' ? 'skipped' : quality.status };
}

function unverifiedQuality(error: unknown): IntegrationQuality {
  return { ...emptyQuality('unverified'), unverified: [{ name: 'integration measurement', unverified: String(error) }] };
}

function wholeRunCaptureGap(report: NativeReport): string | undefined {
  const reason = report.unverified[0]?.unverified;
  if (!reason?.startsWith('no suite loaded this file, so it has no coverage record')) return undefined;
  const rows = report.changedMetrics ?? [];
  if (!rows.length) return undefined;
  return rows.every((row) => row.unverified === reason) ? reason : undefined;
}

function unverifiedRows(report: NativeReport): QualityRow[] {
  const rows = [...report.unverified, ...(report.changedMetrics ?? []).filter((row) => row.unverified)];
  return [...new Map(rows.map((row) => [`${row.relativePath}:${row.line}:${row.name}`, row])).values()];
}

function reportQuality(report: NativeReport, base: string, threshold: number): IntegrationQuality {
  const enforced = (report.changedMetrics ?? []).filter((row) => row.classification !== 'legacy-unchanged');
  const floorFailures = enforced.filter((row) => (row.complexity ?? 0) >= threshold).map((row) => `${row.relativePath}:${row.line} ${row.name} cc=${row.complexity} (complexity floor)`);
  const failures = [...report.failures, ...floorFailures];
  const unverified = unverifiedRows(report);
  const measured = { ...emptyQuality('measured'), baseline: base, enforced: enforced.length, failures, unverified, sourceMapTranslations: report.sourceMapTranslations, sourceMapRefusals: report.sourceMapRefusals };
  return {
    ...measured,
    captureGap: wholeRunCaptureGap(report),
    status: qualityStatus(failures, unverified),
    worstBody: enforced.slice().sort((left, right) => (right.crap ?? -1) - (left.crap ?? -1))[0],
    branches: enforced.map((row) => ({ file: row.relativePath, name: row.name, conditions: row.branches ?? [] })),
  };
}

function qualityStatus(failures: unknown[], unverified: QualityRow[]): IntegrationQuality['status'] {
  if (failures.length) return 'failed';
  return unverified.length ? 'unverified' : 'measured';
}

interface CoverageProducer {
  command: string;
  base?: string;
}

function coverageProducer(input: QualityInput): CoverageProducer | undefined {
  const configuration = path.join(input.project, '.claude/quality-gate/crap.json');
  if (fs.existsSync(configuration)) {
    const config = JSON.parse(fs.readFileSync(configuration, 'utf8')) as { coverageCommand?: string; lcovBase?: string };
    if (config.coverageCommand) return { command: config.coverageCommand, base: config.lcovBase };
  }
  return pluginCoverageProducer(input);
}

function pluginCoverageProducer(input: QualityInput): CoverageProducer | undefined {
  const directories = [...new Set(input.changedPaths
    .map((file) => file.match(/^plugins\/[^/]+\//)?.[0])
    .filter((directory): directory is string => Boolean(directory)))];
  if (directories.length !== 1) return undefined;
  const directory = directories[0]!;
  const manifest = path.join(input.project, directory, 'package.json');
  if (!fs.existsSync(manifest)) return undefined;
  const plugin = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { scripts?: Record<string, string> };
  if (!plugin.scripts?.['coverage:lcov']) return undefined;
  return { command: 'npm --prefix ' + quoteArgument(directory) + ' run coverage:lcov', base: directory };
}

function measurementCommand(input: QualityInput, files: string[], captureDirectory: string, producer: CoverageProducer | undefined): string[] {
  if (!producer) return ['measure', '--json', '--project', input.project, '--base', input.base, '--coverage', captureDirectory, ...files];
  const command = ['crap', '--json', '--project', input.project, '--base', input.base, '--receipts-dir', input.directory, '--coverage-command', producer.command, '--coverage-timeout-ms', String(input.timeoutMilliseconds)];
  if (producer.base) command.push('--lcov-base', producer.base);
  return command.concat(files.flatMap((file) => ['--source', file]));
}

function measuredQuality(gate: string, input: QualityInput, captureDirectory: string): IntegrationQuality {
  const configured = configuredProjectQualityPolicy(input.project, input.registeredProject);
  if (!configured) return emptyQuality('none');
  const producer = coverageProducer(input);
  const files = sourceFiles(input, producer);
  if (!files.length) return skippedQuality(input);
  const command = measurementCommand(input, files, captureDirectory, producer);
  const report = runNativeReport(gate, input, command, command[0]!);
  const quality = reportQuality(report, input.base, configured.policy.threshold);
  const measurementPath = command[0] === 'crap' ? 'crap' : 'measure';
  const scored = report.changedMetrics?.length ? quality : missingMeasurement(gate, input, files, report, quality, configured.policy.threshold);
  const leftOut = changedSourceFiles(input, GATE_SOURCE).filter((file) => !files.includes(file));
  return withFilesLeftOut({ ...scored, measurementPath }, leftOut);
}

function missingMeasurement(gate: string, input: QualityInput, files: string[], report: NativeReport, quality: IntegrationQuality, threshold: number): IntegrationQuality {
  const inventory = runNativeReport(gate, input, ['crap', '--json', '--project', input.project, '--base', input.base, '--cc-only', '--receipts-dir', input.directory, ...files.flatMap((file) => ['--source', file])], 'complexity');
  const count = inventory.changedMetrics?.length ?? 0;
  const reason = report.nothingToScoreReason ?? report.unverified[0]?.unverified ?? 'Native coverage report returned no changed bodies';
  const measurementSummary = `0 of ${count} changed bodies measured: ${reason}`;
  if (!count) return { ...quality, measurementSummary };
  return { ...reportQuality(inventory, input.base, threshold), status: 'failed', measurementSummary, failures: [measurementSummary], unverified: inventory.changedMetrics!.map((row) => ({ ...row, crap: undefined, unverified: reason })) };
}

function persistQuality(input: QualityInput, quality: IntegrationQuality): IntegrationQuality {
  const receipt = path.join(input.directory, 'receipt.json');
  const coverageSupport = quality.measurementPath === 'measure' ? { coverageSupport: 'Vitest-run projects get no measurement until quality-gate supports Vitest workers.' } : {};
  const recorded = { ...quality, receipt, ...coverageSupport };
  fs.writeFileSync(receipt, JSON.stringify(recorded, null, 2) + '\n');
  return recorded;
}

function captureEnvironment(gate: string, directory: string, environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const preload = '--import=' + pathToFileURL(path.join(gate, 'lib', 'core.mjs')).href;
  return { ...environment, NODE_OPTIONS: [environment.NODE_OPTIONS, preload].filter(Boolean).join(' '), QUALITY_GATE_V8_CAPTURE: path.join(directory, 'coverage') };
}

function participantQuality(gate: string, input: QualityInput, captureDirectory: string, mode: IntegrationQualityMode): IntegrationQuality {
  fs.mkdirSync(input.directory, { recursive: true });
  let quality: IntegrationQuality;
  try {
    quality = measuredQuality(gate, input, captureDirectory);
    const configured = configuredProjectQualityPolicy(input.project, input.registeredProject);
    if (configured) quality = applyQualityPolicy(quality, configured);
  } catch (error) {
    quality = unverifiedQuality(error);
  }
  return persistQuality(input, { ...quality, mode });
}

function applyQualityPolicy(quality: IntegrationQuality, configured: { policy: ProjectQualityPolicy; debtInstruction: string }): IntegrationQuality {
  const recorded = { ...quality, policy: configured.policy };
  if (!quality.unverified.length) return recorded;
  const debtTicketNote = configured.debtInstruction;
  if (configured.policy.unverifiedHandling === 'debt') return { ...recorded, debtTicketNote };
  return { ...recorded, debtTicketNote, status: 'failed', failures: [...quality.failures, 'Project quality policy blocks UNVERIFIED measurement'] };
}

function unavailableQuality(inputs: QualityInput[], verify: (environment: NodeJS.ProcessEnv) => VerificationResult, error: unknown, environment: NodeJS.ProcessEnv, mode: IntegrationQualityMode) {
  const quality = inputs.map((input) => {
    fs.mkdirSync(input.directory, { recursive: true });
    return persistQuality(input, { ...unverifiedQuality(error), mode });
  });
  return { ...verify(environment), quality };
}

function captureQuality(gate: string, inputs: QualityInput[], verify: (environment: NodeJS.ProcessEnv) => VerificationResult, environment: NodeJS.ProcessEnv, options: IntegrationQualityOptions) {
  const primary = inputs[0]!;
  const captureDirectory = path.join(primary.directory, 'coverage');
  fs.mkdirSync(captureDirectory, { recursive: true });
  try {
    const verification = verify(captureEnvironment(gate, primary.directory, environment));
    const quality = inputs.map((input) => participantQuality(gate, input, captureDirectory, options.mode ?? 'enforce'));
    return { ...verification, quality };
  } finally {
    if (!options.keepCapture) fs.rmSync(captureDirectory, { recursive: true, force: true });
  }
}

export function runIntegrationQuality(inputs: QualityInput[], verify: (environment: NodeJS.ProcessEnv) => VerificationResult, environment: NodeJS.ProcessEnv = process.env, options: IntegrationQualityOptions = {}): VerificationResult & { quality: IntegrationQuality[] } {
  const mode = options.mode ?? 'enforce';
  if (mode === 'off') return { ...verify(environment), quality: inputs.map(() => emptyQuality('none')) };
  const primary = inputs[0]!;
  let gate: string | undefined;
  try {
    gate = configuredIntegrationGate(primary.registeredProject);
  } catch (error) {
    return unavailableQuality(inputs, verify, error, environment, mode);
  }
  if (!gate) return { ...verify(environment), quality: inputs.map(() => emptyQuality('none')) };
  const result = captureQuality(gate, inputs, verify, environment, options);
  return enforceQuality(result, mode);
}

function enforceQuality(result: VerificationResult & { quality: IntegrationQuality[] }, mode: IntegrationQualityMode): VerificationResult & { quality: IntegrationQuality[] } {
  if (mode === 'report') return result;
  const failures = result.quality.flatMap((quality) => quality.failures);
  if (!failures.length) return result;
  return { ...result, status: 'failed_check', evidence: 'Native quality gate refused delivery: ' + failures.map((row) => JSON.stringify(row)).join('; '), failureIdentities: ['quality:measured-failure'] };
}
