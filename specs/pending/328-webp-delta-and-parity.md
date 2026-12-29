# Spec: 328 - Web/CLI Parity, Hold-Frame Pose Alignment & WebP Delta-Frame Cropping

**GitHub Issue**: [#328](https://github.com/GehDoc/svg-to-video/issues/328) _(Scoped strictly to Bullet 3 per developer direction; Bullet 1 was intentionally skipped and Bullet 2 was completed in #367 / `v0.54.1`.)_
**Status**: 🟡 To be reviewed

## 🎯 Objective

Resolve the remaining Bullet 3 items of Issue #328 by adding bounding-box delta-frame cropping and identical/hold-frame collapsing to `shared/webpMuxer.ts` and `WebpEncoder`, aligning Web Studio's hold-frame final pose timestamp with CLI's `tpad=stop_mode=clone` frame, aligning CLI/MCP `720p`/`1080p` resolution presets with Web Studio's proportional aspect-ratio-preserving height fit, and documenting WebP quality parity across Web Studio and CLI/MCP.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript, RIFF WebP container muxing (`shared/webpMuxer.ts`), WebCodecs / Canvas `convertToBlob` & `toBlob` (`WebpEncoder`), Dedicated Web Worker (`encoding.worker.ts`), Web Animations API / SMIL / Lottie seeking (`useRenderer.ts`).
- **Architecture**: Shared RIFF WebP muxer (`shared/webpMuxer.ts`), Web Studio encoder (`web/src/utils/encoders/WebpEncoder.ts`), Web Studio render loop (`web/src/hooks/useRenderer.ts`), shared dimension utilities (`shared/dimensionUtils.ts`), MCP tool schema (`src/mcp.ts`), and project documentation (`docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`).
- **Key Dependencies**: None added.

### 1. Confirmed Baseline State on `main`

- **`MAX_FPS = 240`**: Already unified in `shared/dimensionUtils.ts` and wired through `ConfigPanel.tsx`, `Studio.tsx`, `useRenderer.ts`, and `src/utils/validateOptions.ts`.
- **Web Studio WebP Quality Presets**: Already added in #353 / `v0.50.0` (`WEBP_QUALITY_MAP`: `low: 0.60`, `medium: 0.75`, `high: 0.90`, `very-high: 0.98`, documented in `docs/data/formats.json`, `docs/ARCHITECTURE.md`, and `docs/FAQ.md`), complementing CLI `--quality 1..99` (lossy) and `100` (lossless BGRA).

### 2. WebP Delta-Frame Cropping & Identical/Hold Frame Collapsing (`shared/webpMuxer.ts` & `WebpEncoder.ts`)

- **`shared/webpMuxer.ts`**:
  - Export `MAX_WEBP_FRAME_DURATION_MS = 0xffffff` (24-bit `ANMF` frame duration cap), `WebpCropRect` (`{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }`), and `ParsedWebpFrameInfo` (`{ readonly x: number; readonly y: number; readonly width: number; readonly height: number; readonly durationMs: number; readonly disposeToBackground: boolean; readonly blend: boolean }`).
  - Extend `MuxWebpFrameInput` with optional backwards-compatible frame rectangle and compositing fields:
    - `x?: number` (even non-negative integer; defaults to `0`)
    - `y?: number` (even non-negative integer; defaults to `0`)
    - `width?: number` (integer `>= 1`; defaults to `options.width - x`)
    - `height?: number` (integer `>= 1`; defaults to `options.height - y`)
    - `disposeToBackground?: boolean` (defaults to `true` for full-canvas backwards compatibility)
    - `blend?: boolean` (defaults to `false`, emitting `ANMF_FLAG_NO_BLEND`)
  - Validate every `ANMF` frame rectangle in `muxAnimatedWebp()` before allocation: `x >= 0`, `y >= 0`, `(x & 1) === 0`, `(y & 1) === 0`, `width >= 1`, `height >= 1`, `x + width <= options.width`, and `y + height <= options.height` (throwing explicit errors on violation per WebP spec `frameX * 2` / `frameY * 2` and bounds invariants).
  - Write `frameX >>> 1`, `frameY >>> 1`, `frameWidth - 1`, `frameHeight - 1`, and `(disposeToBackground ? ANMF_FLAG_DISPOSE_BG : 0) | (blend ? 0 : ANMF_FLAG_NO_BLEND)` into each `ANMF` header.
  - Export pure `computeWebpDeltaRect(prevRgba, currRgba, width, height, isTransparent): WebpCropRect | null`:
    - Unconditionally validate `assertValidDimensions(width, height)` and `currRgba.length === width * height * 4` (even when `prevRgba === null`), and validate `prevRgba.length === width * height * 4` when non-null.
    - When `prevRgba === null` (Frame 0), return `{ x: 0, y: 0, width, height }` so Frame 0 always initializes and overwrites 100% of the canvas (ensuring clean first-frame paint and clean canvas reset when an animation loops).
    - When `prevRgba !== null`, scan RGBA pixels to compute the minimal dirty bounding box `[minX..maxX, minY..maxY]`. When `isTransparent` is `true`, treat two zero-alpha pixels (`prev[a] === 0 && curr[a] === 0`) as visually identical regardless of RGB channel bytes.
    - If no pixels differ, return `null` (signaling the encoder to extend/split the previous frame's `durationMs` rather than encoding a redundant frame).
    - Otherwise, round `minX` and `minY` down to even integers (`x = minX & ~1`, `y = minY & ~1`) per WebP `ANMF` even-offset requirements, returning `{ x, y, width: maxX - x + 1, height: maxY - y + 1 }`.
  - Harden `parseWebpInfo()` and extend `ParsedWebpInfo` with `frames?: ParsedWebpFrameInfo[]`:
    - Reject any `ANMF` chunk with `chunk.payload.length < 16`.
    - Parse and validate each `ANMF` header (`x = readUint24LE(0) * 2`, `y = readUint24LE(3) * 2`, `frameWidth = readUint24LE(6) + 1`, `frameHeight = readUint24LE(9) + 1`, `durationMs = readUint24LE(12)`, `disposeToBackground = (flags & ANMF_FLAG_DISPOSE_BG) !== 0`, `blend = (flags & ANMF_FLAG_NO_BLEND) === 0`), asserting `assertValidDimensions(frameWidth, frameHeight)` and `x + frameWidth <= MAX_WEBP_DIMENSION`, `y + frameHeight <= MAX_WEBP_DIMENSION`.
    - Validate both `VP8 ` (`parseVp8Dimensions()`) and `VP8L` (`parseVp8lHeader()`) subchunks inside `ANMF`, asserting `assertValidDimensions()` and verifying inner bitstream dimensions do not exceed `(frameWidth, frameHeight)`.
    - After scanning all chunks (so out-of-order `ANMF` before `VP8X` cannot bypass validation), verify every parsed `ANMF` rectangle satisfies `x + frameWidth <= width && y + frameHeight <= height` when `VP8X` canvas dimensions were parsed.
- **`web/src/utils/encoders/WebpEncoder.ts`**:
  - Cache `this.ctx` (`canvas.getContext('2d', { alpha: options.isTransparent })`), a lazily allocated reusable `scratchCanvas` / `scratchCtx` (created only when a delta rect is strictly smaller than the full canvas), `this.prevFramePixels: Uint8ClampedArray | null`, and `this.holdFrameCaptured: boolean`.
  - Reset all instance fields (shrinking `scratchCanvas` to `0x0`, clearing `scratchCtx`, `prevFramePixels = null`, `holdFrameCaptured = false`) uniformly in `init()`, `finalize()`, and `cancel()`.
  - Allocate `scratchCanvas` safely for both Dedicated Web Workers and main-thread DOM (`'convertToBlob' in this.canvas && typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas')`); throw explicitly (shrinking `scratchCanvas` to `0x0`) if `getContext('2d', { alpha: options.isTransparent })` returns `null`, and call `scratchCtx.clearRect(0, 0, cropRect.width, cropRect.height)` unconditionally before `scratchCtx.drawImage(...)` whenever cropping.
  - Validate frame step durations via a shared `computeAccumulatedDurationMs(durationMs)` helper mirroring `ApngEncoder`: reject non-finite / `<= 0` / `> MAX_WEBP_SINGLE_STEP_DURATION_MS` (`3_600_000` ms) / non-safe-integer `Math.round(targetMs + durationMs)` before updating `targetMs` / `emittedMs`.
  - Route identical-frame duration extension (`cropRect === null`) and repeated hold-frame extension (`addHoldFrame()`) through one shared `extendLastFrameDuration(durationMs)` helper:
    - Extends `lastFrame.durationMs` up to `MAX_WEBP_FRAME_DURATION_MS` (`0xffffff`).
    - When overflow remains (`overflow > 0`), charges `8 + (16 + lastFrame.payload.byteLength) + ((16 + lastFrame.payload.byteLength) & 1)` bytes per overflow chunk against `this.totalPayloadBytes` and enforces `MAX_WEBP_BUFFER_BYTES` **before** pushing each split frame (reusing `lastFrame.payload` and `lastFrame.{x, y, width, height, disposeToBackground, blend}` without calling `convertToBlob()`).
  - In `addFrame()`:
    - Reset `this.holdFrameCaptured = false` and compute `frameDurationMs = this.computeAccumulatedDurationMs(durationMs)`.
    - When `this.ctx` exposes `getImageData` (real `OffscreenCanvasRenderingContext2D` / `CanvasRenderingContext2D`; minimal unit-test mocks without `getImageData` fall back cleanly to full-canvas encoding):
      - Read `currentPixels = this.ctx.getImageData(0, 0, width, height).data` and compute `cropRect = computeWebpDeltaRect(this.prevFramePixels, currentPixels, width, height, this.options.isTransparent)`.
      - If `cropRect === null` and `this.frames.length > 0`, invoke `this.extendLastFrameDuration(frameDurationMs)` and return early (zero `convertToBlob` calls, zero extra `ANMF` chunks).
      - Otherwise (Note: `computeWebpDeltaRect` guarantees non-null for Frame 0 when `prevFramePixels === null`; if `cropRect === null` with `frames.length === 0`, treat as full canvas), encode `scratchCanvas` when `cropRect` is smaller than `width x height` or `this.canvas` directly when full-canvas, extract payload, check `MAX_WEBP_BUFFER_BYTES`, update `this.prevFramePixels = currentPixels`, and push `{ payload, durationMs: frameDurationMs, x: cropRect.x, y: cropRect.y, width: cropRect.width, height: cropRect.height, disposeToBackground: false, blend: false }` (`DISPOSE_NONE | NO_BLEND`, `0x02`).
  - Implement `prepareHold()` and `addHoldFrame()` on `WebpEncoder`:
    - `prepareHold()` sets `this.holdFrameCaptured = false`.
    - On first `addHoldFrame(timestampMs, durationMs)` (`!this.holdFrameCaptured || this.frames.length === 0`), delegates to `await this.addFrame(timestampMs, durationMs)` and sets `this.holdFrameCaptured = true`.
    - On subsequent `addHoldFrame()` calls, computes `frameDurationMs = this.computeAccumulatedDurationMs(durationMs)` and calls `this.extendLastFrameDuration(frameDurationMs)` with zero `getImageData()` or `convertToBlob()` calls.

### 3. Hold-Frame Final Pose Timestamp Alignment (`web/src/hooks/useRenderer.ts`)

- Align both the animation loop and hold-frame pose seek to the exact same expression (`((frame - 1) / settings.fps) * 1000`) so there is zero IEEE-754 1-ULP drift relative to CLI (`src/index.ts`):
  - Animation loop: `const timeMs = ((frame - 1) / settings.fps) * 1000;`
  - Hold-frame pose seek:
    ```ts
    const finalPoseTimeMs =
      totalAnimationFrames > 0
        ? ((totalAnimationFrames - 1) / settings.fps) * 1000
        : 0;
    await rendererRef.current.seek(finalPoseTimeMs);
    ```
- This matches CLI's `((totalFrames - 1) / fps) * 1000` final animation pose cloned by FFmpeg's `tpad=stop_mode=clone`, preventing CSS animations without `animation-fill-mode: forwards`, SMIL animations without `fill="freeze"`, or looping animations from snapping back to `t = 0` at exact `t = duration * 1000`.

### 4. Resolution Preset Alignment & WebP Quality Parity (`shared/dimensionUtils.ts`, `src/index.ts`, `src/mcp.ts`, Docs)

- **Align CLI/MCP `720p` / `1080p` with Web Studio Proportional Fit (`shared/dimensionUtils.ts`)**:
  - Extract a single shared helper `computeScaledPresetDimensions(origWidth, origHeight, preset, scale)` used by both `resolveWebOutputDimensions()` and `resolveCliOutputDimensions()` so `720p` and `1080p` behave identically across Web Studio, CLI, and MCP:
    - `720p` scales proportionally preserving input aspect ratio (`width = origWidth * (720 / origHeight)`, `height = 720` assigned directly to avoid IEEE-754 float underflow such as `49 * (720 / 49) < 720` flooring to `718`; e.g., `1:1` -> `720x720`, `500x300` -> `1200x720`, `1280x720` -> `1280x720`).
    - `1080p` scales proportionally preserving input aspect ratio (`width = origWidth * (1080 / origHeight)`, `height = 1080` assigned directly; e.g., `1:1` -> `1080x1080`, `500x300` -> `1800x1080`, `1920x1080` -> `1920x1080`).
    - Scope `scale` validation (`!Number.isFinite(scale) || scale <= 0`) strictly to `preset === 'original'` so `720p`/`1080p` callers passing arbitrary `scale` values preserve existing behavior; non-positive or non-finite `origWidth` / `origHeight` (or `scale <= 0` for `original`) returns `0x0` consistently across both resolvers.
  - When `requireEven` is `true` in `resolveCliOutputDimensions()` (for `mp4`, `webm`, `webp`, `mkv`, opaque `mov`), apply `evenDimensionFloor(rawWidth, MIN_VIDEO_DIMENSION)` directly on the unrounded scaled float (and compare against `Math.max(MIN_FRAME_DIMENSION, Math.round(rawWidth))` for `adjustedForCodec`) so even-constrained CLI outputs match `resolveWebOutputDimensions()` pixel-for-pixel across every aspect ratio; when `requireEven` is `false` (`gif`, `apng`, transparent `mov`), use `Math.max(MIN_FRAME_DIMENSION, Math.round(rawWidth))`.
  - Preserve custom explicit `WIDTHxHEIGHT` support in `resolveCliOutputDimensions()` (e.g., `--resolution 1920x1080`, `--resolution 1080x1080`, `--resolution 1080x1920`) for users who want fixed dimensions regardless of input aspect ratio.
  - Update `src/index.ts` (`calculateDimensions` fallback warning when `!probeResult.isDimensionsDetected` for any non-`WxH` preset, plus `--resolution` CLI help text), `src/mcp.ts` (`resolution` schema description), `shared/dimensionUtils.test.ts`, and `tests/cli.spec.ts` (`font-test.svg` `500x300` at `--resolution 1080p` -> `1800x1080`).
- **Documentation**:
  - Update `docs/CLI.md` and `docs/MCP.md` to document `720p`/`1080p` proportional height-fit matching Web Studio alongside custom `WIDTHxHEIGHT`.
  - Document WebP delta-frame cropping (`computeWebpDeltaRect`, even `frameX`/`frameY`, `DISPOSE_NONE | NO_BLEND` `0x02` flags on delta frames vs. `0x03` default for full-canvas `muxAnimatedWebp` callers, identical/hold collapsing, and the negligible lossy VP8 boundary quantization tradeoff), hold-frame pose alignment (`((totalFrames - 1) / fps) * 1000`), unified proportional `720p`/`1080p` sizing, and Web Studio quality factors (`0.60`–`0.98`) vs. CLI `--quality 1..99` / `100` lossless BGRA in `docs/ARCHITECTURE.md` and `docs/SECURITY.md`.

### State Architecture, UI & Security Boundaries

- **State Architecture & Source of Truth**: No React state or Studio config schema changes (`useStudioState` remains untouched). `WebpEncoder` resets all mutable frame, pixel, and scratch canvas buffers uniformly in `init()`, `finalize()`, and `cancel()`.
- **UI, Interaction & Motion Budget**: Zero UI component, SCSS, or layout changes.
- **Security & Trust Boundaries**:
  - `muxAnimatedWebp()` validates `ANMF` frame coordinates `(x, y, width, height)` are integers within `[0..options.width] x [0..options.height]` with even `x`/`y` before computing offsets or allocating buffers.
  - `parseWebpInfo()` rejects `< 16`-byte `ANMF` payloads, validates `ANMF` frame dimensions and `VP8 `/`VP8L` subchunk dimensions (must fit within `ANMF` rect), and enforces `x + width <= canvasWidth && y + height <= canvasHeight` post-loop against `VP8X` canvas dimensions regardless of chunk order.
  - `WebpEncoder` retains at most one `prevFramePixels` buffer (`width * height * 4` bytes, bounded by `MAX_WEBP_DIMENSION = 16383` and `MAX_CANVAS_PIXELS = 7680 * 4320`), validates step durations against `MAX_WEBP_SINGLE_STEP_DURATION_MS` and `Number.isSafeInteger`, and enforces `MAX_WEBP_BUFFER_BYTES = 256 MiB` across all encoded and duration-split `ANMF` chunks.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer + Security Auditor (`4e2aca87-03c3-4a75-a19e-d67f6bd2c9e4`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed `MuxWebpFrameInput` backwards-compatible extension (`x`, `y`, `width`, `height`, `disposeToBackground`, `blend`), Frame 0 full-canvas initialization (safe initial paint and loop restart), zero-alpha visual equality in `computeWebpDeltaRect()`, even `frameX`/`frameY` rounding (`& ~1`), `WebpEncoder` `prepareHold()`/`addHoldFrame()` worker integration, and `useRenderer.ts` hold-frame pose alignment (`((totalAnimationFrames - 1) / settings.fps) * 1000`) align cleanly with CLI `tpad=stop_mode=clone` and repository patterns.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers (Addressed in Technical Strategy & Task List)**:
  1. `cropRect === null` overflow branch in `WebpEncoder.addFrame()`: Added shared `extendLastFrameDuration()` helper handling both identical-frame and hold-frame duration extension + `MAX_WEBP_FRAME_DURATION_MS` overflow splitting so `cropRect === null` never falls through to `cropRect.x` or calls `convertToBlob()` redundantly.
  2. Incomplete `ANMF` security validation in `parseWebpInfo()`: Added `< 16`-byte `ANMF` payload rejection, `ANMF` header coordinate/dimension bounds checks, `VP8 ` + `VP8L` subchunk dimension validation inside `ANMF` (must not exceed `ANMF` rect), and post-loop `VP8X` canvas containment checks regardless of chunk order.
- **🟡 Recommendations (Incorporated Above & in Task List)**:
  1. Environment-safe `scratchCanvas` allocation (Worker `OffscreenCanvas` vs. `HTMLCanvasElement`), null-context guard with `0x0` cleanup, unconditional `clearRect()` before `drawImage()`, and uniform resets in `init()`/`finalize()`/`cancel()`.
  2. Byte accounting (`MAX_WEBP_BUFFER_BYTES`) on every split overflow chunk and `computeAccumulatedDurationMs()` validation (`MAX_WEBP_SINGLE_STEP_DURATION_MS` + `Number.isSafeInteger`).
  3. Exact zero-ULP float expression `((frame - 1) / settings.fps) * 1000` shared across `useRenderer.ts` animation and hold-frame seeks.
  4. Always validate `assertValidDimensions` and `currRgba.length` in `computeWebpDeltaRect()` even on Frame 0 (`prevRgba === null`).
  5. Update stale `0x03`/`DISPOSE_BG` references in `docs/ARCHITECTURE.md` and `web/tests/rendering-transparency.spec.ts`, add `parseWebpInfo()` `frames` assertions in E2E, and clarify `src/mcp.ts` `resolution` schema description alongside `docs/CLI.md` and `docs/MCP.md`.
- **💡 Suggestions (Incorporated Above & in Task List)**:
  1. Export `ParsedWebpFrameInfo` type for `ParsedWebpInfo.frames`.
  2. Add loop-restart (`0 -> last -> 0`) `ImageDecoder` pixel assertion on delta-cropped WebP in `web/tests/rendering-transparency.spec.ts`.
  3. Document the negligible lossy VP8 boundary quantization tradeoff of `NO_BLEND` delta cropping in `docs/ARCHITECTURE.md`.

### 🚦 Verdict

- **🟢 Approved** _(Re-verified by `4e2aca87-03c3-4a75-a19e-d67f6bd2c9e4`, including §4 CLI/MCP `720p`/`1080p` proportional sizing alignment: confirmed caller/test impact across `shared/dimensionUtils.test.ts`, `tests/cli.spec.ts`, `src/index.ts`, and `src/mcp.ts`, plus direct `720`/`1080` height assignment and `original`-scoped `scale` validation; ready for developer kickoff approval.)_

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`4e2aca87-03c3-4a75-a19e-d67f6bd2c9e4`)
  - [x] Commit spec, push branch `feat/328-webp-delta-and-parity`, and open PR (`Closes #328` / `Part of #328`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Shared WebP Muxer & Resolution Parity**
  - [x] Add `MAX_WEBP_FRAME_DURATION_MS`, `WebpCropRect`, `ParsedWebpFrameInfo`, `computeWebpDeltaRect()`, `ANMF` frame rect/flags support + validation in `muxAnimatedWebp()`, and hardened `ANMF` / `VP8 ` / `VP8L` / post-loop `VP8X` bounds checks + `frames` inspection in `parseWebpInfo()` (`shared/webpMuxer.ts`)
  - [x] Align `resolveCliOutputDimensions()` `720p`/`1080p` presets with `resolveWebOutputDimensions()` via shared `computeScaledPresetDimensions()` in `shared/dimensionUtils.ts`, and update fallback warning + `--resolution` descriptions in `src/index.ts` and `src/mcp.ts`
- [x] **Web Studio Encoder & Hold-Frame Pose Alignment**
  - [x] Implement bounding-box delta cropping, `extendLastFrameDuration()` overflow splitting, `computeAccumulatedDurationMs()`, `prepareHold()` / `addHoldFrame()`, environment-safe `scratchCanvas` + unconditional `clearRect()`, and lifecycle cleanup in `web/src/utils/encoders/WebpEncoder.ts`
  - [x] Align Web Studio animation loop and hold-frame seek timestamps in `web/src/hooks/useRenderer.ts` to `((frame - 1) / settings.fps) * 1000` and `((totalAnimationFrames - 1) / settings.fps) * 1000`
- [x] **Tests & E2E Coverage**
  - [x] Update unit tests in `shared/dimensionUtils.test.ts` and E2E assertion in `tests/cli.spec.ts` (`font-test.svg` `500x300` at `--resolution 1080p` -> `1800x1080`, `720p` proportional fit, explicit `1920x1080` custom dimensions, and non-positive input guards)
  - [x] Add unit tests in `shared/webpMuxer.test.ts` covering `computeWebpDeltaRect()`, custom `ANMF` rect/flags muxing & `frames` parsing, odd offset / out-of-bounds rejection, `< 16`-byte `ANMF`, `VP8 ` subchunk bounds, and out-of-order `ANMF` before `VP8X` rejection
  - [x] Add unit tests in `web/src/utils/encoders/WebpEncoder.test.ts` covering pixel-level delta-frame cropping, transparent zero-alpha equality, identical-frame collapsing, `prepareHold()`/`addHoldFrame()` duration extension & overflow splitting (with `MAX_WEBP_BUFFER_BYTES` enforcement), and `init()`/`finalize()`/`cancel()` scratch canvas cleanup
  - [x] Add unit test in `web/src/hooks/useRenderer.hook.test.ts` verifying hold-frame pose seek timestamp matches `((totalAnimationFrames - 1) / fps) * 1000`
  - [x] Update & verify `web/tests/rendering-transparency.spec.ts` (update stale `DISPOSE_BG` comment, assert `parseWebpInfo().frames` delta rects, and verify `ImageDecoder` pixel accuracy across `0 -> last -> 0` loop restart; hold frames covered in `WebpEncoder.test.ts` and `useRenderer.hook.test.ts`)
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `docs/ARCHITECTURE.md` (unified proportional `720p`/`1080p` sizing, hold-frame pose parity, WebP delta cropping `0x02` vs. `0x03`, lossy delta tradeoff & quality notes)
  - [x] Update `docs/CLI.md` and `docs/MCP.md` (`720p`/`1080p` proportional height-fit matching Web Studio vs. custom `WIDTHxHEIGHT`)
  - [x] Audit `docs/SECURITY.md` (`ANMF` frame rectangle bounds, `VP8 `/`VP8L` subchunk bounds, and `MAX_WEBP_FRAME_DURATION_MS` / `MAX_WEBP_BUFFER_BYTES` enforcement)
  - [x] Audit `README.md`, `docs/FAQ.md`, `docs/ANALYTICS.md`, SEO files (`web/src/app/layout.tsx`, `SeoFallback.tsx`, `package.json`, `mcp.json`) — update only if applicable
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] Code quality, buffer cleanup, and test fixture standards verified
  - [x] Verification tests passing cleanly
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent adversarial security review (Web Studio & Shared RIFF WebP parser/muxer bounds)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Fast checks: `npm run check:fast`
- [x] Unit tests: `npm run test:unit`
- [x] Web Studio E2E tests: `npm run test:web -w web -- tests/rendering-transparency.spec.ts tests/metadata-integrity.spec.ts`
- [x] CLI & MCP integration tests: `npm run test:cli && npm run test:mcp`
- [x] Build: `npm run build && npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect + Senior WebCodecs Engineer (`d9652d71-9f36-4649-abc8-5ef23f9061eb`)_

### 🎯 Scope & Diff Verification

- Verified `git diff main` across 17 files strictly implements Issue #328 Bullet 3 with zero stray diffs, zero lockfile edits, and zero debug `console.log` statements.
- Confirmed `computeScaledPresetDimensions()`, `((frame - 1) / settings.fps) * 1000` hold-frame pose alignment, and hermetic tests adhere to all repository standards.

### 🛡️ Runtime Safety, Memory & Security

- Verified `WebpEncoder` `resetState()` (`0x0` scratch canvas teardown across `init()`/`finalize()`/`cancel()`), `ensureScratchSurface()` unconditional `clearRect()`, `extendLastFrameDuration()` overflow splitting + `MAX_WEBP_BUFFER_BYTES` accounting, and `shared/webpMuxer.ts` `ANMF`/`VP8 `/`VP8L`/`VP8X` bounds checks.

### 📝 Documentation, Security & SEO Audit

- Verified `docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, and `docs/SECURITY.md` synchronization, and confirmed `README.md`, `docs/FAQ.md`, `docs/ANALYTICS.md`, SEO metadata, `package.json`, and `mcp.json` require no edits.

### 🔍 Findings

- **🔴 Action Required**: _None._
- **🟡 Recommendation (Applied)**:
  1. Switched `computeScaledPresetDimensions()` (`shared/dimensionUtils.ts`) to multiply-first `(origWidth * 720) / origHeight` and `(origWidth * 1080) / origHeight` (eliminating IEEE-754 underflow such as `39x39` flooring to `718x720`), with regression tests in `shared/dimensionUtils.test.ts`.
  2. Added explicit `MAX_WEBP_BUFFER_BYTES` overflow-rejection and `cancel()` scratch-canvas `0x0` assertions in `web/src/utils/encoders/WebpEncoder.test.ts`.
- **💡 Suggestion (Applied)**: Aligned E2E checklist wording (`0 -> last -> 0` loop restart in `web/tests/rendering-transparency.spec.ts`; hold-frame tests in `WebpEncoder.test.ts` and `useRenderer.hook.test.ts`).

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🎨 Subagent UI/UX Review

_N/A — no UI components, layouts, styles, or user-facing Web Studio copy are added or modified._

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditor (`aee69bfe-28aa-4ab7-8ba3-0d176e623160`)_

### 🧭 Trust Boundary & Surface Assessment

- Audited `shared/webpMuxer.ts` (`RIFF`, `VP8X`, `ANMF`, `VP8 `, `VP8L`, `computeWebpDeltaRect`), `web/src/utils/encoders/WebpEncoder.ts`, `shared/dimensionUtils.ts`, `src/index.ts`, `useRenderer.ts`, `encoding.worker.ts`, and `docs/SECURITY.md` line-for-line.
- Confirmed zero integer overflows, zero out-of-bounds RIFF/ANMF reads, post-loop `VP8X` containment enforcement regardless of chunk order, ultra-wide scaled-dimension clamping (`7680` / `7680x4320`), and exact `docs/SECURITY.md` parity.

### 🔍 Security Findings

- **🔴 Critical / High**: _None._
- **🟠 Medium**: _None._
- **🟡 Low / Hardening (Applied)**:
  1. Added fail-fast `assertFrameCountBudget()` (`MAX_WEBP_CHUNKS - 4`) in `WebpEncoder` before pushing frames in `addFrame()` and `extendLastFrameDuration()`.
  2. Rejected duplicate `VP8X` chunks in `parseWebpInfo()` (`shared/webpMuxer.ts`) with unit test coverage in `shared/webpMuxer.test.ts`.
- **💡 Defense-in-Depth (Applied)**: Moved `this.resetState()` to the start of `WebpEncoder.init()` so a failed re-initialization never leaves stale buffers behind.

### 🚦 Security Verdict

- **🟢 Approved**

## 📝 Change Log

- _2026-12-29: Initial spec created for Issue #328 Bullet 3 (WebP delta-frame cropping & hold-frame collapsing in `shared/webpMuxer.ts` / `WebpEncoder.ts`, hold-frame pose timestamp alignment in `useRenderer.ts`, and Web/CLI resolution & quality parity documentation)._
- _2026-12-29: Incorporated Subagent Spec Review (`4e2aca87-03c3-4a75-a19e-d67f6bd2c9e4`) blockers (`extendLastFrameDuration` overflow splitting for identical frames and `< 16`-byte `ANMF` / `VP8 ` subchunk / post-loop `VP8X` validation in `parseWebpInfo()`) and recommendations._
- _2026-12-29: Per developer direction, updated §4 to align CLI/MCP `720p`/`1080p` presets with Web Studio's proportional aspect-ratio-preserving height fit via shared `computeScaledPresetDimensions()`, re-verified by `4e2aca87-03c3-4a75-a19e-d67f6bd2c9e4` (`🟢 Approved`)._
- _2026-12-29: Completed implementation, tests, and docs; incorporated Subagent PR Review (`d9652d71-9f36-4649-abc8-5ef23f9061eb`, `🟢 Ready for Human Review`) and Adversarial Security Review (`aee69bfe-28aa-4ab7-8ba3-0d176e623160`, `🟢 Approved`) hardening items, and transitioned status to `🟡 To be reviewed`._
