# Spec: Preserve SVG Capture & Monitor Aspect Ratio Across Mobile Viewports

**GitHub Issue**: None (discovered during Firefox Mobile testing)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Eliminate SVG output aspect-ratio distortion when the Web Studio preview `<iframe>` is constrained or sized asymmetrically on mobile browsers (such as Firefox Mobile), ensuring exported frames always match target output dimensions `1:1` while keeping the Live Monitor preview uniformly proportioned across desktop and mobile viewports.

## 🛠 Technical Strategy

- **Core Technologies**: Web Studio (`SvgRenderer` / `SvgEngine` / `renderer.ts` / `renderer.html`), CSS Container Queries (`container-type: size` / `inline-size`), Playwright E2E, Vitest.
- **Architecture**: Serverless Web Studio sandboxed `<iframe sandbox="allow-scripts">` SVG renderer (`web/src/components/SvgRenderer/`) and shared monitor shell (`RendererMonitor`, `RenderingView`).
- **Root Cause**:
  1. **Capture-to-preview layout coupling (`renderer.html` + `renderer.ts`)**: `renderer.ts` sets `#svg-container` to `normWidth × normHeight` (`400px × 400px` for Rocket Launch) and `captureCanvas` to `normWidth × normHeight`. However, `renderer.html` caps `#svg-container` with `max-width: 100%; max-height: 100%` and sets `svg { width: 100%; height: 100% }`. Whenever the `<iframe>` box is smaller than `normWidth × normHeight` or non-proportional (e.g., `~300×150` HTML `<iframe>` default height on Firefox Mobile when `height: auto; aspect-ratio` is not honored on a replaced `<iframe>`), `#svg-container` and `<svg>` shrink to the `<iframe>`'s box. During `CAPTURE`, `renderer.ts` bakes `window.getComputedStyle(svg)` (inheriting the `<iframe>`'s dimensions) onto the cloned `<svg>`, rasterizes `img` at that mismatched size (with `preserveAspectRatio="xMidYMid meet"` padding inside the image), and calls `ctx.drawImage(img, 0, 0, captureCanvas.width, captureCanvas.height)`, stretching/squishing the artwork into `captureCanvas`.
  2. **Mobile `<iframe>` sizing (`RendererMonitor.scss` + `RenderingView.scss`)**: Unlike desktop (`container-type: size` in `RenderingView.scss`), mobile (`<= 1024px`) relies on `height: auto; aspect-ratio: var(--monitor-aspect, 1)` on `<iframe class="monitor-surface">` (which lacks `width`/`height` HTML attributes) inside an auto-height flex `.monitor-viewport`. On Firefox Mobile, this can resolve `height` to the `150px` HTML replaced-element fallback (`~2:1`), triggering the `~0.5×` horizontal squish observed in exported `400×400` frames even while the workspace/progress preview appeared un-distorted via `xMidYMid meet`.
