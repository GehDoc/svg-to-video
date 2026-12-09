# Spec: Fix SVG Renderer Timeouts, DataClone Transfer Errors, and Lottie Glyph Parse Crashes

**GitHub Issue**: _None (Production Umami telemetry triage)_
**Status**: 🟠 Pending

## 🎯 Objective

Eliminate three classes of production Web Studio (and shared Lottie runtime) failures reported in Umami telemetry—specifically mandatory `SVG renderer message timed out.` hangs, `undefined is not an object (evaluating 'i.shapes[0].it')` Lottie canvas glyph crashes, and `DataCloneError: The object can not be cloned.` frame-transfer failures—so SVG and Lottie exports complete reliably across visible, backgrounded, and Safari/WebKit browsers.

## 🛠 Technical Strategy

- **Core Technologies**: Sandboxed `<iframe>` Blob Renderer (`SvgEngine` / `renderer.ts`), `lottie-web` (`lottie_light_canvas`), Shared Input Format Normalization (`shared/inputFormats/`), WebCodecs / Canvas `ImageBitmap` & `ImageData` transfers.
- **Architecture**:
  1. **SVG Renderer Timeout & Lifecycle Resilience (`web/src/components/SvgRenderer/renderer.ts`, `web/src/components/SvgRenderer/SvgEngine.ts`, `shared/types.ts`)**:
     - **Background-Safe Frame Yielding**: Replace bare `requestAnimationFrame` waits in `loadSvgIntoContainer` (`READY`) and `SEEK` (`SEEKED`) inside `getRendererScript` with a self-contained `waitForRenderTick(): Promise<void>` helper:
       - When `document.hidden` is `true`, yield immediately via `MessageChannel` (which is not suspended or 1Hz-clamped in backgrounded/minimized tabs like `requestAnimationFrame` or `setTimeout`), and close/detach `MessageChannel` ports immediately on settle so 60fps exports do not leak ports.
       - When visible (`!document.hidden`), race `requestAnimationFrame` against a short `setTimeout` fallback (`100ms`) with a one-shot guard and cancel the losing handle (`cancelAnimationFrame` / `clearTimeout`) so tab switches or window occlusion mid-tick resolve promptly instead of hanging past `MESSAGE_TIMEOUT_MS`.
     - **Comprehensive Error Boundaries in Iframe Handlers**: Wrap top-level DOM element lookup (posting `RENDER_ERROR` if `#svg-container` or `#capture-canvas` is missing) and the entire `async` `message` listener (`LOAD_SVG`, `LOAD_SOURCE`, `SEEK`, `CAPTURE` including `cloneNode`, `getComputedStyle`, `setProperty`, `XMLSerializer.serializeToString`, `Blob`, `Image` load, `drawImage`, `createImageBitmap`, `postMessage`) in `try/catch` blocks inside `renderer.ts` so synchronous or asynchronous errors always emit `{ type: 'RENDER_ERROR', payload: message }` instead of dropping silently. Add `img.onabort` handling, reject `img.onerror`/`img.onabort` with descriptive `Error` instances, clear `img.onload = img.onerror = img.onabort = null` in `finally`, and guard `captureCanvas.width > 0 && captureCanvas.height > 0`.
     - **Operation-Aware Timeout, Dimension Bounds & Stale-Message Protection**: Increase `MESSAGE_TIMEOUT_MS` in `SvgEngine.ts` from `15000` to `45000` ms to accommodate legitimately heavy `high-fidelity` SVG frames on slower devices, validate `targetWidth`/`targetHeight` in `SvgEngine.loadSource` (`>= 1`, `<= 7680`, `width * height <= 7680 * 4320`), include the awaited operation label (`SCRIPT_LOADED`, `READY`, `SEEKED`, `CAPTURE_RESULT`) in timeout errors, and correlate operations (or discard stale responses from timed-out calls). Also wrap `animation.currentTime = timeInMilliseconds` in `try/catch` inside `shared/animation-engine.ts` so an unusual timeline `InvalidStateError` cannot abort SMIL seeking.
     - **`DataCloneError` Bitmap Cleanup & Pixel-Buffer Transfer Fallback**:
       - Always call `bitmap.close()` if `window.parent.postMessage({ type: 'CAPTURE_RESULT', payload: bitmap }, parentOrigin, [bitmap])` throws _any_ error, preventing GPU bitmap memory leaks.
       - On `DataCloneError` (checking `err && typeof err === 'object' && 'name' in err && err.name === 'DataCloneError'` for cross-realm `DOMException` safety), call `ctx.getImageData(0, 0, captureCanvas.width, captureCanvas.height)`:
         - If `getImageData` throws `SecurityError`, emit a clear `RENDER_ERROR`: `'SVG contains external resources that taint the canvas and cannot be exported.'`.
         - Otherwise, slice an exact buffer if `imageData.data.byteOffset !== 0 || imageData.data.buffer.byteLength !== imageData.data.byteLength`, and transfer `{ width, height, buffer }` via `CAPTURE_RESULT_PIXELS` (`[buffer]`), reconstructing `ImageBitmap` on the parent side in `SvgEngine.ts` via `createImageBitmap(new ImageData(new Uint8ClampedArray(buffer), width, height))` (with `this.disposed` / abort checks after `await createImageBitmap(...)` to `bitmap.close()` if disposed mid-decode).
       - Extend `RendererMessage` and the self-contained `isRendererMessage` guard in `shared/types.ts` with `CAPTURE_RESULT_PIXELS` using inline numeric literals (`7680`, `7680 * 4320`, `Number.isInteger`, cross-realm `[object ArrayBuffer]` check, and `buffer.byteLength === width * height * 4`).
  2. **Lottie `shapes[0].it` Canvas Glyph Normalization (`shared/inputFormats/lottieNormalizer.ts`, `shared/inputFormats/index.ts`, `LottieEngine.ts`, `LottieSamplePreview.tsx`, `LottieCLIStrategy.ts`)**:
     - **Root Cause**: In `lottie-web@5.13.0` (`lottie_light_canvas.js`), `CVTextElement.prototype.buildNewText` accesses `shapeData.shapes ? shapeData.shapes[0].it : []` and `createSizedArray(jLen - 1)`. Whenever a text layer (`ty: 5`) renders a character missing from `animationData.chars` (causing `getCharData` to return `emptyChar = { data: { shapes: [] } }`), or `chars` contains an entry with `data.shapes: []`, `data: {}`, missing `.it`, zero `'sh'` items alongside existing non-`'sh'` items under `v >= 4.7.99` (where `checkChars` pushes an extra `'tr'` causing sparse `commands` crash in `renderInnerContent`), or `t === 1` precomp glyphs without `.shapes`, `CVTextElement` throws `TypeError: undefined is not an object (evaluating 'i.shapes[0].it')`, `RangeError`, sparse-array `TypeError`, or `null` dereference.
     - **Shared Copy-on-Write Normalizer**: Implement `normalizeLottieAnimationData(animationData)` in `shared/inputFormats/lottieNormalizer.ts` (re-exported from `shared/inputFormats/index.ts`) and invoke it right after `JSON.parse(rawJson)` across all three Lottie renderers (`LottieEngine.ts`, `LottieSamplePreview.tsx`, and `LottieCLIStrategy.ts`) for full Web Studio + CLI/MCP parity:
       - **Copy-on-Write Purity & DoS Bounds**: Clone only mutated containers (`root`, `chars`, `fonts`, `fonts.list`, modified `chars[i]`/`t` objects) and enforce visited `WeakSet`, AST depth `<= 128`, and synthesized glyph count (`<= 16_384`) bounds.
       - **Existing `chars` Repair (including non-`'sh'` & `t === 1`)**: For each `entry` in `chars`, ensure `entry.data` is an object. For `entry.t === 1`, verify `entry.data.refId` resolves to a precomp asset with `Array.isArray(asset.layers)` (else coerce `entry.t = 0` to prevent `completeChars` `null` crash) and ensure `entry.data.shapes` has `[{ ty: 'gr', it: [{ ty: 'no' }] }]` (`jLen === 1`, skipped by `checkChars`). For `!entry.t`, check whether `checkChars` will push `'tr'` (`!checkVersionBelow480(v)` — matching `lottie_light_canvas.js` where `undefined` `v` also triggers `checkChars`): if `shapes` is missing/empty, `shapes[0]` lacks `.it`, or `shapes[0].it` contains **zero `ty === 'sh'` items**, normalize `shapes` to `[{ ty: 'gr', it: willCheckCharsPushTr ? [] : [{ ty: 'no' }] }]` so `jLen === 1` and `commands` is `[]` after initialization.
       - **Text Layer, Font & Multi-Codepoint Cluster Coverage**: Traverse `layers` and `assets[].layers` for text layers (`ty === 5`), defaulting missing `layer.t.a` (`[]`) and `layer.t.m` (`{ g: 1, a: { a: 0, k: [0, 0] } }`), ensuring a fallback `fonts.list` entry (`ascent: 75`) exists when `fonts` or `fonts.list` is missing/empty, resolving `layer.t.d.sid` against `slots`, scanning all `layer.t.d.k` keyframes and legacy pre-4.4.14 flat `layer.t.d`, tokenizing clusters using `TextProperty.buildFinalText` rules (surrogate pairs, skin-tone modifiers, flags, combining marks, variation selectors, ZWJ) plus `' '`, `'\r'`, `'\n'`, `'\x03'`, and synthesizing safe empty glyph entries in `chars` matching `FontManager.getCharData` strict `style === fontData.fStyle && fFamily === fontData.fFamily` (preserving `undefined` parity).
