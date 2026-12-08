import assert from "node:assert/strict";
import { test } from "node:test";
import { compilePathPattern, compilePathPatterns } from "./path-match.mjs";

// The one test of the matcher the hook and the audit share. A case marked `seen` was watched in a real session on
// Claude Code 2.1.339 with an InstructionsLoaded log: the host loaded the rule for that file. A case marked `ignore`
// is one where an earlier version of this matcher and the `ignore` package (7.0.17), which the host uses, disagreed;
// the answer here is the package's. `patterns` is one rule's list, read in order with the last match winning.
const PATH_MATCH_CASES = [
  { pattern: "*.yml", file: ".github/ci.yml", matches: true, seen: true },
  { pattern: "src/*.PY", file: "src/a.py", matches: true, seen: true },
  { pattern: "config/*", file: "config/.hidden.txt", matches: true, seen: true },
  { pattern: "*.sql", file: "db/schema.sql", matches: true },
  { pattern: "*.sql", file: "schema.sql", matches: true },
  { pattern: "*.sql", file: "db/schema.sqlite", matches: false },
  { pattern: "src", file: "src/app/main.ts", matches: true },
  { pattern: "app", file: "src/app/main.ts", matches: true },
  { pattern: "src/", file: "src/app/main.ts", matches: true },
  { pattern: "src/*.ts", file: "src/app/main.ts", matches: false },
  { pattern: "src/*.ts", file: "src/main.ts", matches: true },
  { pattern: "src/**/*.ts", file: "src/app/main.ts", matches: true },
  { pattern: "src/**/*.ts", file: "src/main.ts", matches: true },
  { pattern: "src/**/*.ts", file: "src/.cache/a.ts", matches: true },
  { pattern: "src/app", file: "src/app/deep/main.ts", matches: true },
  { pattern: "app/x", file: "src/app/x/main.ts", matches: false },
  { pattern: "/README.md", file: "README.md", matches: true },
  { pattern: "/README.md", file: "docs/README.md", matches: false },
  { pattern: "README.md", file: "docs/README.md", matches: true },
  { pattern: "readme.md", file: "README.md", matches: true },
  { pattern: "src/**/*.{ts,tsx}", file: "src/ui/button.tsx", matches: true },
  { pattern: "src/**/*.{ts,tsx}", file: "src/ui/button.js", matches: false },
  { pattern: "{src,lib}/*.ts", file: "lib/a.ts", matches: true },
  { pattern: "a/b.{ts,{tsx,js}}", file: "a/b.js", matches: true },
  { pattern: "a{,b}.md", file: "ab.md", matches: true },
  { pattern: "a/x{1..3}.ts", file: "a/x2.ts", matches: true },
  { pattern: "a/x{1..3}.ts", file: "a/x4.ts", matches: false },
  { pattern: "a/{b}.ts", file: "a/{b}.ts", matches: true },
  { pattern: "a/{b}.ts", file: "a/b.ts", matches: false },
  { pattern: "a/?.ts", file: "a/b.ts", matches: true },
  { pattern: "a/?.ts", file: "a/bc.ts", matches: false },
  { pattern: "a/[ab].ts", file: "a/b.ts", matches: true },
  { pattern: "a/[a-c].ts", file: "a/d.ts", matches: false },
  { pattern: "a/[!ab].ts", file: "a/c.ts", matches: true },
  { pattern: "a/[!ab].ts", file: "a/a.ts", matches: false },
  { pattern: "a/**/b", file: "a/b", matches: true },
  { pattern: "a/**/b", file: "a/x/y/b", matches: true },
  { pattern: "**/b.ts", file: "x/y/b.ts", matches: true },
  { pattern: "a**b", file: "ab", matches: true },
  { pattern: "a**b", file: "a/x/b", matches: false },
  { pattern: "docs/**/**", file: "docs/guide/intro.md", matches: true },
  { pattern: ".github", file: ".github/workflows/ci.yml", matches: true },
  { pattern: ".env", file: "config/.env", matches: true },
  { pattern: "*.ts", file: ".ts", matches: true },
  { pattern: "a.b", file: "axb", matches: false },
  { pattern: "app/(shop)/*.tsx", file: "app/(shop)/page.tsx", matches: true },
  { pattern: "a/$b^.ts", file: "a/$b^.ts", matches: true },
  { pattern: "a/[id]/x", file: "a/i/x", matches: true },
  { pattern: "a/[id]/x", file: "a/[id]/x", matches: false },
  { pattern: "a[b", file: "a[b", matches: false, ignore: true },
  { pattern: "a]b", file: "a]b", matches: true },
  { pattern: "src/", file: "src", matches: false, ignore: true },
  { pattern: "src/", file: "src/a.ts", matches: true },
  { pattern: "a/*/", file: "a/b", matches: false, ignore: true },
  { pattern: "a/*/", file: "a/b/c", matches: true },
  { pattern: "x/*.ts/", file: "x/y.ts", matches: false, ignore: true },
  { pattern: "src/**/", file: "src/a.ts", matches: false, ignore: true },
  { pattern: "src/**/", file: "src/x/a.ts", matches: true },
  { pattern: "a/b/", file: "a/b", matches: false, ignore: true },
  { pattern: "**/", file: "a.ts", matches: false, ignore: true },
  { pattern: "#x", file: "#x", matches: false, ignore: true },
  { pattern: "\\#x", file: "#x", matches: true },
  { pattern: "!x", file: "!x", matches: false, ignore: true },
  { patterns: ["*.ts", "!*.test.ts"], file: "a.test.ts", matches: false, ignore: true },
  { patterns: ["*.ts", "!*.test.ts"], file: "a.ts", matches: true },
  { patterns: ["src", "!src/gen"], file: "src/gen/a.ts", matches: true },
  { pattern: "a/[]]c", file: "a/]c", matches: true, ignore: true },
  { pattern: "a/***/b", file: "a/b", matches: true, ignore: true },
  { pattern: "x//", file: "x/y", matches: false },
  { pattern: "[a/b]", file: "a", matches: true },
  { pattern: "[a/b]", file: "x/a", matches: false },
  { pattern: "a/[[:digit:]].ts", file: "a/7.ts", matches: true },
  { pattern: "a/[[:nope:]].ts", file: "a/7.ts", matches: false },
  { pattern: "a/[c-a]", file: "a/c", matches: true },
  { pattern: "a.ts   ", file: "a.ts", matches: true },
];

