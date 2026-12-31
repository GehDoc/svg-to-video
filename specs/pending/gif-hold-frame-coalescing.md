# Spec: GIF Hold & Identical Frame Coalescing

**Status**: 🟡 To be reviewed

## 🎯 Objective

Eliminate redundant quantization, Bayer dithering, and duplicate LZW frame blocks in Web Studio's `GifEncoder` during trailing hold sequences (`hold > 0`) and identical consecutive animation frames by deferring writes by one frame and extending frame delays.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript, `gifenc` (`GIFEncoder`, `quantize`), Dedicated Web Worker (`encoding.worker.ts`), Vitest.
- **Architecture**: Web Studio Encoder (`web/src/utils/encoders/GifEncoder.ts`) implementing the existing `VideoEncoder.prepareHold()` and `VideoEncoder.addHoldFrame()` hooks alongside identical-frame detection in `addFrame()`.
- **Key Dependencies**: `gifenc` (no new dependencies, no modifications to `gifenc`).
- **Scope Budget & Non-Goals**:
  - Target files: `web/src/utils/encoders/GifEncoder.ts`, `web/src/utils/encoders/GifEncoder.test.ts`, `docs/ARCHITECTURE.md` (documenting 1-frame deferred flush & hold/identical-frame coalescing).
  - Non-goals:
    - Sub-rectangle `(x, y)` dirty-rect cropping for GIF (requires bypassing `gifenc`'s hardcoded `x = 0, y = 0` `encodeImageDescriptor` and handling GIF89a `dispose = 1` vs `dispose = 2` transparency erase constraints).
    - Changes to `encoding.worker.ts`, `encodingWorkerClient.ts`, `useRenderer.ts`, `VideoEncoder` interface (`types.ts`), `ApngEncoder.ts`, `WebpEncoder.ts`, or CLI `GifFormatGenerator.ts`.
- **State & Memory Lifecycle**:
  - Replace immediate `this.encoder.writeFrame(...)` inside `addFrame()` with a 1-frame deferred `pendingFrame` state (`index`, `palette`, `delayCentiseconds`, using `this.frameIndex === 0` for frame-0 `repeat`) plus `prevFramePixels: Uint8ClampedArray | null` and `holdFrameCaptured: boolean`.
  - Keep `targetMs` and `emittedCentiseconds` accumulation as the single timing source of truth so fractional-FPS rounding matches existing behavior without drift, keeping `frameCentiseconds` clamped to `MAX_GIF_FRAME_CENTISECONDS` (`65535`).
  - Shared internal delay-extension helper (`extendPendingFrameOrFlush`) handles both `addHoldFrame()` and identical consecutive `addFrame()` calls:
    - Accumulate `frameCentiseconds` into `pendingFrame.delayCentiseconds`.
    - If `pendingFrame.delayCentiseconds + frameCentiseconds <= MAX_GIF_FRAME_CENTISECONDS` (`65535`), extend in-place in $O(1)$.
    - If adding `frameCentiseconds` overflows `MAX_GIF_FRAME_CENTISECONDS` (safe with a single split because `frameCentiseconds <= 65535`), clamp `pendingFrame` to `MAX_GIF_FRAME_CENTISECONDS`, flush it via `flushPendingFrame()`, and queue a new `pendingFrame` reusing the already-quantized `index` and `palette` (with `this.frameIndex > 0`, never repeating Netscape loop extension).
  - On `init()`: call `this.resetState()` before initializing options and `GIFEncoder()` so instance reuse starts cleanly.
  - On `addFrame()`:
    - Reset `this.holdFrameCaptured = false`.
    - Compute `frameCentiseconds` and read `imageData = this.ctx.getImageData(0, 0, width, height)`.
    - If `pendingFrame` and `prevFramePixels` exist and match `imageData.data` byte-for-byte, extend `pendingFrame` without calling `quantize`, `applyBayerPalette`, or `writeFrame`.
    - Otherwise, flush any existing `pendingFrame` (enforcing `MAX_GIF_BUFFER_BYTES` on `bytesView()?.byteLength`), quantize & Bayer-dither the new frame, and store it as the new `pendingFrame` with `prevFramePixels = imageData.data`.
  - On `prepareHold()` / `addHoldFrame()`:
    - `prepareHold()` resets `holdFrameCaptured = false`.
    - First `addHoldFrame()` call (when `!holdFrameCaptured || !pendingFrame`) delegates to `addFrame()` and sets `holdFrameCaptured = true` (which automatically merges into the last animation frame if the hold pose matches `prevFramePixels`, or encodes the distinct final pose once).
    - Subsequent `addHoldFrame()` calls compute `frameCentiseconds` and extend `pendingFrame` directly without calling `getImageData`, `quantize`, `applyBayerPalette`, or LZW encoding.
  - On `finalize()`: guard empty inputs with `if (!this.pendingFrame && this.frameIndex === 0) throw new Error('No frames added')` before flushing `pendingFrame`, flush `pendingFrame` (checking `MAX_GIF_BUFFER_BYTES`), call `encoder.finish()`, release `pendingFrame` / `prevFramePixels` / encoder state via `resetState()` in `try ... finally`, and apply `injectGifMetadata` when configured.
  - On `cancel()`: reset `pendingFrame`, `prevFramePixels`, `holdFrameCaptured`, and all encoder state atomically via `resetState()`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`a38291ed-e7ac-4053-a44b-3424153cd94e`)_

