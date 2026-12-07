import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  checkMarkdownLinks,
  extractHeadingSlugs,
  slugifyHeading,
} from "../src/markdownLinks.ts";

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("slugifyHeading and extractHeadingSlugs handle GitHub anchors and duplicates", () => {
  assert.equal(slugifyHeading("Step 1: Local Setup!"), "step-1-local-setup");
  assert.equal(slugifyHeading("`cli` & **API** Overview"), "cli--api-overview");

  const md = [
    "# Intro",
    "## Repeat Section",
    "## Repeat Section",
    "## Repeat Section",
    "```markdown",
    "# Heading Inside Code Fence",
    "```",
  ].join("\n");

  const slugs = extractHeadingSlugs(md);
  assert.equal(slugs.has("intro"), true);
  assert.equal(slugs.has("repeat-section"), true);
  assert.equal(slugs.has("repeat-section-1"), true);
  assert.equal(slugs.has("repeat-section-2"), true);
  assert.equal(slugs.has("heading-inside-code-fence"), false);
});

test("checkMarkdownLinks passes valid local links and ignores fenced/inline code and external URLs", (t) => {
  const dir = makeTempDir("jarves-links-ok-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.mkdirSync(path.join(dir, "docs"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "docs", "guide.md"),
    [
      "# Guide",
      "",
      "## Step 1: Setup",
      "",
      "## Step 1: Setup",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(dir, "README.md"),
    [
      "# Project Title",
      "",
      "See [Setup](docs/guide.md#step-1-setup) and [Second](docs/guide.md#step-1-setup-1).",
      "Also [Local Heading](#project-title), [Web](https://example.com/404), and [Mail](mailto:dev@example.com).",
      "Inline code `[fake](does-not-exist.md)` must be ignored.",
      "",
      "```markdown",
      "[also-ignored](missing-in-fence.md)",
      "```",
      "",
      "~~~md",
      "[tilde-ignored](missing-in-tilde.md#nope)",
      "~~~",
    ].join("\n"),
    "utf8",
  );

  const result = checkMarkdownLinks(dir);
  assert.equal(result.valid, true);
  assert.equal(result.filesChecked, 2);
  assert.equal(result.linksChecked, 3);
  assert.equal(result.issues.length, 0);
});

test("checkMarkdownLinks reports missing files and broken anchors with exact line numbers", (t) => {
  const dir = makeTempDir("jarves-links-fail-");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(path.join(dir, "other.md"), "# Valid Target\n", "utf8");
  const readmePath = path.join(dir, "README.md");
  fs.writeFileSync(
    readmePath,
    [
      "# Top",
      "Line 2 is clean.",
      "Broken file link: [Missing](missing.md)",
      "Broken local anchor: [Bad](#nonexistent-anchor)",
      "Broken cross-file anchor: [OtherBad](other.md#wrong-heading)",
    ].join("\n"),
    "utf8",
  );

  const result = checkMarkdownLinks(readmePath, dir);
  assert.equal(result.valid, false);
  assert.equal(result.issues.length, 3);
  assert.equal(result.issues[0].line, 3);
  assert.equal(result.issues[0].target, "missing.md");
  assert.equal(result.issues[1].line, 4);
  assert.equal(result.issues[1].target, "#nonexistent-anchor");
  assert.equal(result.issues[2].line, 5);
  assert.equal(result.issues[2].target, "other.md#wrong-heading");
});
