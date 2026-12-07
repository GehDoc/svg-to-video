# Spec: Web Studio Encoding Worker & Memory Optimization

**GitHub Issue**: None — Part of [Multi-Format Input Roadmap](../pending/multi-format-input-roadmap.md) (PR 3 of 5)
**Status**: 🟢 Completed

## 🎯 Objective

Offload Web Studio frame compositing and video/image encoding (`MediaBunnyEncoder`, `GifEncoder`, `ApngEncoder`) from the main UI thread into a Dedicated Web Worker backed by `OffscreenCanvas` and zero-copy transferable `ImageBitmap`s, while refactoring `GifEncoder` to stream frames in $O(1)$ frame memory and tightening `ApngEncoder` and `MediaBunnyEncoder` resource cleanup for long or high-resolution animations.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript, Dedicated Web Workers (`new Worker(new URL(..., import.meta.url), { type: 'module' })`), `OffscreenCanvas`, `ImageBitmap` transfers, Mediabunny `CanvasSource`, `gifenc`, `upng-js`, Next.js (Webpack 5 static export)
- **Architecture**:
  - **Shared Compositing (`shared/canvasCompositing.ts`)**:
    - Widen `compositeFrame` context parameter from `CanvasRenderingContext2D` to `CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D`.
    - **CLI `toString()` Purity Invariant**: `src/index.ts` serializes `compositeFrame.toString()` into Puppeteer `page.evaluate(...)`. The runtime body of `compositeFrame` MUST remain 100% self-contained with zero helper imports or module-level references (type-level parameter widening only).
    - Define `EncoderCanvas = HTMLCanvasElement | OffscreenCanvas` and `EncoderCanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D` in `web/src/utils/encoders/types.ts`.
  - **Shared Format Registry Helper (`web/src/utils/discoverFormats.ts`)**:
    - Extract a pure, DOM-free `registerFormats()` helper (`MEDIABUNNY_FORMATS`, `GifFormat`, `ApngFormat`) invoked by both `discoverFormats.ts` (main thread) and `encoding.worker.ts` (Worker global scope), guaranteeing no `window`/`document` access during Worker module initialization.
  - **Encoder Refactors (`web/src/utils/encoders/`)**:
    - **`VideoEncoder.init(options: EncoderOptions, canvas: EncoderCanvas)`**: Accept `HTMLCanvasElement | OffscreenCanvas`.
    - **`MediaBunnyEncoder.ts`**: Accepts `EncoderCanvas` directly (`Mediabunny.CanvasSource` natively accepts `HTMLCanvasElement | OffscreenCanvas`). In `cancel()`, call `void this.output?.cancel().catch(() => {})` before releasing `output`, `target`, `source`, `canvas`, and `options`. In `finalize()`, release those references inside `try ... finally`.
    - **Streaming `GifEncoder` ($O(1)$ frame RAM, `web/src/utils/encoders/GifEncoder.ts`)**:
      - Remove `private frames: { data: Uint8ClampedArray; delay: number }[]` completely so frames never accumulate in memory.
      - Instantiate `GIFEncoder()` in `init()`, cache `this.ctx = canvas.getContext('2d', { alpha: options.isTransparent })`, initialize `frameIndex = 0`, and release `this.encoder`, `this.ctx`, `this.canvas`, and `this.options` cleanly in `finalize()` (`try ... finally`) and `cancel()`.
      - **Buffer Aliasing Safety (`gifenc.quantize`)**: `gifenc`'s `quantize()` constructs `new Uint32Array(rgba.buffer)` directly and ignores `byteOffset`/`byteLength`. Therefore, NEVER pass a `.subarray()` or oversized reusable scratch buffer to `quantize()`.
        - When `isTransparent` is true: count opaque pixels (`alpha >= 128`) in `imageData.data`. If `totalOpaque === 0`, emit `palette: [[0, 0, 0, 0]]` without calling `quantize` and write a zeroed index array. If `0 < totalOpaque < width * height`, allocate an exact-sized `new Uint8ClampedArray(totalOpaque * 4)` for that frame; only pass `imageData.data` directly if `totalOpaque === width * height && imageData.data.byteOffset === 0 && imageData.data.byteLength === imageData.data.buffer.byteLength`. Quantize `255` colors (`{ format: 'rgb565' }`) and prepend `[0, 0, 0, 0]`.
        - When opaque (`!isTransparent`): pass an exact-backed `Uint8ClampedArray` to `quantize(rgba, 256, { format: 'rgb565' })`.
      - **Fresh Per-Frame Palette & `colorCache`**: Because each streamed frame computes its own palette (avoiding stale global palettes if early frames are empty/transparent), instantiate a fresh `const colorCache = new Map<number, number>()` inside each `addFrame()` call and pass `{ delay: Math.round(durationMs), palette, ...(frameIndex === 0 ? { repeat: loop === false ? -1 : 0 } : {}), ...(isTransparent ? { transparent: true, transparentIndex: 0 } : {}) }` to `encoder.writeFrame(...)`, incrementing `frameIndex++`. Wait cleanly so `data`, `opaquePixels`, `colorCache`, and `index` are GC-eligible as soon as `addFrame` returns.
      - **Exact Output Extraction & Mock Compatibility**: Prefer `typeof encoder.bytes === 'function' ? encoder.bytes() : new Uint8Array(encoder.buffer)` cleanly, validate `if (!this.encoder || !this.options) throw new Error('Encoder not initialized')` in `finalize()`, and update `GifEncoder.test.ts` mocks & assertions for per-frame streaming + multi-frame `frameIndex` / local palette / `repeat` behavior.
    - **Memory-Safe `ApngEncoder` (`web/src/utils/encoders/ApngEncoder.ts`)**:
      - Cache `this.ctx` in `init()` and guard against 0 frames in `finalize()` (`if (this.frames.length === 0) throw new Error('No frames added')`).
      - Narrow `imageData.data.buffer` safely under TypeScript 6 `ArrayBufferLike`: push `data.buffer` directly when `data.buffer instanceof ArrayBuffer && data.byteOffset === 0 && data.byteLength === expectedBytes && data.buffer.byteLength === expectedBytes`; otherwise fall back to `data.slice().buffer`.
      - In `finalize()`, copy needed locals (`width`, `height`, `mimeType`, `metadata`, `loop`) and wrap encoding in `try ... finally` so `this.frames = []`, `this.delays = []`, `this.canvas = null`, `this.ctx = null`, and `this.options = null` are cleared immediately after `UPNG.encode(...)` returns (before `setApngNumPlays` / `injectApngMetadata`) and on any error.
  - **Dedicated Encoding Worker (`web/src/workers/encoding.worker.ts` & `encodingWorkerTypes.ts`)**:
    - **TypeScript Scope Safety (`web/tsconfig.json`)**: `web/tsconfig.json` uses `"lib": ["dom", "dom.iterable", "esnext"]` (without `"webworker"`). Do **not** reference `DedicatedWorkerGlobalScope` or add `"webworker"` to `web/tsconfig.json`; instead declare a minimal typed `WorkerSelf` interface (`postMessage(message: EncodingWorkerResponse, transfer?: Transferable[]): void`, `addEventListener('message', ...)`) and cast `globalThis as unknown as WorkerSelf`.
    - **Locked Worker Message Protocol (`EncodingWorkerRequest` / `EncodingWorkerResponse`)**:
      - `INIT`: `{ id, type: 'INIT', options: EncoderOptions }` -> calls `registerFormats()`, allocates `new OffscreenCanvas(width, height)` + `2d` context (`{ alpha: options.isTransparent }`), creates encoder via `formatRegistry.getFormat(options.format)`, runs `encoder.init(options, offscreenCanvas)`, replies `{ id, type: 'INIT_OK', needsColorKeying }`.
      - `ADD_FRAME`: `{ id, type: 'ADD_FRAME', bitmap: ImageBitmap, timeMs: number, durationMs: number }` -> receives transferred `ImageBitmap`, runs `compositeFrame(...)` + `encoder.addFrame(timeMs, durationMs)` with `bitmap.close()` always executed in `try ... finally`, replies `{ id, type: 'FRAME_OK' }`.
      - `PREPARE_HOLD`: `{ id, type: 'PREPARE_HOLD', bitmap: ImageBitmap }` -> captures the separate `finalBitmap` rendered at `t = duration * 1000`, runs `compositeFrame(...)` onto `OffscreenCanvas` once with `bitmap.close()` in `try ... finally`, leaving the composited hold frame on `OffscreenCanvas`, replies `{ id, type: 'HOLD_READY' }`.
      - `ADD_HOLD_FRAME`: `{ id, type: 'ADD_HOLD_FRAME', timeMs: number, durationMs: number }` -> calls `encoder.addFrame(timeMs, durationMs)` directly on the retained `OffscreenCanvas` (safe because `CanvasSource.add`, `GifEncoder`, and `ApngEncoder` only read from `OffscreenCanvas` without mutating it), replies `{ id, type: 'FRAME_OK' }` — achieving zero additional IPC bitmap transfers during hold frames.
      - `FINALIZE`: `{ id, type: 'FINALIZE' }` -> calls `encoder.finalize()`, extracts `const buffer = await blob.arrayBuffer()`, shrinks `OffscreenCanvas` (`width = 0; height = 0`), clears encoder state, and replies `{ id, type: 'FINALIZE_OK', buffer, mimeType }` transferring `[buffer]` zero-copy back to the main thread (`new Blob([buffer], { type: mimeType })`).
      - `CANCEL`: `{ id, type: 'CANCEL' }` -> calls `encoder?.cancel()`, shrinks `OffscreenCanvas` (`width = 0; height = 0`), clears references, replies `{ id, type: 'CANCEL_OK' }`.
      - Errors anywhere in message handling reply `{ id, type: 'ERROR', message }` after cleaning up active encoder and `OffscreenCanvas` state.
  - **Encoding Session Client & Hook Lifecycle (`web/src/utils/encodingWorkerClient.ts` & `web/src/hooks/useRenderer.ts`)**:
    - Define `EncodingSession` (`needsColorKeying`, `init(options)`, `addFrame(bitmap, timeMs, durationMs)`, `prepareHold(bitmap)`, `addHoldFrame(timeMs, durationMs)`, `finalize()`, `cancel()`, `dispose()`).
    - `createEncodingSession()` selects `WorkerEncodingSession` when `typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'`, and falls back to `MainThreadEncodingSession` (`document.createElement('canvas')` + `formatRegistry.getFormat(...)`) when either API is unavailable (preserving JSDOM Vitest compatibility). Both sessions compute `backgroundColor` identically (`!options.isTransparent || encoder.needsColorKeying ? options.backgroundColor : undefined`).
    - **`ImageBitmap.close()` & Cancellation Safety (`useRenderer.ts`)**:
      - Keep `try { ... } finally { bitmap.close(); }` on the main thread around `session.addFrame(bitmap, ...)` and `session.prepareHold(finalBitmap)` (safe even when transferred/detached), so errors or cancellations prior to transfer never leak GPU textures.
      - When `cancel()` runs, set `cancelRef.current = true`, reject pending Worker request promises cleanly, call `session.cancel()` / synchronous `worker.terminate()`, and handle hook unmount via `useEffect(() => () => activeSessionRef.current?.dispose(), [])`.
      - Inside `useRenderer.ts` `catch (err)`: explicitly check `if (cancelRef.current)` first so cancellation while `await session.addFrame(...)` / `prepareHold(...)` / `finalize()` is in-flight sets `status: 'Cancelled'` cleanly and returns **without** calling `tracker.failed(...)`, setting `'Error: ...'`, or rethrowing.