### 🎯 Architecture & Strategy Assessment

- **Overall Fit**: 1-frame deferred `pendingFrame` + `prevFramePixels` coalescing integrates directly with existing `VideoEncoder.prepareHold()` / `addHoldFrame()` hooks in `types.ts`, `encoding.worker.ts`, `MainThreadEncodingSession`, and `useRenderer.ts` without protocol or UI changes.
- **Timing & `gifenc` Fidelity**: Retaining `targetMs` / `emittedCentiseconds` preserves drift-free fractional-FPS rounding; deferring `writeFrame` with `isFirstFrame` preserves `repeat` on frame 0 without duplicating Netscape loop blocks.
- **Memory Lifecycle**: `ctx.getImageData` allocates fresh per-call buffers and `gifenc.quantize` is read-only on `rgba`, keeping $O(1)$ frame memory; `resetState()` inside `finalize()`/`cancel()` prevents retaining large pixel buffers.

### 🔍 Identified Blindspots, Findings & YAGNI Triage

- 🔴 **Blockers**: None.
- 🟡 **Recommendation 1 — Single-step `frameCentiseconds` clamp invariant**: **Adopted.** Clarified that `frameCentiseconds` stays clamped to `MAX_GIF_FRAME_CENTISECONDS` (`65535`), making the single-split overflow branch invariant-safe and preserving `addFrame(0, 999_999)` behavior.
- 🟡 **Recommendation 2 — `finalize()` empty-frame guard, `holdFrameCaptured` reset, and `init()` reset**: **Adopted.** Updated `finalize()` guard to `if (!this.pendingFrame && this.frameIndex === 0)` so 1-frame GIFs do not throw, added `this.holdFrameCaptured = false` in `addFrame()`, and added `this.resetState()` in `init()`.
- 🟡 **Recommendation 3 — Existing `GifEncoder.test.ts` assertions & identical-pixel `beforeEach` trap**: **Adopted.** Updated the task list to update the 4 affected tests (immediate `writeFrame`, `24fps`/`60fps` timing tests needing distinct per-frame pixels, `MAX_GIF_BUFFER_BYTES` overflow trigger point, and `cancel()` clearing unflushed `pendingFrame`).
- 💡 **Suggestion 1 — Omit `width`/`height`/`isTransparent` from `PendingGifFrame`**: **Skipped (YAGNI)** at spec level (implementation can keep `PendingGifFrame` minimal naturally without changing the contract).
- 💡 **Suggestion 2 — Audit `docs/SECURITY.md` alongside `docs/ARCHITECTURE.md`**: **Skipped (YAGNI)** as a separate item since `docs/SECURITY.md` audit is already part of the Documentation, Security & SEO Pre-Flight checklist.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (all 3 `🟡` recommendations adopted in the spec above).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Logic & State Management**
  - [x] Implement 1-frame deferred `pendingFrame` flushing, `prevFramePixels` identical-frame coalescing, `prepareHold()`, `addHoldFrame()`, and atomic `resetState()` in `web/src/utils/encoders/GifEncoder.ts`
  - [x] Update the 4 affected tests in `web/src/utils/encoders/GifEncoder.test.ts` (deferred `writeFrame` timing, distinct per-frame pixel buffers for `24fps`/`60fps` timing assertions, `MAX_GIF_BUFFER_BYTES` flush check, and `cancel()` clearing unflushed `pendingFrame`) and add unit tests for hold-frame coalescing, `MAX_GIF_FRAME_CENTISECONDS` overflow splitting, and identical animation frame coalescing
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `docs/ARCHITECTURE.md` GIF encoding section to reflect 1-frame deferred flush and hold/identical-frame coalescing (verify README, `docs/SECURITY.md`, `docs/ANALYTICS.md`, SEO, `package.json`, `THIRD_PARTY_NOTICES.md` require no changes)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] Scope & YAGNI proportionality verified (no `gifenc` modifications, no unreachable branches, shared delay-extension helper)
  - [x] Verification tests passing cleanly (`npm run test:unit -w web`, `npm run check:fast`, `NODE_ENV=production npm run build -w web`, and GIF Playwright E2E)