- **Security & Trust Boundaries**:
  - **Iframe Sandboxing & `isRendererMessage`**: `SvgRenderer` remains strictly isolated in `<iframe sandbox="allow-scripts">` (`origin === 'null'`). `isRendererMessage` in `shared/types.ts` must remain 100% self-contained (zero external imports or module-level helpers) because `SvgEngine.ts` serializes it via `.toString()` into the Blob HTML.
  - **`CAPTURE_RESULT_PIXELS` Bounds**: `isRendererMessage` validates `width` and `height` as finite positive integers within safe browser limits (`<= 7680`, `width * height <= 7680 * 4320`), and verifies `buffer` is an `ArrayBuffer` whose `byteLength === width * height * 4` before `SvgEngine` constructs `ImageData` / `ImageBitmap`.
  - **Lottie Validation & AST Bounds**: `normalizeLottieAnimationData` runs strictly _after_ `LottieInputProvider.validate()` (which enforces file/JSON size limits, `LOTTIE_MAX_AST_DEPTH`, precomp cycle checks, asset/font/SSRF allowlists, and `sz[0] > 0`). Traversal inside `normalizeLottieAnimationData` uses an explicit visited set and depth/character caps so crafted Lottie payloads cannot cause unbounded allocations or loops.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer / Staff Full-Stack Architect (`c9817853-6115-4df3-ae68-d33870f941b0`)_