- **State Architecture, UI & Motion Budget**:
  - Preserve existing React render state keys (`isRendering`, `progress`, `status`, `meta`), ETA calculation, status strings (`Rendering animation frame X/Y...`, `Adding hold frame X/Y...`, `Finalizing video...`, `Done!`, `Cancelled`), and Playwright test selectors unchanged.
- **Documentation Trade-off Note (`docs/ARCHITECTURE.md`)**:
  - Document the Dedicated Web Worker + `OffscreenCanvas` pipeline, transferable `ImageBitmap` ownership, hold-frame reuse, and the $O(1)$ per-frame streaming quantization trade-off in `GifEncoder` (per-frame palette vs full-animation global palette, adding local color tables in exchange for bounded frame RAM).
- **Key Dependencies**: Zero new runtime dependencies (`mediabunny`, `gifenc`, `upng-js` already installed). Verify Next.js Webpack 5 static export (`NODE_ENV=production npm run build -w web`) bundles the Worker chunk cleanly under `basePath: '/svg-to-video'`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`e544272f-ddf2-4410-8a38-5e925dbc832a`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed Dedicated Worker + `OffscreenCanvas` compositing + transferable `ImageBitmap` design aligns with `multi-format-input-roadmap.md`, isolates DOM-free `registerFormats()`, preserves JSDOM Vitest compatibility via `MainThreadEncodingSession`, and eliminates `GifEncoder`'s $O(N\text{ frames})$ memory retention.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker** _(Resolved in spec)_: `gifenc.quantize()` constructs `new Uint32Array(rgba.buffer)` ignoring `byteOffset`/`byteLength` — removed scratch `.subarray()` pooling, required exact-sized per-frame buffers when opaque pixel count differs, and mandated fresh `colorCache` per `addFrame()`.
- 🔴 **Blocker** _(Resolved in spec)_: `web/tsconfig.json` uses `"lib": ["dom", "dom.iterable", "esnext"]` without `"webworker"` — specified a minimal local `WorkerSelf` interface in `encoding.worker.ts` rather than `DedicatedWorkerGlobalScope`.
- 🔴 **Blocker** _(Resolved in spec)_: Locked down `FINALIZE_OK` zero-copy `ArrayBuffer` transfer + separate `PREPARE_HOLD` (for `duration * 1000` `finalBitmap`) / `ADD_HOLD_FRAME` protocol, and required checking `if (cancelRef.current)` in `useRenderer.ts`'s `catch` block plus unmount `dispose()` so Worker cancellation never overwrites `'Cancelled'` with `'Error: ...'` or triggers `tracker.failed()`.
- 🟡 **Recommendation** _(Adopted)_: Added `Mediabunny.Output.cancel()` cleanup in `MediaBunnyEncoder.cancel()`, TS 6 `ArrayBufferLike` narrowing + 0-frame guard + `finally` release in `ApngEncoder.ts`, `GifEncoder.test.ts` mock compatibility + `bytes()` usage + `docs/ARCHITECTURE.md` palette trade-off docs, pure `registerFormats()` extraction in `discoverFormats.ts`, and `compositeFrame.toString()` CLI purity invariant.
- 💡 **Suggestion** _(Adopted)_: Cached `this.ctx` in `GifEncoder`/`ApngEncoder` `init()`, kept main-thread `try ... finally { bitmap.close(); }`, and included `NODE_ENV=production npm run build -w web` Worker asset verification.

