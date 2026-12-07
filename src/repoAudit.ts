import fs from "node:fs";
import path from "node:path";
import { inspectGitRepo, isProtectedBranch } from "./git.ts";
import { checkMarkdownLinks } from "./markdownLinks.ts";
import type {
  ExtensionBreakdown,
  GitattributesInfo,
  PackageJsonSummary,
  RepoAuditResult,
} from "./types.ts";

const IGNORED_WALK_DIRS = new Set([".git", "node_modules", "dist", "coverage"]);

function parseGitattributes(dir: string): GitattributesInfo {
  const attrPath = path.join(dir, ".gitattributes");
  if (!fs.existsSync(attrPath)) {
    return {
      present: false,
      path: null,
      rulesCount: 0,
      linguistLanguageRules: [],
      linguistDocumentationRules: [],
      linguistGeneratedRules: [],
      linguistVendoredRules: [],
    };
  }

  const content = fs.readFileSync(attrPath, "utf8");
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  const linguistLanguageRules: string[] = [];
  const linguistDocumentationRules: string[] = [];
  const linguistGeneratedRules: string[] = [];
  const linguistVendoredRules: string[] = [];

  for (const line of lines) {
    if (line.includes("linguist-language=")) {
      linguistLanguageRules.push(line);
    }
    if (line.includes("linguist-documentation")) {
      linguistDocumentationRules.push(line);
    }
    if (line.includes("linguist-generated")) {
      linguistGeneratedRules.push(line);
    }
    if (line.includes("linguist-vendored")) {
      linguistVendoredRules.push(line);
    }
  }

  return {
    present: true,
    path: attrPath,
    rulesCount: lines.length,
    linguistLanguageRules,
    linguistDocumentationRules,
    linguistGeneratedRules,
    linguistVendoredRules,
  };
}

function parsePackageJson(dir: string): PackageJsonSummary {
  const pkgPath = path.join(dir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    return {
      present: false,
      name: null,
      version: null,
      type: null,
      engines: {},
      scripts: {},
      dependencyCount: 0,
      devDependencyCount: 0,
      parseError: null,
    };
  }

  try {
    const raw = fs.readFileSync(pkgPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    const toStringRecord = (val: unknown): Record<string, string> => {
      if (!val || typeof val !== "object" || Array.isArray(val)) {
        return {};
      }
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (typeof v === "string") {
          out[k] = v;
        }
      }
      return out;
    };

    const countKeys = (val: unknown): number =>
      val && typeof val === "object" && !Array.isArray(val)
        ? Object.keys(val).length
        : 0;

    return {
      present: true,
      name: typeof parsed.name === "string" ? parsed.name : null,
      version: typeof parsed.version === "string" ? parsed.version : null,
      type: typeof parsed.type === "string" ? parsed.type : null,
      engines: toStringRecord(parsed.engines),
      scripts: toStringRecord(parsed.scripts),
      dependencyCount: countKeys(parsed.dependencies),
      devDependencyCount: countKeys(parsed.devDependencies),
      parseError: null,
    };
  } catch (err) {
    return {
      present: true,
      name: null,
      version: null,
      type: null,
      engines: {},
      scripts: {},
      dependencyCount: 0,
      devDependencyCount: 0,
      parseError: err instanceof Error ? err.message : String(err),
    };
  }
}

function collectExtensionBreakdown(dir: string): {
  totalFiles: number;
  totalBytes: number;
  extensions: ExtensionBreakdown[];
} {
  const map = new Map<string, { files: number; bytes: number }>();
  let totalFiles = 0;
  let totalBytes = 0;
  const stack: string[] = [dir];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_WALK_DIRS.has(entry.name)) {
          stack.push(path.join(current, entry.name));
        }
      } else if (entry.isFile()) {
        const fullPath = path.join(current, entry.name);
        const stat = fs.statSync(fullPath);
        const ext = path.extname(entry.name).toLowerCase() || "(no-ext)";
        const prev = map.get(ext) ?? { files: 0, bytes: 0 };
        prev.files += 1;
        prev.bytes += stat.size;
        map.set(ext, prev);
        totalFiles += 1;
        totalBytes += stat.size;
      }
    }
  }

  const extensions: ExtensionBreakdown[] = Array.from(map.entries())
    .map(([extension, data]) => ({
      extension,
      files: data.files,
      bytes: data.bytes,
    }))
    .sort((a, b) => b.bytes - a.bytes || b.files - a.files || a.extension.localeCompare(b.extension));

  return { totalFiles, totalBytes, extensions };
}

