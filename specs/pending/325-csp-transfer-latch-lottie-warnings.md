# Spec: 325 - Renderer Iframe CSP Hardening, DataCloneError Transfer Latch & Lottie Pipeline Efficiency

**GitHub Issue**: [#325](https://github.com/GehDoc/svg-to-video/issues/325)
**Status**: 🟠 Pending

## 🎯 Objective

Harden Web Studio SVG iframe and sample preview isolation with standalone CSP and strict SVG DOM sanitization, fix the `SvgEngine` `DataCloneError` pixel-transfer session latch with direct pixel-buffer worker compositing, ensure Lottie validation warnings surface cleanly with `LottieCLIStrategy` request interception enabled before `setContent`, and deduplicate redundant synchronous `JSON.parse` passes across Lottie validation, probing, and rendering.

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
  - **Renderer Iframe CSP (`renderer.html` + `SvgEngine.ts` + `scriptBuilder.ts`)**: Deliver standalone `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src blob:; style-src 'unsafe-inline'; img-src blob: data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';" />` inside `renderer.html` and load the serialized renderer script bundle via a `blob:` `<script defer src="RENDERER_SCRIPT_URL_PLACEHOLDER"></script>` URL instead of an inline `<script>`, eliminating `'unsafe-inline'` script inheritance and `connect-src` exposure inside the sandboxed `null`-origin iframe. Emit `'use strict';` in `buildScriptBundle()` so classic script loading retains strict-mode semantics.
  - **Sample Preview Isolation (`SvgSamplePreview.tsx`)**: Remove `dangerouslySetInnerHTML`. Document that `SvgSamplePreview` is intended strictly for trusted static `SAMPLES`, while still defensively parsing via `DOMParser('image/svg+xml')`, verifying root `<svg>` has `namespaceURI === 'http://www.w3.org/2000/svg'`, stripping all descendants with `namespaceURI !== 'http://www.w3.org/2000/svg'` as well as active/dangerous SVG elements (`script`, `foreignObject`, `iframe`, `object`, `embed`, `link`, `meta`, `base`, `form`, `audio`, `video`), stripping SMIL elements (`animate`, `set`, `animateTransform`, `animateMotion`, `animateColor`) whose `attributeName` targets `href`, `xlink:href`, `src`, `style`, `attributeName`, or `^on`, stripping all `on*` event attributes, restricting `<use>` `href`/`xlink:href` strictly to local `#fragment` IDs and other elements' `href`/`xlink:href`/`src` to `#fragment` or `SAFE_RASTER_DATA_URI_RE` (strictly raster `png|jpeg|jpg|webp|gif|bmp|avif`, never `data:image/svg+xml`), and stripping CSS comments/escapes before rejecting `@import`, `expression(`, `-moz-binding`, `behavior:`, or non-`#fragment` `url(...)` in `<style>` and inline `style` attributes before attaching via `document.importNode` (cleaning up with `container.replaceChildren()` for React StrictMode safety).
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

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (and resolve all blockers in spec)
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Part 1: Iframe CSP & Sample Preview Hardening**
  - [ ] Add standalone `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; script-src blob:; style-src 'unsafe-inline'; img-src blob: data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';`) to `web/src/components/SvgRenderer/renderer.html`, remove unused `favicon.svg` link, and switch script placeholder to `<script defer src="RENDERER_SCRIPT_URL_PLACEHOLDER"></script>`
  - [ ] Emit `'use strict';` in `web/src/components/SvgRenderer/scriptBuilder.ts` and update `web/src/components/SvgRenderer/SvgEngine.ts` to create a `blob:` script URL and revoke active `htmlUrl`/`scriptUrl` on unmount, re-mount, and `dispose()`
  - [ ] Replace `dangerouslySetInnerHTML` in `web/src/inputs/SvgSamplePreview.tsx` with strict `DOMParser` SVG sanitization (`namespaceURI === 'http://www.w3.org/2000/svg'`, SMIL `attributeName` checks, `SAFE_RASTER_DATA_URI_RE`, `#fragment`-only `<use>`, CSS sanitization) + `document.importNode` + `replaceChildren()` cleanup, and update `web/src/components/SampleCard.test.tsx` SVG fixture with `xmlns="http://www.w3.org/2000/svg"`
  - [ ] Add unit and Playwright tests verifying iframe CSP enforcement, `blob:` script execution, URL cleanup, and `SvgSamplePreview` sanitization