test("every case gets the answer the host gives", () => {
  const disagreements = PATH_MATCH_CASES.filter(({ pattern, patterns, file, matches }) => compilePathPatterns(patterns ?? [pattern])(file) !== matches);
  assert.deepEqual(disagreements, []);
});

// Seen in review: thirty stars against a sixty character name took 96 seconds when the matcher was one regular
// expression, and ten `**/` against a path twenty-five deep took five. A file touch must never wait on a pattern.
const HOSTILE_PATTERNS = [
  { pattern: `${"*".repeat(30)}x`, file: "a".repeat(60) },
  { pattern: `${"a*".repeat(20)}b`, file: "a".repeat(200) },
  { pattern: `${"*a".repeat(40)}!`, file: "a".repeat(400) },
  { pattern: `${"**/".repeat(10)}x`, file: `${"a/".repeat(25)}y` },
  { pattern: `${"**/*/".repeat(20)}x`, file: `${"a/".repeat(60)}y` },
  { pattern: "{a,b}".repeat(16), file: "x" },
  { pattern: "x{1..100000}", file: "x5" },
];

test("a hostile pattern answers within a hard bound", () => {
  for (const { pattern, file } of HOSTILE_PATTERNS) {
    const started = performance.now();
    compilePathPattern(pattern)(file);
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 250, `${pattern.slice(0, 30)} took ${elapsed.toFixed(0)} ms`);
  }
});