export function auditRepository(dir: string): RepoAuditResult {
  const resolvedDir = path.resolve(dir);
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    return {
      dir: resolvedDir,
      exists: false,
      git: inspectGitRepo(resolvedDir),
      gitattributes: parseGitattributes(resolvedDir),
      readmePresent: false,
      readmePath: null,
      markdownLinks: null,
      packageJson: parsePackageJson(resolvedDir),
      totalFiles: 0,
      totalBytes: 0,
      extensions: [],
      warnings,
      errors: [`Directory does not exist or is not a directory: ${resolvedDir}`],
      passed: false,
    };
  }

  const git = inspectGitRepo(resolvedDir);
  if (!git.isRepo) {
    warnings.push("Directory is not a git repository");
  } else {
    if (isProtectedBranch(git.branch)) {
      warnings.push(
        `Protected branch "${git.branch}" is checked out; switch to a chore/<task> branch`,
      );
    }
    if (git.isDetached) {
      warnings.push("Git HEAD is detached");
    }
    if (!git.isClean) {
      warnings.push(
        `Working tree has ${git.dirtyFiles.length} uncommitted change(s)`,
      );
    }
  }

  const gitattributes = parseGitattributes(resolvedDir);
  if (!gitattributes.present) {
    warnings.push("Missing .gitattributes file for Linguist language classification");
  } else if (
    gitattributes.linguistLanguageRules.length === 0 &&
    gitattributes.linguistDocumentationRules.length === 0 &&
    gitattributes.linguistGeneratedRules.length === 0 &&
    gitattributes.linguistVendoredRules.length === 0
  ) {
    warnings.push(".gitattributes is present but defines no linguist-* rules");
  }

  const readmePath = path.join(resolvedDir, "README.md");
  const readmePresent = fs.existsSync(readmePath);
  let markdownLinks = null;
  if (!readmePresent) {
    warnings.push("Missing README.md");
  } else {
    markdownLinks = checkMarkdownLinks(readmePath, resolvedDir);
    if (!markdownLinks.valid) {
      for (const issue of markdownLinks.issues) {
        errors.push(
          `Broken README link at ${path.basename(issue.file)}:${issue.line} (${issue.target}): ${issue.reason}`,
        );
      }
    }
  }

  const packageJson = parsePackageJson(resolvedDir);
  if (packageJson.present && packageJson.parseError) {
    errors.push(`Invalid package.json: ${packageJson.parseError}`);
  }

  const breakdown = collectExtensionBreakdown(resolvedDir);

  return {
    dir: resolvedDir,
    exists: true,
    git,
    gitattributes,
    readmePresent,
    readmePath: readmePresent ? readmePath : null,
    markdownLinks,
    packageJson,
    totalFiles: breakdown.totalFiles,
    totalBytes: breakdown.totalBytes,
    extensions: breakdown.extensions,
    warnings,
    errors,
    passed: errors.length === 0,
  };
}

export function formatAuditText(result: RepoAuditResult): string {
  const lines: string[] = [`Jarves Repository Audit: ${result.dir}`];

  if (!result.exists) {
    lines.push(`  [ERROR] ${result.errors[0] ?? "Target directory missing"}`);
    return lines.join("\n");
  }

  lines.push(
    `  Git: ${result.git.isRepo ? `branch=${result.git.branch ?? "(detached)"}, clean=${result.git.isClean}, commits=${result.git.commitCount}` : "not a git repo"}`,
  );
  lines.push(
    `  .gitattributes: ${result.gitattributes.present ? `present (${result.gitattributes.rulesCount} rules)` : "missing"}`,
  );
  lines.push(
    `  README.md: ${result.readmePresent ? (result.markdownLinks?.valid ? `present (${result.markdownLinks.linksChecked} local links valid)` : `present (${result.markdownLinks?.issues.length ?? 0} broken link(s))`) : "missing"}`,
  );
  lines.push(
    `  package.json: ${result.packageJson.present ? `${result.packageJson.name ?? "(unnamed)"} scripts=[${Object.keys(result.packageJson.scripts).join(", ")}]` : "not present"}`,
  );
  lines.push(
    `  Files: ${result.totalFiles} files, ${result.totalBytes} bytes`,
  );

  if (result.extensions.length > 0) {
    const top = result.extensions
      .slice(0, 6)
      .map((ext) => `${ext.extension}:${ext.files}(${ext.bytes}B)`)
      .join(", ");
    lines.push(`  Extensions: ${top}`);
  }

  if (result.warnings.length > 0) {
    lines.push("  Warnings:");
    for (const w of result.warnings) {
      lines.push(`    - ${w}`);
    }
  }
  if (result.errors.length > 0) {
    lines.push("  Errors:");
    for (const e of result.errors) {
      lines.push(`    - ${e}`);
    }
  }

  return lines.join("\n");
}
