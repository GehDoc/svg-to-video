# Spec: SDD Scope Proportionality & Optionality Guardrails

**Status**: 🟡 To be reviewed _(Initiated directly per maintainer instruction following PR #368 retrospective.)_

## 🎯 Objective

Strengthen `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md` to prevent PR diff bloat (over-engineering / speculative hardening) and prevent internal invariants or empty collections from being declared as optional (`?:`), and run comprehensive reviews across both all-purpose and agentic documentation.

## 🛠 Technical Strategy

- **Scope Budget & Non-Goals**:
  - Strictly updates process, guideline, and documentation Markdown/text files (`AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, `.github/pull_request_template.md`, `README.md`, `web/public/llms.txt`, `skills/svg-to-video/SKILL.md`) with zero runtime source, dependency, or behavior changes.
- **Process Changes**:
  1. `CONTRIBUTING.md`: Tighten `Interface & Optionality Discipline` (ban `?:` on internal types to avoid updating call sites, ban `?:` on collection return fields when `[]` fits, ban redundant `??`/`?.`/`= DEFAULT` on required invariants, add `<a id="...">` anchors, sync SDD/SEO checklists) and add `Scope Proportionality, DRY & YAGNI`.
  2. `specs/template.md` & `.github/pull_request_template.md`: Add `Scope Budget & Non-Goals` and scope/optionality hygiene pre-flight checkboxes covering both SDD specs and fast-path PRs.
  3. `AGENTS.md`: Instruct Spec/PR reviewers to audit `?:` fields and flag diff bloat/unreachable branches; add explicit `🟡`/`💡` YAGNI triage rules; scope `Subagent Security Review` to trust boundaries (excluding pure internal output muxers or test-only helpers).
  4. `README.md`, `web/public/llms.txt`, `skills/svg-to-video/SKILL.md`: Add `#license` anchor, complete `docs/CLI.md` & `SKILL.md` references in `llms.txt`, and clarify `inspect_svg_animation` + Docker `--hosted` mode in `SKILL.md`.

## 🕵️ Subagent Spec Review

_Independent dual documentation reviews conducted via spawned read-only subagents (`bb7a09ba-48e7-4078-8389-8bd2162ead0d` & `4279daf6-6a67-4fc0-a74d-4b79b88f6bf0`). Both initially returned `🔴 Needs Revision`; all `🔴` and `🟡` findings plus selected `💡` fixes were subsequently applied:_

- **All-Purpose Documentation Reviewer** (`bb7a09ba-48e7-4078-8389-8bd2162ead0d`):
  - `🔴` Fixed missing `<a id="interface--optionality-discipline"></a>` (and added `<a id="scope-proportionality-dry--yagni"></a>`) in `CONTRIBUTING.md` and `<a id="license"></a>` in `README.md`.
  - `🟡` Fixed `web/public/llms.txt` omissions (`docs/CLI.md`, `skills/svg-to-video/SKILL.md`) and refined README/metadata wording; updated `CONTRIBUTING.md` drift (`tests/mcp*.spec.ts`, `X.Y.Z.tgz`, `web/src/app/sitemap.ts`, `web/public/robots.txt`, full `mcp.json` env vars, line 16 duplicate `and`).
  - `💡` Clarified `Avoid Speculative Config Bags` (`Partial<T>` in test factories allowed) and cited `shared/dimensionUtils.ts` / `shared/formatCapabilities.ts`.
- **Agentic Target Documentation Reviewer** (`4279daf6-6a67-4fc0-a74d-4b79b88f6bf0`):
  - `🔴` Added missing `<a id="interface--optionality-discipline"></a>` / `<a id="scope-proportionality-dry--yagni"></a>` anchors in `CONTRIBUTING.md`; added explicit YAGNI triage on `🟡`/`💡` items in `AGENTS.md` Directive 7 (and `CONTRIBUTING.md` Step 6); aligned Security Review boundary wording uniformly across `AGENTS.md` Directives 2 & 7, `CONTRIBUTING.md` Step 6, and `specs/template.md`.
  - `🟡` Banned redundant consumer `??`/`?.`/`= DEFAULT` on internal invariants across `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md`; added `MAX_TOTAL_FRAMES` to `specs/template.md`; covered fast-path PRs in `.github/pull_request_template.md`; recommended `inspect_svg_animation` first and documented Docker `--hosted` mode in `skills/svg-to-video/SKILL.md`; synced `CONTRIBUTING.md` Step 3 persona list and `mcp.json` env vars.

## ✅ Task List

- [x] **Update Core SDD & Contributor Guidelines**
  - [x] Update `CONTRIBUTING.md` (`Interface & Optionality Discipline` & `Scope Proportionality, DRY & YAGNI`)
  - [x] Update `specs/template.md` (`Scope Budget & Non-Goals` & pre-flight checks)
  - [x] Update `AGENTS.md` (Directives 2 & 7: `?:` audit, YAGNI/triage rules, scoped Security Review trigger)
  - [x] Update `.github/pull_request_template.md` (scope & optionality hygiene checklist)
- [x] **Dual Independent Documentation Reviews**
  - [x] All-Purpose Documentation Review (`bb7a09ba-48e7-4078-8389-8bd2162ead0d`)
  - [x] Agentic Target Documentation Review (`4279daf6-6a67-4fc0-a74d-4b79b88f6bf0`)
- [x] **Apply Review Findings & Verify**
  - [x] Address actionable documentation findings across `CONTRIBUTING.md`, `AGENTS.md`, `specs/template.md`, `.github/pull_request_template.md`, `README.md`, `web/public/llms.txt`, and `skills/svg-to-video/SKILL.md`
  - [x] Run `npm run format:fix && npm run check:fast` and `npx vitest run --dir web scripts/generate-seo-data.test.ts`

## 🧪 Verification Plan

- [x] `npm run check:fast` (Prettier, ESLint, TypeScript + SEO AST build verification)
- [x] `npx vitest run --dir web scripts/generate-seo-data.test.ts` (8/8 passed)

## 🕵️ Subagent PR Review

- **Reviewer Persona**: Principal DevEx & Documentation Reviewer (`3220d01e-9b87-4c2b-b4aa-1896035f7dff`)
- **Verdict**: `🟢 Ready for Human Review`
- **Findings & Resolution**:
  - `🔴 Action Required`: None.
  - `🟡 Recommendations`: Updated `skills/svg-to-video/SKILL.md` Docker SSE guidance to reference `inputContent` (noting `svgContent` as the deprecated alias) matching `src/mcp.ts` and Option A.
  - `💡 Suggestions`: Added `unless they cross a trust boundary` in `specs/template.md` for verbatim parity with `AGENTS.md` and `CONTRIBUTING.md`; skipped optional `mcp:sse` note per YAGNI (existing `mcp` / `--mcp` line already covers SSE Docker usage).