- **Fix Strategy**:
  1. **Decouple `#svg-container` layout & `CAPTURE` rasterization from the `<iframe>` viewport (`renderer.html` & `renderer.ts`)**:
     - Remove `max-width: 100%; max-height: 100%` from `#svg-container` in `renderer.html`, anchor `body` with `position: relative`, and give `#svg-container` explicit positioning (`position: absolute; top: 0; left: 0; transform-origin: 0 0;`) plus `#svg-container > svg { display: block; width: 100%; height: 100%; }` so `#svg-container` always lays out at exact `normWidth × normHeight` CSS pixels (`window.getComputedStyle` on `<svg>` and percentage/relative children always resolve against the target render dimensions, never the host `<iframe>` box).
     - Visually fit `#svg-container` inside the `<iframe>` for the Live Monitor using a post-layout `updatePreviewTransform()` helper in `renderer.ts`:
       - Compute `vw = document.documentElement.clientWidth` and `vh = document.documentElement.clientHeight`.
       - When `vw > 0 && vh > 0 && targetLayoutWidth > 0 && targetLayoutHeight > 0`, compute `scale = Math.min(1, vw / targetLayoutWidth, vh / targetLayoutHeight)` and integer offsets `offsetX = Math.round((vw - targetLayoutWidth * scale) / 2)`, `offsetY = Math.round((vh - targetLayoutHeight * scale) / 2)`, applying `transform: translate(${offsetX}px, ${offsetY}px) scale(${scale})`.
       - When `vw === 0 || vh === 0` (e.g., JSDOM or unmounted/collapsed frames), reset `transform` to `none` (equivalent to `1:1` at `(0, 0)`).
       - Register `window.addEventListener('resize', ...)` and (when `typeof ResizeObserver !== 'undefined'`) a single `ResizeObserver` on `document.documentElement` **once** at script initialization (not per `LOAD_SOURCE`), disconnecting/removing them on `pagehide`.
     - As defense-in-depth in `renderer.ts` `CAPTURE`, after baking computed styles onto `clone`, explicitly pin the cloned root `<svg>`'s inline `style` dimensions using `'important'` priority (`width`, `height`, and `inline-size`/`block-size` when set) to `${captureCanvas.width}px` / `${captureCanvas.height}px` and neutralize inherited clamping (`max-width: none`, `max-height: none`, `min-width: 0`, `min-height: 0`, and logical equivalents when present) so serialized `img` dimensions always match `captureCanvas` `1:1` even if author CSS used `!important` or `max-width`/`max-height`.
  2. **Symmetric `ImageBitmap` dimension parity check in `SvgEngine.ts`**:
     - Mirror the `width === this.targetWidth && height === this.targetHeight` check from `CAPTURE_RESULT_PIXELS` onto the direct `CAPTURE_RESULT` (`ImageBitmap`) path in `SvgEngine.ts` **after** the existing `MAX_CANVAS_DIMENSION` / `MAX_CANVAS_PIXELS` bounds check (closing `bitmap` and throwing a descriptive error on mismatch) as uniform defense-in-depth.
  3. **Explicit mobile & desktop `<iframe>` dimensions via `RenderingView.scss` (`RendererMonitor.tsx` & `RenderingView.scss`)**:
     - In `RendererMonitor.tsx`, sanitize `width` and `height` with `Number.isFinite(v) && v > 0 ? v : 0` and expose `--monitor-h: ${resolvedHeight}px` alongside `--monitor-w`, `--monitor-aspect`, and `--monitor-ratio`.
     - Keep `RendererMonitor.scss`'s `height: auto; aspect-ratio: var(--monitor-aspect, 1);` untouched for standalone / Storybook `fit-content` usage (`SvgRenderer.stories.scss`), and scope explicit paired `width` + `height` container-query rules inside `.rendering-view` in `RenderingView.scss` (covering both `SvgRenderer` `.monitor-iframe` and `LottieRenderer` `.monitor-canvas`):
       - Desktop (`@media (min-width: #{$mobile-breakpoint + 1px})`): `.monitor-viewport { container-type: size; }` and `.monitor-surface` with `width: min(var(--monitor-w, 0px), 100cqw, calc(100cqh * var(--monitor-ratio, 1)));` and `height: min(var(--monitor-h, 0px), 100cqh, calc(100cqw / var(--monitor-ratio, 1)));`.
       - Mobile (`@media (max-width: $mobile-breakpoint)`): `.monitor-viewport { container-type: inline-size; }` (preserving `height: auto; min-height: 240px;` while enabling `100cqw`) and `.monitor-surface` with `width: min(var(--monitor-w, 0px), 100cqw, calc(60vh * var(--monitor-ratio, 1)));` and `height: min(var(--monitor-h, 0px), 60vh, calc(100cqw / var(--monitor-ratio, 1)));`.
- **State Architecture & Source of Truth**:
  - Output dimensions remain owned by `resolveWebOutputDimensions` (`shared/dimensionUtils.ts`), passed identically to `SvgEngine.loadSource(source, width, height)` and `RendererMonitor` (`--monitor-w`, `--monitor-h`, `--monitor-aspect`, `--monitor-ratio`). No new React state or duplicate setters introduced.
- **UI, Interaction & Motion Budget**:
  - Layout stability: `.monitor-viewport` retains `min-height: 240px` on mobile and explicit dimensions match target aspect ratio without layout shifts.
  - Motion constraints: `transform: translate(...) scale(...)` inside `renderer.html` is purely static layout fitting (zero hover/bounce transitions).
  - CSS hygiene: Zero `!important` in production React/SCSS styles; uses existing CSS variables and `$mobile-breakpoint`.
