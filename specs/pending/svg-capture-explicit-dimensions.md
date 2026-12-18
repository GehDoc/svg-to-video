# Spec: Set Explicit Pixel Attributes on Captured SVG Clones

**GitHub Issue**: None (follow-up after Firefox Mobile device diagnostic on `v0.49.5`)
**Status**: 🟠 Pending

## 🎯 Objective

Fix SVG export aspect-ratio distortion (such as `0.5×` horizontal squishing on Firefox Mobile and `150×150` blurry rasterization on Chromium for `width="100%" height="100%"` SVGs) by setting explicit pixel `width`/`height` XML attributes, fallback `viewBox`, and `Image` dimensions during `CAPTURE`, starting from a clean revert of PR #321 (`e37ab3a`).

## 🛠 Technical Strategy

- **Core Technologies**: Web Studio sandboxed SVG renderer (`web/src/components/SvgRenderer/renderer.ts`, `SvgEngine.ts`), monitor shell (`RendererMonitor.tsx`, `RenderingView.scss`), Vitest, Playwright E2E.
- **Baseline Revert (`e37ab3a`)**:
  - Commit `e37ab3a` on this branch reverts all 9 code, test, and architecture-doc files from PR #321 (`7cf67ee`) while keeping `v0.49.5` version metadata and historical archived spec intact.
  - Specifically **dropped permanently**: the `renderer.html` Flexbox / `flex-shrink: 0` override and `renderer.ts` `fitPreview()` / `resize` / `pagehide` scaling machinery.
- **Device-Confirmed Root Cause**:
  - On-device diagnostic testing on Firefox Mobile (`ff_mobile_diag.mjs`) proved that `OffscreenCanvas` workers, `WebpEncoder`/`ApngEncoder`/`GifEncoder`, and `LottieRenderer` (`Orbit Rings`) all work cleanly, whereas `SvgRenderer` (`CAPTURE` in `renderer.ts`) fails for SVGs with `width="100%" height="100%"` XML attributes (`rocket.svg`, `radar.svg`, `spinner.svg`, `gear.svg`).
  - When `new Image()` loads an `image/svg+xml` Blob detached from the DOM, browsers determine the `<img>`'s natural rasterization dimensions from the serialized `<svg>` root's **`width` and `height` XML attributes** (ignoring CSS `style="width: 400px; height: 400px"`).
  - With `width="100%" height="100%"`, Chromium falls back to `150×150` (squared by `viewBox="0 0 400 400"`), while Firefox Mobile falls back to the HTML replaced-element default `300×150` (`2:1`). `ctx.drawImage(img, 0, 0, 400, 400)` then stretches `300×150` → `400×400`, producing the `0.5×` horizontal squish with `100px` side margins.
- **Primary Fix (`web/src/components/SvgRenderer/renderer.ts` `CAPTURE`)**:
  1. **Synthesize missing `viewBox` safely (paired positive pixel attributes or inline styles)**:
     - Inside `getRendererScript` (strictly self-contained for `getRendererScript.toString()` serialization), add a strict pixel parser matching `parsePixelDimension` (`trimmed.length <= 128`, `/^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(px)?$/i`, `Number.isFinite(num) && num > 0`).
     - Before step 2 overwrites `clone.style`, if `!clone.hasAttribute('viewBox')`:
       - Check XML attributes (`clone.getAttribute('width')` / `clone.getAttribute('height')`); if both are missing/non-pixel, fall back to inline `clone.style.width` / `clone.style.height` (covering `<svg style="width: 200px; height: 200px">` SVGs).
       - Only synthesize `viewBox="0 0 ${parsedW} ${parsedH}"` from parsed dimensions when **both** width and height resolve to finite positive pixel values; otherwise (e.g., partial `<svg width="200" height="100%">` or missing dimensions) use `0 0 ${captureCanvas.width} ${captureCanvas.height}` together.
  2. **Pin XML attributes & inline CSS dimensions on `clone`**: Set `clone.setAttribute('width', String(captureCanvas.width))` and `clone.setAttribute('height', String(captureCanvas.height))`, plus (when `clone instanceof HTMLElement || clone instanceof SVGElement`) `clone.style.setProperty('width', \`${captureCanvas.width}px\`, 'important')`and`clone.style.setProperty('height', \`${captureCanvas.height}px\`, 'important')`(so baked CSS dimensions from preview`getComputedStyle`cannot re-clamp`clone`inside`<img>`).
  3. **Pin `Image` element dimensions**: Set `img.width = captureCanvas.width` and `img.height = captureCanvas.height` before assigning `img.src = url`.
