import { spawnSync } from "node:child_process";
import type {
  DoctorReport,
  ToolProbeResult,
  ToolProbeSpec,
} from "./types.ts";

export const DEFAULT_TOOL_PROBES: ToolProbeSpec[] = [
  { name: "node", args: ["--version"], required: true },
  { name: "npm", args: ["--version"], required: true },
  { name: "git", args: ["--version"], required: true },
  { name: "tsc", args: ["--version"], required: false },
  { name: "python", args: ["--version"], required: false },
  { name: "iverilog", args: ["-V"], required: false },
  { name: "verilator", args: ["--version"], required: false },
];

function extractFirstLine(text: string): string | null {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.length > 0 ? lines[0] : null;
}

export function probeTool(
  name: string,
  args: string[] = ["--version"],
  timeoutMs: number = 5000,
): ToolProbeResult {
  const startedAt = Date.now();
  const command = [name, ...args].join(" ").trim();
  const useShell = process.platform === "win32";

  const result = useShell
    ? spawnSync(command, {
        encoding: "utf8",
        timeout: timeoutMs,
        shell: true,
        windowsHide: true,
      })
    : spawnSync(name, args, {
        encoding: "utf8",
        timeout: timeoutMs,
        shell: false,
        windowsHide: true,
      });

  const durationMs = Date.now() - startedAt;
  const stdout = typeof result.stdout === "string" ? result.stdout : "";
  const stderr = typeof result.stderr === "string" ? result.stderr : "";
  const combined = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n");

  if (result.error) {
    return {
      name,
      command,
      available: false,
      version: null,
      exitCode: result.status ?? null,
      error: result.error.message,
      durationMs,
    };
  }

  if (result.status !== 0) {
    const errDetail =
      extractFirstLine(stderr) ??
      extractFirstLine(stdout) ??
      `Exited with status ${String(result.status)}`;
    return {
      name,
      command,
      available: false,
      version: null,
      exitCode: result.status,
      error: errDetail,
      durationMs,
    };
  }

  return {
    name,
    command,
    available: true,
    version: extractFirstLine(combined) ?? "available",
    exitCode: 0,
    error: null,
    durationMs,
  };
}

export function runDoctor(
  specs: ToolProbeSpec[] = DEFAULT_TOOL_PROBES,
  timeoutMs: number = 5000,
): DoctorReport {
  const tools = specs.map((spec) => probeTool(spec.name, spec.args, timeoutMs));
  return {
    timestamp: new Date().toISOString(),
    platform: `${process.platform}/${process.arch}`,
    nodeVersion: process.version,
    tools,
  };
}

export function formatDoctorText(report: DoctorReport): string {
  const lines: string[] = [
    `Jarves Toolchain Doctor (${report.platform}, Node ${report.nodeVersion})`,
    "",
  ];
  for (const tool of report.tools) {
    const badge = tool.available ? "[OK]" : "[MISSING]";
    const detail = tool.available
      ? (tool.version ?? "available")
      : (tool.error ?? "not found");
    lines.push(
      `  ${badge.padEnd(9)} ${tool.name.padEnd(11)} ${detail} (${tool.durationMs}ms)`,
    );
  }
  return lines.join("\n");
}