- **Security & Trust Boundaries**:
  - Preserves `<iframe sandbox="allow-scripts">` isolation, `parentOrigin` + `event.source` + `isRendererMessage` checks, and `assertCanvasDimensions` (`<= 7680` per side, `<= 7680×4320` pixels) across `SvgEngine` and `renderer.ts`.
  - Any `ResizeObserver` / `resize` listener added inside `renderer.ts` operates strictly inside the sandboxed iframe with bounded arithmetic (`Number.isFinite` / positive dimension guards), single registration, `pagehide` cleanup, and no external network or DOM injection surface.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`f5cb7a88-9ea2-4e2e-aa01-6f5de58eac55`)_

### 🎯 Architecture & Strategy Assessment

- Keeps `#svg-container` laid out at exact `normWidth × normHeight` CSS pixels while fitting the Live Monitor preview via post-layout CSS `transform` (`translate(...) scale(...)`), cleanly isolating `Bake & Clean` (`window.getComputedStyle`) and SVG percentage / `transform-origin` resolution from the host `<iframe>` box.
- Scoping `container-type: inline-size` and paired `width` / `height` container-query rules inside `.rendering-view` (`RenderingView.scss`) avoids collapsing `.renderer-monitor { width: fit-content !important; height: fit-content !important; }` in `SvgRenderer.stories.scss`, while applying uniformly to both `SvgRenderer` (`.monitor-iframe`) and `LottieRenderer` (`.monitor-canvas`).
- Preserves CSP (`web/src/app/layout.tsx`) and `<iframe sandbox="allow-scripts">` trust boundaries.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blocker` _(addressed above)_: Initial draft applied `transform: translate(-50%, -50%) scale(...)` without anchoring `#svg-container` (`position: absolute; top: 50%; left: 50%; transform-origin: center center;`), which would have clipped 75% of the preview off-screen. Updated to `position: absolute; top: 0; left: 0; transform-origin: 0 0;` with integer `translate(offsetX, offsetY) scale(scale)` offsets (`Math.round`), also eliminating `0.5px` subpixel blur on odd dimensions.
- `🟡 Recommendation` _(addressed above)_: Keep `height: auto; aspect-ratio` in `RendererMonitor.scss` for standalone/Storybook `fit-content` usage and place paired `width` + `height` container-query rules in `RenderingView.scss`.
- `🟡 Recommendation` _(addressed above)_: Pin cloned root `<svg>` dimensions in `CAPTURE` using `'important'` priority and reset `max-width`/`max-height`/`min-width`/`min-height` (and logical equivalents) so author `!important` or `max-*` rules cannot re-clamp serialized `img` output.
- `🟡 Recommendation` _(addressed above)_: Guard `ResizeObserver` for JSDOM (`typeof ResizeObserver !== 'undefined'`), register resize observation once at script init with `pagehide` cleanup, clamp preview scale to `<= 1`, sanitize `--monitor-h` inputs with `Number.isFinite`, and make mobile E2E tests simulate a `300×150` (`2:1`) `.monitor-iframe` box in addition to testing `375×667` layout.
- `💡 Suggestion` _(addressed above)_: Mirror `targetWidth × targetHeight` parity validation onto the direct `CAPTURE_RESULT` (`ImageBitmap`) path in `SvgEngine.ts`, and scope `renderer.html`'s `100%` sizing selector to `#svg-container > svg`.

### 🚦 Verdict

