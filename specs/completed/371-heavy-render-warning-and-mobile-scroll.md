# Spec: 371 - Heavy-Render Warnings & Mobile Export Scroll

**GitHub Issue**: [#371](https://github.com/GehDoc/svg-to-video/issues/371)
**Status**: 🟢 Completed

## 🎯 Objective

Integrate heavy-render warnings (high resolution and long duration combinations) with existing Web Studio source notices into a single `5. Warnings` section in `ConfigPanel` (with a quick-jump icon button next to Export), remove redundant warning panels from `ProgressOverlay` and Section 1, keep mobile export actions sticky across all states, and automatically scroll the mobile viewport to bring `#studio-monitor` cleanly into view when starting a conversion.

## 🛠 Technical Strategy

- **Core Technologies**: React 19, TypeScript, SCSS, Vitest, Playwright
- **Architecture**: Serverless Web Studio UI (`web/src/`)
- **Key Dependencies**: None (uses existing Web Studio state, `ConfigPanel`, `MonitorPanel`, `RenderingView`, `ProgressOverlay`)
- **Scope Budget & Non-Goals**:
  - Target files:
    - `web/src/utils/renderWarnings.ts` + `web/src/utils/renderWarnings.test.ts` (pure orthogonal warning evaluator for `sourceWarnings`, `long-duration`, and `heavy-workload`: suppresses `<= 1080p` `heavy-workload` when `long-duration` already applies, weights `<= 1080p` checks by pixel-frame workload or high FPS `> 30`, and tailors advice strictly to actionable controls—never suggesting `1080p/720p` when `<= 720p` or lowering FPS when `<= 30fps`)
    - `web/src/components/ConfigPanel.tsx` & `ConfigPanel.scss` (consolidate all warnings into a single non-scrolling `5. Warnings` `<section id="studio-warnings">` with `<StickyHeader as="h2">5. Warnings</StickyHeader>` when `warnings.length > 0`, add a warning jump icon button beside the primary Export button in `.render-actions` that scrolls `#studio-warnings` into view on click, and keep `.render-actions` sticky across all states on mobile `<= 1024px`)
    - `web/src/components/MonitorPanel.tsx` & `MonitorPanel.scss` (add `id="studio-monitor"` anchor with mobile `scroll-margin-top` so auto-scroll clears both `.site-header` and sticky `.render-actions`)
    - `web/src/components/RenderingView.tsx`, `ProgressOverlay.tsx`, `ProgressOverlay.scss` (no duplicate warning panels inside `ProgressOverlay`; keep single-line `.status-text` truncation)
    - `web/src/components/Studio.tsx` & `web/src/index.scss` (compute unified warnings via `evaluateRenderWarnings`, pass required `warnings` prop to `ConfigPanel` only, and drive mobile scroll-to-preview from `:root { --layout-mode: desktop | mobile }` synced to `$mobile-breakpoint`)
    - Existing callers, stories, and tests updated explicitly (`ConfigPanel.test.tsx`, `ConfigPanel.stories.tsx`, `ProgressOverlay.stories.tsx`, `RenderingView.stories.tsx`, `Studio.spec.tsx`, `web/tests/smoke.spec.ts`, `web/tests/svg-fidelity.spec.ts`)
  - Explicit non-goals:
    - No worker fallback, `MediaBunnyEngine` probe parity, `formatRenderError`, or Umami schema changes (covered separately in `#372`).
    - No hard-blocking of user exports via new validation limits (existing `MAX_DURATION_SECONDS`, `MAX_CANVAS_DIMENSION`, `MAX_CANVAS_PIXELS`, `MAX_TOTAL_FRAMES` remain the hard bounds; warnings are strictly informational).
    - No changes to CLI/MCP pipelines or `shared/` contracts.
    - No `WarningNoticeBox` multi-variant wrapper or `svg-high-fidelity` capture warning.
- **State Architecture & Source of Truth**:
  - Pure derived `useMemo` computation in `Studio.tsx` via `evaluateRenderWarnings(...)` taking required fields (`sourceWarnings: readonly string[]`, `width: number`, `height: number`, `duration: number`, `hold: number`, `fps: number`) and always returning `readonly RenderWarningItem[]` (`[]` when none)—no duplicated warning state in `useStudioState`.
  - Minimal `RenderWarningItem` shape: `{ id: string; message: string }` (single visual severity backed by `--warning-border` / `--warning-text`, per YAGNI).
  - Required `warnings: readonly RenderWarningItem[]` prop on `ConfigPanelProps` (no `?:` / `?? []`), with `MonitorPanel`, `RenderingView`, and `ProgressOverlay` free of redundant warning props.
- **UI, Interaction & Motion Budget**:
  - **Single Warning Surface & Navigation**: All warnings render once inside `ConfigPanel`'s `5. Warnings` section (`id="studio-warnings"`, `role="status"`, `aria-label="Warnings"`) using `<StickyHeader as="h2">5. Warnings</StickyHeader>` outside any inner scroll container (normal flow list, no `max-height` clipping). When `warnings.length > 0`, a compact warning jump button (`FaExclamationTriangle` + count) sits next to the Export button inside `.render-actions` and smoothly scrolls `#studio-warnings` into view on click (respecting `prefers-reduced-motion`).
  - **Layout stability & Mobile Sticky Parity**: `ProgressOverlay` no longer houses a warning box that shrinks `.monitor-wrapper` at `1280×720`; `.status-text` uses single-line truncation (`min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`). On `<= 1024px`, `.render-actions` stays `position: sticky` across all states (idle, rendering, and success) with `StickyHeader` elevation enabled in all states, while `#studio-monitor` uses mobile `scroll-margin-top` so `scrollIntoView` clears both `.site-header` and sticky `.render-actions`.
  - **CSS hygiene**: Zero `!important`, zero inline styles, semantic tokens (`--warning-border`, `--warning-text`, `--bg`, `--panel`) and `$mobile-breakpoint` (`1024px`).

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend UI/UX & Accessibility Designer-Engineer (`cd7f2173-1062-4f23-8cda-7e09ca6c776c`)_

### 🎯 Architecture & Strategy Assessment

- Evaluated target components (`Studio.tsx`, `ConfigPanel`, `MonitorPanel`, `RenderingView`, `ProgressOverlay`, `Header.scss`, `index.scss`, `_breakpoints.scss`) for responsive geometry, vertical fold budgets, accessibility live regions, and `CONTRIBUTING.md` interface/optionality rules.

### 🔍 Identified Blindspots, Findings & YAGNI Triage

- 🔴 **Blocker 1 — Mobile sticky `.render-actions` occlusion & `scroll-margin-top` double-stack:** `Adopted` — unstick `.render-actions.is-locked` on mobile and rely solely on `html`'s existing `scroll-padding-top`.
- 🔴 **Blocker 2 — Desktop 720p fold budget:** `Adopted` — cap `ProgressOverlay` warnings at `max-height: 5rem` with internal scroll.
- 🔴 **Blocker 3 — Duplicate `role="status"` & `ConfigPanel` placement:** `Adopted` — `role="status"` in `ConfigPanel` (source notices in `#studio-source`, heavy-render notices in `.config-content` above `.render-actions`), `role="note"` in `ProgressOverlay`.
- 🔴 **Blocker 4 — Lottie false positive & required `warnings` prop / drop `severity`:** `Adopted` — gate `high-fidelity` warnings on `inputFormat === 'svg'`, require `warnings` across all components/stories/tests, drop `severity`.
- 🟡 **Recommendation 1 — Sync `.input-warning` on `#duration`/`#hold` for `duration + hold > 300`:** `Adopted`.
- 🟡 **Recommendation 2 — Explicit `prefers-reduced-motion` check via `rAF` + `.status-text` truncation:** `Adopted`.
- 🟡 **Recommendation 3 — Shared `@mixin warning-notice-box` in `_mixins.scss`:** `Adopted`.
- 💡 **Suggestion 1 — Add `WithWarnings` stories across 3 Storybook files:** `Skipped (YAGNI)` — existing stories only need `warnings: []` for the required prop contract; light/dark verification will inspect rendered Web Studio views directly.
- 💡 **Suggestion 2 — Dedicated mobile scroll handling for early `<ErrorView>` transition:** `Skipped (YAGNI)` — `.error-container` is `position: fixed; inset: 0`, so unconditional scroll on export start is sufficient without extra error-scroll state/tests.

### 🚦 Verdict

- 🔴 **Needs Revision** ➔ **All blockers & proportional recommendations incorporated; optional `💡` suggestions pruned per YAGNI.**

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above and resolve all blockers in spec
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Warning Evaluator**
  - [x] Implement pure `evaluateRenderWarnings()` in `web/src/utils/renderWarnings.ts` covering:
    - Existing `sourceWarnings` (SVG SMIL / Lottie validation notices)
    - Long total duration (`duration + hold > 300s`)
    - Heavy browser workload (high resolution / high frame count), recommending `1080p`/`720p`, lower FPS, or CLI/Docker
  - [x] Remove `svg-high-fidelity` warning and unused `inputFormat`/`captureMethod` parameters from `evaluateRenderWarnings()` and update `web/src/utils/renderWarnings.test.ts`
  - [x] Rationalize `heavy-workload` rules to avoid redundant `long-duration` overlap and tailor FPS/resolution advice to active dimensions and frame rate
- [x] **UI Integration (Single Section `5. Warnings` + Export Jump Button)**
  - [x] Remove `WarningNoticeBox` and remove warning displays from Section `1. Source` and `ProgressOverlay` (`MonitorPanel`, `RenderingView`, `ProgressOverlay` drop `warnings` prop)
  - [x] Render all warnings in a single non-scrolling `5. Warnings` section (`#studio-warnings`, `<StickyHeader as="h2">5. Warnings</StickyHeader>`, `<div role="status" aria-label="Warnings">` wrapping `<ul>`) at the bottom of `.config-content` when `warnings.length > 0`
  - [x] Add a warning jump icon button (`FaExclamationTriangle` + count) beside the primary Export button in `.render-actions` that scrolls `#studio-warnings` into view on click
  - [x] Update all callers, stories, and tests explicitly
- [x] **Mobile Auto-Scroll & Sticky Parity**
  - [x] Add `id="studio-monitor"` on `MonitorPanel`
  - [x] Keep `.render-actions` sticky across all states (idle, rendering, success) on `@media (max-width: $mobile-breakpoint)` (remove `is-locked { position: static }` and `StickyHeader` `disabled={isRenderingOrSuccess}`), and add mobile `scroll-margin-top: 4.75rem` on `#studio-monitor` so auto-scroll clears both `.site-header` and sticky `.render-actions`
  - [x] In `Studio.tsx` `handleStartRender`, schedule `requestAnimationFrame` scroll to `#studio-monitor` when CSS `--layout-mode` is `mobile`, respecting `prefers-reduced-motion`
  - [x] Verify mobile sticky behavior, scroll-to-preview, and jump-to-warnings in `Studio.spec.tsx` and `web/tests/smoke.spec.ts` (plus visual/responsive screenshots across desktop & mobile)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity, optionality discipline, CSS hygiene, and layout stability verified
  - [x] `npm run check:fast` and affected unit/visual/web tests passing cleanly
- [x] **Subagent PR & UI/UX Reviews and Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent subagent UI/UX review (desktop & mobile light/dark screenshots)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend PR Reviewer (`56d4853d-f30a-4828-a099-f23b55fe99c1`; prior passes `61802c0c-bfa9-463c-a6d7-72047dfedd2a`, `dc5b7f80-6578-4c21-987f-cf21ddf617b4`)_

### Findings & YAGNI Triage

- 🔴 **Action Required**: None.
- 🟡 **Recommendation 1 — Sync spec task checkbox & handover metadata**: `Adopted` — marked completed and recorded review verdict below.
- 🟡 **Recommendation 2 — Explicit `canLowerResolution && !canLowerFps` assertion in `renderWarnings.test.ts`**: `Adopted` (`1920x1080 @ 24fps 100s` case added); skipped redundant boundary micro-permutations per YAGNI.
- 💡 **Suggestions**: None.

### 🚦 Verdict

- 🟢 **Ready for Human Review** — Verified across `npm run check:fast` and `npm run test:unit -w web`.

## 🎨 Subagent UI/UX Review

_Reviewed by: Senior Frontend UI/UX & Accessibility Designer-Engineer (`6205239d-2c47-4ab8-8f88-2a990d0d0c6f`; prior pass `3cefa203-b08a-4c0c-a5ea-3ed953e4cd43`)_

### Findings & YAGNI Triage

- 🔴 **Action Required 1 — Mobile `#studio-monitor` auto-scroll occluded by sticky `.render-actions`**: `Adopted` — raised mobile `#studio-monitor` `scroll-margin-top` to `4.75rem` (`MonitorPanel.scss`); verified via Playwright metrics (`headerBottom: 48`, `actionsBottom: 127.1px`, `monitorTop: 127.1px`) and `mobile-light-rendering-sticky.png`.
- 🟡 **Recommendation 1 — Mobile `.render-export-btn` and `.render-warnings-jump-btn` `>= 44px` touch target height**: `Adopted` — added `min-height: 44px` on `.render-warnings-jump-btn` and mobile `.render-actions .btn--primary` (`ConfigPanel.scss`).
- 🟡 **Recommendation 2 — Sticky `.render-actions` pinned during `SuccessView`**: `Skipped (User Requirement)` — sticky across all states requested explicitly by human developer.
- 🟡 **Recommendation 3 — Preserve `<ul>` list semantics inside `role="status"`**: `Adopted` — wrapped `<ul className="config-warnings-list">` in `<div role="status" aria-label="Warnings">` (`ConfigPanel.tsx`).
- 💡 **Suggestion 1 (`@include focus-ring` on `.config-content` & `.btn`)**: `Skipped (YAGNI)`.

### 🚦 Verdict

- 🟢 **Approved** — Verified on re-captured light/dark desktop (`1280×720`) and mobile (`375×812`) screenshots.

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit -w web` (50 files, 273 tests, including `renderWarnings.test.ts`, `ConfigPanel.test.tsx`, `Studio.spec.tsx`)
- [x] Visual & UI inspection: Desktop (`1280×720`) & mobile (`375×812`) light/dark checks confirming Section `5. Warnings`, export warning jump button, sticky `.render-actions` across all states, and mobile scroll-to-preview clearance on export
- [x] Fast checks & E2E tests: `npm run check:fast` and `npm run test:web -w web -- smoke.spec.ts svg-fidelity.spec.ts` (17 tests)

## 📝 Change Log

- _2026-12-29: Initial spec created for Issue #371, blockers resolved, and optional `💡` suggestions pruned per YAGNI._
- _2026-12-30: Implemented heavy-render warning evaluation, form + ProgressOverlay warning mirroring, mobile export scroll + non-occlusion, and completed PR/UI/UX subagent reviews (`🟡 To be reviewed`)._
- _2026-12-30: Addressed PR #373 human review feedback: extracted reusable `WarningNoticeBox` component bundle, removed duplicate `long-duration` threshold evaluation and redundant inline text in `ConfigPanel`, and pruned redundant test assertions._
- _2026-12-30: Revised UX strategy per human feedback: removed `svg-high-fidelity` warning, consolidated all warnings into non-scrolling Section `5. Warnings` in `ConfigPanel` with an export-bar jump icon button, removed redundant `ProgressOverlay` and Section 1 warning boxes, and kept mobile `.render-actions` sticky across all states._
- _2026-12-30: Rationalized `heavy-workload` rules in `renderWarnings.ts`: suppressed `<= 1080p` overlap when `long-duration` already applies, weighted `<= 1080p` checks by pixel-frame budget or `fps > 30`, and omitted non-actionable Resolution/FPS suggestions._
- _2026-12-30: Addressed final 2 PR #373 review comments: removed `hasLongDurationWarning` / `.input-warning` field-specific styling from `ConfigPanel` and replaced hardcoded `(max-width: 1024px)` check in `Studio.tsx` with CSS `--layout-mode: desktop | mobile` on `:root` (`web/src/index.scss`) driven by `$mobile-breakpoint`._
- _2026-12-30: Approved on GitHub; bumped version to 0.56.0 and archived spec to `specs/completed/` (`🟢 Completed`)._
