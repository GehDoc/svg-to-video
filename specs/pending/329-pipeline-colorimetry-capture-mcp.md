# Spec: 329 - WebCodecs Colorimetry, Fast Lottie Canvas Capture & Warm MCP Browser Pooling

**GitHub Issue**: [#329](https://github.com/GehDoc/svg-to-video/issues/329)
**Status**: 🟡 To be reviewed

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
  - Empirical headless-Chromium RGB round-trip check (`#ff0000`, `#00ff00` across `mp4`, `webm` opaque/transparent, `mkv` opaque/transparent at `320x240` and `1280x720`) confirmed Chrome WebCodecs outputs `{"fullRange":true,"matrix":"bt709","primaries":"bt709","transfer":"iec61966-2-1"}` with accurate decoded RGB (`[252,0,0,255]` / `[0,254,0,255]`).
  - In `web/src/utils/encoders/engines/MediaBunnyEngine.ts`, never overwrite an already-populated `colorSpace` field (such as `smpte170m` if a browser/hardware encoder encoded BT.601). Only fill missing/null `colorSpace` fields defensively inside `onEncodedPacket(_packet, meta)` (guarding against frozen/read-only `decoderConfig` or `colorSpace` objects by cloning before assignment) with `{ primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: true }` so Matroska `Colour` and ISOBMFF `colr` muxers emit complete colorimetry instead of `unspecified` (`2`).
  - Set `contentHint: 'detail'` on `VideoEncodingConfig` when supported (`TypeError` fallback during codec probing and `CanvasSource` init if rejected) to hint crisp vector strokes to WebCodecs encoders.
- **Alpha Probing & Nested-Worker CSP Verification**:
  - Because `mediabunny`'s `getFirstEncodableVideoCodec` TypeScript signature omits `VideoEncodingAdditionalOptions` (`latencyMode`, `contentHint`), iterate `candidateCodecs` using `Mediabunny.canEncodeVideo(codec, ...)` inside `resolveEncodableCodec()`—passing `quality: new Mediabunny.Quality(preset)`, `latencyMode: 'quality'` when `isTransparent` is `true` (matching `VideoEncoderWrapper`'s alpha sync requirement), and `contentHint: 'detail'` (with fallback).
  - Verify `web/src/app/layout.tsx` CSP (`worker-src 'self' blob:`) allows `mediabunny`'s `ColorAlphaSplitter` nested `blob:` worker inside `encoding.worker.ts` under real headless Chromium, evaluate removing redundant `blob:` from `script-src` (keeping `worker-src 'self' blob:`) if all Web Studio/Storybook/E2E tests pass, and assert zero `securitypolicyviolation` events during transparent WebM E2E export.
- **Web Studio Quality Preset (`StudioConfig`, `EncoderOptions`, `ConfigPanel`)**:
  - Define an explicit allowlist `VIDEO_QUALITY_PRESETS = ['low', 'medium', 'high', 'very-high'] as const` and `VideoQualityPreset` type (default `'high'` in `DEFAULT_STUDIO_CONFIG`), validated against the allowlist in both `useRenderer.ts` and `encoding.worker.ts` `INIT` (alongside `WorkerEncodingSession` and `MainThreadEncodingSession`).
  - Deterministic encoder mappings across **all** Web Studio output formats (no conditional UI removal):
    - `MediaBunnyEngine`: `new Mediabunny.Quality(preset)` (replacing deprecated `Mediabunny.QUALITY_HIGH`), and update `MediaBunnyEngine.test.ts` mocks accordingly.
    - `WebpEncoder`: `'low' -> 0.6`, `'medium' -> 0.75`, `'high' -> 0.9` (preserving current default), `'very-high' -> 0.98` (staying bounded within `MAX_WEBP_BUFFER_BYTES = 256 MiB`).
    - `GifEncoder`: `'low' -> 64`, `'medium' -> 128`, `'high' -> 256` (preserving current default), `'very-high' -> 256`, strictly clamped via `isTransparent ? Math.min(maxColors, 255) : maxColors` before calling `quantize()` so transparent GIFs reserve index `0` (`[0,0,0,0]`) and never exceed 256 palette entries.
    - `ApngEncoder`: `'low' -> 64`, `'medium' -> 256`, `'high' -> 0` (lossless RGBA, preserving current default), `'very-high' -> 0` (lossless RGBA) passed as the `cnum` quantization parameter to `UPNG.encode(buffers, width, height, cnum, delays)`.
  - Expose `<select id="quality">` uniformly in `ConfigPanel.tsx` (`2. Format` section), disabled only when `isOptionsDisabled` (no source / rendering / success view).

### 2. CLI `LottieCLIStrategy` Direct `<canvas>` Frame Capture