- `🟢 Approved` (confirmed on re-review by `f5cb7a88-9ea2-4e2e-aa01-6f5de58eac55`, with one implementation note: run the `CAPTURE_RESULT` `ImageBitmap` target-dimension parity check after `MAX_CANVAS_DIMENSION` / `MAX_CANVAS_PIXELS` bounds validation).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Confirm updated spec passes independent subagent spec re-review (`🟢 Approved`)
  - [x] Commit spec, push branch, open initial PR via `gh pr create`
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Renderer Isolation (`SvgRenderer`)**
  - [x] Update `web/src/components/SvgRenderer/renderer.html` (`body { position: relative; }`, `#svg-container { position: absolute; top: 0; left: 0; transform-origin: 0 0; }` without `max-width: 100%; max-height: 100%`, `#svg-container > svg { display: block; width: 100%; height: 100%; }`)
  - [x] Update `web/src/components/SvgRenderer/renderer.ts` with `updatePreviewTransform()` (`Math.min(1, vw / targetW, vh / targetH)`, integer offsets, `vw === 0 || vh === 0` fallback to `transform: none`), single-registered `ResizeObserver` (JSDOM-guarded) + `resize` listener with `pagehide` cleanup
  - [x] Update `CAPTURE` in `web/src/components/SvgRenderer/renderer.ts` to pin cloned root `<svg>` dimensions (`width`, `height`, and `inline-size`/`block-size`) with `'important'` priority and clear `max-width`/`max-height`/`min-width`/`min-height` (and logical equivalents) after style baking
  - [x] Add `targetWidth × targetHeight` dimension parity check (closing mismatched `ImageBitmap`) on direct `CAPTURE_RESULT` in `web/src/components/SvgRenderer/SvgEngine.ts`
- [x] **Monitor Sizing & CSS Hardening**
  - [x] Sanitize `width`/`height` (`Number.isFinite(v) && v > 0 ? v : 0`) and expose `--monitor-h` in `web/src/components/RendererMonitor.tsx`
  - [x] Keep `RendererMonitor.scss` safe for `fit-content` stories and update `web/src/components/RenderingView.scss` with desktop (`100cqw`/`100cqh`) and mobile (`container-type: inline-size`, `100cqw`/`60vh`) paired `width` + `height` rules for `.monitor-surface`
- [x] **Regression Tests**
  - [x] Add `--monitor-h` and non-finite input assertions in `web/src/components/RendererMonitor.test.tsx`
  - [x] Add unit tests in `web/src/components/SvgRenderer/SvgEngine.test.ts` verifying: (a) `getRendererScript` pins serialized `<svg>` dimensions to `captureCanvas` (`400x400`) even when computed/author styles are asymmetric (`300x150` or `!important`/`max-width`), (b) `clientWidth === 0` fallback keeps `transform: none`, (c) `ResizeObserver`/listener cleanup in test `afterEach`, and (d) mismatched `CAPTURE_RESULT` `ImageBitmap` rejection + `.close()`
  - [x] Add Playwright E2E regression tests in `web/tests/renderer-resilience.spec.ts` verifying: (a) on `375×667` mobile viewport `.monitor-iframe` maintains `1:1` aspect ratio (`Math.abs(width - height) <= 2`), and (b) forcing `.monitor-iframe` to `300px × 150px` (`2:1`) still exports a `400×400` `rocket-launch` image with un-distorted `1:1` star coordinates
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `docs/ARCHITECTURE.md` (document decoupled `#svg-container` `normWidth × normHeight` capture layout vs preview transform scaling)
  - [x] Audit `docs/SECURITY.md`, `README.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`, `mcp.json` (confirm no stale claims or unneeded edits)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (single source of truth, atomic reset, no loose duplicate setters)
  - [x] CSS hygiene verified (zero `!important` in React/SCSS styles, semantic variables from `index.scss`)
  - [x] UI stability & motion verified (no layout shifting, no unprompted hover transforms)
  - [x] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:visual -w web`, `npm run test:web -w web`, `npm run build -w web`)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review(s) below (Web Studio renderer/iframe boundary; resolve all `🔴`/`🟠` findings)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (including new `SvgEngine.test.ts` and `RendererMonitor.test.tsx` cases)
- [x] Visual regression tests: `npm run test:visual -w web` (ensure `SvgRenderer` / `Studio` snapshots remain intact)
- [x] Web E2E tests: `npm run test:web -w web` (including mobile `rocket-launch` `300×150` simulated iframe + pixel-geometry verification)
- [x] Build & Lint: `npm run check:fast` and `npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`fc7d4045-2dce-4a53-be95-fe33fcd58061`)_

### 🎯 Scope & Diff Verification

- Verified `git diff main` strictly matches the approved spec across the 10 expected files (`docs/ARCHITECTURE.md`, `specs/pending/svg-capture-aspect-ratio.md`, `RendererMonitor.tsx`, `RendererMonitor.test.tsx`, `RenderingView.scss`, `SvgRenderer/renderer.html`, `SvgRenderer/renderer.ts`, `SvgRenderer/SvgEngine.ts`, `SvgRenderer/SvgEngine.test.ts`, `web/tests/renderer-resilience.spec.ts`) with zero debug logs or stray edits.

