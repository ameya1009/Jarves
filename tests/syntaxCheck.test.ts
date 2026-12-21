import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkTypeScriptPaths, checkTypeScriptSource } from "../src/syntaxCheck.ts";

test("checkTypeScriptPaths verifies repository src and tests TypeScript files cleanly", () => {
  const result = checkTypeScriptPaths(["src", "tests"]);
  assert.equal(result.valid, true);
  assert.ok(result.filesChecked >= 10, `Expected at least 10 .ts files, got ${result.filesChecked}`);
  assert.equal(result.issues.length, 0);
});

test("checkTypeScriptSource rejects syntax errors and non-erasable TypeScript syntax", () => {
  const validIssue = checkTypeScriptSource("export const answer: number = 42;\n", "ok.ts");
  assert.equal(validIssue, null);

  const syntaxIssue = checkTypeScriptSource("export const broken: number = ;\n", "broken.ts");
  assert.notEqual(syntaxIssue, null);
  assert.equal(syntaxIssue?.file, "broken.ts");
  assert.ok((syntaxIssue?.reason.length ?? 0) > 0);

  const enumIssue = checkTypeScriptSource("export enum Mode { Fast = 1 }\n", "enum.ts");
  assert.notEqual(enumIssue, null);
  assert.match(enumIssue?.reason ?? "", /enum/i);
});

test("checkTypeScriptPaths detects invalid .ts files on disk and missing paths", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarves-syntax-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const badFile = path.join(dir, "bad.ts");
  fs.writeFileSync(badFile, "const x: string = ;\n", "utf8");

  const failResult = checkTypeScriptPaths([dir]);
  assert.equal(failResult.valid, false);
  assert.equal(failResult.filesChecked, 1);
  assert.equal(failResult.issues.length, 1);
  assert.equal(failResult.issues[0].file, badFile);

  const missingResult = checkTypeScriptPaths([path.join(dir, "does-not-exist")]);
  assert.equal(missingResult.valid, false);
  assert.equal(missingResult.issues.length, 1);
});

test("checkTypeScriptPaths rejects non-.ts files, empty directories, and deduplicates overlapping targets", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarves-syntax-edge-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const emptyDirResult = checkTypeScriptPaths([dir]);
  assert.equal(emptyDirResult.valid, false);
  assert.equal(emptyDirResult.filesChecked, 0);
  assert.match(emptyDirResult.issues[0]?.reason ?? "", /No TypeScript/i);

  const readmeFile = path.join(dir, "README.md");
  fs.writeFileSync(readmeFile, "# Not TypeScript\n", "utf8");
  const nonTsResult = checkTypeScriptPaths([readmeFile]);
  assert.equal(nonTsResult.valid, false);
  assert.equal(nonTsResult.filesChecked, 0);
  assert.match(nonTsResult.issues[0]?.reason ?? "", /not a TypeScript/i);

  const singleResult = checkTypeScriptPaths(["src"]);
  const overlappingResult = checkTypeScriptPaths(["src", "src/cli.ts"]);
  assert.equal(overlappingResult.valid, true);
  assert.equal(overlappingResult.filesChecked, singleResult.filesChecked);
});
