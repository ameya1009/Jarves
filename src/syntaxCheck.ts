import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "coverage"]);

export interface SyntaxCheckIssue {
  file: string;
  reason: string;
}

export interface SyntaxCheckResult {
  filesChecked: number;
  valid: boolean;
  issues: SyntaxCheckIssue[];
}

function collectTsFiles(targetPaths: string[]): { files: string[]; issues: SyntaxCheckIssue[] } {
  const seenFiles = new Set<string>();
  const issues: SyntaxCheckIssue[] = [];

  for (const rawTarget of targetPaths) {
    const resolved = path.resolve(rawTarget);
    if (!fs.existsSync(resolved)) {
      issues.push({
        file: resolved,
        reason: `Target path does not exist: ${resolved}`,
      });
      continue;
    }

    const stat = fs.statSync(resolved);
    if (stat.isFile()) {
      if (resolved.endsWith(".ts")) {
        seenFiles.add(resolved);
      } else {
        issues.push({
          file: resolved,
          reason: `Target file is not a TypeScript (.ts) file: ${resolved}`,
        });
      }
      continue;
    }

    const stack: string[] = [resolved];
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) {
        continue;
      }
      const entries = fs.readdirSync(current, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!IGNORED_DIRS.has(entry.name)) {
            stack.push(path.join(current, entry.name));
          }
        } else if (entry.isFile() && entry.name.endsWith(".ts")) {
          seenFiles.add(path.join(current, entry.name));
        }
      }
    }
  }

  const files = Array.from(seenFiles).sort((a, b) => a.localeCompare(b));
  return { files, issues };
}

export function checkTypeScriptSource(source: string, fileLabel: string): SyntaxCheckIssue | null {
  try {
    stripTypeScriptTypes(source, { mode: "strip" });
    return null;
  } catch (err) {
    return {
      file: fileLabel,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export function checkTypeScriptPaths(targetPaths: string[]): SyntaxCheckResult {
  if (targetPaths.length === 0) {
    return {
      filesChecked: 0,
      valid: false,
      issues: [{ file: ".", reason: "At least one TypeScript file or directory must be provided" }],
    };
  }

  const { files, issues } = collectTsFiles(targetPaths);
  if (files.length === 0 && issues.length === 0) {
    issues.push({
      file: path.resolve(targetPaths[0]),
      reason: "No TypeScript (.ts) files found in target path(s)",
    });
  }
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const issue = checkTypeScriptSource(source, file);
    if (issue) {
      issues.push(issue);
    }
  }

  return {
    filesChecked: files.length,
    valid: issues.length === 0,
    issues,
  };
}

function isExecutedDirectly(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  try {
    const entry = fs.realpathSync(process.argv[1]);
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return path.resolve(entry) === path.resolve(self);
  } catch {
    return false;
  }
}

if (isExecutedDirectly()) {
  const targets = process.argv.slice(2);
  const effectiveTargets = targets.length > 0 ? targets : ["src", "tests"];
  const result = checkTypeScriptPaths(effectiveTargets);
  if (result.valid) {
    process.stdout.write(
      `OK: verified ${result.filesChecked} TypeScript file(s) with Node strip-types; 0 syntax errors\n`,
    );
    process.exitCode = 0;
  } else {
    process.stderr.write(
      `FAIL: ${result.issues.length} syntax/strip-types issue(s) across ${result.filesChecked} file(s):\n`,
    );
    for (const issue of result.issues) {
      process.stderr.write(`  ${issue.file}: ${issue.reason}\n`);
    }
    process.exitCode = 1;
  }
}