- **Strategy Extension & Conditional `rAF` Bypass (`src/inputs/types.ts`, `src/inputs/LottieCLIStrategy.ts`)**:
  - Pass `directCapture?: boolean` in `CLISetupOptions` (`!options.keepFrames`) and add optional `captureFrame?(page: Page, options: CLICaptureOptions): Promise<Buffer>` + `preferredInputFormat?: 'png' | 'rgba'` on `CLIRendererStrategy`.
  - When `directCapture` is `true`, `LottieCLIStrategy.seekFrame()` skips the extra `requestAnimationFrame()` wait (since `lottie_light_canvas` renders synchronously inside `anim.goToAndStop()`), and `captureFrame()` reads directly from `#lottie-canvas` (`--keep-frames` falls back to `page.screenshot()` PNG and preserves `rAF`).
  - **Opaque & Translucent Background Parity**: Validate `bgColor` via `isValidHexColor()` inside `LottieCLIStrategy.setupPage()` (and `validateOptions()` inside `renderAnimation()`). When `!options.transparent`, pre-fill a lazily allocated, reused in-page `#lottie-composite-canvas` with `#ffffff` first, then `bgColor` (if set, matching Chromium's `#ffffff` viewport compositing for translucent `#RGBA`/`#RRGGBBAA` `bgColor`), then `drawImage(lottieCanvas, 0, 0)`.
  - **CDP-Safe Transfer Benchmark & `toDataURL('image/png')` Selection**: Empirical benchmarking in headless Chromium (`200x200 x30`: `page.screenshot` `1799.9 ms` vs. `canvas.toDataURL('image/png')` `222.4 ms` [8.1x faster] vs. `rawvideo` Base64 `446.9 ms`; `1080x1080 x20`: `page.screenshot` `2177.6 ms` vs. `canvas.toDataURL('image/png')` `542.9 ms` [4.0x faster] vs. `rawvideo` Base64 `3773.5 ms`) proved direct `canvas.toDataURL('image/png')` beats both `page.screenshot` and `rawvideo` across SD and 1080p while preserving standard PNG `image2pipe` compatibility (including `--keep-frames`) and avoiding `Uint8Array`/`latin1` CDP traps. Validate `data:image/png;base64,` prefix and non-empty decoded PNG buffer before writing to FFmpeg stdin.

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

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec reviews above (`c8b608d7`, `38a85e56`) and resolve all `🔴 Blockers`
  - [x] Align Open Design Question (local `outDir` omits Base64, keep existing `50 MiB` hosted binary cap & `supergateway` inline Base64, uniform Quality dropdown including `aPNG`)
  - [x] Commit updated spec, push branch, update PR, and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Item 1: `MediaBunnyEngine` Colorimetry, Alpha/CSP & Web Quality Preset**
  - [x] Run empirical headless-Chromium RGB round-trip check across opaque/transparent `webm`, `mp4`, `mkv` (SD & HD) to verify actual encoded colorimetry (`bt709` / `iec61966-2-1` / `fullRange: true`)
  - [x] Update `web/src/utils/encoders/engines/MediaBunnyEngine.ts` (defensive `VideoColorSpaceInit` fill via `onEncodedPacket`, `contentHint: 'detail'` with fallback, `canEncodeVideo` probe loop with `latencyMode: 'quality'` for alpha and `new Mediabunny.Quality(preset)`) and `MediaBunnyEngine.test.ts`
  - [x] Add `VIDEO_QUALITY_PRESETS` / `VideoQualityPreset` (`'low' | 'medium' | 'high' | 'very-high'`, default `'high'`) to `DEFAULT_STUDIO_CONFIG`, `RenderSettings`, `EncoderOptions`, `encodingWorkerTypes`, `useRenderer.ts`, `encoding.worker.ts`, `WebpEncoder`, `GifEncoder` (clamping transparent GIF `quantize` to `255`), and `ApngEncoder` (`UPNG.encode` `cnum`: `64 / 256 / 0 / 0`)
  - [x] Add persistent `<select id="quality">` control uniformly in `ConfigPanel.tsx` and wire through `Studio.tsx`
  - [x] Verify nested `blob:` worker CSP compatibility (`ColorAlphaSplitter` under `worker-src 'self' blob:`), evaluate removing `blob:` from `script-src` in `web/src/app/layout.tsx`, and add unit + Web E2E colorimetry/CSP/quality tests
- [x] **Item 2(b): `LottieCLIStrategy` Direct `<canvas>` Frame Capture**
  - [x] Benchmark `page.screenshot({ optimizeForSpeed: true })` vs. `canvas.toDataURL('image/png')` vs. raw RGBA Base64 (`rawvideo`) on `200x200` and `1080x1080` Lottie renders (`canvas.toDataURL('image/png')` won by 4.0x–8.1x)
  - [x] Implement direct `canvas.toDataURL('image/png')` capture in `LottieCLIStrategy` (`directCapture` `rAF` bypass, `isValidHexColor` check, `#ffffff` + `bgColor` `#lottie-composite-canvas` compositing, `--keep-frames` PNG compatibility)
  - [x] Add unit and CLI integration parity tests (opaque/translucent `bgColor`, transparency, `--keep-frames`, pixel accuracy)
- [x] **Item 3: MCP Warm Chromium Pooling & Media Payload Delivery Redesign**
  - [x] Extract `src/core/renderPipeline.ts` from `src/index.ts` (zero `stdout`, zero `process.exit`/signals, `AbortSignal` propagation, explicit `interfaceType`, `clearLottieValidationCache()` in `finally`)
  - [x] Implement `McpBrowserPool` (`src/core/browserPool.ts`) with lazy launch, `launchPromise` dedup, `browser.createBrowserContext()` per render, `activeLeaseCount`/`draining`, clamped `MCP_MAX_CONCURRENT_RENDERS` (`1..4`), `MCP_MAX_QUEUED_RENDERS` (`8`), `5000ms` teardown + `SIGKILL` fallback, and poisoned-browser recycling
  - [x] Harden `SvgCLIStrategy.setupPage()` (`page.on('request')` before `setRequestInterception(true)`, hosted `<script>`/`on*` neutralization) and update `tests/pack.spec.ts` (`REQUIRED_FILES` & `52`-file count)
  - [x] Wire `src/mcp.ts` to `McpBrowserPool` + `renderAnimation()`, attach `server.onclose` + signal cleanup, omit Base64 when `outDir` is passed (retaining inline Base64 when omitted and keeping existing `50 MiB` `MAX_HOSTED_MEDIA_RESPONSE_BYTES` binary check untouched), and forward `warnings` in MCP JSON
  - [x] Update `tests/mcp.spec.ts` (`outDir` omits Base64, ephemeral mode without `outDir` returns Base64, warm multi-render reuse, and hosted `50 MiB` binary cap unchanged)
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `README.md` (Web Studio quality presets & MCP delivery notes), `docs/ARCHITECTURE.md` (colorimetry, Lottie canvas capture, MCP browser pooling), and `skills/svg-to-video/SKILL.md`
  - [x] Update `docs/MCP.md` (`outDir` path-only local delivery, `MCP_MAX_CONCURRENT_RENDERS`) and `mcp.json`
  - [x] Audit `docs/SECURITY.md` (`BrowserContext` isolation, `50 MiB` hosted binary cap, pooled browser lifecycle & teardown, `SvgCLIStrategy` ordering, CSP nested-worker `worker-src 'self' blob:`)
  - [x] Audit `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (`DEFAULT_STUDIO_CONFIG`, atomic reset)
  - [x] CSS hygiene verified (zero `!important`, semantic variables from `index.scss`)
  - [x] UI stability & motion verified (persistent `<select id="quality">`, zero layout shift)
  - [x] Verification tests passing cleanly
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review(s) below (split CLI/Core and Web Studio auditors; resolve all `🔴`/`🟠` findings)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (86 root tests, 17 shared test files / 154 tests, 41 Web test files / 238 tests passing).
- [x] CLI & MCP E2E integration: `time npm run test:cli` (`41/41`, `2m1.6s`) & `time npm run test:mcp` (`16/16`, `18.9s`), plus empirical headless-Chromium colorimetry (`bt709` / `iec61966-2-1` / `fullRange: true`) & Lottie capture benchmarks (`canvas.toDataURL('image/png')` 4.0x–8.1x faster than `page.screenshot`).
- [x] Web E2E / Visual checks: `npm run test:web -w web` (`43/43` passing, `3.5m` — including `ffprobe` colorimetry, `#quality`, and zero CSP violations) and `npm run test:visual -w web` (`4/4` files, `20/20` tests passing). Package verification: `npm run test:pack` verified `52` packed files, `dependencies`/`optionalDependencies` parity, and `dist/src/{index,mcp}.js` execution (`4/5` locally; test 5 `--omit=dev` tarball install requires online/populated npm cache for `supergateway@^4.5.0`, verified on GitHub Actions CI).
- [x] Build & Lint: `npm run check:fast` (`lint`, `format`, `type-check`) and `npm run build && npm run build -w web`.

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack PR Reviewer (`a855bf49-7846-441b-a635-610609ef636b`)_

- **Initial Verdict**: `🔴 Action Required`
  - **🔴 Action Required (All Resolved)**:
    1. _True abort propagation (`src/core/renderPipeline.ts`)_: Wrapped all Puppeteer (`page.setViewport()`, `strategy.setupPage()`, `strategy.seekFrame()`, `captureFrame()` / `page.screenshot()`) and FFmpeg setup awaits in `raceWithAbort()`, added abort-aware `writeFrameToStdin()`, and ensured `finally` tears down FFmpeg, partial outputs, browser lease, and caches.
    2. _Idempotent shutdown (`src/core/browserPool.ts`, `src/mcp.ts`)_: Deduplicated concurrent `McpBrowserPool.close()` and `shutdownMcp()` calls via shared promises (`closePromise` / `shutdownPromise`) and added unit tests in `src/core/browserPool.test.ts`.
  - **🟡 Recommendations (Adopted)**: Added `ffprobe` colorimetry (`bt709` / `iec61966-2-1` / `pc`) and `#quality` dropdown coverage in `web/tests/rendering-transparency.spec.ts`, reverted `web/next-env.d.ts` build churn, and aligned `GifEncoder` `'high'` palette documentation (`256`, clamped to `255` when transparent).
- **Follow-up Verdict**: `🟢 Ready for Human Review` (all blockers and code recommendations verified resolved).

## 🛡️ Subagent Security Review

### 1. CLI / Core Security Audit (`822e8eb7-13db-4bc9-9df8-832a7aff39bf`)

- **Initial Verdict**: `🔴 Action Required`
  - **🔴 Critical / High & 🟠 Medium Findings (All Resolved)**:
    1. _`SvgCLIStrategy.ts` untrusted SVG script stripping bypasses_: Updated `stripUntrustedSvgScripts()` to use case-insensitive `localName` stripping (`script`, `foreignobject`, `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `base`, `meta`, `portal`), SMIL animation attribute/URI sanitization (`set`, `animate*`), ASCII control/whitespace URI normalization (`stripAsciiControlAndWhitespace()`), strict XML validation rejecting non-SVG/`parsererror` documents, `data:image/svg+xml` blocking when `stripScripts` is enabled, and strict HTML wrapper with `<meta http-equiv="Content-Security-Policy" ... script-src 'none'>`.
    2. _`LottieCLIStrategy.ts` PNG header validation_: Enforced full 8-byte `PNG_SIGNATURE` verification on decoded `canvas.toDataURL('image/png')` buffers.
    3. _`McpBrowserPool` & `src/index.ts` teardown bounds_: Scheduled `idleTimer` immediately in `ensureBrowserEntry()`, closed late `createBrowserContext()` instances when aborted mid-launch, bounded `SIGINT`/`SIGTERM` shutdown in `src/index.ts` with a `5000ms` race timeout, and removed stale `execFile` wording from `docs/SECURITY.md`.
- **Follow-up Verdict**: `🟢 Approved` (`🔴`/`🟠`/`🟡` remaining: None).

### 2. Web Studio Security Audit (`9153740b-8910-4631-923e-8a1cc4ced43c`)

- **Findings Summary**: Verified `web/src/app/layout.tsx` removes `blob:` from `script-src` while keeping `worker-src 'self' blob:` for `ColorAlphaSplitter`, `pinMissingDecoderColorSpace()` fills only missing standard `VideoColorSpaceInit` fields defensively, and `resolveVideoQuality()` enforces the preset allowlist across `ConfigPanel.tsx`, `useRenderer.ts`, worker client/worker, and all encoders (`WebpEncoder`, `GifEncoder` 255-color transparent clamp, `ApngEncoder` `256 MiB` buffer guards).
- **🟡 Low / Hardening (Both Resolved)**: Moved `resolveVideoQuality(options.quality)` into `init()` of `WebpEncoder.ts`, `GifEncoder.ts`, and `ApngEncoder.ts`, and replaced the unchecked type assertion in `ConfigPanel.tsx` with `isVideoQualityPreset()`.
- **Follow-up Verdict**: `🟢 Approved` (`🔴`/`🟠`/`🟡` remaining: None).

## 📝 Change Log

- 2026-12-22: Initial spec drafted for Issue #329 (excluding items already resolved by PR #345); updated to resolve all `🔴 Blockers` and incorporate `🟡 Recommendations` from Staff Full-Stack Architect (`c8b608d7`) and External Adversarial Security Auditor (`38a85e56`) spec reviews.
- 2026-12-22: Aligned Open Design Question and UI scope with developer: local `outDir` omits Base64; keep `supergateway` inline Base64 and existing `50 MiB` `MAX_HOSTED_MEDIA_RESPONSE_BYTES` binary check untouched (no separate/local Base64 cap); apply Web Studio Quality dropdown uniformly to all formats including `aPNG` (`UPNG.encode` `cnum`).
- 2026-12-22: Completed implementation, empirical colorimetry & Lottie benchmarks, documentation/security pre-flight, and resolved all findings from PR (`a855bf49`) and split CLI/Core (`822e8eb7`) & Web Studio (`9153740b`) security re-reviews.
