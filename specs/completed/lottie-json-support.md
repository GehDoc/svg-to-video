# Spec: Lottie (.json) Support (Web Studio, CLI & MCP)

**GitHub Issue**: None — Part of [Multi-Format Input Roadmap](./multi-format-input-roadmap.md) (PR 4 of 5, rebased onto `main`)
**Status**: 🟢 Completed

## 🎯 Objective

Add end-to-end **Lottie (`.json`)** animation conversion alongside SVG across **Shared validation/probing**, **Web Studio** (`LottieRenderer` backed by `lottie_light_canvas` + the Dedicated Encoding Worker), **CLI** (`LottieCLIStrategy` in Puppeteer), and **MCP** (`render_svg_to_video` & `inspect_svg_animation`), while generalizing `"SVG"`-only user-visible UI/CLI/MCP/SEO copy without breaking backwards-compatible API contracts or brand identity.

## 🛠 Technical Strategy

- **Core Technologies**: `lottie-web` (strictly `lottie-web/build/player/lottie_light_canvas` without the JS expression evaluator), TypeScript, React 19, `OffscreenCanvas` Dedicated Worker (`encoding.worker.ts`), Puppeteer, MCP SDK, Next.js static export
- **Architecture**:
  - **Shared Input Provider (`shared/inputFormats/providers/LottieInputProvider.ts`)**:
    - Declare `LOTTIE_INPUT_CAPABILITY`: `id: 'lottie-json'`, `label: 'Lottie JSON'`, `extensions: ['.json']`, `mimeTypes: ['application/json']`, `isBinary: false`, `supportsCaptureMethod: false`, `supportsLivePreview: true`, `hasNativeFps: true`, `defaultTelemetryCaptureMethod: 'canvas'`.
    - Register `LottieInputProvider` in `createDefaultInputFormatRegistry()` (`shared/inputFormats/registry.ts`) and export it from `shared/inputFormats/index.ts`.
    - **`canHandle(meta)` Disambiguation**: Because `.json` / `application/json` are shared by non-Lottie files (e.g., `package.json`, `tsconfig.json`), return `true` on extension/MIME match ONLY when `contentSample === undefined`; whenever `contentSample` is present, parse safely and return `true` only for a plain non-array JSON object containing Lottie structural markers (finite positive `w`, `h`, `fr`, finite `ip`, `op`, and `Array.isArray(layers)`).
    - **`validate(data, context?)` & Strict SSRF / Expression Guardrails**:
      - Enforce `context?.maxPayloadBytes` via `getInputByteLength(data)`.
      - Parse JSON cleanly (`try { JSON.parse(...) } catch`) and reject arrays/primitives or missing fields; require finite `w > 0`, `h > 0`, `fr > 0`, finite `ip` (including negative `ip`), finite `op >= ip`, `Array.isArray(layers)`, and bounded dimensions (`w <= 16384 && h <= 16384`) to guard against OOM.
