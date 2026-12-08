# Roadmap: Multi-Format Input Architecture, Workerized Encoding & Lottie Support

**GitHub Issue**: None (Multi-PR Architectural Epic)
**Status**: 🟢 Completed (All 5 PRs Completed)

## 🎯 Objective

Generalize `svg-to-video` from an SVG-only pipeline into an input-format-agnostic animation converter across **CLI**, **MCP**, and **Web Studio**, optimize Web Studio memory and throughput via a dedicated **Web Worker** encoding pipeline, and add **Lottie** support (`.json` first, followed by `.lottie` and `.tgs`).

## 🛠 Architectural Strategy

### 1. Shared Input Format Contract & Environment Hooks (`shared/inputFormats/`)

Mirroring `shared/formatCapabilities.ts` (which serves as the single source of truth for _output_ formats), `shared/inputFormats/` defines the single source of truth for _input_ formats:

- **Shared Contract (`InputFormatProvider`)**:
  - `capability`: `id`, `label`, `extensions`, `mimeTypes`, `isBinary`, and format-specific feature flags (`supportsCaptureMethod`, `supportsLivePreview`, `hasNativeFps`, `defaultTelemetryCaptureMethod?`).
  - `getBaseName(fileName)`: shared extension-aware base filename extraction across Web Studio and CLI.
  - `validate(data, context?)`: Strict schema/structural validation and security checks (e.g., blocking unsafe SVG payloads or external non-`data:` Lottie asset URLs).
  - `probe(data, context?)`: Extracts intrinsic `width`, `height`, `isDimensionsDetected`, `duration`, `hasAnimation`, `nativeFps`, and non-fatal `warnings`.
- **Environment-Specific Hooks**:
  - **Shared / Probing hooks**: `InputProbeContext` allows Node (`JSDOM` `DOMParser` for SVG) and Browser (native `DOMParser` for SVG) to share one probing implementation without bundling `jsdom` in the web app. Formats like Lottie `.json` use pure `JSON.parse` with zero DOM dependency.
  - **Web Studio rendering hooks**: `AnimationRendererHandle` (`loadSource`, `seek`, `capture`, `isReady`) decouples `useRenderer` and `Studio` from `SvgRenderer`. SVG's **Bake & Clean** algorithm (`web/src/components/SvgRenderer/renderer.ts`) stays strictly encapsulated inside `SvgRenderer` and is surfaced in the UI only when `capability.supportsCaptureMethod === true`.
  - **CLI rendering hooks**: `CLIRendererStrategy` decouples Puppeteer page setup and frame seeking (`setupPage`, `seekFrame`) in `src/index.ts` so SVG (`setContent` + `seekAnimations`) and Lottie (`lottie-web` canvas harness + `goToAndStop`) share the exact same FFmpeg stdin streaming, color-keying, and metadata pipeline.

### 2. Web Studio Encoding Worker & Memory Optimization

Lottie animations frequently have larger dimensions, longer durations, or higher frame counts than typical SVGs. Before adding the Lottie renderer, Web Studio encoding must move off the main thread and eliminate $O(N \text{ frames})$ RAM retention:

- **Dedicated Encoding Worker (`encoding.worker.ts`)**:
  - Receives transferred `ImageBitmap` frames (`postMessage(bitmap, [bitmap])`, zero-copy) and composites onto an `OffscreenCanvas` via `shared/canvasCompositing.ts`, closing each `ImageBitmap` immediately after draw.
  - Runs `MediaBunnyEncoder` (WebCodecs `CanvasSource` on `OffscreenCanvas`), `GifEncoder`, and `ApngEncoder` off the main UI thread.
- **Streaming `GifEncoder`**:
  - Replace full-frame array buffering (`this.frames[]` in `GifEncoder.ts`) with incremental frame quantization and `GIFEncoder.writeFrame(...)` emission per frame so memory stays $O(1 \text{ frame})$.
- **Memory-Safe `ApngEncoder`**:
  - Eliminate duplicate buffer copies during `UPNG.encode` assembly and release frame buffers immediately upon `finalize()` / `cancel()`.

### 3. Lottie Support (`.json`, `.lottie`, `.tgs`)

- **Phase A (`.json`)**: Pure-JS Lottie schema validation & probing (`w`, `h`, `fr`, `ip`, `op`, `layers`), `lottie-web` canvas renderer in Web Studio (`goToAndStop` + `createImageBitmap`) and Puppeteer CLI harness, plus strict blocking/sanitization of external network `assets` URLs.
- **Phase B (`.lottie` & `.tgs`)**: Decompress `.tgs` (gzip) and unpack `.lottie` (ZIP) synchronously via bounded streaming `fflate` (`Gunzip` + `Unzip`/`UnzipInflate`) in both Node and browser—preserving the synchronous `InputFormatProvider` contract—and resolve dotLottie v1 (`animations/*.json`) & v2 (`a/*.json`) manifests plus embedded raster assets (`images/*`, `i/*`, `assets/images/*`, `<uValue>/<pValue>`, and root entries) as verified `data:` URIs into the Phase A Lottie `.json` pipeline.

