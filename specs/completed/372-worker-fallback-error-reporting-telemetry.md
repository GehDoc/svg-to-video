# Spec: 372 - Encoding Worker Fallback, WebCodecs Probe Parity, Error UX & Failure Telemetry

**GitHub Issue**: [#372](https://github.com/GehDoc/svg-to-video/issues/372)
**Status**: 🟢 Completed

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
    - `web/src/utils/discoverFormats.ts`, `web/src/utils/discoverFormats.test.ts`, `web/src/hooks/useDiscoveredFormats.ts`, `web/src/hooks/useDiscoveredFormats.test.ts`, `web/src/components/Studio.tsx`, `web/src/components/ConfigPanel.tsx`
    - New pure helper: `web/src/utils/formatRenderError.ts` + `web/src/utils/formatRenderError.test.ts`
    - `web/src/hooks/useRenderer.ts`, `web/src/hooks/useRenderer.hook.test.ts`
    - `web/src/index.scss` (`--error-text` semantic light/dark token), `web/src/components/RenderingView.tsx`, `web/src/components/ErrorView.tsx`, `web/src/components/ErrorView.scss`, `web/src/components/ErrorView.test.tsx`
    - `docs/ANALYTICS.md`, `docs/SECURITY.md`
  - Explicit non-goals:
    - No heavy-render UI warning banners or mobile export scroll (covered in `#371`).
    - No hard-blocking of valid exports or lowering of `MAX_CANVAS_DIMENSION` / `MAX_TOTAL_FRAMES` / `MAX_DURATION_SECONDS`.
    - No bundling of external WASM/FFmpeg encoders into Web Studio.
    - No mid-render restart/checkpointing after WebCodecs fails mid-frame-loop (browser encoder state cannot be resumed mid-mux; instead report actionable guidance).
    - No speculative single-init guards or untrusted-input guards on trusted internal worker `onmessage` channels (`encoding.worker.ts` is same-origin internal code, and `useRenderer.ts` creates/disposes one session per export).
- **State Architecture & Source of Truth**:
  - **Single resilient worker session (`WorkerEncodingSession` + `createEncodingSession`)**:
    - Assigned synchronously to `activeSessionRef.current` in `useRenderer.ts` _before_ `await session.init(...)`, so user `cancel()` or component unmount `dispose()` immediately aborts any in-flight `READY` wait, clears the `WORKER_READY_TIMEOUT_MS` (`5000ms`) timer, terminates the worker, and blocks any fallback to `MainThreadEncodingSession`.
    - `WorkerBootstrapError` is thrown _only_ for pre-`READY` failures (worker constructor failure, `worker.onerror` before `READY`, `worker.onmessageerror` before `READY`, or `WORKER_READY_TIMEOUT_MS` expiry)—never for cancellation or post-`READY` `INIT` rejections.
    - When `WorkerEncodingSession` catches a pre-`READY` `WorkerBootstrapError` (and `!this.disposed`), it delegates internally to a `MainThreadEncodingSession`, updates `encodingMode` to `'worker-fallback'`, and returns `{ needsColorKeying, encodingMode }` from `init()` (zero `onFallback?`/`onReady?` wrapper callbacks or duplicate wrapper classes).
    - Extract shared `prepareFormatEncoder()` in `discoverFormats.ts` so `MainThreadEncodingSession.init()` and `encoding.worker.ts` (`INIT`) share dimension/format/alpha validation without duplication.
  - **ConversionTracker lifecycle & stage access**:
    - Keep `tracker.start()` before `renderer-load` so `renderer-load` / `worker-bootstrap` / `encoder-init` failures always pair with a `conversion-start` funnel event. Initialize `encodingMode` as `'worker'` (when `Worker` & `OffscreenCanvas` exist) or `'main-thread'` before `start()`, and sync `tracker.setEncodingMode(session.encodingMode)` after `session.init(...)` (and before `tracker.failed(...)` on error).
    - Track `'worker-bootstrap'` in `PostValidationFailureStage` before `session.init(...)` when `encodingMode === 'worker'`; in `catch`, non-`WorkerBootstrapError` failures (post-`READY` `INIT` or fallback `MainThreadEncodingSession.init()` errors) resolve to `'encoder-init'`, and expose a readonly stage/frame getter on `ConversionTracker` so `useRenderer.ts` passes exact stage/frame context to `formatRenderError` without duplicating state.
  - **Probe parity (`VideoFormatProbeOptions`)**:
    - Define `VideoFormatProbeOptions { width: number; height: number; quality: VideoQualityPreset; frameRate?: number }` (`quality` required; `frameRate` optional to match `Mediabunny.canEncodeVideo`, unused by image formats like `WebpFormat`, and safe for cleared FPS input). Require `probe: VideoFormatProbeOptions` on `discoverFormats(probe)` (no invented `1920x1080` default).
    - `useDiscoveredFormats` takes explicit required arguments (`resolution`, `enabled`, `quality`, `frameRate`), skips probing if `width <= 0 || height <= 0 || !Number.isFinite(frameRate) || frameRate <= 0`, keeps the initial mount probe immediate, and debounces subsequent changes (~150ms). Both `Studio.tsx` and `ConfigPanel.tsx` supply `DEFAULT_FALLBACK_DIMENSIONS` (`1280x720` from `shared/dimensionUtils.ts`) when target dimensions are not yet resolved before file upload, avoiding invented `1920x1080` defaults.
    - `MediaBunnyEngine.canEncodeWithMediaBunny` constructs `new Mediabunny.Quality(resolveVideoQuality(probe.quality))` and forwards `frameRate` only when `Number.isFinite(probe.frameRate) && probe.frameRate > 0`. `MediaBunnyEngine.init()` passes `{ frameRate: options.fps }` to `this.output.addVideoTrack(this.source, ...)` when `Number.isFinite(options.fps) && options.fps > 0` so encoder `framerate` matches `canEncodeVideo` (verified against Web E2E / MediaBunny tests).
  - **User error formatting (`formatRenderError`)**:
    - Normalize caught values (`err instanceof Error ? err : new Error(String(err))`).
    - Keep `state.status` prefixed with `'Error: '` and preserve generic unrecognized error messages verbatim (keeping `RenderingView` and `useRenderer.hook.test.ts` contracts intact), while mapping known cryptic errors (`WorkerBootstrapError`, `NotSupportedError` / `"The given encoding is not supported."`, `"No supported video codec found."`, `QuotaExceededError` / OOM) to clear actionable guidance and storing distinct raw technical text in `RenderState.errorDetail` (resetting `errorDetail: undefined` on start, cancel, and `clearError()`). Accept `number | undefined` for `width`/`height` and `failedFrame` because `'validation'` failures happen before dimensions resolve.
  - **Telemetry schema (`shared/analytics-schema.ts` + `shared/rendererTracking.ts`)**:
    - Add `'worker-bootstrap'` to `PostValidationFailureStage`.
    - Add optional `quality?: string` (`'low' | 'medium' | 'high' | 'very-high'` in Web Studio; CLI numeric `--quality` string when `--quality` is passed) and `encodingMode?: 'worker' | 'main-thread' | 'worker-fallback'` on `ConversionBaseEventProperties`, plus `errorName?: string` on `ConversionFailedBaseProperties` (omitted when `'Error'` or empty). Omit undefined keys from emitted payloads so existing exact-match assertions stay intact.
- **UI, Interaction & Motion Budget**:
  - `ErrorView.tsx` keeps `detail?: string` optional, auto-focuses the Close button, and supports `Escape` dismissal. `ErrorView.scss` uses `z-index: 1000`, `box-sizing: border-box` on `.error-container` and `.error-card`, `max-height: calc(100dvh - 2rem); overflow-y: auto;`, mobile padding tuned for `320px`/`375px` viewports, `overflow-wrap: anywhere`, zero `!important`, zero inline styles, and semantic tokens (`--panel`, `--error`, `--error-text`, `--text`, `--text-muted`).
- **Security & Trust Boundaries**:
  - Read `worker.onerror` fields defensively (`(event as Partial<ErrorEvent>).message` / `.type`) without parsing or logging `event.filename` URLs or `blob:` UUIDs.
  - Apply `sanitizeErrorForTelemetry` (plus a 64-char cap) to non-generic `errorName` in `shared/rendererTracking.ts`.
  - `MainThreadEncodingSession` fallback preserves `assertCanvasDimensions`, `isAlphaSupported`, `this.disposed` mid-init cancellation guards, and `<iframe sandbox="allow-scripts">` isolation.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs + Full-Stack Architect (`3d578d75-1c15-4199-be39-c5da1b1bf53f`)_

### 🎯 Architecture & Strategy Assessment

- Audited worker lifecycle, `MediaBunnyEngine` / `mediabunny` `canEncodeVideo` & `addVideoTrack` contracts, `useRenderer` state/cancellation flows, `shared/analytics-schema.ts`, and `ErrorView` CSS/DOM contracts.

### 🔍 Identified Blindspots, Findings & YAGNI Triage

- 🔴 **Blocker 1 — `ConversionTracker.start()` vs `setEncodingMode()` lifecycle:** `Adopted` — kept `tracker.start()` before `renderer-load` with initial `'worker' | 'main-thread'` and update via `tracker.setEncodingMode('worker-fallback')` upon fallback.
- 🔴 **Blocker 2 — Cancellation race during 5s `READY` window:** `Adopted` — synchronous `ResilientEncodingSession` assigned to `activeSessionRef.current` before `await session.init(...)`; cancellation aborts bootstrap and never triggers fallback.
- 🔴 **Blocker 3 — `MediaBunnyEngine` probe/init parity & `fps = 0` / `Quality`:** `Adopted` — use `new Mediabunny.Quality(...)`, forward positive finite `frameRate`, and pass `{ frameRate }` to `addVideoTrack()`.
- 🔴 **Blocker 4 — Omitted callers & `quality` optionality:** `Adopted` — added omitted callers/tests (`ConfigPanel.tsx`, `encoding.worker.ts`, `WebpEncoder.ts`, etc.) and required `quality` on `VideoFormatProbeOptions`.
- 🟡 **Recommendation 1 — Preserve `useRenderer.hook.test.ts` contract, `ConversionTracker` stage getter, `errorDetail` reset:** `Adopted`.
- 🟡 **Recommendation 2 — Debounce non-initial `useDiscoveredFormats` re-probes:** `Adopted` (avoids per-keystroke Firefox `VideoEncoder` allocations).
- 🟡 **Recommendation 3 — Defensive `worker.onerror`, `errorName` sanitization, omit `undefined` keys, document `quality` values; internal `worker.onmessage` guard:** `Adopted` defensive `worker.onerror` (`message`/`type` only, avoiding `filename` URL parsing altogether), `errorName` sanitization, `undefined`-key omission, and docs; `Skipped (YAGNI)` `worker.onmessage` null/non-object guard (trusted same-origin internal worker).
- 🟡 **Recommendation 4 — `ErrorView.scss` `box-sizing: border-box` & optional `detail?: string`:** `Adopted`.
- 💡 **Suggestion 1 — Co-located `ErrorView.test.tsx`:** `Adopted` (strictly scoped to 1-to-1 unit coverage of the new `detail` rendering on modified `ErrorView.tsx`, matching `AGENTS.md` Directive 4).
- 💡 **Suggestion 2 — Single-init guard in `WorkerEncodingSession.init()`:** `Skipped (YAGNI)` — `useRenderer.ts` creates a fresh session per export and disposes it on completion/cancellation, making repeated `init()` unreachable.

### 🚦 Verdict

- 🔴 **Needs Revision** ➔ **All blockers & proportional recommendations incorporated; speculative/YAGNI items pruned.**

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above and resolve all blockers in spec
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Worker Bootstrap Resilience & Fallback**
  - [x] Add `WORKER_READY_TIMEOUT_MS` (`5000ms`), `WorkerBootstrapError`, defensive `worker.onerror` diagnostics (`type`/`message` only), and internal pre-`READY` `WorkerEncodingSession` fallback to `MainThreadEncodingSession` (via shared `prepareFormatEncoder`) in `web/src/utils/encodingWorkerClient.ts`
  - [x] Add unit tests in `web/src/utils/encodingWorkerClient.test.ts` covering `READY` timeout, empty-message `onerror` pre-`READY`, cancellation during bootstrap (no fallback), post-`READY` `INIT` error (no fallback), and `worker-fallback` mode
- [x] **MediaBunny Probe Parity**
  - [x] Update `VideoFormatProbeOptions` (`quality` required, optional `frameRate`) across `types.ts`, `MediaBunnyEngine.ts` (using `new Mediabunny.Quality(...)`, positive finite `frameRate`, and `addVideoTrack` `{ frameRate }`), `Mp4Format.ts`, `WebmFormat.ts`, `MkvFormat.ts`, `MovFormat.ts`, `WebpEncoder.ts`, `discoverFormats.ts`, `useDiscoveredFormats.ts` (debounced re-probes after mount), `encoding.worker.ts`, `Studio.tsx`, `ConfigPanel.tsx`, and `useRenderer.ts`
  - [x] Update `MediaBunnyEngine.test.ts`, `discoverFormats.test.ts`, `formats.test.ts`, `WebpEncoder.test.ts`, and add `useDiscoveredFormats.test.ts`
- [x] **Actionable User Error Reporting**
  - [x] Create `web/src/utils/formatRenderError.ts` + `formatRenderError.test.ts` preserving unrecognized messages and enriching `WorkerBootstrapError`, `NotSupportedError` / `"The given encoding is not supported."` / `"No supported video codec found."`, and `QuotaExceededError` / OOM errors
  - [x] Integrate `formatRenderError` and `errorDetail` in `useRenderer.ts`, `RenderingView.tsx`, `ErrorView.tsx`, `ErrorView.scss`, and `index.scss` (`box-sizing: border-box`, `max-height` scroll safety, `Escape` / `autoFocus`, `--error-text`, optional `detail?: string`) + add minimal `ErrorView.test.tsx`
- [x] **Umami Telemetry Enrichment & Docs**
  - [x] Update `shared/analytics-schema.ts` and `shared/rendererTracking.ts` (`'worker-bootstrap'`, `quality`, `encodingMode`, `errorName`, readonly stage/frame getter, omit undefined keys)
  - [x] Update `web/src/hooks/useRenderer.ts` and `src/index.ts` callers + `shared/rendererTracking.test.ts` and `useRenderer.hook.test.ts`
  - [x] Update `docs/ANALYTICS.md` and `docs/SECURITY.md`
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity, optionality discipline, DRY/YAGNI, and CSS hygiene verified
  - [x] `npm run check:fast`, `npm run test:unit`, `npm run test:visual -w web`, `npm run build`, and `npm run build -w web` passing cleanly
- [x] **Subagent PR, UI/UX & Security Reviews and Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent subagent UI/UX review below
  - [x] Complete independent subagent security review below
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (19 root files / 170 tests and 49 web files / 268 tests passing after final code edit)
- [x] Visual & lint/build checks: `npm run check:fast`, `npm run test:visual -w web` (22/22 passing), `npm run build`, and `npm run build -w web` (all passing after final code edit)
- [x] Web E2E checks: `npm run test:web -w web -- tests/golden-path.spec.ts tests/rendering-transparency.spec.ts tests/smoke.spec.ts` (31/31 Playwright tests passing after final code edit)

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs + Full-Stack Architect (`0c49aa09-f5c4-4b85-b755-78c25f876fa6`)_

### 🎯 Scope & Diff Verification

- Confirmed `git diff origin/main` matches `Scope Budget & Non-Goals` (plus the required `docs/SECURITY.md` 1-line `errorName` update), `VideoFormatProbeOptions.quality` is required across all callers, worker/timer/encoder cleanup is leak-free, and `ErrorView.scss` maintains CSS hygiene.

### 🔍 Findings & YAGNI Triage

- 🔴 **Action Required:** None.
- 🟡 **Recommendation 1 — Remove redundant `??` fallback on already-resolved `quality` in `encodingWorkerClient.ts` & `discoverFormats.ts`:** `Adopted`.
- 🟡 **Recommendation 2 — Add direct unit coverage for `useDiscoveredFormats` debounce & probe forwarding:** `Adopted` (`web/src/hooks/useDiscoveredFormats.test.ts`).
- 🟡 **Recommendation 3 — Run full writable-env tests/build & update spec checkboxes:** `Adopted`.
- 💡 **Suggestions (1–3: `@use '../styles/breakpoints'` unused import, `probe.frameRate!` narrowing, `docs/ANALYTICS.md` `conversion-start` `encodingMode` literal):** `Skipped (YAGNI)` — non-blocking cosmetic/doc suggestions not strictly required for the objective.

### 🚦 Verdict

- 🟢 **Ready for Human Review**

## 🎨 Subagent UI/UX Review

_Reviewed by: Senior Frontend UI/UX & Accessibility Designer-Engineer (`a1b0a023-b5b8-4602-9355-90e93a9ac731`)_

### 🖼️ Visual, Responsive & Accessibility Assessment

- Audited `ErrorView.tsx`, `ErrorView.scss`, `ErrorView.stories.tsx`, `ErrorView.test.tsx`, `RenderingView.tsx`, `formatRenderError.ts`, and `index.scss` across desktop (`1280px+`) and narrow mobile (`320px`/`375px`) viewports in Light and Dark themes.

### 🔍 UI/UX Findings & YAGNI Triage

- 🔴 **Action Required 1 — Unbounded vertical height in `ErrorView.scss` on short mobile / landscape viewports:** `Adopted` — added `max-height: calc(100vh - 2rem); max-height: calc(100dvh - 2rem); overflow-y: auto;` on `.error-card`.
- 🟡 **Recommendation 1 — `Escape` key dismissal, `autoFocus` on Close button, and `z-index: 1000` modal layer:** `Adopted`.
- 🟡 **Recommendation 2 — Dark-mode `--error-text` semantic token (`5.29:1` contrast on `--panel`):** `Adopted` (`web/src/index.scss` + `ErrorView.scss`).
- 🟡 **Recommendation 3 — Avoid suggesting `"switching format to WebM"` when `formatLabel` is already `'WebM'`:** `Adopted` (`formatRenderError.ts` + `formatRenderError.test.ts`).
- 💡 **Suggestions (1–3: left-align `.error-detail`, add `WithDetail` Storybook story, strip `"Error: "` prefix in `RenderingView`):** `Skipped (YAGNI)`.

### 🚦 UI/UX Verdict

- 🔴 **Action Required** ➔ **Blocking overflow fixed and proportional contrast/keyboard/copy recommendations applied.**

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditor (`e22083ef-0981-4a56-87bc-af7d1f52f519`)_

### 🧭 Trust Boundary & Surface Assessment

- Audited telemetry redaction (`shared/rendererTracking.ts`, `formatWorkerErrorEvent`), `MainThreadEncodingSession` fallback vs `encoding.worker.ts` parity, timer/worker lifecycle cleanup, and `docs/SECURITY.md` claim accuracy.

### 🔍 Security Findings & YAGNI Triage

- **Web Studio & Shared Telemetry**:
  - 🔴 **Critical / High:** None.
  - 🟠 **Medium:** None.
  - 🟡 **Low / Hardening 1 — Re-check `this.disposed` after async `await` boundaries in `MainThreadEncodingSession.init()`:** `Adopted` (cleans up and rejects `'Encoding cancelled'` if cancelled mid-init).
  - 🟡 **Low / Hardening 2 — Runtime `typeof error.name === 'string'` check in `ConversionTracker.failed()`:** `Skipped (YAGNI)` — TypeScript enforces `Error | string` and `useRenderer.ts` normalizes with `err instanceof Error`.
  - 💡 **Defense-in-Depth 1 — Strip `http(s)://` / `blob:` URLs in `sanitizeErrorForTelemetry`:** `Skipped (YAGNI)` — `formatWorkerErrorEvent` already omits `event.filename`, and keeping CDN chunk diagnostics aids debugging.

### 🚦 Security Verdict

- 🟡 **Approved with Hardening** ➔ **Mid-init `MainThreadEncodingSession` disposal guard applied; `docs/SECURITY.md` verified accurate.**

## 📝 Change Log

- _2026-12-29: Initial spec created for Issue #372, blockers resolved, and speculative/YAGNI items pruned._
- _2026-12-30: Implementation complete, review findings addressed, tests/builds verified, and spec marked `🟡 To be reviewed`._
- _2026-12-30: Addressed PR #374 human review feedback: removed `ResilientEncodingSession` wrapper / optional callbacks in favor of internal `WorkerEncodingSession` fallback + shared `prepareFormatEncoder`, and removed invented `1920x1080` probe defaults._
- _2026-12-30: PR #374 approved; bumped version to `0.55.2` and archived spec to `specs/completed/`._
