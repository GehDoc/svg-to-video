# Spec: Zero-Dimension Frame Resilience, Dimension Normalization & Diagnostic Telemetry

**GitHub Issue**: None (diagnostic fix from Umami production telemetry)
**Status**: 🟢 Completed

## 🎯 Objective

Eliminate `"Captured SVG frame dimensions 0x0 exceed safe browser canvas limits."` and related zero/out-of-bounds dimension failures across SVG and Lottie ingestion, resolution calculation, and frame capture (Web Studio & CLI), and enrich Umami telemetry (`file-load`, `conversion-start`, `conversion-success`, `conversion-failed`) so every stage of failure is directly diagnosable.

## 🔍 Root Cause Analysis (Umami Evidence)

From the production Umami extracts (`file-load` -> `conversion-start` -> `conversion-failed`):

- `file-load` reported `inputFormat: "svg"`, `aspectRatio: "landscape"`, `isDimensionsDetected: true`, `detectedDuration: 4.033`.
- `conversion-start` reported `captureMethod: "high-fidelity"`, `format: "webm"`, `fps: 24`, `videoDurationSec: 4.033`.
- `conversion-failed` occurred in `0.51s` (and `0.1s` on retries) with `"Captured SVG frame dimensions 0x0 exceed safe browser canvas limits."`.

Tracing `useRenderer.ts` → `SvgEngine.ts` → `renderer.ts`:

1. **Unchecked `0x0` `ImageBitmap` across IPC / canvas backing-store failure**:
   - `useRenderer.ts` enforces `width >= 2 && height >= 2`, `SvgEngine.loadSource` enforces `targetWidth >= 1 && targetHeight >= 1`, and `renderer.ts` verifies `captureCanvas.width >= 1 && captureCanvas.height >= 1` before calling `createImageBitmap(captureCanvas)` and `postMessage(..., [bitmap])`.
   - When `createImageBitmap(captureCanvas)` yields an empty `0x0` `ImageBitmap` (e.g., canvas backing store allocation failure on browsers with lower pixel budgets like iOS/WebKit's ~16.7M px limit vs `7680x4320` = 33.1M px) OR when cross-origin/sandboxed `blob:` iframe transfer delivers a zeroed/neutered `ImageBitmap` without throwing `DataCloneError`, `renderer.ts` never falls back to `CAPTURE_RESULT_PIXELS`, `SvgEngine.ts` never retries with pixel fallback, and `SvgEngine.ts` conflates `width < 1 || height < 1` with the `"exceed safe browser canvas limits"` error message.
2. **Input Dimension Parsing & Fallback Gaps (`shared/analyzeSvgAnimation.ts`, `LottieInputProvider.ts`)**:
   - `parsePixelDimension` regex accepts malformed strings (`"100-200"`), `Infinity` (`"1e309"`), and negative values; `parseSvgDimensions` sets `isDimensionsDetected = !(isNaN(width) || isNaN(height))` before verifying `width > 0 && height > 0 && Number.isFinite(...)`, causing `<svg width="0" height="0" viewBox="0 0 800 600">` to skip `viewBox` and fall back to `1920x1080` (`isDimensionsDetected: false`). Inline CSS `style="width: ...px; height: ...px"` on `<svg>` is also ignored when attributes and `viewBox` are absent.
   - `LottieInputProvider` validates `Math.round(w) < 1`, allowing `w = 0.5` (`width = 1`), and uses `LOTTIE_MAX_DIMENSION = 16384` while renderers cap at `7680` (acceptable for pre-downscale ingest, though `< 1` collapses under even-flooring).
3. **DRY Resolution Calculation, CLI Odd-Dimension Crash & Lower-Bound Collapse (`useRenderer.ts`, `Studio.tsx`, `useStudioState.ts`, `ConfigPanel.tsx`, `src/index.ts`)**:
   - Dimension limits (`7680`, `7680 * 4320`, `1920x1080` fallback) and resolution logic are duplicated across `shared/`, `src/`, and `web/src/`.
   - `calculateFinalDimensions` (`Math.floor(dim / 2) * 2`) collapses valid `< 2px` or extreme-aspect-ratio dimensions (e.g., `1x1` SVG/Lottie or `2x2000` scaled to `720p`) to `0`.
   - CLI `calculateDimensions` allows odd output dimensions (`101x101`, `1x1`, odd `--scale` results) that crash FFmpeg `yuv420p` encoders (`Mp4FormatGenerator`, `MkvFormatGenerator`, `MovFormatGenerator`), while preserving its distinct fixed `1920x1080` / `1280x720` preset contract (vs Web Studio's aspect-ratio-preserving `1080p`/`720p` height fit).
   - `Studio.tsx` initializes/falls back on probe errors to `{ width: 0, height: 0 }` instead of `1920x1080`, and only checks upper dimension bounds (not `width < 2 || height < 2`).
   - When `!originalDim.isDimensionsDetected`, `ConfigPanel.tsx` displays `'1080p'` while `useStudioState` keeps `config.preset = 'original'`, causing `Scale` slider mismatch and inconsistent `targetDim`.
4. **Lottie Parity Gaps (`LottieEngine.ts`, `LottieCLIStrategy.ts`, `LottieSamplePreview.tsx`)**:
   - `LottieEngine.capture()` does not check `this.ready && this.anim` or `canvas.width < 1 || canvas.height < 1`, does not validate captured `ImageBitmap` dimensions, and has no `getImageData` fallback/diagnostic error if `createImageBitmap(canvas)` returns `0x0`.
5. **Umami Telemetry Blindspots (`shared/analytics-schema.ts`, `shared/rendererTracking.ts`, `fileTracking.ts`)**:
   - `file-load` lacks probed `width`/`height` and `probeError`.
   - `conversion-start` runs _before_ dimension resolution in both `useRenderer.ts` and `src/index.ts`, and `ConversionTracker` lacks resolved `width`/`height`, `resolutionPreset`, `scale`, `errorStage`, and `failedFrame`, making it impossible to pinpoint which pipeline stage or dimension caused a failure.

## 🛠 Technical Strategy

- **Core Technologies**: Shared TypeScript contracts (`shared/`), React Web Studio (`SvgEngine`, `LottieEngine`, `useRenderer`, `Studio`, `useStudioState`), Puppeteer CLI (`src/index.ts`, `SvgCLIStrategy`, `LottieCLIStrategy`), Umami Analytics.
- **Architecture**:
  1. **Single Source of Truth in `shared/dimensionUtils.ts` (DRY across CLI, MCP, Web Studio, Renderers)**:
     - Centralize `DEFAULT_FALLBACK_DIMENSIONS` (`1280x720`), `DEFAULT_FALLBACK_PRESET` (`'720p'`), `MAX_CANVAS_DIMENSION` (`7680`), `MAX_CANVAS_PIXELS` (`7680 * 4320`), `MIN_VIDEO_DIMENSION` (`2`), `MIN_FRAME_DIMENSION` (`1`).
     - Centralize CSS validation (`isValidCssColor`) in `shared/cssUtils.ts` (used by `src/utils/validateOptions.ts` and `src/mcp.ts`).
     - Provide shared helpers: `isValidCanvasDimensions`, `assertCanvasDimensions` (distinct error messages for zero/non-finite vs oversized), `resolveWebOutputDimensions`, and `resolveCliOutputDimensions`.
     - **Explicit `0x0` vs positive clamping**: `resolveWebOutputDimensions(origWidth, origHeight, { preset, scale })` returns `{ width: 0, height: 0 }` when `origWidth <= 0 || origHeight <= 0 || !Number.isFinite(...)` (so `DEFAULT_SOURCE_STATE` and invalid `0x0` probes are still caught by `Studio.tsx` / `useRenderer.ts` instead of silently encoding a blank video), while clamping valid positive inputs (`origWidth > 0 && origHeight > 0`) to even integers `>= MIN_VIDEO_DIMENSION` (`Math.max(2, Math.floor(dim / 2) * 2)`).
     - **Preserve CLI vs Web preset semantics & FFmpeg parity**: `resolveCliOutputDimensions` preserves CLI's fixed 16:9 `1080p` (`1920x1080`) / `720p` (`1280x720`) contract while enforcing integer `>= 1` (and even `>= 2` when `requireEvenDimensions` is true for formats using `yuv420p` such as `mp4`/`mkv`/`mov`/`webm`).
     - **Iframe `.toString()` self-containment**: Keep `isRendererMessage` in `shared/types.ts` 100% literal/self-contained (validating required `forcePixels: boolean`), and require explicit `maxDimension` / `maxPixels` arguments in `getRendererScript(...)` (passed from `SvgEngine.ts` using `MAX_CANVAS_DIMENSION` / `MAX_CANVAS_PIXELS`).
  2. **SVG & Lottie Input Analysis Hardening (`shared/analyzeSvgAnimation.ts`, `LottieInputProvider.ts`)**:
     - `parsePixelDimension`: use strict numeric grammar (`/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*(px)?$/i`) and require `Number.isFinite(num) && num > 0` (returning `NaN` otherwise).
     - `parseSvgDimensions`: require `Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0` before accepting explicit attributes, so `width="0" height="0"` properly falls back to valid finite positive `viewBox`, then inline `<svg style="...">'` (`width`/`height` in px, stripping CSS comments and anchoring property names with `(?:^|;)\s*width\s*:` so `stroke-width`/`min-width`/`max-width` are ignored), then `DEFAULT_FALLBACK_DIMENSIONS` (`1280x720`, `isDimensionsDetected: false`).
     - `LottieInputProvider`: require finite `w >= 1` and `h >= 1` (updating the `>= 0.5` validation message to `>= 1` and syncing `docs/SECURITY.md`), keeping `LOTTIE_MAX_DIMENSION = 16384` so oversized Lotties can still be downscaled via `1080p`/`720p` while `LottieEngine` / `useRenderer` enforce canvas limits on target resolution.
  3. **SVG & Lottie Renderer Frame Capture Resilience (`SvgEngine.ts`, `renderer.ts`, `LottieEngine.ts`, `SvgCLIStrategy.ts`, `LottieCLIStrategy.ts`)**:
     - **`renderer.ts`**: Normalize integer `width`/`height`, verify `captureCanvas.width === normalizedWidth && captureCanvas.height === normalizedHeight` and valid 2D context on load (catching silent browser canvas allocation truncation); after `createImageBitmap(captureCanvas)`, if `bitmap` is `0x0` / invalid OR `data.payload.forcePixels === true`, close `bitmap` and stream `CAPTURE_RESULT_PIXELS` (`ctx.getImageData` -> `ArrayBuffer`).
     - **`SvgEngine.ts`**: Track normalized `targetWidth`/`targetHeight` and `preferPixelTransfer` per session (reset on `mountIframe`/`dispose`). If `CAPTURE_RESULT` delivers an `ImageBitmap` with `width < 1 || height < 1` (guarded with `typeof bitmap.width === 'number' && typeof bitmap.height === 'number'` for existing mock compatibility), close it, set `preferPixelTransfer = true`, and perform **at most one bounded retry** with `forcePixels: true`. Validate reconstructed `ImageBitmap` from `CAPTURE_RESULT_PIXELS` (`>= 1` and within limits) and close on error/abort. Emit distinct diagnostic error for empty/zero-dimension frames vs oversized (`exceed safe browser canvas limits`).
     - **`LottieEngine.ts`**: Mirror `SvgEngine`: normalize integer `targetWidth`/`targetHeight`, verify `canvas.width === normalizedWidth && canvas.height === normalizedHeight` after assignment, guard `this.ready && this.anim` and `canvas.width >= 1 && canvas.height >= 1` in `capture()`, validate `createImageBitmap(canvas)` dimensions (`>= 1` and within limits), fall back to `ctx.getImageData` + `createImageBitmap(imageData)` if `createImageBitmap(canvas)` returns `0x0`, and emit distinct clear errors (always closing invalid `ImageBitmap`s).
     - **`useRenderer.ts`**: Add a defensive check before `session.addFrame` / `session.prepareHold` closing any `0x0` `ImageBitmap` and throwing cleanly before it can reach `encoding.worker.ts`.
     - **CLI Strategies (`SvgCLIStrategy.ts`, `LottieCLIStrategy.ts`)**: Validate positive finite integer viewport dimensions (`>= 1`), verify `<svg>` root element exists in `SvgCLIStrategy.setupPage`, and verify Lottie canvas dimensions match options after assignment in `LottieCLIStrategy.setupPage`.
  4. **Web Studio State Consistency (`Studio.tsx`, `useStudioState.ts`, `useRenderer.ts`, `ConfigPanel.tsx`)**:
     - Replace `{ width: 0, height: 0 }` probe error fallback in both `handleSelectSample` and `handleInputSourceChange` in `Studio.tsx` with `DEFAULT_FALLBACK_DIMENSIONS` (`1280x720`, `isDimensionsDetected: false`, `aspectRatio: 'unknown'`) and record `probeError: true` in `file-load` telemetry.
     - Synchronize `useStudioState`: in `LOAD_SOURCE`, set `preset: DEFAULT_FALLBACK_PRESET` (`'720p'`) when `!originalDim.isDimensionsDetected`, and restore `'original'` only when transitioning from `!state.source.originalDim.isDimensionsDetected` to `action.originalDim.isDimensionsDetected`; in `LOAD_SAMPLE`, set `!originalDim.isDimensionsDetected ? DEFAULT_FALLBACK_PRESET : (sample.preset ?? 'original')`.
     - In `ConfigPanel.tsx`, derive `effectivePreset = !originalDim.isDimensionsDetected ? DEFAULT_FALLBACK_PRESET : preset` and gate the Scale slider on `effectivePreset === 'original'`.
     - In `Studio.tsx`, check both lower bound (`width < 2 || height < 2 || !Number.isFinite(...)`) and upper bound (`> MAX_CANVAS_DIMENSION` or `> MAX_CANVAS_PIXELS`) with distinct `supportError` messages.
  5. **Diagnostic Umami Telemetry (`shared/analytics-schema.ts`, `shared/rendererTracking.ts`, `fileTracking.ts`, `useRenderer.ts`, `src/index.ts`, `src/mcp.ts`)**:
     - Enrich `file-load` with optional `width`, `height`, `probeError` (omitted when `undefined` so existing tests keep exact payload shapes when unused).
     - Enforce strict progressive event contracts in `shared/analytics-schema.ts` (discriminated `file-load` variants for probed / probe-error / rejected loads; non-optional `width`/`height`/`resolutionPreset`/`scale`/`isDimensionsDetected` on `conversion-start`/`conversion-success`; progressive pre-dimension / post-dimension / frame-loop variants on `conversion-failed` and `conversion-cancel`).
     - Resolve probe + output dimensions **before** calling `tracker.start()` in both `useRenderer.ts` and `src/index.ts` (emitting `conversion-failed` with `errorStage: 'validation'` if pre-render probing/validation fails), and track stage (`validation`, `format-check`, `renderer-load`, `encoder-init`, `seek`, `capture`, `encode`, `finalize`, `ffmpeg`) + active frame index without ever including PII, file paths, or raw file contents in error payloads.
- **State Architecture & Source of Truth**:
  - `DEFAULT_FALLBACK_DIMENSIONS` & canvas limits in `shared/dimensionUtils.ts`.
  - `useStudioState` owns `config.preset` atomically on `LOAD_SOURCE` / `LOAD_SAMPLE` / `RESET_STUDIO`.
- **UI, Interaction & Motion Budget**:
  - No new animations, inline styles, or layout shifts; `ConfigPanel` preserves persistent disabled controls.
- **Security & Trust Boundaries**:
  - All input size/dimension bounds enforced before canvas/render allocation; `isRendererMessage` remains self-contained (`toString()`) and validates `forcePixels?: boolean` strictly; pixel fallback enforces `MAX_CANVAS_DIMENSION` and `MAX_CANVAS_PIXELS` (`width * height * 4` byte length check); `ImageBitmap`s are always closed on error/stale/abort paths; no PII or file contents added to Umami telemetry.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect & Senior WebCodecs/Security Reviewer (`d43d64d1-ac56-4c2b-aac7-0c0ed31c34fb`)_

### 🎯 Architecture & Strategy Assessment

- The root cause analysis accurately explains the production `"Captured SVG frame dimensions 0x0 exceed safe browser canvas limits."` failure (`createImageBitmap` returning `0x0` or cross-origin/sandboxed `blob:` iframe `ImageBitmap` transfer arriving zeroed without throwing `DataCloneError`, missing pixel fallback/retry, and conflated error messaging).
- Centralizing dimension limits and resolution helpers in `shared/dimensionUtils.ts`, hardening SVG/Lottie input probing, adding bounded pixel fallback across `SvgEngine` and `LottieEngine`, aligning Studio state, and enriching `file-load` + `ConversionTracker` telemetry is architecturally sound.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker 1 (Resolved in Strategy)**: `getRendererScript.toString()` and `isRendererMessage.toString()` run inside an isolated `blob:` iframe; referencing imported helpers directly would throw `ReferenceError`. `isRendererMessage` stays 100% self-contained and dimension limits are injected as serialized arguments to `getRendererScript`.
- 🔴 **Blocker 2 (Resolved in Strategy)**: CLI `'1080p'`/`'720p'` presets are fixed 16:9 (`1920x1080`/`1280x720`, tested in `tests/cli.spec.ts`) whereas Web Studio preserves aspect ratio (`height`-fit); `resolveCliOutputDimensions` and `resolveWebOutputDimensions` keep these contracts distinct while enforcing even dimensions `>= 2` for CLI formats requiring `yuv420p`.
- 🔴 **Blocker 3 (Resolved in Strategy)**: `resolveWebOutputDimensions` must return `{ width: 0, height: 0 }` on `origWidth <= 0 || origHeight <= 0` so `DEFAULT_SOURCE_STATE` and invalid `0x0` probes are still caught by `Studio.tsx` / `useRenderer.ts` rather than silently rendering a blank `1920x1080` video, while valid positive inputs clamp to `>= 2`.
- 🔴 **Blocker 4 (Resolved in Strategy)**: `useRenderer.ts` and `src/index.ts` must resolve dimensions _before_ `tracker.start()` so `conversion-start` carries resolved `width`, `height`, `resolutionPreset`, `scale`, and `isDimensionsDetected` (emitting `conversion-failed` with `errorStage: 'validation'` if pre-render probing fails).
- 🟡 **Recommendations (Incorporated)**: Strict `parsePixelDimension` numeric regex + finite positive `viewBox` + comment-stripped anchored inline `style` fallback; integer normalization and post-assignment `canvas.width/height` verification in `renderer.ts`, `LottieEngine.ts`, and `LottieCLIStrategy.ts`; bounded single `forcePixels` retry; `typeof bitmap.width === 'number'` guard for existing mocks; `useStudioState` preset transition handling & `ConfigPanel` `effectivePreset`; keeping `LOTTIE_MAX_DIMENSION = 16384` and updating `>= 0.5` message to `>= 1`; conditional telemetry spreads & no-PII error guarantees.
- 💡 **Suggestions (Incorporated)**: Defensive `bitmap.width < 1 || bitmap.height < 1` guard in `useRenderer.ts` before `EncodingSession`, `<svg>` DOM check in `SvgCLIStrategy.setupPage`, and aligning `LottieSamplePreview.tsx` bounds.

### 🚦 Verdict

- 🟡 Approved with Recommendations (all `🔴 Blockers` and `🟡 Recommendations` addressed above before kickoff).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Commit initial spec, push branch, and open Pull Request (`gh pr create`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Shared Contracts & Dimension Normalization (`shared/`)**
  - [x] Create `shared/dimensionUtils.ts` with single-source-of-truth limits, fallback dimensions, validation, and CLI/Web resolution helpers + unit tests
  - [x] Harden `parsePixelDimension` and `parseSvgDimensions` in `shared/analyzeSvgAnimation.ts` + tests
  - [x] Harden `LottieInputProvider.ts` dimension validation (`w >= 1, h >= 1`) and `probeParsedLottie` + tests
  - [x] Extend `shared/types.ts` (`CapturePayload.forcePixels?: boolean`) + `shared/types.test.ts`
  - [x] Extend `shared/analytics-schema.ts` and `shared/rendererTracking.ts` (`errorStage`, `failedFrame`, dimensions, preset, scale, path redaction) + tests
- [x] **Web Studio Renderers & State (`web/src/`)**
  - [x] Update `web/src/components/SvgRenderer/renderer.ts` & `SvgEngine.ts` (serialized limits, post-assignment canvas check, zero-bitmap detection, single `forcePixels` retry, `CAPTURE_RESULT_PIXELS` fallback, distinct diagnostic errors, `ImageBitmap.close()` cleanup) + unit & Playwright resilience tests
  - [x] Update `web/src/components/LottieRenderer/LottieEngine.ts` (canvas/ready checks, `ImageBitmap` dimension validation, `getImageData` fallback, distinct errors) + unit tests
  - [x] Update `web/src/hooks/useRenderer.ts`, `useStudioState.ts`, `Studio.tsx`, `ConfigPanel.tsx`, `LottieSamplePreview.tsx`, and `web/src/utils/tracking/fileTracking.ts` (DRY dimension resolution, non-zero fallback, preset sync, bitmap guard, stage/frame tracking) + tests
- [x] **CLI & MCP Pipeline (`src/`)**
  - [x] Update `src/utils/validateOptions.ts` and `src/index.ts` to use shared dimension constants/helpers (with even-dimension rounding for `yuv420p` formats) and `ConversionTracker` stage/dimension telemetry
  - [x] Harden `src/inputs/SvgCLIStrategy.ts` and `src/inputs/LottieCLIStrategy.ts` viewport/DOM/canvas dimension checks, `bgColor` validation, & request interception + tests
  - [x] Update `src/mcp.ts` `file-load` telemetry parity and `render_svg_to_video` parameter guards
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `docs/ARCHITECTURE.md` (document zero-bitmap pixel fallback & shared dimension contracts)
  - [x] Audit `docs/SECURITY.md` (verify canvas/pixel bounds, Lottie `>= 1` bound, `SvgCLIStrategy` isolation, telemetry redaction, & `forcePixels` message guard)
  - [x] Audit `docs/ANALYTICS.md` (document new `file-load` and `ConversionTracker` diagnostic fields)
  - [x] Audit `README.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`, `mcp.json` (verify no changes needed for internal bugfix/telemetry)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified
  - [x] CSS hygiene verified (zero `!important`, no inline styles)
  - [x] Full verification suite passing (`npm run check:fast`, `npm run test:unit`, `npm run build`, `npm run test:cli`, `npm run test:mcp`, `npm run test:web -w web`, `npm run test:visual -w web`, `npm run test:pack`)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent adversarial security review(s) (CLI/Core & Web Studio)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Metadata, Docker Hub Overview, and HuggingFace Space if needed

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit` (including new tests for `shared/dimensionUtils`, `analyzeSvgAnimation`, `LottieInputProvider`, `SvgEngine`, `LottieEngine`, `useRenderer`, `useStudioState`, `fileTracking`, `rendererTracking`, `shared/types`).
- [x] Browser / E2E Resilience Tests: `npm run test:web -w web` (including Playwright test simulating `0x0` / detached `ImageBitmap` from iframe verifying automatic `forcePixels` / `CAPTURE_RESULT_PIXELS` recovery) and `npm run test:visual -w web`.
- [x] CLI & MCP Integration Tests: `npm run test:cli`, `npm run test:mcp`, and `npm run test:pack` (including odd/zero-attribute SVG `viewBox` normalization to even MP4 `yuv420p` dimensions).
- [x] Build & Lint: `npm run check:fast` and `npm run build` and `npm run build -w web`.

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack PR Reviewer (`0621e7ad-c7b7-4241-91fd-f6d20b9b685a`)_

### 🎯 Scope & Diff Verification

- Changes strictly match the approved spec across `shared/`, `web/`, `src/`, `tests/`, and `docs/`, with zero debug `console.log` statements, zero CSS `!important` rules, and zero React inline `style={{ ... }}` additions.
- `shared/dimensionUtils.ts` provides a DRY single source of truth while preserving CLI fixed-16:9 vs Web height-fit preset contracts and FFmpeg `yuv420p` even-dimension rounding.
- `useStudioState.ts`, `ConfigPanel.tsx`, and `Studio.tsx` maintain atomic state transitions and consistent fallback/preset behavior.

### 🛡️ Runtime Safety, Memory & Security

- `isRendererMessage` (`shared/types.ts`) remains 100% self-contained for `.toString()` iframe injection; `getRendererScript` receives serialized limit arguments.
- `ImageBitmap.close()`, blob URL revocation, `lottie` instance teardown, Puppeteer `browser.close()`, and FFmpeg termination are handled cleanly across error/abort/finally paths.

### 📝 Documentation, Security & SEO Audit

- `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, and `docs/ANALYTICS.md` are synchronized; public SEO/manifest surfaces appropriately require no changes.

### 🔍 Findings

- 🔴 **Action Required**: None.
- 🟡 **Recommendations (Resolved)**: Ticked spec checklist items; re-asserted `assertCanvasDimensions` after `Math.round` in `SvgEngine.ts`, `LottieEngine.ts`, and `renderer.ts`; moved `SvgEngine.targetWidth/Height` assignment inside `runLoad` and reset on `dispose()`.
- 💡 **Suggestions (Resolved)**: Removed stale `preserveOversizedPhraseForMin` JSDoc in `shared/dimensionUtils.ts`; stripped trailing `!important` in `parseInlineStyleDimensions`.

### 🚦 Verdict

- 🟢 Ready for Human Review

## 🛡️ Subagent Security Review

_Reviewed by: CLI & Core Security Auditor (`90eacac7-fc8d-4936-8970-a920b5710302`) and Web Studio Security Auditor (`783af00a-534d-495d-87f0-d2f1e5b22921`)_

### 🧭 Trust Boundary & Surface Assessment

- **CLI / MCP / Core**: `parsePixelDimension` and `parseInlineStyleDimensions` use linear-time non-backtracking parsing with `MAX_DIMENSION_TOKEN_LENGTH = 128`; `validateOptions.ts` and `src/mcp.ts` enforce `isValidCssColor` and strict runtime parameter types; `SvgCLIStrategy` & `LottieCLIStrategy` enforce `setRequestInterception(true)` and `style.setProperty` without CSS interpolation; `ConversionTracker.failed()` redacts paths/URIs and caps lengths (`<= 256`).
- **Web Studio (Import, Previews, Player)**: `SvgRenderer` executes in `<iframe sandbox="allow-scripts">` with strict `origin`/`source` checks, self-contained `isRendererMessage`, bounded single `forcePixels` fallback retry, target-dimension verification on `CAPTURE_RESULT_PIXELS`, `RENDER_ERROR` truncation, and `ImageBitmap.close()` cleanup; `LottieEngine` re-validates `lottie-json` with byte limits and guards `this.disposed` across async `createImageBitmap` calls.

### 🔍 Security Findings

- **CLI / MCP / Core (`90eacac7-fc8d-4936-8970-a920b5710302`)**: Initial audit found `🔴 Critical / High` quadratic ReDoS in `parsePixelDimension`, `🟠 Medium` `bgColor` CSS injection + missing request interception in `SvgCLIStrategy`, and `🟠 Medium` unredacted FS/FFmpeg paths in `ConversionTracker.failed()`. All `🔴`/`🟠` and targeted `🟡` findings were fixed, regression-tested, and **re-verified `🟢 Approved`**.
- **Web Studio (`783af00a-534d-495d-87f0-d2f1e5b22921`)**: Found zero `🔴`/`🟠` issues; `🟡 Low / Hardening` (post-await `this.disposed` guard in `LottieEngine`, post-rounding dimension re-assertion, `isEmptyBitmap` parity, ReDoS alignment) and `💡 Defense-in-Depth` (`CAPTURE_RESULT_PIXELS` target-dimension check, `RENDER_ERROR` cap, `maxPayloadBytes` in `LottieEngine`/`useRenderer`, `effectivePreset` in `Studio.tsx`) were all resolved.

### 🚦 Security Verdict

- 🟢 Approved (CLI/Core re-verified `🟢 Approved`; Web Studio `🟡 Approved with Hardening`, all hardening items resolved and verified)

## 📝 Change Log

- _2026-12-17: Initial spec created by Antigravity and updated with Subagent Spec Review (`d43d64d1-ac56-4c2b-aac7-0c0ed31c34fb`) findings._
- _2026-12-17: Implementation, security hardening, documentation sync, verification suites, and Subagent PR + Security Reviews completed; ready for human review (`🟡 To be reviewed`)._
- _2026-12-17: Addressed PR #320 review feedback (`27c72b7`), updated npm pack snapshot (`ac2ae05`), bumped version to `0.49.4`, and archived spec (`🟢 Completed`)._