- **Zero External Network/File Asset SSRF**: - Inspect `assets[]` recursively: reject any asset carrying a non-empty `u` (external base path/URL) or a `p` property unless `(e === 1 || e === undefined)` AND `p` is a safe inline raster data URI matching `/^data:image\/(png|jpeg|jpg|webp|gif|bmp|avif);base64,[A-Za-z0-9+/=]+$/i`. Explicitly reject `data:image/svg+xml`, `http:`, `https:`, `file:`, `ftp:`, `//`, or relative/local filesystem paths. - Inspect `fonts.list[]` (if present): reject any `fPath` URL unless strictly absent/empty or inline safe font data URI (explicitly rejecting `http:`, `https:`, `file:`, `ftp:`, `//`, or external paths). - **JS Expression Handling (Sandboxed `lottie_light_canvas`)**: Because `lottie_light_canvas` excludes `ExpressionManager` (never running `eval`/`new Function`), emit a clear non-fatal validation `warning` if `"x"` expression fields (or 3D `ddd === 1` / audio layers) are detected so users understand expressions/unsupported features are safely ignored.
  - **`probe(data)`**: Returns intrinsic `{ width: w, height: h, isDimensionsDetected: true, duration: Math.max(0, (op - ip) / fr), hasAnimation: op > ip && layers.length > 0, nativeFps: fr, aspectRatio, warnings, metadata: { version: v, name: nm, totalFrames: op - ip } }`. Allows `op === ip` static Lottie frames cleanly (`duration: 0`, `hasAnimation: false`) and fractional `fr` (e.g. `29.97`).
  - **Cross-Layer `sourceLabel` Metadata Attribution Plumbing (`shared/metadata.ts` + CLI + Web + Worker)**:
    - Parameterize `mergeMetadataComments(userComment?, version?, sourceLabel = 'SVG')` cleanly in `shared/metadata.ts` while making `sourceLabel: string` **mandatory** across `EncoderOptions` (`web/src/utils/encoders/types.ts`), `CLIFormatOptions` (`src/formats/types.ts`), and `renderAndEncodeFrames` (`src/index.ts`) so no caller can omit attribution.
    - Propagate `sourceLabel` across shared `injectGifMetadata` (`shared/gifMetadataInjector.ts`) and `injectApngMetadata` (`shared/apngMetadataInjector.ts`), Web encoders (`MediaBunnyEncoder.ts`, `GifEncoder.ts`, `ApngEncoder.ts`, `encoding.worker.ts`) wired from `useRenderer.ts` (`inputProvider.capability.label`), and CLI formats (`Mp4`, `Webm`, `Mkv`, `Mov`, `Gif`, `Apng`) wired from `src/index.ts` (`provider.capability.label`).
  - **Web Studio Renderer Registry, Shared Viewport Shell & Pure TS Engines (`web/src/inputs/`, `RendererMonitor`, `SampleCard`, `SvgEngine`, `LottieEngine`)**:
    - Keep `@shared/inputFormats` 100% React/JSX-free for CLI/MCP packaging, and mirror `src/inputs/registry.ts` in Web Studio via `web/src/inputs/` (`WebInputAdapter`: `{ formatId, testId, badgeLabel, MonitorViewport, SamplePreview }`) with a parity unit test ensuring every `supportsLivePreview` provider in `@shared/inputFormats` has a registered `WebInputAdapter`.
    - Consolidate `.renderer-monitor`, `.monitor-label`, `.monitor-viewport`, `viewportStyle` (`--monitor-bg`, `--monitor-w`, `--monitor-aspect`, `--monitor-ratio`), and `.monitor-surface` inside `RendererMonitor.tsx` / `RendererMonitor.scss`, eliminating the `if/else` tree in `RendererMonitor.tsx`, `LottieRenderer.scss`, and cross-imports from `SvgRenderer.scss`. Update `RenderingView.scss` to target `.monitor-surface` instead of `.monitor-iframe` so desktop container-query sizing preserves aspect ratio identically for both SVG `<iframe>` and Lottie `<canvas>`.
    - Refactor `SampleCard.tsx` to be format-agnostic (`isPlaying` hover/focus state -> `<adapter.SamplePreview data={sample.data} isPlaying={isPlaying} />`), encapsulating SVG CSS/SMIL pause/play (`[data-playing]`, removing `!important` from `LandingView.scss`) and Lottie `play()`/`pause()`.
    - Extract pure TypeScript engines `SvgEngine` (with `AbortController`, timeouts, and `RENDER_ERROR`/`CAPTURE_ERROR` channels from `renderer.ts`) and `LottieEngine` (strictly `lottie_light_canvas`, synchronous `ready` field, serialized queue, `width x height` 2D canvas scaling, unmatted RGBA `ImageBitmap` capture, `dispose()`), bound stably via `useImperativeHandle(ref, () => engine, [engine])`, eliminating `dimensions` React state and post-render `isRendering` reload triggers, and throwing explicitly in `useRenderer.ts` when `!rendererRef.current`.
    - When `probeResult.hasNativeFps && probeResult.nativeFps` in `useStudioState.ts` (`LOAD_SOURCE` / `LOAD_SAMPLE`), clamp and apply `Math.min(60, Math.max(1, Math.round(probeResult.nativeFps)))` cleanly (keeping default FPS untouched for formats where `hasNativeFps === false`).
  - **CLI & MCP Integration (`src/inputs/LottieCLIStrategy.ts`, `src/index.ts`, `src/mcp.ts`)**:
    - Implement `LottieCLIStrategy` (`formatId = 'lottie-json'`) in `src/inputs/LottieCLIStrategy.ts` and register in `cliInputStrategyRegistry.registerDefaults()`. Verify `createRequire(import.meta.url).resolve('lottie-web/build/player/lottie_light_canvas.min.js')` (or `.js`) against `lottie-web`'s `package.json` `exports` field so Puppeteer loads the offline player via `page.addScriptTag({ path })` cleanly under `test:pack`.
    - **Puppeteer Defense-in-Depth**: Enable `page.setRequestInterception(true)` and abort every request other than `about:blank` and safe inline `data:image/(png|jpeg|jpg|webp|gif|bmp|avif);base64,...` URIs; pass raw Lottie JSON and background options cleanly as arguments into `page.evaluate(...)` (never interpolated into `<script>` or `<style>` HTML); pass exact `width x height` 2D canvas context (`preserveAspectRatio: 'xMidYMid meet'`); in `seekFrame(page, timeMs)` await `requestAnimationFrame` after `goToAndStop(...)` before `page.screenshot({ omitBackground: params.transparent })`.
    - **`src/mcp.ts` Routing & Hardening**:
      - Fix content auto-detection fallback so JSON-like strings (`trimmed.startsWith('{') || trimmed.startsWith('[')`) never fall through to `SvgInputProvider` when `inputFormatRegistry.detect({ contentSample })` returns `undefined`—instead route to `lottie-json` for explicit Lottie validation or return a clear invalid JSON/Lottie error.
      - Support **`inputContent`** and **`inputFilePath`** as primary MCP tool parameters on `render_svg_to_video` and `inspect_svg_animation` while retaining **`svgContent`** and **`svgFilePath`** as deprecated backwards-compatible aliases (`inputContent ?? svgContent` and `inputFilePath ?? svgFilePath`, with `MCP_HOSTED` rejecting both `inputFilePath` and `svgFilePath`); rename internal locals `targetSvgPath` -> `targetInputPath` and remove hardcoded `'input.svg'` fallback.
      - Verify `fs.statSync(filePath).isFile()` before `fs.readFileSync`, enforce `maxPayloadBytes` consistently in `MCP_HOSTED`, accept both new and legacy parameter names in `anyOf` schema validation, and return `inputFormat` and `nativeFps` alongside `{ hasAnimation, estimatedDurationSeconds, dimensions, hasStyles }`.
  - **Visible Error Routing, Samples, UI Copy Generalization & Docs/SEO**:
    - **Web Studio Non-Lottie `.json` Error UX**: Route validation failures during file upload (`Dropzone` / `Studio.tsx` `validationError`) to a clearly visible error surface above the fold so dropping `package.json` displays an immediate, actionable error.
    - **Built-in Sample (`web/src/utils/samples.ts` & `SampleCard.tsx`)**: Add a self-contained Lottie sample preset (`formatId: 'lottie-json'`), show an input-format badge (`SVG` / `LOTTIE`) alongside the output format tag, and render preview cards via `webInputRegistry`.
    - **Copy & SEO Constraints**: Generalize user-visible `"SVG"`-only strings dynamically via `inputFormatRegistry`, restore explicit `CSS/SMIL` wording (`mcp.json:5` `"Convert animated SVG (CSS/SMIL) and Lottie to video (MP4/WebM) or image (GIF/aPNG)."`, `web/src/app/layout.tsx` `jsonLd.featureList`), and advertise automatic **native Lottie FPS detection** in `README.md`, `docs/FAQ.md`, `web/src/app/layout.tsx`, and `web/public/llms.txt` (`mcp.json <= 100` chars, `web/package.json` `25..158` chars).
    - **Packaging (`tests/pack.spec.ts`)**: Update `REQUIRED_FILES` and expected shipped file count for added `LottieInputProvider.js` and `LottieCLIStrategy.js` artifacts.
