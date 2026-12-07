import fs from "node:fs";
import path from "node:path";
import type { MarkdownLinkIssue, MarkdownLinksResult } from "./types.ts";

interface ExtractedLink {
  text: string;
  target: string;
  line: number;
}

const IGNORED_DIRECTORIES = new Set([".git", "node_modules", "dist", "build"]);

function stripInlineMarkdownForHeading(raw: string): string {
  let text = raw.trim();
  // Remove trailing ATX closing hashes (e.g. "## Title ##")
  text = text.replace(/\s+#+\s*$/, "");
  // Convert markdown links/images [label](url) -> label
  text = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
  // Remove inline code backticks while preserving content
  text = text.replace(/`+([^`]*)`+/g, "$1");
  // Remove emphasis/strikethrough markers
  text = text.replace(/(\*\*|__|~~|\*|_)/g, "");
  return text.trim();
}

export function slugifyHeading(rawHeading: string): string {
  const cleaned = stripInlineMarkdownForHeading(rawHeading).toLowerCase();
  // Keep Unicode letters, Unicode digits, spaces, underscores, and hyphens; drop punctuation.
  const withoutPunct = cleaned.replace(/[^\p{L}\p{N}\s_-]/gu, "");
  // GitHub replaces each whitespace character with '-'
  return withoutPunct.replace(/\s/g, "-");
}

interface FenceState {
  char: "`" | "~";
  length: number;
}

function parseFenceDelimiter(line: string): FenceState | null {
  const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
  if (!match) {
    return null;
  }
  const marker = match[1];
  const char = marker[0] as "`" | "~";
  return { char, length: marker.length };
}

function isClosingFence(line: string, open: FenceState): boolean {
  const trimmed = line.trim();
  if (trimmed.length < open.length) {
    return false;
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== open.char) {
      return false;
    }
  }
  return true;
}

export function extractHeadingSlugs(markdown: string): Set<string> {
  const slugs = new Set<string>();
  const counts = new Map<string, number>();
  const lines = markdown.split(/\r?\n/);
  let activeFence: FenceState | null = null;

  for (const line of lines) {
    if (activeFence) {
      if (isClosingFence(line, activeFence)) {
        activeFence = null;
      }
      continue;
    }

    const fence = parseFenceDelimiter(line);
    if (fence) {
      activeFence = fence;
      continue;
    }

    const headingMatch = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*$/);
    if (!headingMatch) {
      continue;
    }

    const baseSlug = slugifyHeading(headingMatch[1]);
    if (baseSlug.length === 0) {
      continue;
    }

    const seen = counts.get(baseSlug) ?? 0;
    counts.set(baseSlug, seen + 1);
    const finalSlug = seen === 0 ? baseSlug : `${baseSlug}-${seen}`;
    slugs.add(finalSlug);
  }

  return slugs;
}

function stripInlineCodeSpans(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] === "`") {
      let tickCount = 0;
      while (i + tickCount < line.length && line[i + tickCount] === "`") {
        tickCount += 1;
      }
      const closer = "`".repeat(tickCount);
      const closeIndex = line.indexOf(closer, i + tickCount);
      if (closeIndex !== -1) {
        out += " ".repeat(closeIndex + tickCount - i);
        i = closeIndex + tickCount;
        continue;
      }
      out += line.slice(i, i + tickCount);
      i += tickCount;
      continue;
    }
    out += line[i];
    i += 1;
  }
  return out;
}

function parseLinkTarget(rawTarget: string): string {
  const trimmed = rawTarget.trim();
  if (trimmed.startsWith("<")) {
    const closeAngle = trimmed.indexOf(">");
    if (closeAngle !== -1) {
      return trimmed.slice(1, closeAngle).trim();
    }
  }
  // Drop optional Markdown title: path/to/file.md "title" or 'title'
  const titleMatch = trimmed.match(/^(\S+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?$/);
  return titleMatch ? titleMatch[1] : trimmed;
}

export function extractMarkdownLinks(markdown: string): ExtractedLink[] {
  const links: ExtractedLink[] = [];
  const lines = markdown.split(/\r?\n/);
  let activeFence: FenceState | null = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const lineNum = idx + 1;

    if (activeFence) {
      if (isClosingFence(line, activeFence)) {
        activeFence = null;
      }
      continue;
    }

    const fence = parseFenceDelimiter(line);
    if (fence) {
      activeFence = fence;
      continue;
    }

    const sanitized = stripInlineCodeSpans(line);
    const linkPattern = /(!?)\[([^\]]*)\]\(([^)]+)\)/g;
    let match: RegExpExecArray | null;
    while ((match = linkPattern.exec(sanitized)) !== null) {
      const text = match[2].trim();
      const target = parseLinkTarget(match[3]);
      if (target.length > 0) {
        links.push({ text, target, line: lineNum });
      }
    }
  }

  return links;
}

