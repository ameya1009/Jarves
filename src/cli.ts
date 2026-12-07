import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatDoctorText, runDoctor } from "./doctor.ts";
import { checkBranchSafety } from "./git.ts";
import { checkMarkdownLinks } from "./markdownLinks.ts";
import { auditRepository, formatAuditText } from "./repoAudit.ts";
import { renderMarkdownReport, runVerificationCommand } from "./report.ts";

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const DEFAULT_IO: CliIo = {
  stdout: (text: string) => process.stdout.write(`${text}\n`),
  stderr: (text: string) => process.stderr.write(`${text}\n`),
};

export function printHelp(): string {
  return [
    "Jarves CLI — Developer & Repository Workflow Assistant",
    "",
    "Usage:",
    "  jarves doctor [--json]",
    "  jarves audit [dir] [--json] [--strict]",
    "  jarves check-links <path> [--json]",
    "  jarves check-branch [dir] [--require-chore] [--json]",
    "  jarves verify --label <name> --cmd <command> [--cwd <dir>] [--json]",
    "  jarves --help",
  ].join("\n");
}

function getFlagValue(
  args: string[],
  flagName: string,
): { value: string | null; rest: string[]; missingValue: boolean } {
  const rest: string[] = [];
  let value: string | null = null;
  let missingValue = false;

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === flagName) {
      if (i + 1 >= args.length) {
        missingValue = true;
      } else {
        value = args[i + 1];
        i += 1;
      }
    } else if (token.startsWith(`${flagName}=`)) {
      value = token.slice(flagName.length + 1);
      if (value.length === 0) {
        missingValue = true;
      }
    } else {
      rest.push(token);
    }
  }

  return { value, rest, missingValue };
}

export function runCli(argv: string[], io: CliIo = DEFAULT_IO): number {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    io.stdout(printHelp());
    return 0;
  }

  const [subcommand, ...rawArgs] = argv;
  const asJson = rawArgs.includes("--json");
  const filteredArgs = rawArgs.filter((arg) => arg !== "--json");

  if (subcommand === "doctor") {
    const unknown = filteredArgs.filter((arg) => arg.startsWith("-"));
    if (unknown.length > 0) {
      io.stderr(`Unknown option(s) for doctor: ${unknown.join(", ")}`);
      return 1;
    }
    const report = runDoctor();
    if (asJson) {
      io.stdout(JSON.stringify(report, null, 2));
    } else {
      io.stdout(formatDoctorText(report));
    }
    return 0;
  }

  if (subcommand === "audit") {
    const strict = filteredArgs.includes("--strict");
    const positional = filteredArgs.filter((arg) => arg !== "--strict");
    const unknown = positional.filter((arg) => arg.startsWith("-"));
    if (unknown.length > 0) {
      io.stderr(`Unknown option(s) for audit: ${unknown.join(", ")}`);
      return 1;
    }
    const targetDir = positional[0] ?? process.cwd();
    const result = auditRepository(targetDir);
    if (asJson) {
      io.stdout(JSON.stringify(result, null, 2));
    } else {
      io.stdout(formatAuditText(result));
    }
    if (!result.passed) {
      return 1;
    }
    if (strict && result.warnings.length > 0) {
      return 1;
    }
    return 0;
  }

  if (subcommand === "check-links") {
    const unknown = filteredArgs.filter((arg) => arg.startsWith("-"));
    if (unknown.length > 0) {
      io.stderr(`Unknown option(s) for check-links: ${unknown.join(", ")}`);
      return 1;
    }
    const targetPath = filteredArgs[0];
    if (!targetPath) {
      io.stderr("Missing required <path> argument for check-links");
      return 1;
    }
    const result = checkMarkdownLinks(targetPath);
    if (asJson) {
      io.stdout(JSON.stringify(result, null, 2));
    } else if (result.valid) {
      io.stdout(
        `OK: checked ${result.filesChecked} file(s) and ${result.linksChecked} local link(s); 0 issues`,
      );
    } else {
      const lines = [
        `FAIL: found ${result.issues.length} broken link(s) across ${result.filesChecked} file(s):`,
      ];
      for (const issue of result.issues) {
        lines.push(
          `  ${issue.file}:${issue.line} -> ${issue.target} (${issue.reason})`,
        );
      }
      io.stderr(lines.join("\n"));
    }
    return result.valid ? 0 : 1;
  }

  if (subcommand === "check-branch") {
    const requireChore = filteredArgs.includes("--require-chore");
    const positional = filteredArgs.filter((arg) => arg !== "--require-chore");
    const unknown = positional.filter((arg) => arg.startsWith("-"));
    if (unknown.length > 0) {
      io.stderr(`Unknown option(s) for check-branch: ${unknown.join(", ")}`);
      return 1;
    }
    const targetDir = positional[0] ?? process.cwd();
    const result = checkBranchSafety(targetDir, requireChore);
    if (asJson) {
      io.stdout(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      io.stdout(`OK: ${result.reason}`);
    } else {
      io.stderr(`FAIL: ${result.reason}`);
    }
    return result.ok ? 0 : 1;
  }

  if (subcommand === "verify") {
    const labelParsed = getFlagValue(filteredArgs, "--label");
    const cmdParsed = getFlagValue(labelParsed.rest, "--cmd");
    const cwdParsed = getFlagValue(cmdParsed.rest, "--cwd");

    if (
      labelParsed.missingValue ||
      cmdParsed.missingValue ||
      cwdParsed.missingValue
    ) {
      io.stderr("verify flags --label, --cmd, and --cwd require a value");
      return 1;
    }
    if (cwdParsed.rest.length > 0) {
      io.stderr(`Unexpected argument(s) for verify: ${cwdParsed.rest.join(", ")}`);
      return 1;
    }
    if (!labelParsed.value || !cmdParsed.value) {
      io.stderr("verify requires both --label <name> and --cmd <command>");
      return 1;
    }

    const res = runVerificationCommand({
      label: labelParsed.value,
      cmd: cmdParsed.value,
      cwd: cwdParsed.value ?? process.cwd(),
    });

    if (asJson) {
      io.stdout(JSON.stringify(res, null, 2));
    } else {
      io.stdout(
        renderMarkdownReport([
          {
            item: res.item,
            status: res.status,
            commandRun: res.commandRun,
            realOutput: res.realOutput,
          },
        ]),
      );
    }
    return res.exitCode === 0 ? 0 : 1;
  }

  io.stderr(`Unknown command: ${subcommand}\n\n${printHelp()}`);
  return 1;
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
  const code = runCli(process.argv.slice(2));
  process.exitCode = code;
}