- [ ] **Part 2: `DataCloneError` Session Latch & Pixel-Buffer Worker Transfer**
  - [ ] Latch `this.preferPixelTransfer = true` in `SvgEngine.ts` whenever `outcome.kind === 'pixels'` (covering both `DataCloneError` and `0x0` `ImageBitmap` fallbacks)
  - [ ] Add `CapturedFrame` union and optional `captureFrame()` on `AnimationRendererHandle` (`web/src/types/renderer.ts`, `SvgEngine.ts`), implementing `capture()` on top of `captureFrame()` and validating `buffer.byteLength === width * height * 4`
  - [ ] Add `ADD_FRAME_PIXELS` / `PREPARE_HOLD_PIXELS` support to `encodingWorkerTypes.ts`, `encoding.worker.ts`, `encodingWorkerClient.ts`, and `useRenderer.ts`, validating `ArrayBuffer` + dimensions + byte length and compositing via `putImageData` + lazily allocated `{ alpha: true }` `scratchCanvas` (cleaned up on `cleanupState()`/`cleanup()`)
  - [ ] Add unit & Playwright tests verifying `DataCloneError` latches `forcePixels: true` on frame 2+ and transfers pixel buffers directly to the encoding worker
- [ ] **Part 3: Lottie Warnings, CLI Interception Order & `JSON.parse` Deduplication**
  - [ ] Register `page.on('request', ...)` before `await page.setRequestInterception(true)` and both before `await page.setContent(...)` in `src/inputs/LottieCLIStrategy.ts`, and add a unit test in `src/inputs/registry.test.ts`
  - [ ] Export `parseAndValidateLottie`, add exact-string-identity 1-entry cache (checked after `maxPayloadBytes`) + cache reset helper in `shared/inputFormats/providers/LottieInputProvider.ts`, and implement zero-allocation surrogate-pair-accurate `getInputByteLength` in `shared/inputFormats/types.ts`
  - [ ] Upgrade `tgsCache` in `shared/inputFormats/lottieContainer.ts` (checking `maxCompressed` before cache lookup and caching `{ json, warnings, probe }` without sharing mutable ASTs)
  - [ ] Update `LottieEngine.ts` and `LottieSamplePreview.tsx` to use single-pass `parseAndValidateLottie` for `lottie-json` (while preserving fresh mutable `animationData` per `lottie.loadAnimation()`) and clear cache on `resetStudio` in `Studio.tsx`
  - [ ] Add tests in `Studio.spec.tsx`, `ConfigPanel.test.tsx`, `LottieInputProvider.test.ts`, `lottieContainer.test.ts`, and `LottieRenderer.test.tsx` verifying Lottie `validation.warnings` UI surfacing and deduplicated `JSON.parse` counts
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Audit `docs/SECURITY.md` and `docs/ARCHITECTURE.md` to ensure CSP, `blob:` script isolation, `SvgSamplePreview` sanitization, `LottieCLIStrategy` interception order, and pixel-buffer transfer claims match implementation
  - [ ] Audit `README.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, and `package.json`
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity verified (`preferPixelTransfer` lifecycle, `blob:` URL revocation, worker `scratchCanvas` cleanup)
  - [ ] CSS hygiene verified (zero `!important`, no inline styles)
  - [ ] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:visual -w web`, `npm run test:cli`, `npm run test:web -w web`)
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Complete independent adversarial security review(s) below (CLI/Core and Web Studio auditors) and resolve all `🔴`/`🟠` findings
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [ ] Unit Tests: `npm run test:unit` (including new tests for `SvgEngine` `DataCloneError` latch & `blob:` script URL cleanup, `SvgSamplePreview` XSS sanitization, `encodingWorkerClient` / `encoding.worker` raw pixel transfer, `LottieInputProvider` / `lottieContainer` `JSON.parse` deduplication, `ConfigPanel` warnings, and `LottieCLIStrategy` interception ordering)
- [ ] Visual & Browser Component Tests: `npm run test:visual -w web` (including `Studio.spec.tsx` Lottie `validation.warnings` UI verification and `SvgRenderer.spec.tsx` in headless Chromium)
- [ ] CLI Integration Tests: `npm run test:cli`
- [ ] Web Studio E2E Tests: `npm run test:web -w web` (including `renderer-resilience.spec.ts` verifying `CAPTURE_RESULT_PIXELS` triggers `forcePixels: true` latch on frame 2+ and iframe CSP blocks inline scripts)
- [ ] Build & Lint: `npm run check:fast` and `npm run build && npm run build -w web`

## 🕵️ Subagent PR Review

_Pending implementation..._

## 🛡️ Subagent Security Review

_Pending implementation..._

## 📝 Change Log

- _2026-12-20: Initial spec created for Issue #325 and updated to resolve Subagent Spec Review (`2ecb9737-b45d-4c3b-823f-49a338b7f55a`) blockers and recommendations._
