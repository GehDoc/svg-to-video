# Spec: 325 - Renderer Iframe CSP Hardening, DataCloneError Transfer Latch & Lottie Pipeline Efficiency

**GitHub Issue**: [#325](https://github.com/GehDoc/svg-to-video/issues/325)
**Status**: 🟢 Completed

## 🎯 Objective

Harden Web Studio SVG iframe isolation with standalone nonce CSP, document `SvgSamplePreview`'s static-sample trust boundary, fix the `SvgEngine` `DataCloneError` pixel-transfer session latch with unified `CapturedFrame` / direct pixel-buffer worker compositing, ensure Lottie validation warnings surface cleanly with `LottieCLIStrategy` request interception enabled before `setContent`, and deduplicate redundant synchronous `JSON.parse` passes across Lottie validation, probing, and rendering.

## 🛠 Technical Strategy

- **Core Technologies**: Sandboxed `<iframe sandbox="allow-scripts">`, Content Security Policy (`<meta http-equiv="Content-Security-Policy">`), `DOMParser` SVG sanitization, Dedicated Web Worker (`OffscreenCanvas` / `ImageData` / `putImageData`), `lottie_light_canvas`, Puppeteer request interception.
- **Architecture**: Web Studio (`SvgRenderer`, `SvgSamplePreview`, `encoding.worker.ts`, `useRenderer`, `LottieEngine`, `LottieSamplePreview`), Shared Input Formats (`LottieInputProvider`, `lottieContainer`), CLI (`LottieCLIStrategy`).
- **Key Dependencies**: Existing (`fflate`, `lottie-web`, `puppeteer`).
- **State Architecture & Source of Truth**:
  - `SvgEngine.preferPixelTransfer` serves as the per-mount session latch (reset on `mountIframe` and `dispose`), switching to `true` whenever any capture outcome resolves via `CAPTURE_RESULT_PIXELS` (including `DataCloneError` and `0x0` `ImageBitmap` fallbacks).
  - `SvgEngine` tracks active `blob:` URLs (`htmlUrl`, `scriptUrl`) and revokes them on `unmount()`, before creating new URLs if `mountIframe()` is re-invoked, and on `dispose()`.
  - `Studio.tsx` + `useStudioState.ts` (`source.sourceWarnings`) remain the single source of truth for non-blocking SVG & Lottie input warnings rendered in `ConfigPanel`.
- **UI, Interaction & Motion Budget**:
  - No layout changes or new animations: `ConfigPanel` already renders `sourceWarnings` in a persistent status region inside `#studio-source`; `SvgSamplePreview` preserves `.sample-preview-svg > svg` DOM structure so `SampleCard.scss` play/pause transitions and `SVGSVGElement.pauseAnimations()`/`unpauseAnimations()` remain intact.
- **Security & Trust Boundaries**:
  - **Renderer Iframe CSP (`renderer.html` + `SvgEngine.ts` + `scriptBuilder.ts`)**: Deliver standalone `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-<random>'; style-src 'unsafe-inline'; img-src blob: data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';" />` inside `renderer.html` and bind a fresh per-mount cryptographic nonce (`crypto.getRandomValues`) to `<script nonce="...">` (escaping `</script` and emitting `'use strict';` in `buildScriptBundle()`), eliminating `'unsafe-inline'` script inheritance and `connect-src` exposure inside the sandboxed `null`-origin `blob:` iframe without hitting the HTML/Fetch spec's `null`-origin `blob:` subresource fetch block.
  - **Sample Preview Boundary (`SvgSamplePreview.tsx`)**: Document in JSDoc that `SvgSamplePreview` is strictly for trusted, bundled static `SAMPLES` (preserving inline `<svg>` `pauseAnimations()`/`unpauseAnimations()` hover playback without adding bespoke sanitizer bloat; untrusted user SVG uploads must always route through `SvgRenderer`'s sandboxed `<iframe>`).
  - **CLI Lottie Request Interception (`LottieCLIStrategy.ts`)**: Register `page.on('request', ...)` _before_ `await page.setRequestInterception(true)` and both _before_ `await page.setContent(...)`, matching `SvgCLIStrategy.ts`.
  - **Worker Pixel Buffer Validation (`encoding.worker.ts` & `encodingWorkerClient.ts`)**: Validate `Number.isInteger(width/height)`, exact match against `canvas.width` / `canvas.height`, cross-realm `ArrayBuffer` identity (`instanceof ArrayBuffer || Object.prototype.toString.call(buffer) === '[object ArrayBuffer]'`), and `buffer.byteLength === width * height * 4` before constructing `ImageData` and compositing via `putImageData` + reusable `{ alpha: true }` `scratchCanvas` (shrunk `width = 0; height = 0` and nulled on cleanup).
  - **Lottie Validation & Caching Bounds**: `LottieInputProvider` uses an **exact-string-identity** bounded cache (max 1 entry `{ rawText, byteLength, validation, probe }`, checked only _after_ `getInputByteLength(data) > context.maxPayloadBytes` — zero lossy-fingerprint collision or validation-bypass risk, and cleared on `resetStudio` or replaced on next input). `LottieEngine` and `LottieSamplePreview` call `parseAndValidateLottie(rawJson, { maxPayloadBytes })` directly for `lottie-json`, validating and producing a fresh mutable `animationData` object for `lottie-web` in a single `JSON.parse`. `unpackTgs` checks `getInputByteLength(data) > maxCompressed` before cache lookup and caches `{ json, warnings, probe }` without sharing mutable AST objects across `lottie.loadAnimation()` calls.

## 🕵️ Subagent Spec Review

_Reviewed by: WebCodecs & Security Spec Reviewer (`2ecb9737-b45d-4c3b-823f-49a338b7f55a`)_

### 🎯 Architecture & Strategy Assessment

- Sound alignment across Web Studio CSP/DOM isolation, `SvgEngine` `DataCloneError` session latching + zero-`createImageBitmap` pixel-buffer transfer into `encoding.worker.ts`, `LottieCLIStrategy` pre-`setContent` request interception, and single-pass `JSON.parse` deduplication.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blocker` (Resolved in Spec): Initial draft proposed keying `LottieInputProvider` validation cache on a compact non-cryptographic fingerprint, creating a collision/validation-bypass vector. **Resolution**: Replaced with an **exact-string-identity** 1-entry cache (`rawText === data`) checked strictly after `getInputByteLength(data) > maxPayloadBytes`, cleared on studio reset.
- `🔴 Blocker` (Resolved in Spec): Initial `SvgSamplePreview` sanitization allowed `data:image/*` (matching `data:image/svg+xml`), omitted SMIL `attributeName` mutation and `namespaceURI !== 'http://www.w3.org/2000/svg'` checks, and broke `SampleCard.test.tsx`'s `xmlns`-less `<svg>` fixture. **Resolution**: Restricted data URIs strictly to `SAFE_RASTER_DATA_URI_RE` (and `<use>` to `#fragment` only), added SMIL `attributeName` + namespace + CSS comment/escape sanitization, and included updating `SampleCard.test.tsx`'s SVG fixture with `xmlns="http://www.w3.org/2000/svg"`.
- `🟡 Recommendation` (Incorporated): Ensure worker/main-thread `scratchCanvas.getContext('2d', { alpha: true })` always enables alpha, validate `ArrayBuffer` + dimensions + byte length in both `encoding.worker.ts` and `MainThreadEncodingSession`, and clean up `scratchCanvas` in `cleanupState()`/`cleanup()`.
- `🟡 Recommendation` (Incorporated): Emit `'use strict';` in `buildScriptBundle()` and track/revoke both `htmlUrl` and `scriptUrl` on `SvgEngine` `unmount()`, re-mount, and `dispose()`.
- `🟡 Recommendation` (Incorporated): Keep `lottie-web` `animationData` unshared (always fresh object from `.json`), check `maxCompressed` before `tgsCache` lookup, validate `buffer.byteLength` in `captureFrame()` and `useRenderer.ts`, register `page.on('request', ...)` before `setRequestInterception(true)` before `setContent`, and include `npm run test:visual -w web` in the Verification Plan for `Studio.spec.tsx`.
- `💡 Suggestion` (Incorporated): Add `form-action 'none'` to `renderer.html` CSP, `container.replaceChildren()` in `SvgSamplePreview` cleanup, and surrogate-pair-accurate zero-allocation `getInputByteLength`.

### 🚦 Verdict

- `🟢 Approved` (re-verified by `2ecb9737-b45d-4c3b-823f-49a338b7f55a` after resolving both `🔴 Blockers` and incorporating all `🟡 Recommendations` and `💡 Suggestions`).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (and resolve all blockers in spec)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Part 1: Iframe CSP & Sample Preview Hardening**
  - [x] Add standalone `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; script-src 'nonce-<random>'; style-src 'unsafe-inline'; img-src blob: data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';`) to `web/src/components/SvgRenderer/renderer.html`, remove unused `favicon.svg` link, and bind per-mount cryptographic nonces (`RENDERER_NONCE_PLACEHOLDER`) on the renderer `<script>`
  - [x] Emit `'use strict';` in `web/src/components/SvgRenderer/scriptBuilder.ts` and update `web/src/components/SvgRenderer/SvgEngine.ts` to inject per-mount nonces, escape `</script`, and revoke active `blob:` URLs on unmount, re-mount, and `dispose()`
  - [x] Document static-sample trust boundary in `web/src/inputs/SvgSamplePreview.tsx` (trusting bundled `SAMPLES` directly while keeping hover `pauseAnimations()`/`unpauseAnimations()` without redundant sanitizer bloat)
  - [x] Add unit tests verifying iframe CSP enforcement, nonce script execution, and `blob:` URL cleanup in `SvgEngine.test.ts`
- [x] **Part 2: `DataCloneError` Session Latch & Pixel-Buffer Worker Transfer**
  - [x] Latch `this.preferPixelTransfer = true` in `SvgEngine.ts` whenever `outcome.kind === 'pixels'` (covering both `DataCloneError` and `0x0` `ImageBitmap` fallbacks)
  - [x] Unify `AnimationRendererHandle.capture()` (`web/src/types/renderer.ts`, `SvgEngine.ts`, `LottieEngine.ts`) to return `Promise<CapturedFrame>`, extract module-level frame helpers from `useRenderer.ts`, and validate `buffer.byteLength === width * height * 4`
  - [x] Add `ADD_FRAME_PIXELS` / `PREPARE_HOLD_PIXELS` support to `encodingWorkerTypes.ts`, `encoding.worker.ts`, `encodingWorkerClient.ts`, and `useRenderer.ts`, validating `ArrayBuffer` + dimensions + byte length and compositing via `putImageData` + lazily allocated `{ alpha: true }` `scratchCanvas` (cleaned up on `cleanupState()`/`cleanup()`)
  - [x] Add unit & Playwright tests verifying `DataCloneError` latches `forcePixels: true` on frame 2+ and transfers pixel buffers directly to the encoding worker
- [x] **Part 3: Lottie Warnings, CLI Interception Order & `JSON.parse` Deduplication**
  - [x] Register `page.on('request', ...)` before `await page.setRequestInterception(true)` and both before `await page.setContent(...)` in `src/inputs/LottieCLIStrategy.ts`, and add a unit test in `src/inputs/registry.test.ts`
  - [x] Export `parseAndValidateLottie`, add exact-string-identity 1-entry cache (checked after `maxPayloadBytes`) + cache reset helper in `shared/inputFormats/providers/LottieInputProvider.ts`, and implement zero-allocation surrogate-pair-accurate `getInputByteLength` in `shared/inputFormats/types.ts`
  - [x] Upgrade `tgsCache` in `shared/inputFormats/lottieContainer.ts` (checking `maxCompressed` before cache lookup and caching `{ json, warnings, probe }` without sharing mutable ASTs)
  - [x] Update `LottieEngine.ts` and `LottieSamplePreview.tsx` to use single-pass `parseAndValidateLottie` for `lottie-json` (while preserving fresh mutable `animationData` per `lottie.loadAnimation()`) and clear cache on `resetStudio` in `Studio.tsx`
  - [x] Add tests in `Studio.spec.tsx`, `ConfigPanel.test.tsx`, `LottieInputProvider.test.ts`, `lottieContainer.test.ts`, and `LottieRenderer.test.tsx` verifying Lottie `validation.warnings` UI surfacing and deduplicated `JSON.parse` counts
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `docs/SECURITY.md` and `docs/ARCHITECTURE.md` to ensure CSP, nonce script isolation, `SvgSamplePreview` static-sample boundary, `LottieCLIStrategy` interception order, and pixel-buffer transfer claims match implementation
  - [x] Audit `README.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, and `package.json`
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (`preferPixelTransfer` lifecycle, `blob:` URL revocation, worker `scratchCanvas` cleanup)
  - [x] CSS hygiene verified (zero `!important`, no inline styles)
  - [x] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:visual -w web`, `npm run test:cli`, `npm run test:web -w web`)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review(s) below (CLI/Core and Web Studio auditors) and resolve all `🔴`/`🟠` findings
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit` (including new tests for `SvgEngine` `DataCloneError` latch & nonce CSP `blob:` URL cleanup, `encodingWorkerClient` / `encoding.worker` raw pixel transfer, `useRenderer` direct pixel routing, `LottieInputProvider` / `lottieContainer` / `LottieRenderer` `JSON.parse` deduplication, and `LottieCLIStrategy` interception ordering)
- [x] Visual & Browser Component Tests: `npm run test:visual -w web` (including `Studio.spec.tsx` Lottie `validation.warnings` UI verification and `SvgRenderer.spec.tsx` in headless Chromium)
- [x] CLI Integration Tests: `npm run test:cli`
- [x] Web Studio E2E Tests: `npm run test:web -w web` (including `renderer-resilience.spec.ts` verifying `CAPTURE_RESULT_PIXELS` triggers `forcePixels: true` latch after frame 1)
- [x] Build & Lint: `npm run check:fast` and `npm run build && npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack & WebCodecs Engineer (initial: `dfeb8b12-0d50-4fe7-81e0-1e3dec69234a`; post-`e1af9cb` refactor: `b7ede26e-8fdf-4c1b-98ed-7d88575b00b3`)_

### 🎯 Scope & Diff Verification

- All modified source, test, fixture, and documentation files align strictly with `specs/pending/325-csp-transfer-latch-lottie-warnings.md` and the `e1af9cb` PR review refactor (`AnimationRendererHandle.capture()` unified to `Promise<CapturedFrame>`, module-level helpers in `useRenderer.ts`, static-sample `SvgSamplePreview.tsx` with JSDoc trust boundary, and pruned redundant sanitizer/CSP E2E tests), with zero debug logs, zero stray diffs, and fixture-backed tests (`tests/fixtures/lottie-warnings.json`, `tests/fixtures/lottie-dot.json`, `tests/fixtures/demo-fixture.svg`).
- CSS hygiene verified (zero inline `style={{ ... }}` or `!important`).

### 🛡️ Runtime Safety, Memory & Security

- `SvgEngine` enforces standalone `<meta>` CSP with per-mount 128-bit cryptographic nonces, `'use strict';`, `</script` escaping, `blob:` URL revocation, non-reentrant `opQueue`, `ImageBitmap.close()` on all error/abort/stale paths, and `preferPixelTransfer = true` session latching on `CAPTURE_RESULT_PIXELS` (`DataCloneError` and `0x0` fallbacks).
- `LottieEngine.capture()` emits `CapturedFrame` pixel buffers directly on `0x0` fallback without `createImageBitmap(imageData)`.
- `encoding.worker.ts` and `MainThreadEncodingSession` validate pixel buffer bounds via `assertValidPixelBufferFrame()` and clean up `{ alpha: true }` `scratchSurface` canvases on `FINALIZE`, `CANCEL`, error, and `dispose()`.
- `LottieEngine` and `LottieSamplePreview` validate `lottie-json` in one `JSON.parse` pass (`parseAndValidateLottie`) with fresh unshared `animationData` per load, while `LottieInputProvider` and `tgsCache` enforce pre-cache size bounds.

### 📝 Documentation, Security & SEO Audit

- `docs/SECURITY.md` and `docs/ARCHITECTURE.md` match the post-`e1af9cb` implementation across nonce CSP, `SvgSamplePreview` static-sample boundary, `LottieCLIStrategy` pre-`setContent` interception, and `CapturedFrame` pixel-buffer worker transfer; `README.md`, `layout.tsx`, `SeoFallback.tsx`, `package.json`, `mcp.json`, and `docs/ANALYTICS.md` require no changes.

### 🔍 Findings

- `🟡 Recommendation` (Addressed): Synced stale Objective / Task List / Verification Plan wording in this spec after `e1af9cb` removed the bespoke `SvgSamplePreview` sanitizer and redundant E2E test.
- `💡 Suggestion`: Optional `instanceof ArrayBuffer` check alongside `byteOffset === 0` in `LottieEngine.capture()` / `renderer.ts` for synthetic `SharedArrayBuffer`-backed `ImageData` environments.

### 🚦 Verdict

- `🟢 Ready for Human Review`

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`d97e0592-fe7e-483a-9658-14ac4d9469eb`) + External Web Studio Security Auditor (initial: `f6ac3c60-4bad-434a-b265-6f842155c8fe`; post-`e1af9cb` refactor: `fa5cbd15-e02b-45dd-8ea4-3eadcf9c77c7`)_

### 🧭 Trust Boundary & Surface Assessment

- **CLI / MCP / Core (`d97e0592-fe7e-483a-9658-14ac4d9469eb`)**: `LottieCLIStrategy.setupPage()` registers `page.on('request', ...)` and `page.setRequestInterception(true)` before `page.setContent(...)`, enforces strict `<meta>` CSP (`base-uri 'none'; form-action 'none';`), and validates `lottie-json` locally. `getInputByteLength` preserves exact UTF-8 surrogate-pair parity without allocating temporary buffers. `LottieInputProvider` and `tgsCache` enforce `maxPayloadBytes` / `maxCompressed` before cache hits and never share mutable ASTs. `assertValidPixelBufferFrame()` enforces positive integer dimensions, intrinsic `ArrayBuffer.prototype.byteLength` getter checks, and `width * height * 4` byte lengths.
- **Web Studio (`fa5cbd15-e02b-45dd-8ea4-3eadcf9c77c7`)**: `SvgRenderer` isolates untrusted SVGs inside `<iframe sandbox="allow-scripts">` with a standalone `<meta>` CSP (`script-src 'nonce-<128-bit>'`, `connect-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`), revokes `blob:` URLs on unmount/re-mount/`dispose()`, and validates `ImageBitmap`/`ArrayBuffer` transfers. Repo-wide inspection confirmed `SvgSamplePreview` is reachable solely via `SampleCard` (`LandingView` / `SampleModal`) over bundled static `SAMPLES` (`RendererMonitor` routes all user uploads to `SvgRenderer`). `encoding.worker.ts` and `MainThreadEncodingSession` validate `ADD_FRAME_PIXELS`/`PREPARE_HOLD_PIXELS` payloads and clean up `{ alpha: true }` scratch canvases. `docs/SECURITY.md` matches all verified controls 100%.

### 🔍 Security Findings

- **CLI / MCP / Core (`d97e0592-fe7e-483a-9658-14ac4d9469eb`)**:
  - `🔴 Critical / High`: None.
  - `🟠 Medium`: None.
  - `🟡 Low / Hardening`:
    1. `LottieCLIStrategy.setupPage()` validates `lottie-json` via `parseAndValidateLottie()` locally and enforces `base-uri 'none'; form-action 'none';`.
    2. `Number.isFinite(maxPayloadBytes)` guarded in `LottieInputProvider.ts` and `lottieContainer.ts`, and intrinsic `ArrayBuffer.prototype.byteLength` getter + safe-integer check enforced in `assertValidPixelBufferFrame()`.
    3. Pre-existing `LottieInputProvider` `slots` overrides (`c.sid` / `t.d.sid`) and `cachedLottieSummary` shallow-object freeze noted as follow-up hardening outside PR scope.
- **Web Studio (`fa5cbd15-e02b-45dd-8ea4-3eadcf9c77c7`)**:
  - `🔴 Critical / High`: None.
  - `🟠 Medium`: None.
  - `🟡 Low / Hardening` (Follow-up notes only):
    1. `LottieEngine.capture()` relies on `useRenderer`'s `captureValidatedFrame()` (`assertValidPixelBufferFrame`) for target-dimension parity; duplicating `targetWidth`/`targetHeight` & `Number.isInteger` assertions inside `LottieEngine.capture()` would add engine-level parity with `SvgEngine` for future non-`useRenderer` callers.
    2. `SvgSamplePreview` relies on static-sample caller discipline (`SAMPLES` only); a branded/nominal `SamplePreset` type or allowlist could enforce that at compile/runtime in future work.

### 🚦 Security Verdict

- **CLI / MCP / Core (`d97e0592-fe7e-483a-9658-14ac4d9469eb`)**: `🟡 Approved with Hardening` (all scoped `🟡 Low` hardening applied)
- **Web Studio (`fa5cbd15-e02b-45dd-8ea4-3eadcf9c77c7`)**: `🟢 Approved`

## 📝 Change Log

- _2026-12-20: Initial spec created for Issue #325 and updated to resolve Subagent Spec Review (`2ecb9737-b45d-4c3b-823f-49a338b7f55a`) blockers and recommendations._
- _2026-12-20: Implementation, fixture-based tests, security hardening, and documentation updates completed and verified (`🟡 To be reviewed`)._
- _2026-12-20: Addressed PR #335 human review feedback — unified `AnimationRendererHandle.capture()` onto `Promise<CapturedFrame>`, extracted module-level frame helpers in `useRenderer.ts`, restored `SvgSamplePreview.tsx` to trust static `SAMPLES` with JSDoc boundary (preserving hover pause/play without redundant sanitizer bloat), and pruned duplicate E2E/sanitizer tests._
- _2026-12-20: PR #335 approved; bumped version to `0.49.9` and archived spec to `specs/completed/325-csp-transfer-latch-lottie-warnings.md`._
