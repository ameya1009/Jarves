# Jarves

Zero-dependency Node.js (`>=24.0.0`, verified on `v26.14.0`) + TypeScript CLI assistant for developer and repository engineering workflows: toolchain diagnostics, git branch safety, Markdown local link & heading anchor verification, repository hygiene audits, and evidence-backed 4-column Markdown verification reporting.

## Requirements

- **Node.js `>=24.0.0`** (runs TypeScript `.ts` files natively via Node type-stripping with zero runtime npm dependencies)
- **Git** (`git` binary on `PATH` for repository/branch inspection)

## Architecture

- `src/types.ts` — Shared TypeScript interfaces for diagnostics, git summaries, Markdown link checks, repository audits, and verification reports.
- `src/doctor.ts` — Probes local developer & EDA binaries (`node`, `npm`, `git`, `tsc`, `python`, `iverilog`, `verilator`) via `spawnSync` (`shell: process.platform === "win32"` for Windows `.cmd` shims).
- `src/git.ts` — Read-only git inspection (`branch --show-current`, `status --porcelain`, `rev-list --count`, `log -n 5`) plus protected branch (`main`/`master`) and `chore/<task>` naming guards.
- `src/markdownLinks.ts` — Validates local file links and GitHub-style heading anchors (`#slug` with `-1`, `-2` duplicate suffixes) while skipping fenced code blocks (`` ``` `` / `~~~`) and inline `` `code` `` spans.
- `src/repoAudit.ts` — Audits git branch/status, `.gitattributes` Linguist rules, `README.md` link integrity, `package.json` metadata/scripts, and extension/byte distribution.
- `src/report.ts` — Executes explicit verification commands (`spawnSync(..., { shell: true })`), captures real stdout/stderr and exit code, and formats 4-column Markdown tables (`item | status | command run | real output`) with pipe (`|`) and newline escaping.
- `src/syntaxCheck.ts` — Verifies `.ts` source files with Node's native `stripTypeScriptTypes` (`mode: "strip"`) to catch syntax errors and non-erasable TypeScript constructs with zero external dependencies.
- `src/cli.ts` — CLI entrypoint (`doctor`, `audit`, `check-links`, `check-branch`, `verify`).

## Usage

```bash
node src/cli.ts doctor [--json]
node src/cli.ts audit [dir] [--json] [--strict]
node src/cli.ts check-links <path> [--json]
node src/cli.ts check-branch [dir] [--require-chore] [--json]
node src/cli.ts verify --label <name> --cmd <command> [--cwd <dir>] [--json]
```

## Verification

```bash
npm run check:syntax
npm test
```

`Jarves` intentionally ships with zero npm dependencies (`tsc` is not bundled); `npm run check:syntax` validates Node `>=24` TypeScript strip-type syntax natively rather than performing full `tsc` static typechecking (which requires an external `tsc` binary).