- [x] **Subagent PR Review and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit -w web` (50 files, 275 tests passing, including 22 tests in `src/utils/encoders/GifEncoder.test.ts`)
- [x] Type Check & Lint: `npm run check:fast` (ESLint `--max-warnings=0`, Prettier `--check .`, TypeScript `--noEmit` across root and `web`)
- [x] Build Verification: `NODE_ENV=production npm run build -w web`
- [x] Playwright E2E: `npm run test:web -w web -- tests/golden-path.spec.ts tests/metadata-integrity.spec.ts` (11/11 passed, including real `gifenc` Worker GIF export and metadata verification)

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`e6421c7c-d0ed-4b26-b6b5-d64bd3ad559b`)_

### 🎯 Scope & Diff Verification

- Confirmed `git diff main` touches only `specs/pending/gif-hold-frame-coalescing.md`, `web/src/utils/encoders/GifEncoder.ts`, `web/src/utils/encoders/GifEncoder.test.ts`, and `docs/ARCHITECTURE.md`.
- Verified caller contract parity across `encoding.worker.ts`, `encodingWorkerClient.ts`, and `useRenderer.ts`, and confirmed `PendingGifFrame` has zero unnecessary `?:` fields or redundant attributes.

### 🛡️ Runtime Safety, Memory & Security

- Verified `pixelsEqual` alignment guard (`Uint32Array` fast path + unaligned byte fallback), `MAX_GIF_FRAME_CENTISECONDS` (`65535`) overflow split invariant, frame-0 `repeat` handling, 1-frame `finalize()` guard (`!this.pendingFrame && this.frameIndex === 0`), `MAX_GIF_BUFFER_BYTES` enforcement with `cancel()` teardown, and `resetState()` in `init()`, `finalize()`, and `cancel()`.

### 📝 Documentation, Security & SEO Audit

- Verified `docs/ARCHITECTURE.md` accurately documents the 1-frame deferred `pendingFrame` + `prevFramePixels` pipeline and hold-frame coalescing; confirmed `docs/SECURITY.md`, `README.md`, `docs/ANALYTICS.md`, `package.json`, `THIRD_PARTY_NOTICES.md`, `mcp.json`, and SEO assets require no changes.

### 🔍 Findings & YAGNI Triage

- 🔴 **Action Required**: None.
- 🟡 **Recommendation**: None.
- 💡 **Suggestion 1 (Handover & Spec Hygiene)**: **Adopted** (standard handover workflow — updated spec status, checkboxes, and `pendingFrame` field list).
- 💡 **Suggestion 2 (Additional `init()` reuse / odd-offset `pixelsEqual` unit test)**: **Skipped (YAGNI)** (`resetState()` and byte fallback paths are already straightforward and not strictly required for the objective).

### 🚦 Verdict

- **🟢 Ready for Human Review**
