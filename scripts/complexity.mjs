import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { listFilesRecursively } from "./repository.mjs";

export const complexityLimit = 6;

export const pluginSourceFolders = ["hooks", "scripts", "workflows"];
export const repositorySourceFolders = ["scripts", "tests"];

const sourceFilePattern = /\.(ts|tsx|mjs|js)$/;
const typeDeclarationPattern = /\.d\.m?ts$/;

function folderOfTypeScriptNear(compilerPath) {
  const folders = [];
  for (let folder = dirname(realpathSync(compilerPath)); dirname(folder) !== folder; folder = dirname(folder)) {
    folders.push(join(folder, "node_modules", "typescript"), folder);
  }
  return folders.find((folder) => existsSync(join(folder, "lib", "typescript.js")));
}

// The compiler is already a requirement of the check, so its own parser is used instead of adding a package.
export function loadTypeScriptBeside(compilerPath) {
  const folder = folderOfTypeScriptNear(compilerPath);
  return folder ? createRequire(join(folder, "package.json"))(folder) : undefined;
}

function functionNodeKinds(typescript) {
  return new Set([
    typescript.SyntaxKind.FunctionDeclaration,
    typescript.SyntaxKind.FunctionExpression,
    typescript.SyntaxKind.ArrowFunction,
    typescript.SyntaxKind.MethodDeclaration,
    typescript.SyntaxKind.Constructor,
    typescript.SyntaxKind.GetAccessor,
    typescript.SyntaxKind.SetAccessor,
  ]);
}

function branchingNodeKinds(typescript) {
  return new Set([
    typescript.SyntaxKind.IfStatement,
    typescript.SyntaxKind.ForStatement,
    typescript.SyntaxKind.ForInStatement,
    typescript.SyntaxKind.ForOfStatement,
    typescript.SyntaxKind.WhileStatement,
    typescript.SyntaxKind.DoStatement,
    typescript.SyntaxKind.ConditionalExpression,
    typescript.SyntaxKind.CatchClause,
    typescript.SyntaxKind.CaseClause,
  ]);
}

function shortCircuitOperatorKinds(typescript) {
  return new Set([
    typescript.SyntaxKind.AmpersandAmpersandToken,
    typescript.SyntaxKind.BarBarToken,
    typescript.SyntaxKind.QuestionQuestionToken,
  ]);
}

function createBranchCounter(typescript) {
  const branchingKinds = branchingNodeKinds(typescript);
  const shortCircuitKinds = shortCircuitOperatorKinds(typescript);
  return (node) => {
    if (branchingKinds.has(node.kind)) return 1;
    return typescript.isBinaryExpression(node) && shortCircuitKinds.has(node.operatorToken.kind) ? 1 : 0;
  };
}

function nameOfConstructor(node) {
  return `constructor of ${node.parent.name?.getText() ?? "a class"}`;
}

function nameOfCallback(call) {
  return `callback passed to ${call.expression.getText().slice(0, 40)}`;
}

function nameOfFunction(typescript, node) {
  if (typescript.isConstructorDeclaration(node)) return nameOfConstructor(node);
  if (node.name) return node.name.getText();
  const holder = node.parent;
  return typescript.isCallExpression(holder) ? nameOfCallback(holder) : (holder.name?.getText() ?? "unnamed function");
}

export function measureFunctions(typescript, fileName, sourceText) {
  const scriptKind = fileName.endsWith(".tsx") ? typescript.ScriptKind.TSX : undefined;
  const sourceFile = typescript.createSourceFile(fileName, sourceText, typescript.ScriptTarget.Latest, true, scriptKind);
  const branchesOf = createBranchCounter(typescript);
  const functionKinds = functionNodeKinds(typescript);
  const measured = [];

  function countBranchesIn(functionNode) {
    let branches = 0;
    const visit = (node) => {
      if (node !== functionNode && functionKinds.has(node.kind)) return;
      branches += branchesOf(node);
      typescript.forEachChild(node, visit);
    };
    visit(functionNode);
    return 1 + branches;
  }

  const findFunctions = (node) => {
    if (functionKinds.has(node.kind)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart());
      measured.push({ name: nameOfFunction(typescript, node), line: line + 1, complexity: countBranchesIn(node) });
    }
    typescript.forEachChild(node, findFunctions);
  };
  findFunctions(sourceFile);
  return { functions: measured, firstSyntaxError: describeFirstSyntaxError(typescript, sourceFile) };
}

// The parser recovers from a syntax error and still returns a tree, so the errors are read from it.
function describeFirstSyntaxError(typescript, sourceFile) {
  const [first] = sourceFile.parseDiagnostics ?? [];
  if (!first) return undefined;
  const { line } = sourceFile.getLineAndCharacterOfPosition(first.start ?? 0);
  return `line ${line + 1}: ${typescript.flattenDiagnosticMessageText(first.messageText, " ")}`;
}

function isMeasuredSource(path) {
  return sourceFilePattern.test(path) && !typeDeclarationPattern.test(path);
}

export function listMeasuredSources(directory, folders) {
  return folders.flatMap((folder) => listFilesRecursively(join(directory, folder))).filter(isMeasuredSource);
}

// Files that do not parse are reported apart from the functions over the limit, because their numbers cannot be trusted.
export function measureFolders(typescript, directory, folders) {
  const overLimit = [];
  const unparsable = [];
  for (const path of listMeasuredSources(directory, folders)) {
    const file = relative(directory, path).replaceAll("\\", "/");
    const { functions, firstSyntaxError } = measureFunctions(typescript, path, readFileSync(path, "utf8"));
    if (firstSyntaxError) unparsable.push({ file, firstSyntaxError });
    overLimit.push(...functions.filter((measured) => measured.complexity >= complexityLimit).map((measured) => ({ ...measured, file })));
  }
  return { overLimit, unparsable };
}

export function describeMeasurement({ overLimit, unparsable }) {
  const overLimitLines = overLimit.map((measured) => `${measured.file}:${measured.line} ${measured.name} has complexity ${measured.complexity}`);
  const unparsableLines = unparsable.map((broken) => `${broken.file} does not parse, so it could not be measured (${broken.firstSyntaxError})`);
  return [...overLimitLines, ...unparsableLines].join("\n");
}
