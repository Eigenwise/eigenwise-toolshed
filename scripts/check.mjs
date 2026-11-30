import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { renderBudgetTable, measurePlugin } from "./budgets.mjs";
import {
  complexityLimit,
  describeMeasurement,
  loadTypeScriptBeside,
  measureFolders,
  pluginSourceFolders,
  repositorySourceFolders,
} from "./complexity.mjs";
import {
  findClaudeBinary,
  findExecutable,
  hasHooksModule,
  isDirectory,
  listFilesRecursively,
  listModuleTestFiles,
  listPlugins,
  mainCheckoutRoot,
  repositoryRoot,
  runChild,
} from "./repository.mjs";
import { filesWithoutPassingModuleTest, filesWithoutPassingNodeTest } from "./test-counts.mjs";

const PASS = "pass";
const FAIL = "FAIL";
const NOT_RUN = "not run";
const NOT_MEASURED = "not measured";
// Claude Code ships its mod types only inside its bundled plugin-authoring skill, so a fresh clone or a CI
// runner has no copy. A missing copy leaves types unmeasured; it never fails the check and never passes it.
const hostTypesFile = join(repositoryRoot, ".types", "claude-code.d.ts");
const hostTypesPath = [".types", "claude-code.d.ts"];
const SKIPPED = "-";
const passingTestsReporter = new URL("./passing-tests-reporter.mjs", import.meta.url).href;

// The host types are untracked, so a linked worktree starts without them: take the main checkout's copy.
function borrowHostTypesFromMainCheckout() {
  const mainCopy = join(mainCheckoutRoot() ?? repositoryRoot, ...hostTypesPath);
  if (existsSync(hostTypesFile) || !existsSync(mainCopy)) return;
  mkdirSync(dirname(hostTypesFile), { recursive: true });
  copyFileSync(mainCopy, hostTypesFile);
}

function outcomeOf(result) {
  return result.exitCode === 0 ? PASS : FAIL;
}

function findNodeTestFiles(directory) {
  return listFilesRecursively(directory).filter((path) => path.endsWith(".test.mjs"));
}

function recordFailure(failures, label, result) {
  if (result.exitCode !== 0) failures.push({ label, output: result.output });
}

function runClaudeStep(context, plugin, subcommand, failures) {
  if (!context.claudeBinary) return NOT_RUN;
  const result = context.runChild(context.claudeBinary, ["plugin", subcommand, plugin.directory]);
  recordFailure(failures, `${plugin.name} ${subcommand}`, result);
  return outcomeOf(result);
}

function runValidate(context, plugin, failures) {
  return runClaudeStep(context, plugin, "validate", failures);
}

// A run that exits 0 while a test file had no passing test measured nothing in that file, so it fails and names the file.
function requirePassingTestInEachFile(result, findFilesWithoutPassingTest) {
  if (result.exitCode !== 0) return result;
  const missing = findFilesWithoutPassingTest(result.output);
  if (missing.length === 0) return result;
  const heading = "no test passed in these files (every test skipped, or the file declares none):";
  return { exitCode: 1, output: `${heading}\n${missing.join("\n")}\n\n${result.output}` };
}

export function runModuleTests(context, plugin, failures) {
  const testFiles = listModuleTestFiles(plugin.directory).map((path) => relative(plugin.directory, path));
  if (!hasHooksModule(plugin.directory) || testFiles.length === 0) return SKIPPED;
  if (!context.claudeBinary) return NOT_RUN;
  const ran = context.runChild(context.claudeBinary, ["plugin", "test", plugin.directory]);
  const result = requirePassingTestInEachFile(ran, (output) => filesWithoutPassingModuleTest(testFiles, output));
  recordFailure(failures, `${plugin.name} test`, result);
  return outcomeOf(result);
}

// Without the parser nothing is measured, and a rule nothing measures must not read as kept.
export function runComplexity(context, label, directory, folders, failures) {
  if (!context.typescript) return NOT_RUN;
  const measurement = measureFolders(context.typescript, directory, folders);
  const isBroken = measurement.overLimit.length > 0 || measurement.unparsable.length > 0;
  const heading = `functions at complexity ${complexityLimit} or above (the rule is below ${complexityLimit}), and files that could not be read:`;
  if (isBroken) failures.push({ label: `${label} complexity`, output: `${heading}\n${describeMeasurement(measurement)}` });
  return isBroken ? FAIL : PASS;
}

function runTypeCheck(context, plugin, failures) {
  if (!existsSync(join(plugin.directory, "tsconfig.json"))) return SKIPPED;
  if (!context.hasHostTypes) return NOT_MEASURED;
  if (!context.typescriptCompiler) return NOT_RUN;
  const result = runChild(context.typescriptCompiler, ["-p", plugin.directory]);
  recordFailure(failures, `${plugin.name} tsc`, result);
  return outcomeOf(result);
}

// Inside another node test run the variable makes a child run report to its parent instead of printing its summary.
function environmentOutsideTestRun() {
  const { NODE_TEST_CONTEXT: _insideTestRun, ...environment } = process.env;
  return environment;
}