- **Key Dependencies**:
  - `lottie-web` added to both root `package.json` (`dependencies`, verified by `npm run test:pack`) and `web/package.json` (`dependencies`).
- **State Architecture, UI & Motion Budget**:
  - Keep `useStudioState.ts` + `DEFAULT_STUDIO_CONFIG` as single source of truth; persist disabled Capture Method controls without conditional unmounting; zero `!important`, zero hover transforms, semantic CSS variables from `web/src/index.scss`.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect (`f8b75182-0b4a-42c5-98a6-5ff64e693c22`)_

### 🎯 Architecture & Strategy Assessment

- Initial draft aligned cleanly with `shared/inputFormats/`, `src/inputs/`, `AnimationRendererHandle`, and PR #295's Dedicated Worker, but surfaced 6 blockers around `lottie-web` expression sandboxing, full SSRF/font/data-URI/Puppeteer hardening, `.json` routing fallbacks, cross-layer `sourceLabel` plumbing, explicit `width x height` canvas scaling / unmatted capture, and `tests/pack.spec.ts` assertions. All 6 blockers and 4 recommendations have been resolved directly into the strategy and task list above.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker** _(Resolved in spec)_: Restricted runtime strictly to `lottie-web/build/player/lottie_light_canvas` (no `ExpressionManager` / `eval`) across Web Studio and CLI, emitting a non-fatal warning when `"x"` expression fields are present.
- 🔴 **Blocker** _(Resolved in spec)_: Closed SSRF gaps across `assets[]` (raster-only `data:image/(png|jpeg|jpg|webp|gif|bmp|avif);base64,...`, blocking `data:image/svg+xml`, `u`, relative/file paths, and external schemes), `fonts.list[].fPath`, Puppeteer `setRequestInterception(true)`, and argument-passed `page.evaluate` (no `<script>`/`<style>` string interpolation).
- 🔴 **Blocker** _(Resolved in spec)_: Prevented `{` / `[` JSON payloads in `src/mcp.ts` from falling back to `SvgInputProvider` error messages, and required visible above-the-fold error presentation when rejecting invalid `.json` uploads in Web Studio (`Dropzone` / `Studio`).
- 🔴 **Blocker** _(Resolved in spec)_: Specified complete `sourceLabel` metadata plumbing across `shared/metadata.ts`, shared GIF/APNG injectors, `EncoderOptions` + Worker encoders (`MediaBunny`, `Gif`, `Apng`), and `CLIFormatOptions` + all 6 CLI formats, defaulting to `'SVG'` for full test backwards compatibility.
- 🔴 **Blocker** _(Resolved in spec)_: Locked down explicit `width x height` 2D context passing (`preserveAspectRatio: 'xMidYMid meet'`, avoiding `animData.w * dpr` overwrite) and unmatted transparent RGBA `ImageBitmap` emission matching `SvgRenderer` / `compositeFrame`.
- 🔴 **Blocker** _(Resolved in spec)_: Added `tests/pack.spec.ts` shipped file manifest update and `lottie-web` subpath export resolution verification.
- 🟡 **Recommendation** _(Adopted)_: Added `nativeFps` handling (`[1, 60]`), `inspect_svg_animation` `inputFormat`/`nativeFps` + `isFile()` + `maxPayloadBytes`, negative/`ip === op` edge bounds, `requestAnimationFrame` seek flush + `loadQueueRef` serialization, `SampleCard` JSDOM guard + hover/focus playback, explicit copy/manifest length checks (`mcp.json <= 100`, `web/package.json` `25..158`), and `MCP_HOSTED=true` inline Lottie + SSRF tests.
- 💡 **Suggestion** _(Adopted)_: Added `SVG` / `LOTTIE` input-format badges on `SampleCard` and non-fatal warnings for unsupported Lottie features (`x` expressions, 3D `ddd === 1`, audio layers).

