# Spec: 328 - Web/CLI Parity, Hold-Frame Pose Alignment & WebP Delta-Frame Cropping

**GitHub Issue**: [#328](https://github.com/GehDoc/svg-to-video/issues/328) _(Scoped strictly to Bullet 3 per developer direction; Bullet 1 was intentionally skipped and Bullet 2 was completed in #367 / `v0.54.1`.)_
**Status**: 🟡 To be reviewed

## 🎯 Objective

Resolve the remaining Bullet 3 items of Issue #328 by adding bounding-box delta-frame cropping and identical/hold-frame collapsing to `shared/webpMuxer.ts` and `WebpEncoder`, aligning Web Studio's hold-frame final pose timestamp with CLI's `tpad=stop_mode=clone` frame, and aligning CLI/MCP `720p`/`1080p` resolution presets with Web Studio's proportional height-fit sizing.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript, RIFF WebP container muxing (`shared/webpMuxer.ts`), Canvas `convertToBlob` / `toBlob` (`WebpEncoder`), Web Animations API / SMIL / Lottie seeking (`useRenderer.ts`).
- **Architecture**: Shared RIFF WebP muxer (`shared/webpMuxer.ts`), Web Studio encoder (`web/src/utils/encoders/WebpEncoder.ts`), Web Studio render loop (`web/src/hooks/useRenderer.ts`), shared dimension utilities (`shared/dimensionUtils.ts`), CLI/MCP entrypoints (`src/index.ts`, `src/mcp.ts`), and documentation (`docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`).
- **Key Dependencies**: None added.

### 1. Confirmed Baseline State on `main`

- **`MAX_FPS = 240`**: Already unified in `shared/dimensionUtils.ts` and wired through `ConfigPanel.tsx`, `Studio.tsx`, `useRenderer.ts`, and `src/utils/validateOptions.ts`.
- **Web Studio WebP Quality Presets**: Already added in #353 / `v0.50.0` (`WEBP_QUALITY_MAP`: `low: 0.60`, `medium: 0.75`, `high: 0.90`, `very-high: 0.98`).

### 2. WebP Delta-Frame Cropping & Identical/Hold Collapsing (`shared/webpMuxer.ts` & `WebpEncoder.ts`)

- **`shared/webpMuxer.ts`**:
  - Export `WebpCropRect`, `ParsedWebpFrameInfo`, and `computeWebpDeltaRect(prevRgba, currRgba, width, height, isTransparent): WebpCropRect | null` (full canvas on Frame 0 for clean initial paint and loop restarts; zero-alpha visual equality when `isTransparent` is `true`; even `x`/`y` rounding via `& ~1`; `null` when identical).
  - Extend `MuxWebpFrameInput` with required `x`, `y`, `width`, `height`, `disposeToBackground`, and `blend` fields (explicit caller contract with no hidden fallbacks), validating even non-negative offsets and canvas bounds in `muxAnimatedWebp()`.
  - Always populate `frames: ParsedWebpFrameInfo[]` in `parseWebpInfo()` (`[]` for static WebPs without `ANMF` chunks; `>= 16`-byte header check when `ANMF` chunks are present).
- **`web/src/utils/encoders/WebpEncoder.ts`**:
  - When `ctx.getImageData` is available (minimal mock canvases fall back to full-canvas encoding), read RGBA pixels and compute `computeWebpDeltaRect()`.
  - If `cropRect === null` (identical frame) and `lastFrame.durationMs + frameDurationMs <= 0xffffff`, extend `lastFrame.durationMs` without invoking `convertToBlob()`.
  - When `cropRect` is smaller than the canvas, crop onto a reusable `scratchCanvas` (`clearRect` unconditionally before `drawImage`, shrunk to `0x0` in `init()`/`finalize()`/`cancel()`) and emit `ANMF` frames with `disposeToBackground: false, blend: false` (`0x02`).
  - Implement `prepareHold()` / `addHoldFrame()` to capture/compare once at the start of hold frames and extend `lastFrame.durationMs` on subsequent hold steps (respecting `0xffffff` max single `ANMF` duration).

### 3. Hold-Frame Final Pose Alignment (`shared/dimensionUtils.ts`, `web/src/hooks/useRenderer.ts`, `src/index.ts`)

- Share `getFrameTimeMs(frameIndex, fps)` and `getFinalPoseTimeMs(totalAnimationFrames, fps)` from `shared/dimensionUtils.ts` across both `src/index.ts` and `web/src/hooks/useRenderer.ts` (`animation` loop, `finalPoseTimeMs`, and `hold` loop), matching CLI's `tpad=stop_mode=clone` frame.

### 4. Resolution Preset Alignment (`shared/dimensionUtils.ts`, `src/index.ts`, `src/mcp.ts`, Docs)

- Share `computeScaledPresetDimensions()` between `resolveWebOutputDimensions()` and `resolveCliOutputDimensions()` using `(origWidth * 720) / origHeight` (`height = 720`) and `(origWidth * 1080) / origHeight` (`height = 1080`), while preserving explicit `WIDTHxHEIGHT` support in CLI/MCP.
- Update `src/index.ts` fallback warning & `--resolution` help text, `src/mcp.ts` `resolution` description, `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer + Security Auditor (`4e2aca87-03c3-4a75-a19e-d67f6bd2c9e4`) — **🟢 Approved** (later simplified per developer review to remove unreachable 4.66-hour overflow splitting and redundant inspection-parser checks while preserving delta-rect bounds, `0x0` cleanup, and proportional sizing alignment)._

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
- [x] **Shared WebP Muxer & Resolution Parity** (`shared/webpMuxer.ts`, `shared/dimensionUtils.ts`, `src/index.ts`, `src/mcp.ts`)
- [x] **Web Studio Encoder & Hold-Frame Pose Alignment** (`web/src/utils/encoders/WebpEncoder.ts`, `web/src/hooks/useRenderer.ts`)
- [x] **Tests & E2E Coverage** (`shared/dimensionUtils.test.ts`, `shared/webpMuxer.test.ts`, `WebpEncoder.test.ts`, `useRenderer.hook.test.ts`, `tests/cli.spec.ts`, `web/tests/rendering-transparency.spec.ts`)
- [x] **Documentation & Security Pre-Flight** (`docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`)
- [x] **Final Verification & Review Handover**

## 🧪 Verification Plan

- [x] Fast checks: `npm run check:fast`
- [x] Unit tests: `npm run test:unit`
- [x] Web Studio E2E tests: `npm run test:web -w web -- tests/rendering-transparency.spec.ts tests/metadata-integrity.spec.ts`
- [x] CLI & MCP integration tests: `npm run test:cli && npm run test:mcp`
- [x] Build: `npm run build && npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect + Senior WebCodecs Engineer (`79cfa6a9-fa8b-4501-b02a-d41a2824e74b`, following initial PR review `d9652d71-9f36-4649-abc8-5ef23f9061eb`)_

- **Action Required (Resolved)**: Fixed `WebpEncoder.addHoldFrame` overflow fallback (`nextFrameDurationMs(durationMs, false)` peek before `tryExtendLastFrame`, committing only on extend and otherwise falling back cleanly to `addFrame` + `this.holdFrameCaptured = true` without double-counting `targetMs`/`emittedMs`).
- **Verified**: `shared/webpMuxer.ts` (`computeWebpDeltaRect`, `muxAnimatedWebp`, `parseWebpInfo`), `WebpEncoder.ts` (`0x0` scratch canvas cleanup, `MAX_WEBP_BUFFER_BYTES`), `shared/dimensionUtils.ts` (`computeScaledPresetDimensions`), `useRenderer.ts` (`((totalAnimationFrames - 1) / settings.fps) * 1000`), and synchronized docs (`ARCHITECTURE.md`, `CLI.md`, `MCP.md`, `SECURITY.md`).
- **Verdict**: **`🟢 Ready for Human Review`** (after applying the `addHoldFrame` peek fix and re-running verification).

## 🎨 Subagent UI/UX Review

_N/A — no UI components, layouts, styles, or user-facing Web Studio copy are modified._

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditor (`aee69bfe-28aa-4ab7-8ba3-0d176e623160`) — **🟢 Approved**._

## 📝 Change Log

- _2026-12-29: Initial spec, Subagent Spec Review (`4e2aca87-03c3-4a75-a19e-d67f6bd2c9e4`), implementation, PR Review (`d9652d71-9f36-4649-abc8-5ef23f9061eb`), and Security Review (`aee69bfe-28aa-4ab7-8ba3-0d176e623160`)._
- _2026-12-29: Simplified `shared/webpMuxer.ts`, `WebpEncoder.ts`, and unit tests per developer feedback to remove unreachable 4.66h duration-overflow splitting and excess inspection-parser boilerplate._
