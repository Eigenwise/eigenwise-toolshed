import { realpathSync } from "node:fs";
import { resolve } from "node:path";

const PASSED_TESTS_LINE = /^# passed-tests (\d+) (.+?)\r?$/gm;
const MODULE_FILE_HEADING = /^(\S.*\.test\.tsx?):\s*$/;
const MODULE_PASS_LINE = /^\(pass\) /;

// Node reports a test file that declares no test as one passing test named by the path of the file itself.
function isFileOnlyEntry(data) {
  return data.nesting === 0 && resolve(data.name) === resolve(data.file);
}

function isTestThatPassed(data) {
  return !data.skip && !data.todo && data.details?.type !== "suite" && !isFileOnlyEntry(data);
}

function isEndedTestInFile(event) {
  return (event.type === "test:pass" || event.type === "test:fail") && Boolean(event.data.file);
}

export function tallyPassingTests(passedByFile, event) {
  if (!isEndedTestInFile(event)) return;
  const addition = event.type === "test:pass" && isTestThatPassed(event.data) ? 1 : 0;
  passedByFile.set(event.data.file, (passedByFile.get(event.data.file) ?? 0) + addition);
}

export function passedTestLines(passedByFile) {
  return [...passedByFile].map(([file, count]) => `# passed-tests ${count} ${file}\n`);
}

// Node names a test file by where it really is. A file asked for through a link (a junction, a symbolic link, a
// temp folder that is one) would never match its own count, so both sides are compared by their real path.
function realPathOf(file) {
  try {
    return realpathSync.native(file);
  } catch {
    return resolve(file);
  }
}

export function filesWithoutPassingNodeTest(testFiles, output) {
  const passedByFile = new Map([...output.matchAll(PASSED_TESTS_LINE)].map((match) => [realPathOf(match[2]), Number(match[1])]));
  return testFiles.filter((file) => !(passedByFile.get(realPathOf(file)) > 0));
}

function sameFile(left, right) {
  return left.replaceAll("\\", "/") === right.replaceAll("\\", "/");
}

function addPassesPerHeading(passed, heading, line) {
  if (heading && MODULE_PASS_LINE.test(line)) passed.set(heading, (passed.get(heading) ?? 0) + 1);
}

// `claude plugin test` prints a heading per test file, then one "(pass)" or "(fail)" line per test under it.
function passedByModuleFile(output) {
  const passed = new Map();
  let heading;
  for (const line of output.split(/\r?\n/)) {
    heading = MODULE_FILE_HEADING.exec(line)?.[1] ?? heading;
    addPassesPerHeading(passed, heading, line);
  }
  return passed;
}

export function filesWithoutPassingModuleTest(relativeTestFiles, output) {
  const passed = passedByModuleFile(output);
  const hasPassed = (file) => [...passed].some(([heading, count]) => count > 0 && sameFile(heading, file));
  return relativeTestFiles.filter((file) => !hasPassed(file));
}
