# Spec: 372 - Encoding Worker Fallback, WebCodecs Probe Parity, Error UX & Failure Telemetry

**GitHub Issue**: [#372](https://github.com/GehDoc/svg-to-video/issues/372)
**Status**: 🟠 Pending

## 🎯 Objective

Prevent pre-`READY` Dedicated Worker bootstrap failures from aborting Web Studio exports by falling back cleanly to `MainThreadEncodingSession`, align WebCodecs format probing with active quality and framerate settings, surface actionable user-facing render error guidance, and enrich Umami conversion telemetry (`quality`, `errorName`, `worker-bootstrap` stage, and `encodingMode`).

## 🛠 Technical Strategy

- **Core Technologies**: WebCodecs (`VideoEncoder`), Mediabunny, Dedicated Web Workers + `OffscreenCanvas`, React 19, TypeScript, Umami Analytics
- **Architecture**: Shared Telemetry Contracts (`shared/`) + Serverless Web Studio (`web/src/`) + CLI telemetry option parity (`src/index.ts`)
- **Key Dependencies**: `mediabunny`, `@umami/node` (existing)
- **Scope Budget & Non-Goals**:
  - Target files:
    - `shared/analytics-schema.ts`, `shared/rendererTracking.ts`, `shared/rendererTracking.test.ts`
    - `src/index.ts` (forward CLI `quality` string when `--quality` is set)
    - `web/src/utils/encodingWorkerClient.ts` & `web/src/utils/encodingWorkerClient.test.ts`
    - `web/src/workers/encoding.worker.ts` (explicitly pass `quality` into `format.isAlphaSupported(...)`)
    - `web/src/utils/encoders/types.ts`, `web/src/utils/encoders/engines/MediaBunnyEngine.ts`, `web/src/utils/encoders/engines/MediaBunnyEngine.test.ts`, `Mp4Format.ts`, `WebmFormat.ts`, `MkvFormat.ts`, `MovFormat.ts`, `WebpEncoder.ts`, `formats/formats.test.ts`
    - `web/src/utils/discoverFormats.ts`, `web/src/utils/discoverFormats.test.ts`, `web/src/hooks/useDiscoveredFormats.ts`, `web/src/components/Studio.tsx`, `web/src/components/ConfigPanel.tsx`, `web/src/components/ConfigPanel.test.tsx`
    - New pure helper: `web/src/utils/formatRenderError.ts` + `web/src/utils/formatRenderError.test.ts`
    - `web/src/hooks/useRenderer.ts`, `web/src/hooks/useRenderer.hook.test.ts`
    - `web/src/components/RenderingView.tsx`, `web/src/components/ErrorView.tsx`, `web/src/components/ErrorView.scss`, `web/src/components/ErrorView.test.tsx` (+ existing stories/tests)
    - `docs/ANALYTICS.md`
  - Explicit non-goals:
    - No heavy-render UI warning banners or mobile export scroll (covered in `#371`).
    - No hard-blocking of valid exports or lowering of `MAX_CANVAS_DIMENSION` / `MAX_TOTAL_FRAMES` / `MAX_DURATION_SECONDS`.
    - No bundling of external WASM/FFmpeg encoders into Web Studio.
    - No mid-render restart/checkpointing after WebCodecs fails mid-frame-loop (browser encoder state cannot be resumed mid-mux; instead report actionable guidance).
- **State Architecture & Source of Truth**:
  - **Cancellable resilient worker session (`ResilientEncodingSession implements EncodingSession`)**:
    - Assigned synchronously to `activeSessionRef.current` in `useRenderer.ts` _before_ `await session.init(...)`, so user `cancel()` or component unmount `dispose()` immediately aborts any in-flight `READY` wait, clears the `WORKER_READY_TIMEOUT_MS` (`5000ms`) timer, terminates the worker, and blocks any fallback to `MainThreadEncodingSession`.
    - `WorkerBootstrapError` is thrown _only_ for pre-`READY` failures (worker constructor failure, `worker.onerror` before `READY`, `worker.onmessageerror` before `READY`, or `WORKER_READY_TIMEOUT_MS` expiry)—never for cancellation or post-`READY` `INIT` rejections. Guard `WorkerEncodingSession.init()` against repeated calls on the same instance.
    - Exposes `encodingMode: 'worker' | 'main-thread' | 'worker-fallback'` so `useRenderer.ts` updates `ConversionTracker`.
  - **ConversionTracker lifecycle & stage access**:
    - Keep `tracker.start()` before `renderer-load` so `renderer-load` / `worker-bootstrap` / `encoder-init` failures always pair with a `conversion-start` funnel event. Initialize `encodingMode` as `'worker'` (when `Worker` & `OffscreenCanvas` exist) or `'main-thread'` before `start()`, and call `tracker.setEncodingMode('worker-fallback')` if `ResilientEncodingSession` falls back during `worker-bootstrap`.
    - Track `'worker-bootstrap'` in `PostValidationFailureStage` before `encoder-init` (moving to `'encoder-init'` once `READY` succeeds / `INIT` starts), and expose a readonly stage/frame getter on `ConversionTracker` so `useRenderer.ts` passes exact stage/frame context to `formatRenderError` without duplicating state.
  - **Probe parity (`VideoFormatProbeOptions`)**:
    - Define `VideoFormatProbeOptions { width: number; height: number; quality: VideoQualityPreset; frameRate?: number }` (`quality` required; `frameRate` optional when FPS input is cleared/invalid). Update all internal callers (`Studio.tsx`, `ConfigPanel.tsx`, `encoding.worker.ts`, `MainThreadEncodingSession.init`, `useRenderer.ts`, format classes, and unit tests) explicitly; `discoverFormats(probe?)` keeps a top-level fallback (`1920x1080`, `DEFAULT_VIDEO_QUALITY_PRESET`) only before a source/config exists.
    - `MediaBunnyEngine.canEncodeWithMediaBunny` constructs `new Mediabunny.Quality(resolveVideoQuality(probe.quality))` and forwards `frameRate` only when `Number.isFinite(probe.frameRate) && probe.frameRate > 0`. `MediaBunnyEngine.init()` passes `{ frameRate: options.fps }` to `this.output.addVideoTrack(this.source, ...)` when `Number.isFinite(options.fps) && options.fps > 0` so encoder `framerate` matches `canEncodeVideo` (verified against Web E2E / MediaBunny tests).
    - Keep initial `useDiscoveredFormats` mount probe immediate (for deterministic tests) and debounce subsequent `frameRate` / dimension / `quality` changes (~150ms) so typing in FPS does not spawn repeated Firefox `VideoEncoder` probe allocations per keystroke.
  - **User error formatting (`formatRenderError`)**:
    - Normalize caught values (`err instanceof Error ? err : new Error(String(err))`).
    - Keep `state.status` prefixed with `'Error: '` and preserve generic unrecognized error messages verbatim (keeping `RenderingView` and `useRenderer.hook.test.ts` contracts intact), while mapping known cryptic errors (`WorkerBootstrapError`, `NotSupportedError` / `"The given encoding is not supported."`, `"No supported video codec found."`, `QuotaExceededError` / OOM) to clear actionable guidance and storing distinct raw technical text in `RenderState.errorDetail` (resetting `errorDetail: undefined` on start, cancel, and `clearError()`). Accept optional `width`/`height` and `failedFrame` because `'validation'` failures happen before dimensions resolve.
  - **Telemetry schema (`shared/analytics-schema.ts` + `shared/rendererTracking.ts`)**:
    - Add `'worker-bootstrap'` to `PostValidationFailureStage`.
    - Add optional `quality?: string` (`'low' | 'medium' | 'high' | 'very-high'` in Web Studio; CLI numeric `--quality` string when `--quality` is passed) and `encodingMode?: 'worker' | 'main-thread' | 'worker-fallback'` on `ConversionBaseEventProperties`, plus `errorName?: string` on `ConversionFailedBaseProperties`. Omit undefined keys from emitted payloads so existing exact-match assertions stay intact.
- **UI, Interaction & Motion Budget**:
  - `ErrorView.tsx` keeps `detail?: string` optional (so existing `Dropzone` / `Studio` `uploadError` callers and stories remain unchanged). `ErrorView.scss` adds `box-sizing: border-box` on `.error-container` and `.error-card` (with mobile padding tuned for `320px`/`375px` viewports and `overflow-wrap: anywhere`), zero `!important`, zero inline styles, semantic tokens (`--panel`, `--error`, `--text`, `--text-muted`).
- **Security & Trust Boundaries**:
  - Read `worker.onerror` fields defensively (`(event as Partial<ErrorEvent>).message`, etc.), strip `?query` and `#hash` **before** extracting script basename from `event.filename`, and never log `blob:` UUIDs or full URLs. Guard `worker.onmessage` against null/non-object `event.data`.
  - Apply `sanitizeErrorForTelemetry` (plus a 64-char cap) to `errorName` in `shared/rendererTracking.ts`.
  - `MainThreadEncodingSession` fallback preserves `assertCanvasDimensions`, `isAlphaSupported`, and `<iframe sandbox="allow-scripts">` isolation.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs + Full-Stack Architect (`3d578d75-1c15-4199-be39-c5da1b1bf53f`)_

### 🎯 Architecture & Strategy Assessment

- Audited worker lifecycle, `MediaBunnyEngine` / `mediabunny` `canEncodeVideo` & `addVideoTrack` contracts, `useRenderer` state/cancellation flows, `shared/analytics-schema.ts`, and `ErrorView` CSS/DOM contracts.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker 1 (Resolved in spec):** `tracker.start()` runs before `session.init()`, so `'worker-fallback'` cannot be known before `start()`. Spec updated to keep `tracker.start()` before `renderer-load` with initial `'worker' | 'main-thread'` and update via `tracker.setEncodingMode('worker-fallback')` upon fallback.
- 🔴 **Blocker 2 (Resolved in spec):** Async helper fallback would leave `activeSessionRef.current` null during the 5s `READY` wait, breaking `cancel()` / unmount cleanup. Spec updated to use synchronous `ResilientEncodingSession` assigned to `activeSessionRef.current` before `await session.init(...)`, ensuring cancellation never falls back and clears all timers/workers.
- 🔴 **Blocker 3 (Resolved in spec):** `MediaBunnyEngine.init()` lacked `frameRate` on `addVideoTrack()`, `canEncodeVideo` requires a `Mediabunny.Quality` instance (never a raw string), and cleared FPS (`fps = 0`) must not be forwarded. Spec updated for all three.
- 🔴 **Blocker 4 (Resolved in spec):** Added omitted target files (`ConfigPanel.tsx`, `encoding.worker.ts`, `WebpEncoder.ts`, and test files) and made `quality` required on `VideoFormatProbeOptions` per `CONTRIBUTING.md`.
- 🟡 **Recommendations (Adopted in spec):** Preserved `useRenderer.hook.test.ts` message behavior and pre-dimension optionality in `formatRenderError`, added non-initial debounce in `useDiscoveredFormats`, hardened `worker.onerror` basename/query stripping + `onmessage` payload guards + `errorName` sanitization + undefined-key omission in `ConversionTracker`, and added `box-sizing: border-box` in `ErrorView.scss`.
- 💡 **Suggestions (Adopted in spec):** Added co-located `ErrorView.test.tsx` and single-init guard in `WorkerEncodingSession.init()`.

### 🚦 Verdict

- 🔴 **Needs Revision** ➔ **All blockers & recommendations incorporated above prior to PR creation.**

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above and resolve all blockers in spec
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Worker Bootstrap Resilience & Fallback**
  - [ ] Add `WORKER_READY_TIMEOUT_MS` (`5000ms`), `WorkerBootstrapError`, single-init guard, defensive `worker.onerror` diagnostics (query/hash stripped before basename, no `blob:` UUIDs), and `ResilientEncodingSession` pre-`READY` fallback in `web/src/utils/encodingWorkerClient.ts`
  - [ ] Add unit tests in `web/src/utils/encodingWorkerClient.test.ts` covering `READY` timeout, empty-message `onerror` pre-`READY`, cancellation during bootstrap (no fallback), post-`READY` `INIT` error (no fallback), and `worker-fallback` mode
- [ ] **MediaBunny Probe Parity**
  - [ ] Update `VideoFormatProbeOptions` (`quality` required, optional `frameRate`) across `types.ts`, `MediaBunnyEngine.ts` (using `new Mediabunny.Quality(...)`, positive finite `frameRate`, and `addVideoTrack` `{ frameRate }`), `Mp4Format.ts`, `WebmFormat.ts`, `MkvFormat.ts`, `MovFormat.ts`, `WebpEncoder.ts`, `discoverFormats.ts`, `useDiscoveredFormats.ts` (debounced re-probes after mount), `encoding.worker.ts`, `Studio.tsx`, `ConfigPanel.tsx`, and `useRenderer.ts`
  - [ ] Update `MediaBunnyEngine.test.ts`, `discoverFormats.test.ts`, `formats.test.ts`, `ConfigPanel.test.tsx`, and `encodingWorkerClient.test.ts`
- [ ] **Actionable User Error Reporting**
  - [ ] Create `web/src/utils/formatRenderError.ts` + `formatRenderError.test.ts` preserving unrecognized messages and enriching `WorkerBootstrapError`, `NotSupportedError` / `"The given encoding is not supported."` / `"No supported video codec found."`, and `QuotaExceededError` / OOM errors
  - [ ] Integrate `formatRenderError` and `errorDetail` in `useRenderer.ts`, `RenderingView.tsx`, `ErrorView.tsx`, and `ErrorView.scss` (`box-sizing: border-box`, optional `detail?: string`) + add `ErrorView.test.tsx`
- [ ] **Umami Telemetry Enrichment & Docs**
  - [ ] Update `shared/analytics-schema.ts` and `shared/rendererTracking.ts` (`'worker-bootstrap'`, `quality`, `encodingMode`, `errorName`, readonly stage/frame getter, omit undefined keys)
  - [ ] Update `web/src/hooks/useRenderer.ts` and `src/index.ts` callers + `shared/rendererTracking.test.ts` and `useRenderer.hook.test.ts`
  - [ ] Update `docs/ANALYTICS.md` with new conversion properties and `'worker-bootstrap'` stage
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity, optionality discipline, DRY/YAGNI, and CSS hygiene verified
  - [ ] `npm run check:fast`, `npm run test:unit`, and `npm run build -w web` passing cleanly
- [ ] **Subagent PR, UI/UX & Security Reviews and Handover**
  - [ ] Complete independent subagent PR review (`git diff main`)
  - [ ] Complete independent subagent UI/UX review (`ErrorView` desktop/mobile light/dark check)
  - [ ] Complete independent subagent security review (telemetry sanitization & fallback trust boundaries)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Unit tests: `npm run test:unit` (`encodingWorkerClient.test.ts`, `MediaBunnyEngine.test.ts`, `formatRenderError.test.ts`, `useRenderer.hook.test.ts`, `rendererTracking.test.ts`, `ErrorView.test.tsx`)
- [ ] Fast checks & production build: `npm run check:fast` and `npm run build -w web`
- [ ] Web E2E / visual checks: `npm run test:web -w web` (verifying `addVideoTrack` `{ frameRate }` with real MP4/WebM exports) and `ErrorView` light/dark inspection

## 📝 Change Log

- _2026-12-29: Initial spec created for Issue #372 and updated to resolve Subagent Spec Review blockers._