function runNodeTests(testFiles) {
  const ran = runChild(process.execPath, ["--test", `--test-reporter=${passingTestsReporter}`, ...testFiles], { env: environmentOutsideTestRun() });
  return requirePassingTestInEachFile(ran, (output) => filesWithoutPassingNodeTest(testFiles, output));
}

export function runScriptTests(plugin, failures) {
  const testFiles = findNodeTestFiles(join(plugin.directory, "scripts"));
  if (testFiles.length === 0) return SKIPPED;
  const result = runNodeTests(testFiles);
  recordFailure(failures, `${plugin.name} scripts`, result);
  return outcomeOf(result);
}

export function checkPlugin(context, plugin, failures) {
  if (!isDirectory(plugin.directory)) {
    failures.push({ label: `${plugin.name} folder`, output: `missing folder ${plugin.directory}` });
    return { plugin: plugin.name, validate: FAIL, test: SKIPPED, types: SKIPPED, complexity: SKIPPED, scripts: SKIPPED };
  }
  return {
    plugin: plugin.name,
    validate: runValidate(context, plugin, failures),
    test: runModuleTests(context, plugin, failures),
    types: runTypeCheck(context, plugin, failures),
    complexity: runComplexity(context, plugin.name, plugin.directory, pluginSourceFolders, failures),
    scripts: runScriptTests(plugin, failures),
  };
}

export function runRepositoryTests(root, failures) {
  const repositoryTests = findNodeTestFiles(join(root, "tests"));
  const missing = { exitCode: 1, output: `no test file under ${join(root, "tests")}: the repository's own scripts are untested` };
  const result = repositoryTests.length > 0 ? runNodeTests(repositoryTests) : missing;
  recordFailure(failures, "repository tests", result);
  return outcomeOf(result);
}

function checkRepository(context, failures) {
  const syncResult = runChild(process.execPath, [join(repositoryRoot, "scripts", "sync-shared.mjs"), "--check"]);
  recordFailure(failures, "shared files", syncResult);
  return {
    tests: runRepositoryTests(repositoryRoot, failures),
    sync: outcomeOf(syncResult),
    complexity: runComplexity(context, "repository", repositoryRoot, repositorySourceFolders, failures),
  };
}

function renderSummaryTable(rows) {
  const header = ["plugin", "validate", "test", "types", "complexity", "scripts"];
  const body = rows.map((row) => header.map((column) => row[column]));
  const widths = header.map((title, column) => Math.max(title.length, ...body.map((cells) => cells[column].length)));
  const line = (cells) => cells.map((cell, column) => cell.padEnd(widths[column])).join("  ");
  return [line(header), line(widths.map((width) => "-".repeat(width))), ...body.map(line)].join("\n");
}

function isOutcomeFailing(cell) {
  return cell === FAIL || cell === NOT_RUN;
}

function isAnyOutcomeFailing(rows, repository) {
  const rowCells = rows.flatMap((row) => [row.validate, row.test, row.types, row.complexity, row.scripts]);
  return [...rowCells, repository.tests, repository.sync, repository.complexity].some(isOutcomeFailing);
}

function printFailures(failures) {
  for (const failure of failures) {
    console.log(`\n--- ${failure.label} ---\n${failure.output.trim()}`);
  }
}

function createContext() {
  const typescriptCompiler = findExecutable("tsc");
  return {
    claudeBinary: findClaudeBinary(),
    typescriptCompiler,
    typescript: typescriptCompiler ? loadTypeScriptBeside(typescriptCompiler) : undefined,
    hasHostTypes: existsSync(hostTypesFile),
    runChild,
  };
}

function printMissingTools(context) {
  if (!context.claudeBinary) console.log("claude binary not found: validate and test cannot run, so this check fails");
  if (!context.typescript) console.log("TypeScript not found beside a tsc on the path: complexity cannot be measured, so this check fails. Install it with: npm install --global typescript (check.yml pins the version)");
  if (!context.hasHostTypes) console.log(`host types not found at ${hostTypesFile}: types are not measured. Copy types/claude-code.d.ts from Claude Code's plugin-authoring skill there to measure them.`);
}

function printReport(rows, failures, repository) {
  printFailures(failures);
  console.log(`\n${renderSummaryTable(rows)}`);
  console.log(`\nrepository tests: ${repository.tests}   repository complexity: ${repository.complexity}   shared files in sync: ${repository.sync}`);
  console.log(`\n${renderBudgetTable(listPlugins().map(measurePlugin))}`);
}

export function runCheck() {
  borrowHostTypesFromMainCheckout();
  const context = createContext();
  printMissingTools(context);
  const failures = [];
  const rows = listPlugins().map((plugin) => checkPlugin(context, plugin, failures));
  const repository = checkRepository(context, failures);
  printReport(rows, failures, repository);
  const failed = isAnyOutcomeFailing(rows, repository);
  const passedLine = context.hasHostTypes ? "check passed" : "check passed, types not measured";
  console.log(failed ? "\ncheck FAILED" : `\n${passedLine}`);
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCheck();
}
