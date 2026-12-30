# Spec: 371 - Heavy-Render Warnings & Mobile Export Scroll

**GitHub Issue**: [#371](https://github.com/GehDoc/svg-to-video/issues/371)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Integrate heavy-render warnings (high resolution, long duration, and slow SVG capture combinations) with existing Web Studio form notices, surface active warnings in the bottom info+progress panel for high visibility before and during export, and automatically scroll the mobile viewport to bring the preview panel cleanly to the top of the screen when starting a conversion.

## 🛠 Technical Strategy

- **Core Technologies**: React 19, TypeScript, SCSS, Vitest, Playwright
- **Architecture**: Serverless Web Studio UI (`web/src/`)
- **Key Dependencies**: None (uses existing Web Studio state, `ConfigPanel`, `MonitorPanel`, `RenderingView`, `ProgressOverlay`)
- **Scope Budget & Non-Goals**:
  - Target files:
    - New pure helper: `web/src/utils/renderWarnings.ts` + `web/src/utils/renderWarnings.test.ts`
    - New reusable component bundle: `web/src/components/WarningNoticeBox/WarningNoticeBox.tsx`, `WarningNoticeBox.scss`, `WarningNoticeBox.test.tsx`, `WarningNoticeBox.stories.tsx`
    - `web/src/components/Studio.tsx` (compute unified warnings, pass required `warnings` prop to `ConfigPanel` and `MonitorPanel`, trigger mobile scroll-to-preview on export)
    - `web/src/components/ConfigPanel.tsx` & `ConfigPanel.scss` (route `source-` warnings into `#studio-source` and performance warnings into bottom of `.config-content` above `.render-actions` via `<WarningNoticeBox>`, derive `.input-warning` on `#duration`/`#hold` from `long-duration` warning without duplicating thresholds or inline text, and unstick `.render-actions.is-locked` on mobile `<= 1024px` so the disabled `Processing...` bar does not occlude `#studio-monitor`)
    - `web/src/components/MonitorPanel.tsx` (add `id="studio-monitor"` anchor relying on existing `html { scroll-padding-top }` in `web/src/index.scss` without stacking `scroll-margin-top`; forward required `warnings`)
    - `web/src/components/RenderingView.tsx`, `ProgressOverlay.tsx`, `ProgressOverlay.scss` (render mirrored active warnings via `<WarningNoticeBox>` in a non-live, keyboard-focusable `role="note"` container inside the bottom info+progress panel with a `6rem` desktop height cap / `7.5rem` mobile cap to protect `.monitor-wrapper` at `1280×720`, plus `white-space: nowrap; text-overflow: ellipsis` on `.status-text`)
    - Existing callers, stories, and tests updated explicitly for the required `warnings` prop (`ConfigPanel.test.tsx`, `ConfigPanel.stories.tsx`, `ProgressOverlay.stories.tsx`, `RenderingView.stories.tsx`, `Studio.spec.tsx`, `web/tests/smoke.spec.ts`)
  - Explicit non-goals:
    - No worker fallback, `MediaBunnyEngine` probe parity, `formatRenderError`, or Umami schema changes (covered separately in `#372`).
    - No hard-blocking of user exports via new validation limits (existing `MAX_DURATION_SECONDS`, `MAX_CANVAS_DIMENSION`, `MAX_CANVAS_PIXELS`, `MAX_TOTAL_FRAMES` remain the hard bounds; warnings are strictly informational).
    - No changes to CLI/MCP pipelines or `shared/` contracts.
    - No standalone `WithWarnings` Storybook stories across multiple story files or special `<ErrorView>` scroll plumbing (`.error-container` is `position: fixed; inset: 0`).
- **State Architecture & Source of Truth**:
  - Pure derived `useMemo` computation in `Studio.tsx` via `evaluateRenderWarnings(...)` taking required fields (`sourceWarnings: readonly string[]`, `inputFormat: string`, `width: number`, `height: number`, `duration: number`, `hold: number`, `fps: number`, `captureMethod: CaptureMethod`) and always returning `readonly RenderWarningItem[]` (`[]` when none)—no duplicated warning state in `useStudioState`.
  - Minimal `RenderWarningItem` shape: `{ id: string; message: string }` (single visual severity backed by `--warning-border` / `--warning-text`, per YAGNI).
  - Required props (`warnings: readonly RenderWarningItem[]`, no `?:` / `?? []`) across `ConfigPanelProps`, `MonitorPanelProps`, `RenderingViewProps`, and `ProgressOverlayProps`, with all internal callers, stories, and tests updated explicitly.
  - Gate SVG `high-fidelity` capture warnings strictly on `inputFormat === 'svg'` so Lottie inputs (where `DEFAULT_STUDIO_CONFIG.captureMethod` may still be `'high-fidelity'` with the Capture Method control disabled) never emit false-positive SVG capture warnings.
- **UI, Interaction & Motion Budget**:
  - **Accessibility / Live regions**: Keep `role="status"` strictly on `ConfigPanel`'s warning containers (with `tabIndex={0}`, `aria-label`, and `@include focus-ring` for keyboard scrollability); render `ProgressOverlay`'s mirrored summary with `role="note"`, `tabIndex={0}`, and `aria-label="Active render warnings"` to avoid duplicate screen-reader announcements.
  - **Layout stability**: `ProgressOverlay` warning block uses `max-height: 6rem; overflow-y: auto;` on desktop (preserving `>= 320px` for `.monitor-wrapper` at `1280×720`) and `7.5rem` on mobile, while `ConfigPanel`'s `.render-warnings` expands (`max-height: none`) on mobile `<= 1024px` inside the page scroll to avoid mid-glyph clipping. Updates occur only from config changes (zero frame-tick jitter, `.status-text` single-line truncated with `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`).
  - **Mobile scroll & non-occlusion**: On `<= 1024px`, `.render-actions.is-locked` drops `position: sticky` (`position: static`) so it does not float over `#studio-monitor` during export/success. `Studio.tsx` schedules scroll in `requestAnimationFrame` respecting `window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'` and `html`'s existing `scroll-padding-top` (`calc(var(--header-height, 48px) + 8px)`).
  - **CSS hygiene**: Zero `!important`, zero inline styles, shared `@mixin warning-notice-box` using semantic tokens (`--warning-border`, `--warning-text`, `--bg`, `--panel`) and `$mobile-breakpoint` (`1024px`).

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
    - Heavy browser workload (high total frame count + high resolution or `inputFormat === 'svg'` with `high-fidelity` capture), recommending `1080p`/`720p`, `Optimal (Fast)` capture, or CLI/Docker
  - [x] Add 1-to-1 unit tests in `web/src/utils/renderWarnings.test.ts` (including Lottie `high-fidelity` non-trigger check)
- [x] **UI Integration (Form + Bottom Info/Progress Panel)**
  - [x] Extract `@mixin warning-notice-box` in `web/src/styles/_mixins.scss` using semantic tokens
  - [x] Integrate unified warnings in `ConfigPanel.tsx` (`#studio-source` for source notices, bottom of `.config-content` above `.render-actions` for heavy-render/duration notices with single `role="status"`, synced `.input-warning` on `#duration`/`#hold`)
  - [x] Surface mirrored active warnings in `MonitorPanel` → `RenderingView` → `ProgressOverlay` (`role="note"`, `max-height: 6rem` desktop / `7.5rem` mobile, internal scroll with `tabIndex={0}`) with single-line `.status-text` truncation
  - [x] Update all existing callers, stories (`warnings: []`), and tests explicitly with required `warnings` prop
- [x] **Mobile Auto-Scroll on Export**
  - [x] Add `id="studio-monitor"` on `MonitorPanel` and unstick `.render-actions.is-locked` (`position: static`) at `@media (max-width: $mobile-breakpoint)`
  - [x] In `Studio.tsx` `handleStartRender`, schedule `requestAnimationFrame` scroll to `#studio-monitor` on `<= 1024px` viewports respecting `prefers-reduced-motion`
  - [x] Verify mobile scroll behavior and non-occlusion in `Studio.spec.tsx` (and visual/responsive screenshots across desktop & mobile)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity, optionality discipline, CSS hygiene, and layout stability verified
  - [x] `npm run check:fast` and affected unit/visual/web tests passing cleanly
- [ ] **Subagent PR & UI/UX Reviews and Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent subagent UI/UX review (desktop & mobile light/dark screenshots)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend PR Reviewer (`dc5b7f80-6578-4c21-987f-cf21ddf617b4`)_

### Findings & YAGNI Triage

- 🔴 **Action Required**: None.
- 🟡 **Recommendation — Reuse `LONG_DURATION_THRESHOLD_SECONDS` in `ConfigPanel.tsx`**: `Adopted` — imported and reused `LONG_DURATION_THRESHOLD_SECONDS` in `ConfigPanel.tsx` instead of hardcoding `300`.
- 💡 **Suggestions — Extra branch assertions in `renderWarnings.test.ts` & spec target-file note**: `Skipped (YAGNI)` for test branch expansion; target-file note synced above.

### 🚦 Verdict

- 🟢 **Ready for Human Review** — Verified across final refinements (`eslint`, `prettier`, root & web `tsc --noEmit`).

## 🎨 Subagent UI/UX Review

_Reviewed by: Senior Frontend UI/UX & Accessibility Designer-Engineer (`3cefa203-b08a-4c0c-a5ea-3ed953e4cd43`)_

### Findings & YAGNI Triage

- 🔴 **Action Required 1 — Warning box `max-height` clipping (desktop `.progress-warnings` bottom-border collision & mobile `.render-warnings` mid-glyph slicing)**: `Adopted` — raised desktop `.progress-warnings` `max-height` to `6rem` (`ProgressOverlay.scss`) and set `max-height: none; overflow-y: visible;` on mobile `.render-warnings` (`ConfigPanel.scss`); verified in re-captured `1280×720` and `375×812` light/dark screenshots.
- 🔴 **Action Required 2 — Overflowing `overflow-y: auto` warning containers not keyboard-focusable (`scrollable-region-focusable`)**: `Adopted` — added `tabIndex={0}`, descriptive `aria-label`s, and `@include focus-ring` inside `@mixin warning-notice-box`.
- 🟡 **Recommendation 1 — Uniform reduced-motion mobile scroll helper in `Studio.tsx`**: `Adopted` — extracted shared `scrollToStudioSection(elementId)` used by both `handleStartRender` and `handleBack`.
- 🟡 **Recommendation 2 — Dark-mode focus ring visibility against `--bg`**: `Adopted` — verified `@include focus-ring` (`2px solid var(--primary)`) contrast against `--bg`.
- 💡 **Suggestions (`aria-describedby` on `#duration`/`#hold` & `.progress-percentage` `4ch`)**: `Skipped (YAGNI)`.

### 🚦 Verdict

- 🟢 **Approved** — Verified on re-captured light/dark desktop (`1280×720`) and mobile (`375×812`) screenshots.

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (including `renderWarnings.test.ts`, `ConfigPanel.test.tsx`, `Studio.spec.tsx`)
- [x] Visual & UI inspection: Desktop (`1280×720`) & mobile (`375×812`) light/dark checks confirming warning panel visibility, non-occlusion under `.site-header` and `.render-actions`, and mobile scroll-to-preview on export
- [x] Fast checks & production build: `npm run check:fast` and `npm run build -w web`

## 📝 Change Log

- _2026-12-29: Initial spec created for Issue #371, blockers resolved, and optional `💡` suggestions pruned per YAGNI._
- _2026-12-30: Implemented heavy-render warning evaluation, form + ProgressOverlay warning mirroring, mobile export scroll + non-occlusion, and completed PR/UI/UX subagent reviews (`🟡 To be reviewed`)._
- _2026-12-30: Addressed PR #373 human review feedback: extracted reusable `WarningNoticeBox` component bundle, removed duplicate `long-duration` threshold evaluation and redundant inline text in `ConfigPanel`, and pruned redundant test assertions._