### 🚦 Verdict

- 🟢 Approved (0 blockers remaining after re-verification)

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`🟢 Approved` / `🟡 Approved with Recommendations`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Shared Compositing & Streaming Encoder Refactors**
  - [x] Widen `shared/canvasCompositing.ts` (`CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D`, preserving self-contained `toString()` body for CLI) and define `EncoderCanvas` in `web/src/utils/encoders/types.ts`
  - [x] Extract DOM-free `registerFormats()` helper in `web/src/utils/discoverFormats.ts`
  - [x] Refactor `web/src/utils/encoders/GifEncoder.ts` to streaming $O(1)$ frame encoding (exact-sized per-frame buffer for `gifenc.quantize`, fresh per-frame `colorCache`, cached `ctx`, transparency index `0`, `frameIndex === 0` `repeat`, `bytes()`/`buffer` support) and update `GifEncoder.test.ts`
  - [x] Tighten `web/src/utils/encoders/ApngEncoder.ts` (`ArrayBufferLike` narrowing, 0-frame guard, cached `ctx`, `try ... finally` release before metadata injection) and verify `ApngEncoder.test.ts`
  - [x] Update `MediaBunnyEncoder.ts` (`EncoderCanvas`, `Output.cancel()` in `cancel()`, `finally` reference cleanup)
