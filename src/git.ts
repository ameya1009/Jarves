import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { BranchCheckResult, GitStatusSummary } from "./types.ts";

const PROTECTED_BRANCHES = new Set(["main", "master"]);
const CHORE_BRANCH_PATTERN = /^chore\/[a-z0-9][a-z0-9._-]*$/;

export function isProtectedBranch(branch: string | null | undefined): boolean {
  if (!branch) {
    return false;
  }
  return PROTECTED_BRANCHES.has(branch.trim());
}

export function validateChoreBranchName(
  branch: string | null | undefined,
): boolean {
  if (!branch) {
    return false;
  }
  return CHORE_BRANCH_PATTERN.test(branch.trim());
}

function runGit(
  cwd: string,
  args: string[],
  timeoutMs: number = 5000,
): { ok: boolean; status: number | null; stdout: string; stderr: string } {
  const res = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
    windowsHide: true,
  });

  if (res.error) {
    return {
      ok: false,
      status: res.status ?? null,
      stdout: "",
      stderr: res.error.message,
    };
  }

  return {
    ok: res.status === 0,
    status: res.status,
    stdout: typeof res.stdout === "string" ? res.stdout : "",
    stderr: typeof res.stderr === "string" ? res.stderr : "",
  };
}

export function inspectGitRepo(dir: string): GitStatusSummary {
  const resolvedDir = path.resolve(dir);
  if (!fs.existsSync(resolvedDir)) {
    return {
      isRepo: false,
      rootDir: null,
      branch: null,
      isDetached: false,
      isClean: false,
      dirtyFiles: [],
      commitCount: 0,
      unbornHead: false,
      recentCommits: [],
      error: `Directory does not exist: ${resolvedDir}`,
    };
  }

  const inside = runGit(resolvedDir, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok || inside.stdout.trim() !== "true") {
    return {
      isRepo: false,
      rootDir: null,
      branch: null,
      isDetached: false,
      isClean: false,
      dirtyFiles: [],
      commitCount: 0,
      unbornHead: false,
      recentCommits: [],
      error: inside.stderr.trim() || "Not a git repository",
    };
  }

  const rootRes = runGit(resolvedDir, ["rev-parse", "--show-toplevel"]);
  const rootDir = rootRes.ok ? path.resolve(rootRes.stdout.trim()) : resolvedDir;

  const branchRes = runGit(resolvedDir, ["branch", "--show-current"]);
  let branch: string | null = branchRes.ok ? branchRes.stdout.trim() : null;
  let isDetached = false;

  if (!branch) {
    // Either detached HEAD or unborn HEAD on initial branch.
    const symRef = runGit(resolvedDir, ["symbolic-ref", "--short", "HEAD"]);
    if (symRef.ok && symRef.stdout.trim().length > 0) {
      branch = symRef.stdout.trim();
    } else {
      isDetached = true;
      branch = null;
    }
  }

  const statusRes = runGit(resolvedDir, ["status", "--porcelain"]);
  const dirtyFiles = statusRes.ok
    ? statusRes.stdout
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter((line) => line.length > 0)
    : [];

  const countRes = runGit(resolvedDir, ["rev-list", "--count", "HEAD"]);
  let commitCount = 0;
  let unbornHead = false;
  if (countRes.ok) {
    const parsed = Number.parseInt(countRes.stdout.trim(), 10);
    commitCount = Number.isNaN(parsed) ? 0 : parsed;
  } else {
    unbornHead = true;
  }

  const logRes = unbornHead
    ? { ok: false, stdout: "" }
    : runGit(resolvedDir, ["log", "-n", "5", "--oneline"]);
  const recentCommits = logRes.ok
    ? logRes.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
    : [];

  return {
    isRepo: true,
    rootDir,
    branch,
    isDetached,
    isClean: dirtyFiles.length === 0,
    dirtyFiles,
    commitCount,
    unbornHead,
    recentCommits,
    error: null,
  };
}

export function checkBranchSafety(
  dir: string,
  requireChore: boolean = false,
): BranchCheckResult {
  const resolvedDir = path.resolve(dir);
  const summary = inspectGitRepo(resolvedDir);

  if (!summary.isRepo) {
    return {
      dir: resolvedDir,
      isRepo: false,
      branch: null,
      isProtected: false,
      isValidChoreBranch: false,
      requireChore,
      ok: false,
      reason: summary.error ?? "Not a git repository",
    };
  }

  if (summary.isDetached || !summary.branch) {
    return {
      dir: resolvedDir,
      isRepo: true,
      branch: null,
      isProtected: false,
      isValidChoreBranch: false,
      requireChore,
      ok: false,
      reason: "HEAD is detached; checkout a named branch",
    };
  }

  const isProtected = isProtectedBranch(summary.branch);
  const isValidChoreBranch = validateChoreBranchName(summary.branch);

  if (isProtected) {
    return {
      dir: resolvedDir,
      isRepo: true,
      branch: summary.branch,
      isProtected: true,
      isValidChoreBranch,
      requireChore,
      ok: false,
      reason: `Branch "${summary.branch}" is protected; switch to a chore/<task> branch`,
    };
  }

  if (requireChore && !isValidChoreBranch) {
    return {
      dir: resolvedDir,
      isRepo: true,
      branch: summary.branch,
      isProtected: false,
      isValidChoreBranch: false,
      requireChore: true,
      ok: false,
      reason: `Branch "${summary.branch}" does not match required chore/<task> naming`,
    };
  }

  return {
    dir: resolvedDir,
    isRepo: true,
    branch: summary.branch,
    isProtected: false,
    isValidChoreBranch,
    requireChore,
    ok: true,
    reason: `Branch "${summary.branch}" passed safety check`,
  };
}