---

## 📦 Iterative PR Breakdown

- [x] **PR 1 — Shared Input Format Contract & Registry** (`specs/completed/input-format-contract.md`)
  - Define `InputCapability`, `InputSource`, `InputProbeContext`, `InputProbeResult`, and `InputFormatProvider` in `shared/inputFormats/`.
  - Implement `InputFormatRegistry` and `SvgInputProvider` wrapping `shared/analyzeSvgAnimation.ts`.
  - Generalize `shared/types.ts` renderer message payloads (`LOAD_SOURCE` alongside backwards-compatible `LOAD_SVG`).
- [x] **PR 2 — Agnostic Renderer & CLI / MCP Pipeline Refactor** (`specs/completed/agnostic-renderer-pipeline.md`)
  - Web Studio: Replace `SvgRenderer`-coupled state/hooks (`svgContent`, `loadSvg`, `isSvgFile`) with `AnimationRendererHandle`, `RendererMonitor`, and `InputFormatRegistry` lookups; gate Bake & Clean UI on `supportsCaptureMethod` and use `provider.getBaseName()` + mandatory `inputFormat` telemetry.
  - CLI & MCP: Extract `CLIRendererStrategy` (`SvgCLIStrategy`) from `src/index.ts` and `src/mcp.ts` while preserving `svgPath`/`svgContent` compatibility.
- [x] **PR 3 — Web Studio Encoding Worker & Memory Optimization** (`specs/completed/encoding-worker.md`, PR #295)
  - Move `compositeFrame` + encoders (`MediaBunnyEncoder`, `GifEncoder`, `ApngEncoder`) into a Dedicated Web Worker backed by `OffscreenCanvas` and transferable `ImageBitmap`s.
  - Refactor `GifEncoder` to stream frames incrementally ($O(1)$ frame memory) and tighten `ApngEncoder` buffer lifecycle.
- [x] **PR 4 — Lottie (`.json`) Support (Web Studio, CLI & MCP)** (`specs/completed/lottie-json-support.md`, PR #300, `v0.47.0`)
  - Implement `LottieInputProvider` in `shared/inputFormats/` (with external asset SSRF/privacy guardrails).
  - Implement `LottieRenderer` (Web Studio `lottie-web` canvas renderer) and `LottieCLIStrategy` (Puppeteer harness).
  - Generalize user-visible `"SVG"`-only copy across Web Studio (`Dropzone`, `ConfigPanel`, `LandingView`, `HeroStrip` using dynamic `inputFormatRegistry` labels/extensions), CLI/MCP descriptions, and update affected test selectors and visual baselines.
  - Add built-in Lottie sample(s), unit/CLI/MCP/E2E tests, and full Documentation, Security & SEO updates.
- [x] **PR 5 — `.lottie` (dotLottie) & `.tgs` Support** (`specs/completed/dotlottie-tgs-support.md`, PR #301, `v0.48.0`)
  - Add ZIP (`.lottie`) and gzip (`.tgs`) unpacking layers feeding into `LottieInputProvider` across CLI, MCP, and Web Studio.

---

## 📝 Change Log

- 2026-12-06: Initial 5-PR roadmap established and saved in `specs/pending/multi-format-input-roadmap.md`.
- 2026-12-07: Completed PR 1 & PR 2 (merged PR #294 into PR #292, archived both specs to `specs/completed/`, released `v0.45.0`); updated PR 4 scope for user-visible copy generalization.
- 2026-12-07: Completed PR 3 (merged PR #295 into `main`, archived `specs/completed/encoding-worker.md`, released `v0.46.0`); PR 4 (`PR #300`) updated to `🟡 To be reviewed`.
- 2026-12-07: Completed PR 4 (PR #300 approved, archived `specs/completed/lottie-json-support.md`, bumped to `0.47.0`).
- 2026-12-08: Drafted & implemented PR 5 (PR #301, `specs/pending/dotlottie-tgs-support.md`) with bounded streaming `fflate` unpacking, Option 2 MCP binary-archive guidance, and external documentation alignment (`🟡 To be reviewed`).
- 2026-12-08: Completed PR 5 (`.lottie` & `.tgs` + CLI/Web security hardening, bumped to `0.48.0`) and archived both specs to `specs/completed/`.