### 🛡️ Runtime Safety, Memory & Security

- `SvgEngine.capture()` enforces target `width × height` parity on `CAPTURE_RESULT` (`ImageBitmap`) after `MAX_CANVAS_DIMENSION` / `MAX_CANVAS_PIXELS` bounds validation and closes mismatched `ImageBitmap` instances cleanly.
- `renderer.ts` registers `ResizeObserver` (JSDOM-guarded) and `resize` once at init with `pagehide` cleanup, remains fully self-contained under `getRendererScript.toString()`, and falls back to `transform: none` in `0x0` viewports.
- Zero `!important` in React/SCSS styles; `RendererMonitor.scss` remains safe for `fit-content` stories while `RenderingView.scss` applies container-query sizing uniformly across desktop and mobile.
- Hermetic unit and Playwright E2E regression tests verify CSS variable sanitization, `300×150` preview scaling, `Bake & Clean` clone pinning, and un-distorted `400×400` Rocket Launch pixel output.

### 📝 Documentation, Security & SEO Audit

- `docs/ARCHITECTURE.md` accurately documents decoupled `#svg-container` layout vs preview scaling, clone dimension pinning, and `ImageBitmap` parity validation; no user-facing format, CLI, MCP, telemetry, or SEO surface changes apply.

### 🔍 Findings

- `🔴 Action Required`: None.
- `🟡 Recommendation`: None.
- `💡 Suggestion`: Optional mention of `"mismatched"` alongside `"stale/empty/oversized"` `ImageBitmap.close()` in `docs/SECURITY.md`; keep pre-existing untracked `web/AGENTS.md` out of commits.

### 🚦 Verdict

- `🟢 Ready for Human Review`

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Web Studio Security Auditor (`aac2fcf8-75dc-4e96-89d4-cdad6d56a2d4`)_

### 🧭 Trust Boundary & Surface Assessment

- `<iframe sandbox="allow-scripts">` isolation, `parentOrigin` / `event.source` / `isRendererMessage` validation, and parent `.monitor-iframe` (`pointer-events: none`) + `.monitor-viewport` (`overflow: hidden`) boundaries hold with no overlay or clickjacking escape.
- `Bake & Clean` strips dynamic tags (`animate`, `animateTransform`, `animateMotion`, `set`, `style`, `script`) and pins cloned root `<svg>` dimensions with `'important'` priority while clearing `min-*`/`max-*` clamping, preventing untrusted SVG CSS from skewing serialized `img` output or inflating canvas allocations past `7680×4320`.
- `ResizeObserver` cannot loop because `updatePreviewTransform()` only writes `transform` on `position: absolute` `#svg-container` inside `overflow: hidden` `100% × 100%` bounds.
- `ImageBitmap.close()` and `URL.revokeObjectURL` cleanup verified across all success, mismatch, oversized, stale, abort, and error paths; `docs/SECURITY.md` section 2 claims remain 100% accurate.

### 🔍 Security Findings

- **Web Studio (Import, Previews, Player)**:
  - `🔴 Critical / High`: None.
  - `🟠 Medium`: None.
  - `🟡 Low / Hardening`: None.
  - `💡 Defense-in-Depth`: Optionally guard `resolvedWidth / resolvedHeight` with `Number.isFinite` for extreme synthetic float inputs in `RendererMonitor.tsx`, and optionally apply `'important'` on `#svg-container` preview `width`/`height`/`transform` against untrusted `<style>` rules targeting `#svg-container` directly.

### 🚦 Security Verdict

- `🟢 Approved`

## 📝 Change Log

- _2026-12-17: Initial spec created for preserving SVG capture and mobile monitor aspect ratio; updated to address subagent spec review blocker and recommendations._
- _2026-12-17: Implemented decoupled SVG capture layout, mobile container-query monitor sizing, `ImageBitmap` parity validation, architecture docs, and unit/E2E regression tests; passed PR & adversarial security reviews (`🟡 To be reviewed`)._