### 🚦 Verdict

- 🟢 Approved (0 blockers remaining after re-verification)

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`🟢 Approved`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Shared Lottie Provider & Metadata Attribution**
  - [x] Implement `shared/inputFormats/providers/LottieInputProvider.ts` (`canHandle` disambiguation, strict asset/font SSRF & dimension guardrails, expression/3D/audio warnings, `probe` supporting `ip !== 0` & `op === ip`) and register in `shared/inputFormats/registry.ts` + `index.ts`
  - [x] Parameterize `mergeMetadataComments(..., sourceLabel = 'SVG')` (`shared/metadata.ts`) and forward `sourceLabel` through `shared/gifMetadataInjector.ts` & `shared/apngMetadataInjector.ts`
  - [x] Add unit tests in `shared/inputFormats/providers/LottieInputProvider.test.ts` and update `shared/inputFormats/registry.test.ts`
- [x] **CLI, Packaging & MCP Lottie Pipeline**
  - [x] Add `lottie-web` dependency to `package.json` & `web/package.json`, verify `lottie_light_canvas` resolution, and update `tests/pack.spec.ts` (`REQUIRED_FILES` & count)
  - [x] Implement `src/inputs/LottieCLIStrategy.ts` (`lottie_light_canvas`, `page.setRequestInterception(true)`, argument-passed `page.evaluate`, `width x height` 2D context scaling, `rAF` flush on `seekFrame`) and register in `src/inputs/registry.ts`
  - [x] Wire `sourceLabel` through `CLIFormatOptions` (`src/formats/types.ts` & all 6 formats) and update `src/index.ts` CLI help/options & `src/inputs/registry.test.ts`
  - [x] Harden `src/mcp.ts` (JSON fallback fix, `isFile()` guard, `maxPayloadBytes`, `inspect_svg_animation` `anyOf` schema + `inputFormat`/`nativeFps` fields, SVG+Lottie descriptions) and add CLI + MCP (`MCP_HOSTED=true` & SSRF) integration tests
