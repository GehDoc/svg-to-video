# Spec: 329 - WebCodecs Colorimetry, Fast Lottie Canvas Capture & Warm MCP Browser Pooling

**GitHub Issue**: [#329](https://github.com/GehDoc/svg-to-video/issues/329)
**Status**: 🟠 Pending

## 🎯 Objective

Improve Web Studio color accuracy and encoding configurability in `MediaBunnyEngine`, accelerate CLI Lottie rendering via direct `<canvas>` frame extraction, eliminate MCP per-render Chromium cold starts with warm `BrowserContext` pooling, and streamline local vs. hosted MCP media payload delivery.

## 📋 Scope & Relationship to PR #345

Per the [issue #329 planner note](https://github.com/GehDoc/svg-to-video/issues/329#issuecomment-7922719614), PR #345 (`fix/cli-mcp-test-performance`, merged in `a48ff3b`) already resolved `optimizeForSpeed: true` on `page.screenshot()` (`src/index.ts`), direct `tsx/cli` invocation without `npx`, lazy `puppeteer`/`jsdom` loading, cached `DOMParser`, and hoisted `validateOptions()` in `src/mcp.ts`. This spec covers the remaining open scope of `#329`:

1. **`MediaBunnyEngine` Colorimetry, Alpha/CSP Verification & Quality Presets (`web/`)**
2. **CLI `LottieCLIStrategy` Direct `<canvas>` Frame Capture (`src/`)**
3. **MCP Warm Chromium Pooling (`browser.createBrowserContext()`) & Media Payload Delivery Redesign (`src/mcp.ts`, `src/core/`)**

## 🛠 Technical Strategy

- **Core Technologies**: WebCodecs (`mediabunny`), Web Workers (`OffscreenCanvas`), Next.js CSP, Puppeteer (`browser.createBrowserContext()`), `lottie-web` (`lottie_light_canvas`), FFmpeg (`rawvideo` / `image2pipe`), MCP SDK.
- **Architecture**: Web Studio Encoders & UI (`web/src/utils/encoders/`, `web/src/components/ConfigPanel.tsx`), CLI Renderer & Format Strategies (`src/core/`, `src/inputs/`, `src/formats/`), and MCP Daemon (`src/mcp.ts`).

### 1. Web Studio `MediaBunnyEngine` Colorimetry, Alpha/CSP & Quality Presets

- **Empirical Colorimetry Audit & `VideoColorSpaceInit` Pinning**:
  - First run an empirical headless-Chromium RGB round-trip check (`#ff0000`, `#00ff00`, `#0000ff` across opaque and transparent `webm`, `mp4`, `mkv`, `mov` at SD `<720p` and HD `>=720p`) to inspect what `meta.decoderConfig.colorSpace` Chromium emits and which YUV matrix (`bt709` vs. `smpte170m`) WebCodecs software/hardware encoders actually write.
  - In `web/src/utils/encoders/engines/MediaBunnyEngine.ts`, never overwrite an already-populated `colorSpace` field (such as `smpte170m` if Chromium encoded BT.601). Only fill missing/null `colorSpace` fields defensively inside `onEncodedPacket(_packet, meta)` (guarding against frozen/read-only `decoderConfig` or `colorSpace` objects by cloning before assignment) matching the empirically verified matrix (`bt709` / `smpte170m`) and `iec61966-2-1` / `bt709` transfer so Matroska `Colour` and ISOBMFF `colr` muxers emit complete, accurate colorimetry instead of `unspecified` (`2`).
  - Set `contentHint: 'detail'` on `VideoEncodingConfig` when supported (`TypeError` fallback during codec probing and `CanvasSource` init if rejected) to hint crisp vector strokes to WebCodecs encoders.
- **Alpha Probing & Nested-Worker CSP Verification**:
  - Because `mediabunny`'s `getFirstEncodableVideoCodec` TypeScript signature omits `VideoEncodingAdditionalOptions` (`latencyMode`, `contentHint`), iterate `candidateCodecs` using `Mediabunny.canEncodeVideo(codec, ...)` inside `resolveEncodableCodec()`—passing `quality: new Mediabunny.Quality(preset)`, `latencyMode: 'quality'` when `isTransparent` is `true` (matching `VideoEncoderWrapper`'s alpha sync requirement), and `contentHint: 'detail'` (with fallback).
  - Verify `web/src/app/layout.tsx` CSP (`worker-src 'self' blob:`) allows `mediabunny`'s `ColorAlphaSplitter` nested `blob:` worker inside `encoding.worker.ts` under real headless Chromium, evaluate removing redundant `blob:` from `script-src` (keeping `worker-src 'self' blob:`) if all Web Studio/Storybook/E2E tests pass, and assert zero `securitypolicyviolation` events during transparent WebM E2E export.
- **Web Studio Quality Preset (`StudioConfig`, `EncoderOptions`, `ConfigPanel`)**:
  - Define an explicit allowlist `VIDEO_QUALITY_PRESETS = ['low', 'medium', 'high', 'very-high'] as const` and `VideoQualityPreset` type (default `'high'` in `DEFAULT_STUDIO_CONFIG`), validated against the allowlist in both `useRenderer.ts` and `encoding.worker.ts` `INIT` (alongside `WorkerEncodingSession` and `MainThreadEncodingSession`).
  - Deterministic encoder mappings across **all** Web Studio output formats (no conditional UI removal):
    - `MediaBunnyEngine`: `new Mediabunny.Quality(preset)` (replacing deprecated `Mediabunny.QUALITY_HIGH`), and update `MediaBunnyEngine.test.ts` mocks accordingly.
    - `WebpEncoder`: `'low' -> 0.6`, `'medium' -> 0.75`, `'high' -> 0.9` (preserving current default), `'very-high' -> 0.98` (staying bounded within `MAX_WEBP_BUFFER_BYTES = 256 MiB`).
    - `GifEncoder`: `'low' -> 64`, `'medium' -> 128`, `'high' -> 192`, `'very-high' -> 256`, strictly clamped via `isTransparent ? Math.min(maxColors, 255) : maxColors` before calling `quantize()` so transparent GIFs reserve index `0` (`[0,0,0,0]`) and never exceed 256 palette entries.
    - `ApngEncoder`: `'low' -> 64`, `'medium' -> 256`, `'high' -> 0` (lossless RGBA, preserving current default), `'very-high' -> 0` (lossless RGBA) passed as the `cnum` quantization parameter to `UPNG.encode(buffers, width, height, cnum, delays)`.
  - Expose `<select id="quality">` uniformly in `ConfigPanel.tsx` (`2. Format` section), disabled only when `isOptionsDisabled` (no source / rendering / success view).

### 2. CLI `LottieCLIStrategy` Direct `<canvas>` Frame Capture

- **Strategy Extension & Conditional `rAF` Bypass (`src/inputs/types.ts`, `src/inputs/LottieCLIStrategy.ts`)**:
  - Pass `directCapture?: boolean` in `CLISetupOptions` (`!options.keepFrames`) and add optional `captureFrame?(page: Page, options: CLICaptureOptions): Promise<Buffer>` + `preferredInputFormat?: 'png' | 'rgba'` on `CLIRendererStrategy`.
  - When `directCapture` is `true`, `LottieCLIStrategy.seekFrame()` skips the extra `requestAnimationFrame()` wait (since `lottie_light_canvas` renders synchronously inside `anim.goToAndStop()`), and `captureFrame()` reads directly from `#lottie-canvas` (`--keep-frames` falls back to `page.screenshot()` PNG and preserves `rAF`).
  - **Opaque & Translucent Background Parity**: Validate `bgColor` via `isValidHexColor()` inside `LottieCLIStrategy.setupPage()` (and `validateOptions()` inside `renderAnimation()`). When `!options.transparent`, pre-fill a lazily allocated, reused in-page `#lottie-composite-canvas` with `#ffffff` first, then `bgColor` (if set, matching Chromium's `#ffffff` viewport compositing for translucent `#RGBA`/`#RRGGBBAA` `bgColor`), then `drawImage(lottieCanvas, 0, 0)`.
  - **CDP-Safe Transfer Benchmark & `rawvideo` Guardrails**: Benchmark `page.screenshot({ optimizeForSpeed: true })` vs. `canvas.toDataURL('image/png')` vs. raw RGBA Base64 (`Uint8Array` -> chunked `btoa` / `toBase64()`) -> `Buffer.from(..., 'base64')` -> FFmpeg `rawvideo` across `200x200` and `1080x1080` Lottie renders (explicitly avoiding `Uint8Array`/`ArrayBuffer` JSON object serialization and `latin1` `\u0000` expansion over CDP). If `rawvideo` wins the benchmark, enforce `assertCanvasDimensions(..., { requireInteger: true })`, `Number.isSafeInteger(width * height * 4)`, and exact `frameBuffer.byteLength === width * height * 4` before `writeFrameToStdin()`, disable `rawVideoInput` whenever `keepFrames` is `true`, and centralize the `-f rawvideo -pixel_format rgba -video_size ${width}x${height}` vs. `-f image2pipe` argument builder in a single shared helper in `src/formats/` (consumed uniformly across all 7 format generators).

### 3. MCP Warm Chromium Pooling & Media Payload Delivery Redesign

- **In-Process `renderPipeline.ts` Extraction (`src/core/renderPipeline.ts`)**:
  - Extract `renderAnimation()`, `launchBrowser()`, `calculateDimensions()`, and `renderAndEncodeFrames()` from `src/index.ts` into `src/core/renderPipeline.ts`, keeping `src/index.ts` as the thin CLI argument/signal/exit wrapper.
  - **Strict Daemon-Safe Contract**: `renderAnimation()` MUST **never** write to `stdout`, **never** call `process.exit()`, and **never** register `process.on('SIGINT'/'SIGTERM')` handlers. It accepts:
    - An injected `RenderLogger` / reporter (CLI uses stdout/stderr `Logger`; MCP uses a silent/stderr-safe reporter that captures `warnings: string[]` into the JSON response),
    - Explicit `interfaceType: 'cli' | 'mcp'` for accurate `ConversionTracker` / `trackEvent` attribution,
    - An optional `AbortSignal` propagated across **every** async step (`pool.acquire()`, `createBrowserContext()`, `newPage()`, `setupPage()`, `seekFrame()`, `captureFrame()`/`screenshot()`, `writeFrameToStdin()`, `ffmpegExitPromise`) that triggers immediate FFmpeg `SIGKILL` and bounded `BrowserContext` teardown,
    - Unconditional `clearLottieValidationCache()` cleanup in `finally` plus `validateOptions()` enforcement for programmatic callers.
  - Update `tests/pack.spec.ts` `REQUIRED_FILES` and shipped file count (`50` ➔ `52` for `dist/src/core/renderPipeline.js` and `dist/src/core/browserPool.js`).
- **Warm `McpBrowserPool` (`src/core/browserPool.ts`)**:
  - **Lazy Launch & Deduplicated Init**: Launches Chromium lazily on the first `render_svg_to_video` call (`inspect_svg_animation`-only calls incur zero Chromium overhead), deduplicating concurrent initializations via a shared `launchPromise`.
  - **Isolated `BrowserContext` per Render & Active-Lease Draining**: Each render acquires a fresh incognito `BrowserContext` via `browser.createBrowserContext()` and closes it unconditionally in `finally`. Tracks `{ browser, activeLeaseCount, totalRenders, draining, idleTimer }` so recycling on `MAX_RENDERS_PER_BROWSER` (`50`) or idle TTL (`120s` `.unref()` timer) marks `draining = true` and only closes `browser` once `activeLeaseCount === 0`.
  - **Bounded Concurrency, Queue Depth & Poison Recovery**: Parse `MCP_MAX_CONCURRENT_RENDERS` as a finite integer clamped to `1..4` (default `1`), enforce a bounded wait queue (`MCP_MAX_QUEUED_RENDERS = 8`, fast-failing excess requests so Node heap cannot accumulate unbounded 10 MiB inputs), and count queue wait time against the `MCP_RENDER_TIMEOUT_MS` (`180_000ms`) deadline. If a render times out or throws a browser/page error, mark that `Browser` instance poisoned/draining, wrap `context.close()` and `browser.close()` in a `5000ms` timeout, and fall back to `browser.process()?.kill('SIGKILL')` if teardown hangs.
  - **Clean Daemon Shutdown & SVG Interception Hygiene**: Hook `server.onclose` (handling `StdioClientTransport` stdin EOF) plus `SIGINT`/`SIGTERM` in `src/mcp.ts` to await `browserPool.close()` cleanly without orphaned Chromium processes. In `SvgCLIStrategy.setupPage()`, register `page.on('request', ...)` **before** `await page.setRequestInterception(true)` (matching `LottieCLIStrategy.ts`), and sanitize/block `<script>` + inline `on*` handlers under `MCP_HOSTED=true` (or enforce `script-src 'none'` if compatible with `page.evaluate`) so infinite `<script>` loops cannot wedge the pooled browser.
- **Resolved Open Design Question — Local vs. Hosted Media Payload Delivery (`src/mcp.ts`)**:
  - **(a) Local Mode with Explicit `outDir`**: Persist the rendered artifact to `<outDir>/<name>.<ext>` and **omit Base64** `image`/`resource` content blocks when `outDir` is passed (skipping `fs.readFileSync` + Base64 allocation and returning JSON metadata with `outputFile` and any `warnings`). When `outDir` is omitted (ephemeral local mode), retain inline Base64 delivery with no local Base64 cap.
  - **(b) Hosted Mode (`MCP_HOSTED=true`)**: Keep `supergateway` SSE transport + standard inline Base64 tool delivery (without introducing an out-of-band `/artifacts/<token>` HTTP server) and leave the existing `MAX_HOSTED_MEDIA_RESPONSE_BYTES` (`50 MiB` binary file stat check before reading into memory) untouched, with no separate Base64 cap.

### State, UI & Security Contracts

- **State Architecture & Source of Truth**:
  - `DEFAULT_STUDIO_CONFIG` in `web/src/types/studio.ts` remains the immutable single source of truth (`quality: 'high'`), reset atomically via `RESET_STUDIO` in `useStudioState.ts`.
- **UI, Interaction & Motion Budget**:
  - Persistent `<select id="quality">` control in `ConfigPanel.tsx` applied uniformly across all output formats; zero inline styles, zero `!important`, zero hover transforms.
- **Security & Trust Boundaries**:
  - Pooled `BrowserContext` per render isolates cookies/storage/cache, while `MCP_MAX_CONCURRENT_RENDERS` (`1..4`), `MCP_MAX_QUEUED_RENDERS` (`8`), `5000ms` teardown/`SIGKILL` fallback, `clearLottieValidationCache()`, and `MAX_HOSTED_MEDIA_RESPONSE_BYTES` (`50 MiB` hosted binary file stat check) bound CPU/RAM/`/dev/shm` usage in `MCP_HOSTED=true`.
  - Subprocesses (`ffmpeg`) use `spawn` argument arrays only (zero shell interpolation), bounded `MAX_FFMPEG_STDERR_CHARS`, and `try/finally` temp-dir cleanup.

## 🕵️ Subagent Spec Review

### 1. Staff Full-Stack Architect Review (`c8b608d7-621a-424b-a3e1-34db1652308a`)

- **Initial Verdict**: `🔴 Needs Revision`
- **🔴 Blockers (All Resolved in Spec Strategy Above)**:
  1. _Colorimetry matrix mismatch & hook ordering in `MediaBunnyEngine`_: Added mandatory empirical Chromium RGB round-trip check across opaque/transparent containers and SD/HD sizes; banned overwriting populated `colorSpace.matrix` (defensive missing-field fill only, guarding frozen objects).
  2. _Ambiguous `WebpEncoder` `'very-high'` mapping & `GifEncoder` 257-color overflow_: Committed to deterministic `0.6 / 0.75 / 0.9 / 0.98` for WebP and `64 / 128 / 192 / 256` clamped to `Math.min(maxColors, 255)` for transparent GIFs (plus `64 / 256 / 0 / 0` `UPNG.encode` `cnum` mapping for aPNG).
  3. _In-process `renderPipeline.ts` `process.exit`, `stdout` corruption & telemetry attribution_: Mandated zero `stdout` writes, zero `process.exit`/signal handlers, `AbortSignal` propagation, and explicit `interfaceType: 'cli' | 'mcp'`.
  4. _`McpBrowserPool` concurrent lease draining, stdin-EOF shutdown & wedged timeout teardown_: Added `activeLeaseCount` + `draining` tracking, `launchPromise` deduplication, `server.onclose` cleanup for `StdioClientTransport`, and `5000ms` `context.close()`/`browser.close()` timeout with `SIGKILL` fallback.
  5. _`tests/pack.spec.ts` hardcoded shipped file count (`50`)_: Added `REQUIRED_FILES` and `52`-file count update to task list.
- **🟡 Recommendations (Adopted)**: Use `Mediabunny.canEncodeVideo(codec, ...)` per candidate codec (`getFirstEncodableVideoCodec` `.d.ts` omits `VideoEncodingAdditionalOptions`), preserve `#ffffff` + translucent `bgColor` compositing in `LottieCLIStrategy`, benchmark Base64 vs `toDataURL` vs `page.screenshot` (avoiding `Uint8Array` JSON/`latin1` CDP traps), gate `rAF` via `CLISetupOptions.directCapture`, share `rawvideo` FFmpeg pipe helper across generators, and forward `warnings` in MCP JSON.

### 2. External Adversarial Security Audit (`38a85e56-b07b-488d-9b02-69dcee82acfc`)

- **Initial Verdict**: `🔴 Needs Revision`
- **🔴 Blockers (All Resolved in Spec Strategy Above)**:
  1. _In-process `renderAnimation()` isolation, `stdout` corruption & `cachedLottieSummary` persistence_: Mandated zero `stdout`/`process.exit`/signal hooks, full `AbortSignal` propagation + `SIGKILL`, and `clearLottieValidationCache()` in `finally`.
  2. _`McpBrowserPool` unclamped concurrency, unbounded queue OOM & hung renderer teardown_: Clamped `MCP_MAX_CONCURRENT_RENDERS` (`1..4`), added `MCP_MAX_QUEUED_RENDERS` (`8`) fast-fail queue counting against `MCP_RENDER_TIMEOUT_MS`, poisoned-browser recycling on timeout/error, `5000ms` teardown + `SIGKILL` fallback, and hosted `<script>`/`on*` hardening in `SvgCLIStrategy`.
  3. _`LottieCLIStrategy` CDP transfer amplification, `bgColor` & `rawvideo` validation_: Mandated `isValidHexColor(bgColor)` + `validateOptions()` inside `renderAnimation()`, exact `width * height * 4` safe-integer & byte-length checks before `rawvideo` stdin write, and disabling `rawVideoInput` when `keepFrames` is `true`.
- **🟡 Recommendations (Adopted)**: Allowlist-validate `VideoQualityPreset` in `useRenderer.ts` and `encoding.worker.ts`, clamp transparent `GifEncoder` palette to `255`, guard frozen `meta.decoderConfig`/`colorSpace` objects, evaluate removing redundant `blob:` from `script-src` while verifying `worker-src 'self' blob:`, keep pre-read `fs.statSync` `50 MiB` hosted binary check, and register `page.on('request')` before `setRequestInterception(true)` in `SvgCLIStrategy`.

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec reviews above (`c8b608d7`, `38a85e56`) and resolve all `🔴 Blockers`
  - [x] Align Open Design Question (local `outDir` omits Base64, keep existing `50 MiB` hosted binary cap & `supergateway` inline Base64, uniform Quality dropdown including `aPNG`)
  - [ ] Commit updated spec, push branch, update PR, and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Item 1: `MediaBunnyEngine` Colorimetry, Alpha/CSP & Web Quality Preset**
  - [ ] Run empirical headless-Chromium RGB round-trip check across opaque/transparent `webm`, `mp4`, `mkv`, `mov` (SD & HD) to verify actual encoded colorimetry
  - [ ] Update `web/src/utils/encoders/engines/MediaBunnyEngine.ts` (defensive `VideoColorSpaceInit` fill via `onEncodedPacket`, `contentHint: 'detail'` with fallback, `canEncodeVideo` probe loop with `latencyMode: 'quality'` for alpha and `new Mediabunny.Quality(preset)`) and `MediaBunnyEngine.test.ts`
  - [ ] Add `VIDEO_QUALITY_PRESETS` / `VideoQualityPreset` (`'low' | 'medium' | 'high' | 'very-high'`, default `'high'`) to `DEFAULT_STUDIO_CONFIG`, `RenderSettings`, `EncoderOptions`, `encodingWorkerTypes`, `useRenderer.ts`, `encoding.worker.ts`, `WebpEncoder`, `GifEncoder` (clamping transparent GIF `quantize` to `255`), and `ApngEncoder` (`UPNG.encode` `cnum`: `64 / 256 / 0 / 0`)
  - [ ] Add persistent `<select id="quality">` control uniformly in `ConfigPanel.tsx` and wire through `Studio.tsx`
  - [ ] Verify nested `blob:` worker CSP compatibility (`ColorAlphaSplitter` under `worker-src 'self' blob:`), evaluate removing `blob:` from `script-src` in `web/src/app/layout.tsx`, and add unit + Web E2E colorimetry/CSP/quality tests
- [ ] **Item 2(b): `LottieCLIStrategy` Direct `<canvas>` Frame Capture**
  - [ ] Benchmark `page.screenshot({ optimizeForSpeed: true })` vs. `canvas.toDataURL('image/png')` vs. raw RGBA Base64 (`rawvideo`) on `200x200` and `1080x1080` Lottie renders
  - [ ] Implement direct `<canvas>` capture in `LottieCLIStrategy` (`directCapture` `rAF` bypass, `isValidHexColor` check, `#ffffff` + `bgColor` scratch-canvas compositing, `--keep-frames` PNG fallback) and shared `rawvideo` pipe helper across `src/formats/` (disabled when `keepFrames` is `true`, byte-length verified)
  - [ ] Add unit and CLI integration parity tests (opaque/translucent `bgColor`, transparency, `--keep-frames`, pixel accuracy)
- [ ] **Item 3: MCP Warm Chromium Pooling & Media Payload Delivery Redesign**
  - [ ] Extract `src/core/renderPipeline.ts` from `src/index.ts` (zero `stdout`, zero `process.exit`/signals, `AbortSignal` propagation, explicit `interfaceType`, `clearLottieValidationCache()` in `finally`)
  - [ ] Implement `McpBrowserPool` (`src/core/browserPool.ts`) with lazy launch, `launchPromise` dedup, `browser.createBrowserContext()` per render, `activeLeaseCount`/`draining`, clamped `MCP_MAX_CONCURRENT_RENDERS` (`1..4`), `MCP_MAX_QUEUED_RENDERS` (`8`), `5000ms` teardown + `SIGKILL` fallback, and poisoned-browser recycling
  - [ ] Harden `SvgCLIStrategy.setupPage()` (`page.on('request')` before `setRequestInterception(true)`, hosted `<script>`/`on*` neutralization) and update `tests/pack.spec.ts` (`REQUIRED_FILES` & `52`-file count)
  - [ ] Wire `src/mcp.ts` to `McpBrowserPool` + `renderAnimation()`, attach `server.onclose` + signal cleanup, omit Base64 when `outDir` is passed (retaining inline Base64 when omitted and keeping existing `50 MiB` `MAX_HOSTED_MEDIA_RESPONSE_BYTES` binary check untouched), and forward `warnings` in MCP JSON
  - [ ] Update `tests/mcp.spec.ts` (`outDir` omits Base64, ephemeral mode without `outDir` returns Base64, warm multi-render reuse, and hosted `50 MiB` binary cap unchanged)
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update `README.md` (Web Studio quality presets & MCP delivery notes if applicable), `docs/ARCHITECTURE.md` (colorimetry, Lottie canvas capture, MCP browser pooling), and `skills/svg-to-video/SKILL.md`
  - [ ] Update `docs/MCP.md` (`outDir` path-only local delivery, `MCP_MAX_CONCURRENT_RENDERS`) and `mcp.json` if runtime env vars are added
  - [ ] Audit `docs/SECURITY.md` (`BrowserContext` isolation, `50 MiB` hosted binary cap, pooled browser lifecycle & teardown, `SvgCLIStrategy` ordering, CSP nested-worker `worker-src 'self' blob:`)
  - [ ] Audit `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity verified (`DEFAULT_STUDIO_CONFIG`, atomic reset)
  - [ ] CSS hygiene verified (zero `!important`, semantic variables from `index.scss`)
  - [ ] UI stability & motion verified (persistent `<select id="quality">`, zero layout shift)
  - [ ] Verification tests passing cleanly
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Complete independent adversarial security review(s) below (split CLI/Core and Web Studio auditors; resolve all `🔴`/`🟠` findings)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [ ] Unit tests: `npm run test:unit` (including `MediaBunnyEngine.test.ts`, `useStudioState.test.ts`, `ConfigPanel.test.tsx`, `ApngEncoder.test.ts`, `GifEncoder.test.ts`, `WebpEncoder.test.ts`, `formats.test.ts`, `registry.test.ts`, `McpBrowserPool`, and `LottieCLIStrategy` tests).
- [ ] CLI & MCP E2E benchmarks & integration: `time npm run test:cli && time npm run test:mcp`, plus Lottie capture throughput benchmark.
- [ ] Package & Web E2E / Visual checks: `npm run test:pack`, `npm run test:web -w web` (verifying `MediaBunnyEngine` colorimetry via `ffprobe` / pixel round-trip checks and zero CSP violations on transparent WebM), `npm run test:visual -w web`.
- [ ] Build & Lint: `npm run check:fast` and `npm run build` / `npm run build -w web`.

## 🕵️ Subagent PR Review

_Reviewed by: [Pending]_

## 🛡️ Subagent Security Review

_Reviewed by: [Pending]_

## 📝 Change Log

- 2026-12-22: Initial spec drafted for Issue #329 (excluding items already resolved by PR #345); updated to resolve all `🔴 Blockers` and incorporate `🟡 Recommendations` from Staff Full-Stack Architect (`c8b608d7`) and External Adversarial Security Auditor (`38a85e56`) spec reviews.
- 2026-12-22: Aligned Open Design Question and UI scope with developer: local `outDir` omits Base64; keep `supergateway` inline Base64 and existing `50 MiB` `MAX_HOSTED_MEDIA_RESPONSE_BYTES` binary check untouched (no separate/local Base64 cap); apply Web Studio Quality dropdown uniformly to all formats including `aPNG` (`UPNG.encode` `cnum`).