- **Optional PR #321 Fixes Proposed to Restore (Pending Developer Confirmation at Kickoff)**:
  - **Restore A (`SvgEngine.ts`)**: Enforce `this.targetWidth × this.targetHeight` parity on direct `CAPTURE_RESULT` `ImageBitmap` responses (inside `typeof bitmap.width === 'number' && typeof bitmap.height === 'number'` and after `MAX_CANVAS_DIMENSION` / `MAX_CANVAS_PIXELS` bounds validation), closing mismatched bitmaps to match the existing `CAPTURE_RESULT_PIXELS` guard.
  - **Restore B (`RendererMonitor.tsx` + `RenderingView.scss`)**: Sanitize `width`/`height` with `Number.isFinite(v) && v > 0` and emit `0px` for **both** `--monitor-w` and `--monitor-h` when `!hasDimensions`, paired with container-query `width` + `height` rules in `RenderingView.scss` (`container-type: inline-size` on mobile) so the Live Monitor `<iframe>` itself preserves exact aspect ratio on mobile browsers without touching `RendererMonitor.scss`.
- **State Architecture & Source of Truth**:
  - Output dimensions remain owned by `resolveWebOutputDimensions` (`shared/dimensionUtils.ts`). No new React state or duplicate setters introduced.
- **UI, Interaction & Motion Budget**:
  - Layout stability: `.monitor-viewport` retains `min-height: 240px` on mobile and explicit dimensions match target aspect ratio without layout shifts.
  - CSS hygiene: Zero `!important` in React/SCSS styles; `renderer.html` remains unmodified.
- **Security & Trust Boundaries**:
  - Preserves `<iframe sandbox="allow-scripts">` isolation, `parentOrigin` + `event.source` + `isRendererMessage` validation, `<style>`/`<script>`/SMIL stripping in `Bake & Clean`, and `assertCanvasDimensions` (`<= 7680` per side, `<= 7680×4320` pixels).
  - Strict pixel regex on `width`/`height` attributes rejects non-numeric/unit-mismatched values before building `viewBox`, using only finite positive numbers.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`bc243385-7996-4acd-bd0e-09d52248cea8`)_

### 🎯 Architecture & Strategy Assessment

- Reverting PR #321's `renderer.html` flexbox / `fitPreview()` scaling and fixing `CAPTURE` serialization directly via fallback `viewBox` synthesis, explicit XML `width`/`height` attributes, `!important` CSS dimension pinning on `clone`, and `img.width`/`img.height` assignment directly addresses both Firefox Mobile (`300×150` `0.5×` squish) and Chromium (`150×150` blurry rasterization) for `width="100%" height="100%"` SVGs (`rocket.svg`, `spinner.svg`, `gear.svg`, `radar.svg`).
- Both **Restore A** (`SvgEngine.ts` `ImageBitmap` parity validation) and **Restore B** (`RendererMonitor.tsx` `--monitor-h` + `RenderingView.scss` container-query sizing) are clean, safe, and scoped without breaking Storybook (`RendererMonitor.scss`).

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blockers`: None.
- `🟡 Recommendation` _(addressed above)_: Fall back to inline `clone.style.width` / `clone.style.height` before `captureCanvas` when synthesizing a missing `viewBox` (covering `<svg style="width: 200px; height: 200px">`).
- `🟡 Recommendation` _(addressed above)_: Require `.trim()`, `<= 128` token length, scientific notation support, and `Number.isFinite(num) && num > 0`, and only synthesize `viewBox` from parsed values when **both** width and height resolve cleanly (never mix partial `<svg width="200" height="100%">`).
- `🟡 Recommendation` _(addressed in task list below)_: Run at least one `CAPTURE` test in `SvgEngine.test.ts` through `new Function('return (' + getRendererScript.toString() + ')')()` to guarantee zero accidental module-scope dependencies.
- `🟡 Recommendation` _(addressed in task list below)_: In `renderer-resilience.spec.ts`, explicitly switch `#format` to `gif` and use short `#duration` / `#fps` (e.g. `0.5s` @ `10fps`) on `rocket-launch` so the E2E stays fast and codec-independent while verifying `star-1`/`star-2` pixel positions.
- `💡 Suggestion` _(addressed above)_: Keep `preserveAspectRatio`, and in Restore B emit `0px` for both `--monitor-w` and `--monitor-h` when `!hasDimensions`.