- [x] **Web Studio `LottieRenderer`, Samples & UI Copy Generalization**
  - [x] Forward `sourceLabel` across `EncoderOptions` (`types.ts`, `MediaBunnyEncoder.ts`, `GifEncoder.ts`, `ApngEncoder.ts`, `encoding.worker.ts`) and `useRenderer.ts`
  - [x] Implement `web/src/components/LottieRenderer/` (`lottie_light_canvas`, serialized `loadQueueRef`, `width x height` 2D context scaling, unmatted RGBA `ImageBitmap` capture, `destroy()`) and wire into `RendererMonitor.tsx`
  - [x] Update `useStudioState.ts` (`nativeFps` clamping) and surface upload validation errors visibly above the fold for invalid `.json` drops (`Dropzone.tsx` / `Studio.tsx`)
  - [x] Add built-in Lottie `.json` sample (`web/src/utils/samples.ts`) and JSDOM-safe Lottie preview + input badge (`SampleCard.tsx`)
  - [x] Dynamically generalize user-visible `"SVG"`-only copy across `Dropzone.tsx` (`#svg-upload` preserved), `ConfigPanel.tsx` (`252`, `264-266`, `345`, keeping `524`), `LandingView.tsx`, `SampleModal.tsx`, and `HeroStrip.tsx` / `generate-seo-data.ts:418-421`
  - [x] Update affected unit tests, visual baselines, and Playwright E2E tests (`smoke.spec.ts`, `demo.spec.ts`, Lottie export & SSRF E2E)
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `README.md` (preserving `generate-seo-data.ts` heading contracts), `docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/FAQ.md`, `docs/SECURITY.md`, and `skills/svg-to-video/SKILL.md`
  - [x] Update `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx` (preserving required phrases), `web/public/llms.txt`, `package.json` (`keywords` & `description`), `web/package.json` (`25..158` chars), and `mcp.json` (`<= 100` chars)
- [x] **PR #300 Review Refactoring & Cleanups**
  - [x] Make `sourceLabel: string` mandatory on `EncoderOptions`, `CLIFormatOptions`, and `renderAndEncodeFrames`
  - [x] Refactor Web Studio rendering onto `web/src/inputs/` (`WebInputAdapter` & `webInputRegistry`), shared `RendererMonitor` shell + `.monitor-surface` desktop aspect-ratio fix, format-agnostic `SampleCard` (removing `!important`), pure TS `SvgEngine` & `LottieEngine` (`ready` field, `AbortController`, timeouts, error replies), and throw on missing renderer in `useRenderer.ts`
  - [x] Generalize MCP params with backwards-compatible `inputContent` / `inputFilePath` + deprecated `svgContent` / `svgFilePath` aliases and clean internal `targetInputPath` / `detectedFileName` variables
  - [x] Update `mcp.json`, `web/src/app/layout.tsx`, `README.md`, `docs/FAQ.md`, `docs/MCP.md`, `docs/SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/CLI.md`, `skills/svg-to-video/SKILL.md`, and `web/public/llms.txt` for CSS/SMIL wording, `inputContent`/`inputFilePath`, and native FPS detection
  - [x] Re-verify full local check/test pipeline and run Subagent PR Review (`🟡 To be reviewed`)
  - [x] Complete independent subagent PR review below (`git diff feat/encoding-worker`)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Fast Quality Check: `npm run check:fast`