- [x] **Dedicated Encoding Worker & Client Session**
  - [x] Define `EncodingWorkerRequest` / `EncodingWorkerResponse` in `web/src/workers/encodingWorkerTypes.ts`
  - [x] Implement `web/src/workers/encoding.worker.ts` (local `WorkerSelf` interface, `registerFormats()`, `OffscreenCanvas`, `bitmap.close()` in `try ... finally`, `PREPARE_HOLD` / `ADD_HOLD_FRAME`, zero-copy `FINALIZE_OK` `ArrayBuffer` transfer, `CANCEL` & cleanup)
  - [x] Implement `web/src/utils/encodingWorkerClient.ts` (`WorkerEncodingSession` + `MainThreadEncodingSession` fallback)
  - [x] Refactor `web/src/hooks/useRenderer.ts` onto `EncodingSession` with `cancelRef.current` catch guard, `try ... finally { bitmap.close() }`, and unmount `dispose()`
- [x] **Unit, Build & E2E Verification**
  - [x] Add unit tests for `encodingWorkerClient.ts` / `encoding.worker.ts` protocol, cancellation/unmount disposal, `MainThreadEncodingSession` parity, and `GifEncoder` streaming + `ApngEncoder` cleanup
  - [x] Verify production static build (`NODE_ENV=production npm run build -w web`) bundles the Worker chunk cleanly with `basePath`
  - [x] Run full verification suite (`check:fast`, `test:unit`, `test:visual -w web`, `test:storybook -w web`, `test:web -w web`)
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `docs/ARCHITECTURE.md` (Dedicated Web Worker encoding pipeline, `OffscreenCanvas`, hold-frame flow, and `GifEncoder` $O(1)$ streaming palette trade-off)
  - [x] Audit `docs/SECURITY.md` (Worker isolation & message validation) & `docs/ANALYTICS.md` (no telemetry regression)
  - [x] Confirm `README.md`, `package.json`, `mcp.json`, and SEO metadata require no user-facing format changes (internal worker/memory optimization only)
