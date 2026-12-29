# Spec: 371 - Heavy-Render Warnings & Mobile Export Scroll

**GitHub Issue**: [#371](https://github.com/GehDoc/svg-to-video/issues/371)
**Status**: 🟠 Pending

## 🎯 Objective

Integrate heavy-render warnings (high resolution, long duration, and slow SVG capture combinations) with existing Web Studio form notices, surface active warnings in the bottom info+progress panel for high visibility before and during export, and automatically scroll the mobile viewport to bring the preview panel cleanly to the top of the screen when starting a conversion.

## 🛠 Technical Strategy

- **Core Technologies**: React 19, TypeScript, SCSS, Vitest, Playwright
- **Architecture**: Serverless Web Studio UI (`web/src/`)
- **Key Dependencies**: None (uses existing Web Studio state, `ConfigPanel`, `MonitorPanel`, `RenderingView`, `ProgressOverlay`)
- **Scope Budget & Non-Goals**:
  - Target files:
    - New pure helper: `web/src/utils/renderWarnings.ts` + `web/src/utils/renderWarnings.test.ts`
    - `web/src/styles/_mixins.scss` (shared `@mixin warning-notice-box` using semantic design tokens)
    - `web/src/components/Studio.tsx` (compute unified warnings, pass required `warnings` prop to `ConfigPanel` and `MonitorPanel`, trigger mobile scroll-to-preview on export)
    - `web/src/components/ConfigPanel.tsx` & `ConfigPanel.scss` (render `sourceWarnings` in `#studio-source` for existing tests, render unified heavy-render/long-duration notices in `2. Format` / bottom of `.config-content` above `.render-actions`, sync `.input-warning` on `#duration`/`#hold` for `duration + hold > 300`, and unstick `.render-actions.is-locked` on mobile `<= 1024px` so the disabled `Processing...` bar does not occlude `#studio-monitor`)
    - `web/src/components/MonitorPanel.tsx` & `MonitorPanel.scss` (add `id="studio-monitor"` anchor relying on existing `html { scroll-padding-top }` in `web/src/index.scss` without stacking `scroll-margin-top`; forward required `warnings`)
    - `web/src/components/RenderingView.tsx`, `ProgressOverlay.tsx`, `ProgressOverlay.scss` (render mirrored active warnings in a non-live `role="note"` container inside the bottom info+progress panel with a tight desktop height cap of `4.5rem–5.5rem` to protect `.monitor-wrapper` at `1280×720`, plus `white-space: nowrap; text-overflow: ellipsis` on `.status-text`)
    - Callers, stories, and tests updated explicitly (`ConfigPanel.test.tsx`, `ConfigPanel.stories.tsx`, `ProgressOverlay.stories.tsx`, `RenderingView.stories.tsx`, `Studio.spec.tsx`)
  - Explicit non-goals:
    - No worker fallback, `MediaBunnyEngine` probe parity, `formatRenderError`, or Umami schema changes (covered separately in `#372`).
    - No hard-blocking of user exports via new validation limits (existing `MAX_DURATION_SECONDS`, `MAX_CANVAS_DIMENSION`, `MAX_CANVAS_PIXELS`, `MAX_TOTAL_FRAMES` remain the hard bounds; warnings are strictly informational).
    - No changes to CLI/MCP pipelines or `shared/` contracts.
- **State Architecture & Source of Truth**:
  - Pure derived `useMemo` computation in `Studio.tsx` via `evaluateRenderWarnings(...)` taking required fields (`sourceWarnings: readonly string[]`, `inputFormat: string`, `width: number`, `height: number`, `duration: number`, `hold: number`, `fps: number`, `captureMethod: CaptureMethod`) and always returning `readonly RenderWarningItem[]` (`[]` when none)—no duplicated warning state in `useStudioState`.
  - Minimal `RenderWarningItem` shape: `{ id: string; message: string }` (single visual severity backed by `--warning-border` / `--warning-text`, per YAGNI).
  - Required props (`warnings: readonly RenderWarningItem[]`, no `?:` / `?? []`) across `ConfigPanelProps`, `MonitorPanelProps`, `RenderingViewProps`, and `ProgressOverlayProps`, with all internal callers, stories, and tests updated explicitly.
  - Gate SVG `high-fidelity` capture warnings strictly on `inputFormat === 'svg'` so Lottie inputs (where `DEFAULT_STUDIO_CONFIG.captureMethod` may still be `'high-fidelity'` with the Capture Method control disabled) never emit false-positive SVG capture warnings.
- **UI, Interaction & Motion Budget**:
  - **Accessibility / Live regions**: Keep `role="status"` strictly on `ConfigPanel`'s warning container; render `ProgressOverlay`'s mirrored summary with `role="note"` and `aria-label="Active render warnings"` to avoid duplicate screen-reader announcements.
  - **Layout stability**: `ProgressOverlay` warning block uses `max-height: 5rem; overflow-y: auto;` on desktop (preserving `>= 280px+` for `.monitor-wrapper` at `1280×720`) and updates only from config changes (zero frame-tick jitter, `.status-text` single-line truncated with `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`).
  - **Mobile scroll & non-occlusion**: On `<= 1024px`, `.render-actions.is-locked` drops `position: sticky` (`position: static`) so it does not float over `#studio-monitor` during export/success. `Studio.tsx` schedules scroll in `requestAnimationFrame` respecting `window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'` and `html`'s existing `scroll-padding-top` (`calc(var(--header-height, 48px) + 8px)`), keeping `#studio-monitor` visible at the top even when `render()` rejects early into `<ErrorView>`.
  - **CSS hygiene**: Zero `!important`, zero inline styles, shared `@mixin warning-notice-box` using semantic tokens (`--warning-border`, `--warning-text`, `--bg`, `--panel`) and `$mobile-breakpoint` (`1024px`).

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend UI/UX & Accessibility Designer-Engineer (`cd7f2173-1062-4f23-8cda-7e09ca6c776c`)_

### 🎯 Architecture & Strategy Assessment

- Evaluated target components (`Studio.tsx`, `ConfigPanel`, `MonitorPanel`, `RenderingView`, `ProgressOverlay`, `Header.scss`, `index.scss`, `_breakpoints.scss`) for responsive geometry, vertical fold budgets, accessibility live regions, and `CONTRIBUTING.md` interface/optionality rules.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker 1 (Resolved in spec):** Mobile `.render-actions` uses `position: sticky; top: var(--header-height, 48px); z-index: 25` inside `.studio-layout` (via `display: contents`), which would occlude `#studio-monitor` after scrolling, and `scroll-margin-top` would double-stack with `html { scroll-padding-top }` in `web/src/index.scss`. Spec updated to unstick `.render-actions.is-locked` on mobile and rely solely on `html`'s `scroll-padding-top`.
- 🔴 **Blocker 2 (Resolved in spec):** Desktop 720p fold (`672px` total height) requires a tight height cap on `ProgressOverlay`'s warnings block (`max-height: 4.5rem–5.5rem` with internal scroll) so `.monitor-wrapper` is not crushed.
- 🔴 **Blocker 3 (Resolved in spec):** Duplicate `role="status"` live regions across `ConfigPanel` and `ProgressOverlay`, plus explicit placement of heavy-render notices in `ConfigPanel` (keeping `sourceWarnings` in `#studio-source` for `ConfigPanel.test.tsx`, placing heavy-render notices in `.config-content` above `.render-actions`).
- 🔴 **Blocker 4 (Resolved in spec):** Gate `high-fidelity` warnings on `inputFormat === 'svg'` (avoiding Lottie false positives), make `warnings` required (no `?:`) across all internal components/stories/tests, and drop unused `severity` field per YAGNI.
- 🟡 **Recommendations (Adopted in spec):** Sync `.input-warning` on `#duration`/`#hold` for `duration + hold > 300`, honor `prefers-reduced-motion` in JS `scrollIntoView` via `requestAnimationFrame`, single-line `.status-text` truncation, and DRY `@mixin warning-notice-box` in `web/src/styles/_mixins.scss`.
- 💡 **Suggestions (Adopted in spec):** Add `WithWarnings` Storybook stories (light/dark) and keep mobile scroll active when early render errors transition to `<ErrorView>`.

### 🚦 Verdict

- 🔴 **Needs Revision** ➔ **All blockers & recommendations incorporated above prior to PR creation.**

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above and resolve all blockers in spec
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Warning Evaluator**
  - [ ] Implement pure `evaluateRenderWarnings()` in `web/src/utils/renderWarnings.ts` covering:
    - Existing `sourceWarnings` (SVG SMIL / Lottie validation notices)
    - Long total duration (`duration + hold > 300s`)
    - Heavy browser workload (high total frame count + high resolution or `inputFormat === 'svg'` with `high-fidelity` capture), recommending `1080p`/`720p`, `Optimal (Fast)` capture, or CLI/Docker
  - [ ] Add 1-to-1 unit tests in `web/src/utils/renderWarnings.test.ts` (including Lottie `high-fidelity` non-trigger check)
- [ ] **UI Integration (Form + Bottom Info/Progress Panel)**
  - [ ] Extract `@mixin warning-notice-box` in `web/src/styles/_mixins.scss` using semantic tokens
  - [ ] Integrate unified warnings in `ConfigPanel.tsx` (`#studio-source` for source notices, bottom of `.config-content` above `.render-actions` for heavy-render/duration notices with single `role="status"`, synced `.input-warning` on `#duration`/`#hold`)
  - [ ] Surface mirrored active warnings in `MonitorPanel` → `RenderingView` → `ProgressOverlay` (`role="note"`, `max-height: 5rem`, internal scroll) with single-line `.status-text` truncation
  - [ ] Update all callers, stories (`WithWarnings` in `ProgressOverlay.stories.tsx` / `RenderingView.stories.tsx` / `ConfigPanel.stories.tsx`), and tests explicitly with required `warnings` prop
- [ ] **Mobile Auto-Scroll on Export**
  - [ ] Add `id="studio-monitor"` on `MonitorPanel` and unstick `.render-actions.is-locked` (`position: static`) at `@media (max-width: $mobile-breakpoint)`
  - [ ] In `Studio.tsx` `handleStartRender`, schedule `requestAnimationFrame` scroll to `#studio-monitor` on `<= 1024px` viewports respecting `prefers-reduced-motion`
  - [ ] Verify mobile scroll behavior and non-occlusion in `Studio.spec.tsx` (and visual/responsive screenshots across desktop & mobile)
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity, optionality discipline, CSS hygiene, and layout stability verified
  - [ ] `npm run check:fast` and affected unit/visual/web tests passing cleanly
- [ ] **Subagent PR & UI/UX Reviews and Handover**
  - [ ] Complete independent subagent PR review (`git diff main`)
  - [ ] Complete independent subagent UI/UX review (desktop & mobile light/dark screenshots)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Unit tests: `npm run test:unit` (including `renderWarnings.test.ts`, `ConfigPanel.test.tsx`, `Studio.spec.tsx`)
- [ ] Visual & UI inspection: Desktop (`1280×720`) & mobile (`375×812`) light/dark checks confirming warning panel visibility, non-occlusion under `.site-header` and `.render-actions`, and mobile scroll-to-preview on export
- [ ] Fast checks & production build: `npm run check:fast` and `npm run build -w web`

## 📝 Change Log

- _2026-12-29: Initial spec created for Issue #371 and updated to resolve UI/UX Subagent Spec Review blockers._