- [x] Unit Tests: `npm run test:unit` (Shared `LottieInputProvider`, CLI strategy/registry, Web Studio components & hooks)
- [x] Pack, CLI & MCP Integration Tests: `npm run test:pack && npm run test:cli && npm run test:mcp`
- [x] Production Static Build, Storybook, Visual & E2E: `NODE_ENV=production npm run build -w web && npm run test:storybook -w web && npm run test:visual -w web && npx playwright test --config=web/playwright.config.ts --workers=1 --reporter=list`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect (`45a1afae-dee9-4c77-a803-2dcc3f4f76cf`, post-review refactoring audit against `main`) & External Technical Documentation Auditor (`c026f111-6f5c-4c9b-90bb-a1fdaaefc832`, full documentation/manifest/SEO audit)_

### 🎯 Scope & Diff Verification

- Audited the PR #300 review refactoring diff against `main` (`web/src/inputs/`, `RendererMonitor.{tsx,scss}`, `RenderingView.scss`, `SampleCard.tsx`, `LandingView.scss`, `SvgEngine.ts`, `LottieEngine.ts`, `useViewportPreview.ts`, `useRenderer.ts`, `src/mcp.ts`, `src/index.ts`, `src/formats/types.ts`, `web/src/utils/encoders/types.ts`, and docs/SEO/tests). Confirmed strict SDD scope adherence, zero `!important` or debug log regressions, and clean separation keeping `@shared/inputFormats` React-free.

### 🛡️ Runtime Safety, Memory & Security

- Verified `SvgEngine` FIFO `enqueueOp` queue, `AbortController` + `mountController.signal` + 15s timeouts, `RENDER_ERROR`/`CAPTURE_ERROR` message propagation from `renderer.ts`, and React 19 `<StrictMode>` remount recovery (`disposed = false`, fresh `lifecycleController`).
- Verified `LottieEngine` (`lottie_light_canvas`), FIFO `enqueueOp` queue with `loadGeneration` staleness guard, `attachCanvas` StrictMode remount recovery, synchronous `ready` flag, unmatted RGBA `ImageBitmap` capture, `runtimeError` propagation, and `dispose()` cleanup.
- Confirmed runtime `typeof === 'string'` type guards + `try/catch` input detection in `src/mcp.ts` (`inspect_svg_animation` & `render_svg_to_video`), `MCP_HOSTED` path blocking across both `inputFilePath` and `svgFilePath`, SSRF/font/data-URI validation in `LottieInputProvider`, and mandatory `sourceLabel: string` enforcement across CLI and Web encoders.

### 📝 Documentation, Security & SEO Audit

- Verified `mcp.json`, `web/src/app/layout.tsx`, `web/public/llms.txt`, `README.md`, `docs/{ARCHITECTURE,CLI,FAQ,MCP,SECURITY}.md`, `skills/svg-to-video/SKILL.md`, and `web/src/data/seoDocumentation.json`.

### 🔍 Findings

- 🔴 **Action Required** _(All Resolved)_:
  1. Updated `docs/SECURITY.md` (`inputFilePath` / `svgFilePath` hosted sandboxing), `docs/ARCHITECTURE.md` (`web/src/inputs/`, `RendererMonitor`, `SvgEngine`/`LottieEngine`, `LottieCLIStrategy`), `docs/CLI.md` (`lottie_light_canvas` mention), and marked PR #300 refactoring items & status `🟡 To be reviewed` in `specs/pending/lottie-json-support.md`.
- 🟡 **Recommendations** _(All Resolved)_:
  1. Normalized both `inputContent`/`svgContent` and `inputFilePath`/`svgFilePath` with runtime `typeof === 'string'` guards and wrapped `inspect_svg_animation` format detection in `try/catch` in `src/mcp.ts`.
  2. Added FIFO `enqueueOp` + `loadGeneration` staleness checks in `LottieEngine.ts` and `mountSignal` propagation into `SvgEngine.waitForIframeMessage`.
  3. Added null `rendererRef` rejection test in `web/src/hooks/useRenderer.hook.test.ts` and non-default `sourceLabel` test in `web/src/utils/encoders/GifEncoder.test.ts`.
