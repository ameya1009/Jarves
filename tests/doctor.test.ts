import assert from "node:assert/strict";
import test from "node:test";
import { formatDoctorText, probeTool, runDoctor } from "../src/doctor.ts";

test("probeTool detects node and git with real version strings", () => {
  const nodeResult = probeTool("node", ["--version"]);
  assert.equal(nodeResult.available, true);
  assert.equal(nodeResult.exitCode, 0);
  assert.equal(nodeResult.error, null);
  assert.match(nodeResult.version ?? "", /^v\d+\.\d+\.\d+/);

  const gitResult = probeTool("git", ["--version"]);
  assert.equal(gitResult.available, true);
  assert.equal(gitResult.exitCode, 0);
  assert.match(gitResult.version ?? "", /git version/i);
});

test("probeTool detects npm across platforms including Windows .cmd shims", () => {
  const npmResult = probeTool("npm", ["--version"]);
  assert.equal(npmResult.available, true);
  assert.equal(npmResult.exitCode, 0);
  assert.match(npmResult.version ?? "", /^\d+\.\d+\.\d+/);
});

test("probeTool reports unavailable status for nonexistent binary", () => {
  const missing = probeTool("__jarves_nonexistent_binary_999__", ["--version"]);
  assert.equal(missing.available, false);
  assert.equal(missing.version, null);
  assert.notEqual(missing.error, null);
});

test("runDoctor and formatDoctorText include probed tools", () => {
  const report = runDoctor([
    { name: "node", args: ["--version"] },
    { name: "git", args: ["--version"] },
    { name: "__jarves_missing_tool__", args: ["--version"] },
  ]);

  assert.equal(report.tools.length, 3);
  assert.equal(report.tools[0].available, true);
  assert.equal(report.tools[1].available, true);
  assert.equal(report.tools[2].available, false);

  const formatted = formatDoctorText(report);
  assert.match(formatted, /\[OK\]\s+node/);
  assert.match(formatted, /\[MISSING\]\s+__jarves_missing_tool__/);
});