### 🎯 Architecture & Strategy Assessment

- The spec accurately diagnoses all three Umami production failure modes and places fixes at the right architectural boundaries:
  1. **SVG Timeout & Transfer Resilience (`renderer.ts`, `SvgEngine.ts`, `shared/types.ts`)**: Background-safe `MessageChannel` + raced `rAF`/`100ms` fallback, full `try/catch` boundaries, `45000ms` phase-labeled timeout, and `CAPTURE_RESULT_PIXELS` transfer fallback preserve `<iframe sandbox="allow-scripts">` isolation and self-contained `isRendererMessage`.
  2. **Lottie Glyph Normalization (`shared/inputFormats/lottieNormalizer.ts`)**: Placing a shared normalizer in `shared/inputFormats/` and invoking it post-`validate()` / post-`JSON.parse()` across `LottieEngine.ts`, `LottieSamplePreview.tsx`, and `LottieCLIStrategy.ts` guarantees Web Studio + CLI/MCP parity ahead of `lottie_light_canvas.js`'s `completeData` (`checkChars`, `completeChars`) and `CVTextElement.buildNewText`.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blocker` **(Addressed in Technical Strategy above)**: Sparse `commands` crash on existing non-`'sh'` glyphs under `v >= 4.7.99` (`checkChars` pushes an extra `'tr'` causing `jLen === 2` and `commands = [undefined]`) and `entry.t === 1` precomp glyphs (`CVTextElement.buildNewText` does not branch on `t === 1` and `completeChars` crashes if `data.refId` lacks a matching precomp asset). Resolved by normalizing zero-`'sh'` glyphs consistently and repairing/coercing `t === 1` entries.