- 💡 **Suggestions** _(Addressed)_:
  1. Forwarded `t` in `SvgRenderer.stories.tsx` (`capture: (m, t) => rendererRef.current!.capture(m, t)`) and asserted `--monitor-aspect` in `web/src/components/RendererMonitor.test.tsx`.

### 🚦 Verdict

- 🟢 Ready for Human Review (all action-required items, recommendations, and test additions resolved and re-verified after final edit)

## 📝 Change Log

- 2026-12-07: Initial spec drafted for PR 4 (Lottie `.json` Support across Web Studio, CLI, and MCP), stacked on `feat/encoding-worker` (PR #295).
- 2026-12-07: Resolved all 6 Staff Full-Stack Architect spec blockers (`lottie_light_canvas` expression sandboxing, full SSRF/font/data-URI/Puppeteer guardrails, `.json` routing/error UX in `src/mcp.ts` & `Studio`, cross-layer `sourceLabel` metadata plumbing, `width x height` canvas scaling & unmatted RGBA capture, and `tests/pack.spec.ts` manifest updates) and adopted all recommendations/suggestions; re-verified as `🟢 Approved`.
- 2026-12-07: Implemented `LottieInputProvider`, `sourceLabel` attribution plumbing, `LottieCLIStrategy`, `src/mcp.ts` hardening, `LottieRenderer`, `Orbit Rings` sample & `SampleCard` preview, UI/Docs/SEO updates, and addressed all subagent PR review recommendations (`README.md` snippet separation, `LottieRenderer` `mountedRef` async unmount guard).
- 2026-12-07: Fixed blank Lottie rendering in `orbit.json` & `lottie-dot.json` (added complete `"ty": "tr"` transform properties & keyframe easing handles), matched SVG `SampleCard` pause-in-place behavior (`play()`/`pause()`), switched `LottieRenderer` Studio preview to deterministic frame-0 paused mode + frame-by-frame `seek()` capture, fixed `tsx`/`esbuild` `__name` error inside `LottieCLIStrategy.ts`, added `error`/`data_failed` surfacing in load & seek, added timestamped `extractFrame` multi-frame pixel progression checks for both Lottie and animated SVG in CLI & Web Studio, and addressed all follow-up PR review findings (`be83f81d-7405-44f2-b5e0-021b87e32afd`).
- 2026-12-07: Completed PR #300 human review refactoring & cleanups: made `sourceLabel: string` mandatory across CLI/Web encoders; introduced `web/src/inputs/` (`WebInputAdapter` & `webInputRegistry`), shared `RendererMonitor` shell + `.monitor-surface` desktop aspect-ratio fix, format-agnostic `SampleCard` (no `!important`), pure TS `SvgEngine` & `LottieEngine` + `useViewportPreview` hook, and explicit error on missing `rendererRef` in `useRenderer.ts`; added backwards-compatible `inputContent` / `inputFilePath` MCP params alongside deprecated `svgContent` / `svgFilePath` aliases; updated `mcp.json`, `layout.tsx`, `README.md`, `docs/*`, `SKILL.md`, and `llms.txt`; resolved all `45a1afae-dee9-4c77-a803-2dcc3f4f76cf` PR review findings and re-verified full suite (`🟢 Ready for Human Review`).
- 2026-12-07: Ran independent External Technical Documentation Audit (`c026f111-6f5c-4c9b-90bb-a1fdaaefc832`) and fixed all 14 critical, 9 important, and 4 polish items across `docs/{MCP,CLI,ARCHITECTURE,SECURITY,ANALYTICS,FAQ}.md`, `README.md`, `CONTRIBUTING.md`, `AGENTS.md`, `skills/svg-to-video/SKILL.md`, `web/public/llms.txt`, `web/public/assets/social-preview.svg`, `src/mcp.ts`, `web/package.json`, `web/src/app/layout.tsx`, `web/src/components/SeoContent.{tsx,test.tsx}`, `web/scripts/generate-seo-data.ts`, `web/src/data/seoDocumentation.json`, and `specs/pending/multi-format-input-roadmap.md`.
- 2026-12-07: PR #300 approved by maintainer; bumped version to `0.47.0` and archived spec to `specs/completed/lottie-json-support.md`.
