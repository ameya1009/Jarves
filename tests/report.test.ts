import assert from "node:assert/strict";
import test from "node:test";
import { runCli } from "../src/cli.ts";
import {
  escapeMarkdownCell,
  renderMarkdownReport,
  runVerificationCommand,
} from "../src/report.ts";

test("runVerificationCommand captures passing output and escapes pipes/newlines in Markdown report", () => {
  const cmd = `node -e "console.log('line1|pipe'); console.log('line2')"`;
  const result = runVerificationCommand({
    label: "pipe-and-multiline-test",
    cmd,
  });

  assert.equal(result.exitCode, 0);
  assert.equal(result.status, "done");
  assert.match(result.realOutput, /line1\|pipe/);
  assert.match(result.realOutput, /line2/);

  const table = renderMarkdownReport([
    {
      item: "check|item",
      status: result.status,
      commandRun: result.commandRun,
      realOutput: result.realOutput,
    },
  ]);

  const rows = table.split("\n");
  assert.equal(rows.length, 3);
  assert.match(rows[0], /^\| item \| status \| command run \| real output \|$/);
  assert.ok(rows[2].includes("check\\|item"));
  assert.ok(rows[2].includes("line1\\|pipe<br>line2"));
  assert.equal(escapeMarkdownCell("  a|b\r\nc  "), "a\\|b<br>c");
});

test("runVerificationCommand captures non-zero exit code and stderr on failing command", () => {
  const cmd = `node -e "console.error('intentional_failure'); process.exit(3)"`;
  const result = runVerificationCommand({
    label: "failing-command",
    cmd,
  });

  assert.equal(result.exitCode, 3);
  assert.equal(result.status, "not done");
  assert.match(result.stderr, /intentional_failure/);
  assert.match(result.realOutput, /intentional_failure/);
});

test("cli verify propagates exit code and outputs 4-column Markdown table", () => {
  const outPass: string[] = [];
  const errPass: string[] = [];
  const passCode = runCli(
    ["verify", "--label", "node-ok", "--cmd", `node -e "console.log('ok_token')"`],
    {
      stdout: (t) => outPass.push(t),
      stderr: (t) => errPass.push(t),
    },
  );
  assert.equal(passCode, 0);
  assert.match(outPass.join("\n"), /\| node-ok \| done \|/);
  assert.match(outPass.join("\n"), /ok_token/);

  const outFail: string[] = [];
  const errFail: string[] = [];
  const failCode = runCli(
    ["verify", "--label", "node-fail", "--cmd", `node -e "console.error('bad_token'); process.exit(1)"`],
    {
      stdout: (t) => outFail.push(t),
      stderr: (t) => errFail.push(t),
    },
  );
  assert.equal(failCode, 1);
  assert.match(outFail.join("\n"), /\| node-fail \| not done \|/);
  assert.match(outFail.join("\n"), /bad_token/);
});