- [x] **Subagent PR Review & Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Fast Quality Check: `npm run check:fast` (lint, Prettier, TypeScript root & `web`)
- [x] Unit Tests: `npm run test:unit` (including Worker protocol/client, `GifEncoder` streaming, `ApngEncoder` cleanup, `useRenderer.hook.test.ts`)
- [x] Production Static Export Build: `NODE_ENV=production npm run build -w web` (verifying Webpack Worker chunk bundling with `basePath`)
- [x] Browser E2E, Storybook & Visual Suite: `npm run test:storybook -w web`, `npm run test:visual -w web`, and `npm run test:web -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`f075c020-2201-4198-bb74-59a45097240c`)_

### 🎯 Scope & Diff Verification

- Verified strict scope adherence across all 16 modified/added files against `specs/pending/encoding-worker.md` with zero stray debug logs or unrelated edits.
- Confirmed `shared/canvasCompositing.ts` (`compositeFrame`) runtime body remains pure and self-contained for CLI `toString()` serialization into Puppeteer.

### 🛡️ Runtime Safety, Memory & Security

- Verified Dedicated Worker spawning, `READY` handshake, `typeof globalRecord.document === 'undefined'` guard (immune to Next.js `DefinePlugin`), zero-copy `ImageBitmap` + `FINALIZE_OK` `ArrayBuffer` transfers, `bitmap.close()` in `try ... finally`, and `OffscreenCanvas` (`0x0`) + `worker.terminate()` cleanup.
- Verified `GifEncoder` $O(1)$ streaming quantization with exact-sized `Uint8ClampedArray` buffers (`gifenc.quantize` safety) and fresh per-frame `colorCache`, plus `ApngEncoder` and `MediaBunnyEncoder` buffer/encoder teardown.

### 📝 Documentation, Security & SEO Audit

- Verified `docs/ARCHITECTURE.md` covers the Dedicated Worker + `OffscreenCanvas` pipeline, hold-frame reuse, and `GifEncoder` streaming palette trade-off; confirmed `docs/SECURITY.md` and `docs/ANALYTICS.md` require no changes.

### 🔍 Findings

- 🔴 **Action Required**: None.
- 🟡 **Recommendation** _(Addressed)_: Set `cancelRef.current = true` inside `useRenderer.ts` unmount `useEffect` cleanup and checked `cancelRef.current` before `createEncodingSession()` so unmount/early-cancel rejections never emit false-positive `conversion-failed` telemetry.
- 🟡 **Recommendation** _(Addressed)_: Called `this.terminateWorker()` inside `worker.onerror` and `worker.onmessageerror` in `encodingWorkerClient.ts` for immediate Worker teardown on crash.
- 💡 **Suggestion** _(Addressed)_: Guarded `activeTrackerRef` against duplicate `conversion-cancel` events and added a direct `MainThreadEncodingSession` test in `encodingWorkerClient.test.ts`.

### 🚦 Verdict

- 🟢 Ready for Human Review (0 blockers remaining; all recommendations addressed and re-verified)

## 📝 Change Log

- 2026-12-07: Initial spec drafted for PR 3 (Web Studio Encoding Worker & Memory Optimization).
- 2026-12-07: Resolved all 3 Senior Frontend & WebCodecs Engineer spec blockers (`gifenc.quantize` buffer aliasing, `WorkerSelf` TS typing, and `FINALIZE_OK`/`PREPARE_HOLD` protocol + `useRenderer` cancellation race) and adopted all recommendations/suggestions.
- 2026-12-07: Implemented Dedicated Worker pipeline with `READY` handshake and runtime `document === undefined` scope check, refactored `GifEncoder`/`ApngEncoder`/`MediaBunnyEncoder`, addressed all subagent PR review recommendations, and verified full unit, Storybook, visual, production static build, and Playwright E2E suites.
- 2026-12-07: PR #295 approved; bumped package version to `0.46.0` and archived spec to `specs/completed/encoding-worker.md`.
