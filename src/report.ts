import { spawnSync } from "node:child_process";
import path from "node:path";
import type {
  ReportRow,
  VerifyCommandInput,
  VerifyCommandResult,
} from "./types.ts";

export function escapeMarkdownCell(value: string): string {
  const normalized = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (normalized.length === 0) {
    return "(empty)";
  }
  return normalized.replace(/\|/g, "\\|").replace(/\n/g, "<br>");
}

export function runVerificationCommand(
  input: VerifyCommandInput,
): VerifyCommandResult {
  const cwd = path.resolve(input.cwd ?? process.cwd());
  const timeoutMs = input.timeoutMs ?? 60_000;
  const startedAt = Date.now();

  const res = spawnSync(input.cmd, {
    cwd,
    shell: true,
    encoding: "utf8",
    timeout: timeoutMs,
    windowsHide: true,
  });

  const durationMs = Date.now() - startedAt;
  const stdout = typeof res.stdout === "string" ? res.stdout : "";
  const stderr = typeof res.stderr === "string" ? res.stderr : "";
  const timedOut =
    res.error !== undefined &&
    "code" in res.error &&
    res.error.code === "ETIMEDOUT";

  const exitCode =
    typeof res.status === "number" ? res.status : res.error ? 1 : 0;

  const outputParts: string[] = [];
  if (stdout.trim().length > 0) {
    outputParts.push(stdout.trimEnd());
  }
  if (stderr.trim().length > 0) {
    outputParts.push(stderr.trimEnd());
  }
  if (res.error && outputParts.length === 0) {
    outputParts.push(res.error.message);
  }
  const realOutput =
    outputParts.length > 0
      ? outputParts.join("\n")
      : `(no output, exit code ${exitCode})`;

  return {
    item: input.label,
    status: exitCode === 0 ? "done" : "not done",
    commandRun: input.cmd,
    cwd,
    exitCode,
    stdout,
    stderr,
    realOutput,
    durationMs,
    timedOut,
  };
}

export function renderMarkdownReport(rows: ReportRow[]): string {
  const lines: string[] = [
    "| item | status | command run | real output |",
    "| :--- | :--- | :--- | :--- |",
  ];

  for (const row of rows) {
    const item = escapeMarkdownCell(row.item);
    const status = escapeMarkdownCell(row.status);
    const commandRun = escapeMarkdownCell(row.commandRun);
    const realOutput = escapeMarkdownCell(row.realOutput);
    lines.push(`| ${item} | ${status} | ${commandRun} | ${realOutput} |`);
  }

  return lines.join("\n");
}
