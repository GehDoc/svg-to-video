# Spec: External Contributor Workflow & SDD Scope Clarification

**GitHub Issue**: _None (follow-up from [Issue #348](https://github.com/GehDoc/svg-to-video/issues/348))_
**Status**: 🟢 Completed

## 🎯 Objective

Clarify when Spec-Driven Development (SDD) is required versus when small fixes can go directly to a Pull Request, and clearly separate maintainer/AI-agent responsibilities (subagent reviews, version bumps, spec archival, and external surface sync) from external contributor expectations across `CONTRIBUTING.md`, `.github/pull_request_template.md`, `specs/template.md`, `README.md`, `AGENTS.md`, and `GEMINI.md`.

## 🛠 Technical Strategy

- **Core Surfaces**: Repository contributor documentation, PR template, and spec template (`CONTRIBUTING.md`, `.github/pull_request_template.md`, `specs/template.md`, `README.md`, `AGENTS.md`, `GEMINI.md`).
- **Architecture & Process Design**:
  1. **Two-Tier Contribution Threshold in `CONTRIBUTING.md`**:
     - Define an explicit **Small Fixes & Hardening (Fast Path)** for isolated bug fixes, CI/workflow tweaks, test coverage additions, and documentation fixes that do not alter public contracts (`shared/`, CLI flags, MCP schemas), rendering/sanitization architecture, output formats, or dependencies. These can proceed directly via a fork PR referencing the issue (no `specs/pending/` file required).
     - Keep **Spec-Driven Development (SDD)** mandatory for new features, format additions, UI/UX redesigns, security/sandbox changes, dependency changes, and multi-surface refactors.
  2. **Separate Contributor vs. Maintainer/Agent Responsibilities**:
     - Explicitly mark `Subagent Spec Review`, `Subagent PR Review`, `Subagent Security Review`, version bumps, `specs/completed/` archival, release notes, and external surface sync (GitHub metadata, Docker Hub, HuggingFace Space) as maintainer / project-agent responsibilities.
     - Clarify that external contributors drafting a spec only need to fill Objective, Technical Strategy, Task List, and Verification Plan, and can mark maintainer-only PR template fields as `N/A`.
  3. **Conventional Commit & Branch Parity**:
     - Add `ci` to the Conventional Commits PR title table and `ci/` / `chore/` to branch prefixes, and document the standard fork-based PR workflow alongside maintainer `gh pr create` usage.
  4. **PR Template & Entry-Point Alignment**:
     - Add brief HTML guidance comments in `.github/pull_request_template.md` indicating `N/A` is acceptable for `Spec File` (when using the fast path) and for `Subagent PR Review Verdict`, `Subagent Security Review Verdict`, and `Proposed Release Notes`, plus a matching guidance comment at the top of `specs/template.md` for external SDD authors.
     - Align `README.md` (`## 🤝 Contributing`), `CONTRIBUTING.md` (`Starting with an AI Agent`), `AGENTS.md`, and `GEMINI.md` so they do not imply every 5-line fix by an external contributor requires a full SDD spec PR, while keeping strict internal AI-collaborator SDD mandates intact.

## 🕵️ Subagent Spec Review

_Skipped inline spec-only PR roundtrip per user directive to draft and implement improvements directly in a `main`-based worktree and run an independent Documentation Specialist review on the resulting changes._

## ✅ Task List

- [x] **Worktree & Spec Initialization**
  - [x] Create `docs/external-contributor-workflow` worktree from `main`
  - [x] Draft specification in `specs/pending/external-contributor-workflow.md`
- [x] **Contribution Process & Template Updates**
  - [x] Update `CONTRIBUTING.md` (fast-path vs. SDD threshold, contributor vs. maintainer responsibilities, `ci` type/branch guidance, fork workflow, PR template `N/A` guidance)
  - [x] Update `.github/pull_request_template.md` and `specs/template.md` (non-blocking `N/A` guidance for external contributors while keeping template sections intact)
  - [x] Update `README.md` (`## 🤝 Contributing`), `AGENTS.md`, and `GEMINI.md` (cross-reference external contributor fast path without relaxing internal AI-collaborator SDD rules)
- [x] **Verification & Documentation Specialist Review**
  - [x] Verify formatting and links across modified Markdown files (`prettier --check`)
  - [x] Spawn independent read-only Documentation Specialist subagent to review the full diff against `main`
  - [x] Record findings under `## 🕵️ Subagent PR Review` and resolve any blocking feedback

## 🧪 Verification Plan

- [x] Formatting check via Prettier on all modified files
- [x] Verify `web/scripts/generate-seo-data.ts` compatibility (`README.md` `<!-- seo:* -->` markers untouched)
- [x] Independent Documentation Specialist subagent review on `git diff main`

## 🕵️ Subagent PR Review

_Reviewed by: Documentation Specialist (`84227158-34bd-4ce9-91dd-7115f07aff60`)_

### 🎯 Scope & Diff Verification

- Verified `CONTRIBUTING.md`, `.github/pull_request_template.md`, `README.md`, `AGENTS.md`, `GEMINI.md`, and `specs/pending/external-contributor-workflow.md` against `main` with all `README.md` `<!-- seo:* -->` markers and `CONTRIBUTING.md` navigation/heading anchors intact.

### 🔍 Findings & Resolution

- **🔴 Action Required (Resolved)**: `GEMINI.md` still contained an unconditional `specs/pending/` mandate that contradicted the new fast path; scoped it to maintainer/project AI collaborator sessions and linked `CONTRIBUTING.md#external-contributor-fast-path`.
- **🟡 Recommendations (Resolved)**: Updated `AGENTS.md` to cover external AI-assisted fork contributors and `ci/`/`chore/` branch prefixes, clarified `Spec File` `N/A` and Step 6 `(Maintainers / Project Agents)` ownership in `CONTRIBUTING.md`, and completed spec checklists.
- **💡 Suggestions**: Moved `<a id="external-contributor-fast-path"></a>` beneath its `###` subheading and removed line-number coupling in this spec.

### 🚦 Verdict

- **🟢 Ready for Human Review** (after resolving all blocking and recommended findings; verified on re-check).

## 📝 Change Log

- _2026-12-23: Initial spec drafted following triage of Issue #348._
- _2026-12-23: Addressed `DocumentationSpecialist` (`84227158-34bd-4ce9-91dd-7115f07aff60`) review findings (`GEMINI.md`, `AGENTS.md`, `CONTRIBUTING.md`) and marked `🟡 To be reviewed`._
- _2026-12-23: Added inline external-contributor guidance comment to `specs/template.md` per maintainer approval._
- _2026-12-23: Approved, bumped version to `0.49.13`, and archived spec to `specs/completed/external-contributor-workflow.md`._
