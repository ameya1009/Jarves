export interface ToolProbeSpec {
  name: string;
  args: string[];
  required?: boolean;
}

export interface ToolProbeResult {
  name: string;
  command: string;
  available: boolean;
  version: string | null;
  exitCode: number | null;
  error: string | null;
  durationMs: number;
}

export interface DoctorReport {
  timestamp: string;
  platform: string;
  nodeVersion: string;
  tools: ToolProbeResult[];
}

export interface GitStatusSummary {
  isRepo: boolean;
  rootDir: string | null;
  branch: string | null;
  isDetached: boolean;
  isClean: boolean;
  dirtyFiles: string[];
  commitCount: number;
  unbornHead: boolean;
  recentCommits: string[];
  error: string | null;
}

export interface BranchCheckResult {
  dir: string;
  isRepo: boolean;
  branch: string | null;
  isProtected: boolean;
  isValidChoreBranch: boolean;
  requireChore: boolean;
  ok: boolean;
  reason: string;
}

export interface MarkdownLinkIssue {
  file: string;
  line: number;
  linkText: string;
  target: string;
  reason: string;
}

export interface MarkdownLinksResult {
  scannedPath: string;
  filesChecked: number;
  linksChecked: number;
  valid: boolean;
  issues: MarkdownLinkIssue[];
}

export interface GitattributesInfo {
  present: boolean;
  path: string | null;
  rulesCount: number;
  linguistLanguageRules: string[];
  linguistDocumentationRules: string[];
  linguistGeneratedRules: string[];
  linguistVendoredRules: string[];
}

export interface PackageJsonSummary {
  present: boolean;
  name: string | null;
  version: string | null;
  type: string | null;
  engines: Record<string, string>;
  scripts: Record<string, string>;
  dependencyCount: number;
  devDependencyCount: number;
  parseError: string | null;
}

export interface ExtensionBreakdown {
  extension: string;
  files: number;
  bytes: number;
}

export interface RepoAuditResult {
  dir: string;
  exists: boolean;
  git: GitStatusSummary;
  gitattributes: GitattributesInfo;
  readmePresent: boolean;
  readmePath: string | null;
  markdownLinks: MarkdownLinksResult | null;
  packageJson: PackageJsonSummary;
  totalFiles: number;
  totalBytes: number;
  extensions: ExtensionBreakdown[];
  warnings: string[];
  errors: string[];
  passed: boolean;
}

export type ReportStatus = "done" | "partial" | "not done";

export interface VerifyCommandInput {
  label: string;
  cmd: string;
  cwd?: string;
  timeoutMs?: number;
}

export interface VerifyCommandResult {
  item: string;
  status: ReportStatus;
  commandRun: string;
  cwd: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  realOutput: string;
  durationMs: number;
  timedOut: boolean;
}

export interface ReportRow {
  item: string;
  status: ReportStatus;
  commandRun: string;
  realOutput: string;
}