- `🟡 Recommendation` **(Incorporated)**: Match `FontManager.getCharData` strict equality (`style === fontData.fStyle`, preserving `undefined`) and add fallback `fonts.list` with `ascent: 75` when `fonts`/`fonts.list` is missing or empty.
- `🟡 Recommendation` **(Incorporated)**: Port `TextProperty.buildFinalText` multi-codepoint clustering (surrogates, skin-tone modifiers, flags, combining marks, ZWJ, `'\x03'`), scan all `t.d.k` keyframes, handle legacy pre-4.4.14 flat `t.d`, resolve `t.d.sid` slots, and default missing `t.a` / `t.m`.
- `🟡 Recommendation` **(Incorporated)**: Enforce copy-on-write purity and DoS bounds (`WeakSet`, depth `<= 128`, synthesized glyph cap `<= 16_384`) in `normalizeLottieAnimationData`.
- `🟡 Recommendation` **(Incorporated)**: Await `waitForRenderTick()` in `loadSvgIntoContainer` under a top-level `try/catch` covering init and all message branches, cancel losing `rAF`/`setTimeout` handles, close `MessageChannel` ports, and clear `img` handlers in `finally`.
- `🟡 Recommendation` **(Incorporated)**: Check `this.disposed` / abort after `await createImageBitmap(...)` in `SvgEngine.ts` (`CAPTURE_RESULT_PIXELS` path), enforce dimension bounds in `SvgEngine.loadSource`, and guard `captureCanvas` dimensions `> 0` in `renderer.ts`.
- `🟡 Recommendation` **(Incorporated)**: Close `bitmap` on any `postMessage` throw in `renderer.ts`, detect `DataCloneError` via `err.name`, and slice exact `ArrayBuffer` when `byteOffset !== 0`.
- `🟡 Recommendation` **(Incorporated)**: Keep inline numeric literals (`7680`, `7680 * 4320`) and cross-realm `[object ArrayBuffer]` + `byteLength === width * height * 4` checks in self-contained `isRendererMessage`.
- `💡 Suggestion` **(Incorporated)**: Add `requestId` / stale-message protection in `SvgEngine`, wrap `animation.currentTime = timeInMilliseconds` in `try/catch` in `shared/animation-engine.ts`, and add a Chromium Playwright test simulating `document.hidden = true` for backgrounded SMIL + CSS capture.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (Blocker and recommendations incorporated into Technical Strategy and Task List prior to kickoff).

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Commit initial spec, push branch, and open PR (`gh pr create`)
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Logic & Renderer Resilience**
  - [ ] Extend `shared/types.ts` (`CAPTURE_RESULT_PIXELS` & self-contained `isRendererMessage` validation with inline dimension/byteLength bounds) and add unit tests in `shared/types.test.ts`
  - [ ] Guard `animation.currentTime` assignment in `shared/animation-engine.ts` with `try/catch`
  - [ ] Update `web/src/components/SvgRenderer/renderer.ts` with background-safe `waitForRenderTick` (`MessageChannel` with port cleanup / `rAF` + `100ms` handle-cancelled fallback), full top-level & per-handler `try/catch`, `img.onabort` + handler cleanup, `captureCanvas` dimension guard, and `DataCloneError` `bitmap.close()` + `CAPTURE_RESULT_PIXELS` exact-buffer fallback
  - [ ] Update `web/src/components/SvgRenderer/SvgEngine.ts` with `CAPTURE_RESULT_PIXELS` reconstruction (plus `disposed` cleanup), dimension bounds in `loadSource`, operation-labeled `45000ms` timeout, and stale-response protection
  - [ ] Implement bounded copy-on-write `shared/inputFormats/lottieNormalizer.ts` (handling empty/zero-`'sh'` glyphs, `t === 1` precomps, `checkChars` version rules, `buildFinalText` clustering, `fonts.list` + `ascent` fallback, keyframes/legacy/slots), export via `shared/inputFormats/index.ts`, and wire into `LottieEngine.ts`, `LottieSamplePreview.tsx`, and `LottieCLIStrategy.ts`
- [ ] **Automated Tests**
  - [ ] Add unit tests for `SvgEngine` (timeout phase reporting, `CAPTURE_RESULT_PIXELS` reconstruction & disposal cleanup, error propagation) and `renderer.ts` (`document.hidden` yield & synchronous error reporting)
  - [ ] Add Playwright test verifying backgrounded (`document.hidden = true`) SMIL + CSS seeking/capture in real Chromium
  - [ ] Add unit tests in `shared/inputFormats/lottieNormalizer.test.ts` plus real `lottie_light_canvas` integration tests covering missing `chars`, empty `data.shapes: []`, zero-`'sh'` shapes under `v >= 4.8.0`, `t === 1` precomps, missing `.it`, `v < 4.7.99` vs `v >= 4.8.0`, multi-codepoint clusters, and space/missing characters in text layers
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Audit `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, `docs/FAQ.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`, `mcp.json` (update if applicable)
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity, CSS hygiene, and verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:cli`, `npm run test:mcp`, `npm run test:visual -w web`, `npm run build -w web`)
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review (`git diff main`)
  - [ ] Complete independent adversarial security review(s) (Web Studio + CLI/Core) and resolve all `🔴`/`🟠` findings
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (if needed)
  - [ ] Draft Docker Hub & HuggingFace Space updates (if needed)

## 🧪 Verification Plan

- [ ] Unit Tests: `npm run test:unit` (covers `shared/types.test.ts`, `shared/inputFormats/lottieNormalizer.test.ts`, `SvgEngine`, `LottieRenderer`).
- [ ] CLI & MCP Integration Tests: `npm run test:cli` and `npm run test:mcp` (verifies `LottieCLIStrategy` with normalized text-layer Lottie inputs).
- [ ] Visual Regression & Web Build: `npm run test:visual -w web` and `npm run build -w web` (confirms SVG Bake & Clean visual snapshots remain pixel-accurate).
- [ ] Fast Checks: `npm run check:fast` (lint, prettier format, TypeScript type-check).

## 🕵️ Subagent PR Review

_Reviewed by: [Pending]_

## 🛡️ Subagent Security Review

_Reviewed by: [Pending]_

## 📝 Change Log

- _2026-12-09: Initial spec created and updated after independent Subagent Spec Review (`c9817853-6115-4df3-ae68-d33870f941b0`)._