### 🚦 Verdict

- `🟡 Approved with Recommendations` (all 4 recommendations and Restore B tweak incorporated into the strategy and task list).

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Commit spec as second commit on branch, push, and open draft PR via `gh pr create`
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`) — including confirmation on Restore A (`SvgEngine.ts`) and Restore B (`RendererMonitor.tsx` + `RenderingView.scss`)
- [ ] **Core Fix (`SvgRenderer/renderer.ts`)**
  - [ ] Inside `getRendererScript`, add self-contained `parsePositivePixelDimension` helper and synthesize missing `viewBox` from paired XML attributes → inline `style` → `captureCanvas` fallback
  - [ ] Set `clone.setAttribute('width', ...)` and `clone.setAttribute('height', ...)` plus `clone.style.setProperty('width'/'height', ..., 'important')` (guarded by `HTMLElement | SVGElement`)
  - [ ] Set `img.width = captureCanvas.width` and `img.height = captureCanvas.height` before `img.src = url`
- [ ] **Proposed Restorations from PR #321 (if approved at kickoff)**
  - [ ] Restore A: Add `targetWidth × targetHeight` parity check (closing mismatched `ImageBitmap`) on direct `CAPTURE_RESULT` in `web/src/components/SvgRenderer/SvgEngine.ts`
  - [ ] Restore B: Sanitize `width`/`height` (emitting `0px` for both `--monitor-w`/`--monitor-h` when `!hasDimensions`) in `web/src/components/RendererMonitor.tsx`, and add container-query paired `width` + `height` sizing in `web/src/components/RenderingView.scss`
- [ ] **Regression Tests**
  - [ ] Add unit tests in `web/src/components/SvgRenderer/SvgEngine.test.ts` verifying: (a) serialized `<svg>` with `width="100%" height="100%"` gets `width="400"` / `height="400"` XML attributes, `!important` CSS dimensions, and `img.width`/`img.height = 400` (executed via `new Function(...)` isolation), (b) SVGs without `viewBox` (`<svg width="200" height="200">` and `<svg style="width: 200px; height: 200px">`) exported at `400×400` synthesize `viewBox="0 0 200 200"` + `width="400" height="400"`, while partial `<svg width="200" height="100%">` falls back to `viewBox="0 0 400 400"`, and (c) mismatched `CAPTURE_RESULT` `ImageBitmap` rejection + `.close()` (if Restore A approved)
  - [ ] Add `--monitor-h` / non-finite / partial-invalid sanitization tests in `web/src/components/RendererMonitor.test.tsx` (if Restore B approved)
  - [ ] Add Playwright E2E regression test in `web/tests/renderer-resilience.spec.ts` verifying `rocket-launch` (exported as fast `gif`, `0.5s` @ `10fps`) produces `400×400` with un-distorted `star-1` `(80, 100)` / `star-2` `(320, 120)` pixel coordinates on mobile viewport (`375×667`) and under a forced `300×150` `<iframe>` override
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Audit `docs/ARCHITECTURE.md` (document explicit XML `width`/`height` + fallback `viewBox` pinning in `Bake & Clean` serialization)
  - [ ] Audit `docs/SECURITY.md`, `README.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`, `mcp.json`
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity, CSS hygiene (zero `!important` in React/SCSS), UI stability verified
  - [ ] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:visual -w web`, `npm run test:web -w web`, `npm run build -w web`)
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Complete independent adversarial security review below (Web Studio renderer/iframe boundary)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics
  - [ ] Audit Docker Hub Short Description & Overview Markdown
  - [ ] Audit/sync HuggingFace Space (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [ ] Unit tests: `npm run test:unit`
- [ ] Visual regression tests: `npm run test:visual -w web`
- [ ] Web E2E tests: `npm run test:web -w web`
- [ ] Build & Lint: `npm run check:fast` and `npm run build -w web`

## 🕵️ Subagent PR Review

_Pending implementation._

## 🛡️ Subagent Security Review

_Pending implementation._

## 📝 Change Log

- _2026-12-18: Initial spec created after reverting PR #321 (`e37ab3a`) and diagnosing `new Image()` SVG attribute sizing on Firefox Mobile._
