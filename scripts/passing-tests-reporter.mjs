import { tap } from "node:test/reporters";
import { passedTestLines, tallyPassingTests } from "./test-counts.mjs";

// The usual TAP output, then one line per test file with how many of its tests passed.
export default async function* passingTestsReporter(source) {
  const passedByFile = new Map();
  async function* observed() {
    for await (const event of source) {
      tallyPassingTests(passedByFile, event);
      yield event;
    }
  }
  yield* tap(observed());
  yield* passedTestLines(passedByFile);
}
