# Spec: Autonomous Subagent Spec & PR Reviews in SDD Workflow

**GitHub Issue**: None
**Status**: 🟢 Completed

## 🎯 Objective

Integrate two mandatory, independent subagent review gates into the `svg-to-video` Spec-Driven Development (SDD) workflow—a **Subagent Spec Review** before requesting human kickoff approval, and a **Subagent PR Review** before handing over completed work for GitHub review—across `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md`.

## 🛠 Technical Strategy

- **Reference Pattern**: Adopt a dual subagent review protocol across `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md` while preserving `svg-to-video`'s existing domain mandates (CLI/MCP/Web Studio architecture, Bake & Clean / WebCodecs / Workers, Security & Sandboxing, State Atomicity & UI/CSS Hygiene, Documentation & SEO Pre-Flight, `main` branch, and immediate PR creation handshake).
- **Subagent Spec Review (`🟠 Pending`)**:
  - Mandatory fresh-context read-only `invoke_subagent` review (never self-review inline) before presenting the spec for human kickoff approval and opening/updating the PR.
  - Dynamic `svg-to-video`-specific persona selection (Senior Node.js & Systems Engineer, Senior Frontend & WebCodecs Engineer, Staff Full-Stack Architect, Principal DevEx Engineer).
  - Tiered feedback (`🔴 Blockers`, `🟡 Recommendations`, `💡 Suggestions`) and explicit verdict (`🟢 Approved` / `🟡 Approved with Recommendations` / `🔴 Needs Revision`) recorded under `## 🕵️ Subagent Spec Review` with persona and subagent conversation ID.
- **Subagent PR Review (`🔵 In Progress` ➔ `🟡 To be reviewed`)**:
  - Mandatory fresh-context read-only `invoke_subagent` review of `git diff main` after implementation, docs/SEO audits, and verification tests pass, strictly before marking `🟡 To be reviewed` and requesting human review.
  - Audits scope/spec alignment, runtime safety/memory/security (`execFileSync`, type guards, temp-dir cleanup, `ImageBitmap`/Worker/Puppeteer lifecycle, CSS hygiene, hermetic tests), and documentation/SEO synchronization.
  - Records persona, subagent conversation ID, findings, and verdict (`🟢 Ready for Human Review` / `🔴 Action Required`) under `## 🕵️ Subagent PR Review`, plus PR template verdict summary.
- **CI Completion Gate**: Reinforce waiting for green CI (`gh pr checks <PR-number> --watch`) alongside human approval before merging into `main`.

## 🕵️ Subagent Spec Review

_Bootstrapped directly from user request to establish the dual subagent review workflow._

## ✅ Task List

- [x] **Branch & Spec Initialization**
  - [x] Create `docs/sdd-subagent-reviews` branch from `main`
  - [x] Create `specs/pending/sdd-subagent-reviews.md`
- [x] **SDD Protocol & Template Updates**
  - [x] Update `AGENTS.md` with mandatory Subagent Spec Review, dynamic persona matrix, tiered feedback, Subagent PR Review before `🟡 To be reviewed`, and updated lifecycle table
  - [x] Update `CONTRIBUTING.md` SDD Protocol steps and PR workflow to match `AGENTS.md`
  - [x] Update `specs/template.md` with `## 🕵️ Subagent Spec Review`, `## 🕵️ Subagent PR Review`, and review-gate checklist items
  - [x] Create `.github/pull_request_template.md` with Subagent PR Review Verdict, Verification Evidence, and Proposed Release Notes structure
- [x] **Verification & Subagent PR Review**
  - [x] Run `npm run check:fast` (lint, Prettier format check, TypeScript check)
  - [x] Run independent Subagent PR Review on `git diff main` and record verdict below
  - [x] Mark spec `🟡 To be reviewed`, commit, push, and open PR via `gh pr create`

## 🧪 Verification Plan

- [x] Fast Quality Check: `npm run check:fast`
- [x] Consistency Audit: Verify `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md` share identical status names, review gates, section headings, and branch/PR rules.
- [x] Subagent PR Review: Fresh-context read-only `invoke_subagent` audit of `git diff main`.

## 🕵️ Subagent PR Review

_Reviewed by: Principal DevEx Engineer (`1bbad742-3548-4248-a0c0-6fa40bdf87fa`)_

### 🎯 Scope & Diff Verification

- Confirmed diff is strictly scoped to `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, `.github/pull_request_template.md`, and `specs/pending/sdd-subagent-reviews.md`, with zero stray code changes or packaging impact.
- Confirmed status definitions, branch patterns (`feat/*`, `fix/*`, `docs/*`), target branch (`main`), review gates, and CI checks (`gh pr checks <PR-number> --watch`) are synchronized across all SDD documents and `GEMINI.md`.

### 🛡️ Runtime Safety, Memory & Security

- Not applicable (documentation & workflow specification PR); verified `npm run check:fast` (`eslint` across root and `web`, `prettier --check .`, `tsc --noEmit` across root and `web`) passes with exit code `0`.

### 📝 Documentation, Security & SEO Audit

- Verified `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md` align with `svg-to-video` domain mandates (`execFileSync`, Puppeteer/temp-dir cleanup, WebCodecs/`ImageBitmap.close()`, Bake & Clean, `shared/` contracts, CSS hygiene, SEO/Security pre-flight) and contain zero external repo or `master` references.

### 🔍 Findings

- Initial review flagged two `🔴 Action Required` items (`CONTRIBUTING.md` Step 6 -> Step 7 reference, external repo reference in spec) and recommendations on `gh pr create` template alignment and PR review severity tiers; all resolved and re-verified clean.

### 🚦 Verdict

- 🟢 Ready for Human Review

## 📝 Change Log

- 2026-12-06: Initial spec created to establish dual subagent review gates in `svg-to-video`.
- 2026-12-06: Completed SDD updates, resolved subagent PR review findings, re-verified `npm run check:fast`, and marked `🟡 To be reviewed`.
- 2026-12-06: Approved by human developer; bumped version to `0.44.3` and archived spec to `specs/completed/sdd-subagent-reviews.md`.