function collectMarkdownFiles(targetPath: string): string[] {
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    return [];
  }
  const stat = fs.statSync(resolved);
  if (stat.isFile()) {
    return [resolved];
  }

  const collected: string[] = [];
  const stack: string[] = [resolved];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) {
      continue;
    }
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) {
          stack.push(path.join(current, entry.name));
        }
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        collected.push(path.join(current, entry.name));
      }
    }
  }

  collected.sort((a, b) => a.localeCompare(b));
  return collected;
}

function isExternalScheme(target: string): boolean {
  return /^(https?:|mailto:|tel:|data:|javascript:)/i.test(target);
}

function decodeTargetComponent(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function checkMarkdownLinks(
  targetPath: string,
  rootDir?: string,
): MarkdownLinksResult {
  const resolvedTarget = path.resolve(targetPath);
  if (!fs.existsSync(resolvedTarget)) {
    return {
      scannedPath: resolvedTarget,
      filesChecked: 0,
      linksChecked: 0,
      valid: false,
      issues: [
        {
          file: resolvedTarget,
          line: 1,
          linkText: "",
          target: resolvedTarget,
          reason: "Target path does not exist",
        },
      ],
    };
  }

  const stat = fs.statSync(resolvedTarget);
  const effectiveRoot = rootDir
    ? path.resolve(rootDir)
    : stat.isDirectory()
      ? resolvedTarget
      : path.dirname(resolvedTarget);

  const files = collectMarkdownFiles(resolvedTarget);
  const headingCache = new Map<string, Set<string>>();
  const issues: MarkdownLinkIssue[] = [];
  let linksChecked = 0;

  const getHeadingsForFile = (filePath: string): Set<string> => {
    const cached = headingCache.get(filePath);
    if (cached) {
      return cached;
    }
    const content = fs.readFileSync(filePath, "utf8");
    const slugs = extractHeadingSlugs(content);
    headingCache.set(filePath, slugs);
    return slugs;
  };

  for (const file of files) {
    const content = fs.readFileSync(file, "utf8");
    // Prime cache for current file before link checks
    if (!headingCache.has(file)) {
      headingCache.set(file, extractHeadingSlugs(content));
    }

    const extracted = extractMarkdownLinks(content);
    for (const link of extracted) {
      if (isExternalScheme(link.target)) {
        continue;
      }

      linksChecked += 1;
      const hashIndex = link.target.indexOf("#");
      const rawPathPart =
        hashIndex === -1 ? link.target : link.target.slice(0, hashIndex);
      const rawAnchorPart =
        hashIndex === -1 ? null : link.target.slice(hashIndex + 1);

      const pathWithoutQuery = rawPathPart.split("?")[0];
      const decodedPath = decodeTargetComponent(pathWithoutQuery);
      const decodedAnchor =
        rawAnchorPart !== null
          ? decodeTargetComponent(rawAnchorPart).toLowerCase()
          : null;

      let destinationFile: string;
      if (decodedPath.length === 0) {
        destinationFile = file;
      } else if (decodedPath.startsWith("/")) {
        destinationFile = path.resolve(effectiveRoot, decodedPath.slice(1));
      } else {
        destinationFile = path.resolve(path.dirname(file), decodedPath);
      }

      if (!fs.existsSync(destinationFile)) {
        issues.push({
          file,
          line: link.line,
          linkText: link.text,
          target: link.target,
          reason: `Target path does not exist: ${destinationFile}`,
        });
        continue;
      }

      if (decodedAnchor !== null && decodedAnchor.length > 0) {
        const destStat = fs.statSync(destinationFile);
        if (destStat.isDirectory()) {
          issues.push({
            file,
            line: link.line,
            linkText: link.text,
            target: link.target,
            reason: `Cannot resolve heading anchor "#${decodedAnchor}" against directory ${destinationFile}`,
          });
          continue;
        }
        if (destinationFile.toLowerCase().endsWith(".md")) {
          const headings = getHeadingsForFile(destinationFile);
          if (!headings.has(decodedAnchor)) {
            issues.push({
              file,
              line: link.line,
              linkText: link.text,
              target: link.target,
              reason: `Heading anchor "#${decodedAnchor}" not found in ${path.basename(destinationFile)}`,
            });
          }
        }
      }
    }
  }

  return {
    scannedPath: resolvedTarget,
    filesChecked: files.length,
    linksChecked,
    valid: issues.length === 0,
    issues,
  };
}
