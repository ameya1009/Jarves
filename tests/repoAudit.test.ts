import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { runCli } from "../src/cli.ts";
import { checkBranchSafety } from "../src/git.ts";
import { auditRepository } from "../src/repoAudit.ts";

function runGitChecked(cwd: string, args: string[]): void {
  const res = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed (${res.status}): ${res.stderr}`,
    );
  }
}

function initFixtureRepo(dir: string, branch: string): void {
  runGitChecked(dir, ["init"]);
  runGitChecked(dir, ["config", "user.name", "Jarves Test"]);
  runGitChecked(dir, ["config", "user.email", "jarves-test@example.com"]);
  runGitChecked(dir, ["checkout", "-b", branch]);
}

function makeSilentIo() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
    },
  };
}

test("auditRepository detects protected main branch, missing .gitattributes, and --strict exit code", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarves-audit-main-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  initFixtureRepo(dir, "main");
  fs.writeFileSync(path.join(dir, "README.md"), "# Demo Repo\n", "utf8");
  runGitChecked(dir, ["add", "."]);
  runGitChecked(dir, ["commit", "-m", "initial on main"]);

  const audit = auditRepository(dir);
  assert.equal(audit.exists, true);
  assert.equal(audit.git.isRepo, true);
  assert.equal(audit.git.branch, "main");
  assert.equal(audit.gitattributes.present, false);
  assert.equal(audit.passed, true);
  assert.ok(
    audit.warnings.some((w) => w.includes('Protected branch "main"')),
    "expected protected branch warning",
  );
  assert.ok(
    audit.warnings.some((w) => w.includes("Missing .gitattributes")),
    "expected missing .gitattributes warning",
  );

  const nonStrictIo = makeSilentIo();
  const nonStrictExit = runCli(["audit", dir], nonStrictIo.io);
  assert.equal(nonStrictExit, 0);

  const strictIo = makeSilentIo();
  const strictExit = runCli(["audit", dir, "--strict"], strictIo.io);
  assert.equal(strictExit, 1);

  const branchRes = checkBranchSafety(dir, false);
  assert.equal(branchRes.ok, false);
  assert.equal(branchRes.isProtected, true);
});

test("auditRepository passes --strict on clean chore branch with .gitattributes, README, and package.json", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarves-audit-clean-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  initFixtureRepo(dir, "chore/sample-clean");
  fs.writeFileSync(
    path.join(dir, ".gitattributes"),
    "*.ts linguist-language=TypeScript\n*.md linguist-documentation\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "README.md"),
    "# Clean Repo\n\nSee [Usage](#usage).\n\n## Usage\n\nRun `npm test`.\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify(
      {
        name: "sample-fixture",
        version: "1.0.0",
        type: "module",
        scripts: { test: "node --test" },
      },
      null,
      2,
    ),
    "utf8",
  );
  fs.writeFileSync(path.join(dir, "index.ts"), "export const x = 1;\n", "utf8");
  runGitChecked(dir, ["add", "."]);
  runGitChecked(dir, ["commit", "-m", "clean chore commit"]);

  const audit = auditRepository(dir);
  assert.equal(audit.passed, true);
  assert.equal(audit.warnings.length, 0);
  assert.equal(audit.errors.length, 0);
  assert.equal(audit.gitattributes.present, true);
  assert.equal(audit.gitattributes.linguistLanguageRules.length, 1);
  assert.equal(audit.packageJson.present, true);
  assert.equal(audit.packageJson.name, "sample-fixture");
  assert.equal(audit.packageJson.scripts.test, "node --test");

  const strictIo = makeSilentIo();
  const strictExit = runCli(["audit", dir, "--strict", "--json"], strictIo.io);
  assert.equal(strictExit, 0);
  const parsed = JSON.parse(strictIo.out.join("\n")) as { passed: boolean };
  assert.equal(parsed.passed, true);

  const choreCheck = checkBranchSafety(dir, true);
  assert.equal(choreCheck.ok, true);
  assert.equal(choreCheck.isValidChoreBranch, true);
});
