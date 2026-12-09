# Spec: Fix SVG Renderer Timeouts and Frame Transfer Failures

**GitHub Issue**: _None (Production Umami telemetry triage; Lottie `shapes[0].it` workaround marked Won't Do — tracked for engine replacement in [#305](https://github.com/GehDoc/svg-to-video/issues/305))_
**Status**: 🟡 To be reviewed

## 🎯 Objective

Eliminate production SVG renderer timeout hangs (`SVG renderer message timed out.`) and Safari/WebKit frame-transfer failures (`The object can not be cloned.`) reported in Umami telemetry so SVG exports complete reliably across visible, backgrounded, and cross-browser environments.

> **Out of Scope / Won't Do**: The `undefined is not an object (evaluating 'i.shapes[0].it')` error stems from upstream `lottie-web@5.13.0` (`lottie_light_canvas.js`) being unmaintained. Rather than adding a Lottie JSON normalizer workaround, Lottie engine replacement (e.g., migrating to `@lottiefiles/dotlottie-web`) is tracked separately in [#305](https://github.com/GehDoc/svg-to-video/issues/305).

## 🛠 Technical Strategy

- **Core Technologies**: Sandboxed `<iframe>` Blob Renderer (`SvgEngine` / `renderer.ts`), Shared Renderer Messaging Contract (`shared/types.ts`), Shared Animation Seeking (`shared/animation-engine.ts`), WebCodecs / Canvas `ImageBitmap` & `ImageData` transfers.
- **Architecture**:
  1. **SVG Renderer Timeout & Lifecycle Resilience (`web/src/components/SvgRenderer/renderer.ts`, `web/src/components/SvgRenderer/SvgEngine.ts`, `shared/types.ts`, `shared/animation-engine.ts`)**:
     - **Background-Safe Frame Yielding**: Replace bare `requestAnimationFrame` waits in `loadSvgIntoContainer` (`READY`) and `SEEK` (`SEEKED`) inside `getRendererScript` with a self-contained `waitForRenderTick(): Promise<void>` helper:
       - When `document.hidden` is `true`, yield immediately via `MessageChannel` (which is not suspended or 1Hz-clamped in backgrounded/minimized tabs like `requestAnimationFrame` or `setTimeout`), and close/detach `MessageChannel` ports immediately on settle so 60fps exports do not leak ports.
       - When visible (`!document.hidden`), race `requestAnimationFrame` against a short `setTimeout` fallback (`100ms`) with a one-shot guard and cancel the losing handle (`cancelAnimationFrame` / `clearTimeout`) so tab switches or window occlusion mid-tick resolve promptly instead of hanging past `SVG_MESSAGE_TIMEOUT_MS`.
     - **Comprehensive Error Boundaries in Iframe Handlers**: Wrap top-level DOM element lookup (posting `RENDER_ERROR` if `#svg-container` or `#capture-canvas` is missing) and the entire `async` `message` listener (`LOAD_SVG`, `LOAD_SOURCE`, `SEEK`, `CAPTURE` including `cloneNode`, `getComputedStyle`, `setProperty`, `XMLSerializer.serializeToString`, `Blob`, `Image` load, `drawImage`, `createImageBitmap`, `postMessage`) in `try/catch` blocks inside `renderer.ts` so synchronous or asynchronous errors always emit `{ type: 'RENDER_ERROR', payload: message }` instead of dropping silently. Add `img.onabort` handling, reject `img.onerror`/`img.onabort` with descriptive `Error` instances, clear `img.onload = img.onerror = img.onabort = null` in `finally`, and guard `captureCanvas.width > 0 && captureCanvas.height > 0`.
     - **Operation-Aware Timeout, Dimension Bounds & Stale-Message Protection**: Increase `SVG_MESSAGE_TIMEOUT_MS` in `SvgEngine.ts` from `15000` to `45000` ms to accommodate legitimately heavy `high-fidelity` SVG frames on slower devices, validate `targetWidth`/`targetHeight` in `SvgEngine.loadSource` (`>= 1`, `<= 7680`, `width * height <= 7680 * 4320`), include the awaited operation label (`SCRIPT_LOADED`, `READY`, `SEEKED`, `CAPTURE_RESULT`) in timeout errors, and correlate operations (or discard stale responses from timed-out calls). Also wrap `animation.currentTime = timeInMilliseconds` in `try/catch` inside `shared/animation-engine.ts` so an unusual timeline `InvalidStateError` cannot abort SMIL seeking.
     - **`DataCloneError` Bitmap Cleanup & Pixel-Buffer Transfer Fallback**:
       - Always call `bitmap.close()` if `window.parent.postMessage({ type: 'CAPTURE_RESULT', payload: bitmap }, parentOrigin, [bitmap])` throws _any_ error, preventing GPU bitmap memory leaks.
       - On `DataCloneError` (checking `err && typeof err === 'object' && 'name' in err && err.name === 'DataCloneError'` for cross-realm `DOMException` safety), call `ctx.getImageData(0, 0, captureCanvas.width, captureCanvas.height)`:
         - If `getImageData` throws `SecurityError`, emit a clear `RENDER_ERROR`: `'SVG contains external resources that taint the canvas and cannot be exported.'`.
         - Otherwise, slice an exact buffer if `imageData.data.byteOffset !== 0 || imageData.data.buffer.byteLength !== imageData.data.byteLength`, and transfer `{ width, height, buffer }` via `CAPTURE_RESULT_PIXELS` (`[buffer]`), reconstructing `ImageBitmap` on the parent side in `SvgEngine.ts` via `createImageBitmap(new ImageData(new Uint8ClampedArray(buffer), width, height))` (with `this.disposed` / abort checks after `await createImageBitmap(...)` to `bitmap.close()` if disposed mid-decode).
       - Extend `RendererMessage` and the self-contained `isRendererMessage` guard in `shared/types.ts` with `CAPTURE_RESULT_PIXELS` using inline numeric literals (`7680`, `7680 * 4320`, `Number.isInteger`, cross-realm `[object ArrayBuffer]` check, and `buffer.byteLength === width * height * 4`).
- **Security & Trust Boundaries**:
  - **Iframe Sandboxing & `isRendererMessage`**: `SvgRenderer` remains strictly isolated in `<iframe sandbox="allow-scripts">` (`origin === 'null'`). `isRendererMessage` in `shared/types.ts` must remain 100% self-contained (zero external imports or module-level helpers) because `SvgEngine.ts` serializes it via `.toString()` into the Blob HTML.
  - **`CAPTURE_RESULT_PIXELS` Bounds**: `isRendererMessage` validates `width` and `height` as finite positive integers within safe browser limits (`<= 7680`, `width * height <= 7680 * 4320`), and verifies `buffer` is an `ArrayBuffer` whose `new DataView(buffer).byteLength === width * height * 4` before `SvgEngine` constructs `ImageData` / `ImageBitmap`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer / Staff Full-Stack Architect (`c9817853-6115-4df3-ae68-d33870f941b0`)_

### 🎯 Architecture & Strategy Assessment

- The SVG timeout & transfer resilience architecture cleanly addresses opaque-origin iframe stalls and WebKit `DataCloneError` failures while preserving `<iframe sandbox="allow-scripts">` isolation and self-contained `isRendererMessage` validation.
- Note: The original draft also included a `lottie-web` JSON normalizer workaround; per developer decision, that portion was removed as **Won't Do** in favor of migrating to an actively maintained Lottie engine ([#305](https://github.com/GehDoc/svg-to-video/issues/305)).

### 🔍 Identified Blindspots & Recommendations

- `🟡 Recommendation` **(Incorporated)**: Await `waitForRenderTick()` in `loadSvgIntoContainer` under a top-level `try/catch` covering init and all message branches, cancel losing `rAF`/`setTimeout` handles, close `MessageChannel` ports, and clear `img` handlers in `finally`.
- `🟡 Recommendation` **(Incorporated)**: Check `this.disposed` / abort after `await createImageBitmap(...)` in `SvgEngine.ts` (`CAPTURE_RESULT_PIXELS` path), enforce dimension bounds in `SvgEngine.loadSource`, and guard `captureCanvas` dimensions `> 0` in `renderer.ts`.
- `🟡 Recommendation` **(Incorporated)**: Close `bitmap` on any `postMessage` throw in `renderer.ts`, detect `DataCloneError` via `err.name`, and slice exact `ArrayBuffer` when `byteOffset !== 0`.
- `🟡 Recommendation` **(Incorporated)**: Keep inline numeric literals (`7680`, `7680 * 4320`) and cross-realm `[object ArrayBuffer]` + `byteLength === width * height * 4` checks in self-contained `isRendererMessage`.
- `💡 Suggestion` **(Incorporated)**: Add `requestId` / stale-message protection in `SvgEngine`, wrap `animation.currentTime = timeInMilliseconds` in `try/catch` in `shared/animation-engine.ts`, and add a Chromium Playwright test simulating `document.hidden = true` for backgrounded SMIL + CSS capture.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (All SVG recommendations incorporated; Lottie workaround removed as Won't Do per [#305](https://github.com/GehDoc/svg-to-video/issues/305)).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Commit initial spec, push branch, and open PR (`gh pr create`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Logic & Renderer Resilience**
  - [x] Extend `shared/types.ts` (`CAPTURE_RESULT_PIXELS` & self-contained `isRendererMessage` validation with inline dimension/byteLength bounds) and add unit tests in `shared/types.test.ts`
  - [x] Guard `animation.currentTime` assignment in `shared/animation-engine.ts` with `try/catch`
  - [x] Update `web/src/components/SvgRenderer/renderer.ts` with background-safe `waitForRenderTick` (`MessageChannel` with port cleanup / `rAF` + `100ms` handle-cancelled fallback), full top-level & per-handler `try/catch`, `img.onabort` + handler cleanup, `captureCanvas` dimension guard, and `DataCloneError` `bitmap.close()` + `CAPTURE_RESULT_PIXELS` exact-buffer fallback
  - [x] Update `web/src/components/SvgRenderer/SvgEngine.ts` with `CAPTURE_RESULT_PIXELS` reconstruction (plus `disposed` cleanup), dimension bounds in `loadSource`, operation-labeled `45000ms` timeout, and stale-response protection
- [x] **Automated Tests**
  - [x] Add unit tests for `SvgEngine` (timeout phase reporting, `CAPTURE_RESULT_PIXELS` reconstruction & disposal cleanup, error propagation) and `renderer.ts` (`document.hidden` yield & synchronous error reporting)
  - [x] Add Playwright test verifying backgrounded (`document.hidden = true`) SMIL + CSS seeking/capture in real Chromium
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, `docs/FAQ.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `web/public/robots.txt`, `web/src/utils/constants.ts`, `package.json`, `web/package.json`, `mcp.json` (updated `docs/ARCHITECTURE.md` & `docs/SECURITY.md`)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity, CSS hygiene, and verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:visual -w web`, `npm run build -w web`)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent adversarial security review (Web Studio) and resolve all `🔴`/`🟠` findings
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (if needed)
  - [ ] Draft Docker Hub & HuggingFace Space updates (if needed)

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit` (covers `shared/types.test.ts`, `SvgEngine.test.ts`, `renderer.ts`).
- [x] Visual Regression, E2E & Web Build: `npm run test:visual -w web` (16/16), `npm run test:web -w web -- --workers=2` (33/33 including `tests/renderer-resilience.spec.ts`), `npm run build`, and `npm run build -w web`.
- [x] Fast Checks: `npm run check:fast` (lint, prettier format, TypeScript type-check).

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`0f3f524d-c222-4024-a904-6f77d54502ce`)_

### 🎯 Scope & Diff Verification

- Diff across `shared/animation-engine.ts`, `shared/types.ts`, `shared/types.test.ts`, `web/src/components/SvgRenderer/renderer.ts`, `web/src/components/SvgRenderer/SvgEngine.ts`, `web/src/components/SvgRenderer/SvgEngine.test.ts`, `web/tests/renderer-resilience.spec.ts`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, and the spec strictly matches the approved SVG timeout and transfer resilience scope with zero stray debug logs or unrelated edits.

### 🛡️ Runtime Safety, Memory & Security

- Initial `🔴 Action Required` finding (cross-origin `Object.defineProperty(window.parent, 'postMessage', ...)` throwing `SecurityError` in the sandboxed iframe test) resolved by stubbing same-origin `window.createImageBitmap` inside the `blob:` iframe and asserting `CAPTURE_RESULT_PIXELS` delivery (and non-`CAPTURE_RESULT`) on the parent window.
- `SvgEngine` closes stale/oversized `ImageBitmap` instances, guards `iframe.contentWindow` before `event.source` comparison, uses `JSON.stringify(parentOrigin)` + replacer function `() => ...`, and enforces strict `requestId` correlation for non-error replies.
- `getRendererScript` and `isRendererMessage` remain 100% self-contained when serialized via `.toString()`, verified inside isolated `new Function(...)` unit tests.

### 📝 Documentation, Security & SEO Audit

- `docs/ARCHITECTURE.md` and `docs/SECURITY.md` updated to document background-safe `waitForRenderTick` yielding and bounded `CAPTURE_RESULT_PIXELS` transfers (`<= 7680x4320`, `width * height * 4`). No user-facing SEO or analytics schema changes required.

### 🔍 Findings

- All initial `🔴 Action Required` and `🟡 Recommendation` code/test findings resolved and re-verified cleanly.

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🛡️ Subagent Security Review

_Reviewed by: External Web Studio Adversarial Security Auditor (`311777a7-c79f-41a2-9be3-086b33ce1df2`)_

### 🧭 Trust Boundary & Surface Assessment

- `<iframe sandbox="allow-scripts">` opaque `'null'` origin isolation, bidirectional `origin`/`source` validation, self-contained `isRendererMessage` (`DataView` `byteLength === width * height * 4` + `.close === 'function'` + `1..7680` / `7680*4320` pixel bounds), `SecurityError` static error sanitization, and `docs/SECURITY.md` claims verified accurate.

### 🔍 Security Findings

- **Web Studio (Iframe Renderer, Transfer & Bounds)**: Initial 4 `🟡 Low / Hardening` and 2 `💡 Defense-in-Depth` items (stale `CAPTURE_RESULT` `ImageBitmap.close()`, direct `CAPTURE_RESULT` dimension bounds, `!iframe.contentWindow` guard, strict `requestId` correlation, `JSON.stringify(parentOrigin)` + replacer function, `DataView` slot verification) were all implemented and verified on re-review; 0 `🔴 Critical / High` or `🟠 Medium` findings.

### 🚦 Security Verdict

- **🟢 Approved**

## 📝 Change Log

- _2026-12-09: Initial spec created and updated after independent Subagent Spec Review (`c9817853-6115-4df3-ae68-d33870f941b0`)._
- _2026-12-09: Removed Lottie `shapes[0].it` normalizer workaround as Won't Do per developer decision; opened [#305](https://github.com/GehDoc/svg-to-video/issues/305) to migrate from `lottie-web` to `@lottiefiles/dotlottie-web`._
- _2026-12-09: Implemented SVG renderer timeout & `DataCloneError` transfer resilience, added unit and Playwright Chromium E2E tests, completed PR (`0f3f524d-c222-4024-a904-6f77d54502ce`) and Security (`311777a7-c79f-41a2-9be3-086b33ce1df2`) reviews, and transitioned status to `🟡 To be reviewed`._
