# Architecture Guide

This document covers the project's technical design, rendering engine, and infrastructure deep-dives.

## 🌐 Web Studio Architecture (Next.js App Router)

The Web Studio is built using **Next.js (App Router)** configured for static export (`output: 'export'` in `web/next.config.js`), pairing build-time pre-rendered SEO markup with client-side browser rendering.

### Static Pre-Rendering & Client Hydration Strategy

- **Static Pre-Rendering (`output: 'export'`)**: Landing structure (`HeroStrip`, `SeoContent`, `SeoFallback`), meta tags, JSON-LD, and critical CSS are pre-rendered into static HTML at build time for GitHub Pages and search engine crawlers.
- **Client-Side Rendering (CSR)**: The core conversion engine (`Studio`) mounts only after client hydration. This is necessary because the Studio relies on browser-only APIs such as `WebCodecs`, `Canvas` / `OffscreenCanvas`, and Dedicated Web Workers.

### Handling Browser-Only APIs

To prevent hydration mismatches and build-time pre-render crashes, browser-only logic is handled in three ways:

1.  **Post-Hydration Mount Guard (`web/src/app/page.tsx`)**: The root `'use client'` page gates `<Studio />` behind a `mounted` `useEffect` (`useState(false)`), rendering the static `HeroStrip` / `SeoContent` and `SeoFallback` markup consistently during initial hydration before mounting the interactive Studio.
2.  **Environment Guards**: Shared or DOM-facing utilities (such as `web/src/utils/stickyCoordinator.ts`) guard browser globals explicitly:
    ```typescript
    if (typeof window === 'undefined') return () => {};
    ```
3.  **Client Directives**: Components that use React hooks or browser APIs are marked with the `'use client'` directive at the top of the file.

### Zero-Copy Worker IPC & Legacy Service Worker Cleanup

The encoding pipeline transfers `ImageBitmap` and raw RGBA `ArrayBuffer` payloads between the sandboxed renderer iframe, main thread, and `encoding.worker.ts` using standard **`Transferable` ownership transfer** (`postMessage(..., [bitmap])` / `[buffer]`). When pixel-transfer mode is active (`CAPTURE_RESULT_PIXELS` or `LottieEngine` `0x0` `ImageBitmap` fallback), `useRenderer` routes captured `CapturedFrame` pixel buffers directly via `ADD_FRAME_PIXELS` / `PREPARE_HOLD_PIXELS` (`putImageData` + lazily allocated `{ alpha: true }` scratch canvas) without round-tripping through `createImageBitmap(imageData)`. Because `SharedArrayBuffer` is not used anywhere in the encoding stack, the Web Studio requires neither `SharedArrayBuffer` nor `COOP`/`COEP` cross-origin isolation headers on GitHub Pages.

For returning visitors whose browsers previously cached the legacy `coi-serviceworker.js` script, `Providers.tsx` invokes `unregisterLegacyCoiServiceWorkers()` (`web/src/utils/legacyServiceWorkerCleanup.ts`) on mount to unregister any lingering `/coi-serviceworker.js` Service Worker registration.

### Accessible Landmarks & Sticky Navigation

The Web Studio adopts an accessible, single-document-landmark structure combined with a deterministic sticky navigation system:

1. **Semantic Landmark Layout (`<main id="main-content">`)**:
   - Both the interactive workspace (`#studio`) and editorial documentation sections (`SeoContent`) are encapsulated inside `<main id="main-content">` across both pre-mount static fallback (`app/page.tsx`) and hydrated client (`components/Studio.tsx`).
   - A keyboard-focusable skip-to-content link (`.skip-link`) in `Header.tsx` bypasses the fixed site navigation directly to `#main-content`.
   - The application logo in `Header.tsx` uses a semantic branding container (`<div className="header-title">`), reserving the single document `<h1>` strictly for the primary Hero headline.
2. **Self-Contained Sticky Header & Shared Coordinator (`StickyHeader` & `stickyCoordinator`)**:
   - Rather than parent components manually managing and coordinating arrays of DOM refs, sections simply wrap their headings in a polymorphic `<StickyHeader as="h2">` component (or `<StickyHeader as="div" className="render-actions">` for the mobile sticky `ConfigPanel` export action bar).
   - The shared `stickyCoordinator` automatically discovers the active scroll container (scrolling ancestor with `overflowY: auto/scroll` on desktop `ConfigPanel`, or `window` on mobile and editorial sections), resolves past `display: contents` wrappers to the active sticky boundary (e.g. `#studio` on mobile), dynamically reads computed CSS `top` offsets, and disables tracking cleanly when CSS specifies `position: static` (e.g. `HeroStrip` on mobile or `ConfigPanel` `.render-actions` on desktop/short viewports).
   - Re-renders are strictly isolated to the `<StickyHeader>` leaf, eliminating full-tree re-renders of heavy forms or documentation during scrolling.
   - Dynamic elevation shadows (`--sticky-shadow`) trigger only when content begins scrolling underneath the sticky headers, and a dedicated `BackToTopButton` pairs native `#top` CSS smooth scrolling with `IntersectionObserver`-backed footer overlap avoidance across desktop and mobile.

## 🎨 High-Fidelity SVG Rendering (Bake & Clean)

The `SvgRenderer` uses a specialized "Bake & Clean" algorithm to capture frame-accurate snapshots of SVGs, particularly those with complex CSS or SMIL animations.

### The Challenge

Standard methods like `cloneNode` and `XMLSerializer` often fail to capture the active state of a CSS animation because:

1.  **Browser Optimizations**: The animation engine may not apply computed styles to cloned nodes in the same way as live nodes.
2.  **Style Overrides**: When serializing an SVG with an internal `<style>` block, the original CSS rules (like `@keyframes`) can conflict with or override the static state we intend to capture.
3.  **Dynamic Tags**: Tags like `<script>` or `<animate>` can trigger side effects or "re-run" animations when drawn to a canvas.

### The Solution: Bake & Clean

The renderer (implemented in `web/src/components/SvgRenderer/renderer.ts`) follows these steps for every frame capture:

1.  **Baking**:
    - Iterate through all elements in the live SVG.
    - Retrieve the current visual state using `window.getComputedStyle(el)`.
    - Explicitly copy these computed properties directly onto the cloned element's inline `style` attribute (`optimal` mode covers core animation properties plus `transform-box`, `translate`, `rotate`, `scale`, `vector-effect`, `paint-order`, `marker-*`, and non-`none` `d`; `high-fidelity` copies all computed properties).
    - When SMIL tags are present, snapshot targeted SVG2 `animVal` attributes (explicitly dispatching by Web IDL type: `animatedPoints` for `points`, read-only `SVGTransformList` matrix multiplication for `gradientTransform`/`patternTransform`, `SVGLengthList`/`SVGLength`/`number` for length/numeric attributes, `stdDeviationX`/`Y`, `stop.offset`, positive `viewBox` only, and CSS `d: path(...)`) and `<animateMotion>` targets via relative CTM (`parent.getCTM().inverse().multiply(el.getCTM())`) with `transform-origin: 0px 0px` and `transform-box: view-box` reset.
    - For SMIL attributes that Web Studio Bake & Clean still cannot snapshot (such as deprecated `<animateColor>` or unsupported non-CSS XML attributes), `detectUnsupportedWebSmilAttributes()` surfaces non-blocking warnings in `ConfigPanel` alongside `validation.warnings` (CLI/MCP render SMIL natively via Chromium).
2.  **Cleaning**:
    - Before stripping `<style>`, extract and sanitize `@font-face` rules via the self-contained linear-time `extractSafeFontFaceRules()` helper (`shared/cssUtils.ts`), allowing only descriptor-allowlisted rules whose `src` candidates are `local(...)` or base64 font `data:` URIs.
    - Remove all dynamic and conflicting tags from the clone: `<style>`, `<script>`, `<animate>`, `<animateTransform>`, `<animateMotion>`, `<animateColor>`, and `<set>`.
    - Removing `<style>` is critical to ensure the browser's CSS engine doesn't attempt to re-apply animations to our static "baked" elements; if any sanitized `@font-face` rules were collected, they are re-injected in a single SVG-namespace `<style>` element after cleanup so embedded fonts persist without reintroducing keyframe rules.
3.  **Serialization**:
    - Before baking computed preview styles or serializing, if the cloned `<svg>` lacks a `viewBox`, synthesize a paired positive `viewBox` from finite XML pixel attributes (`width`/`height`) or inline CSS pixel styles (`style.width`/`style.height`), falling back to `0 0 ${captureCanvas.width} ${captureCanvas.height}` when dimensions are partial or percentage-based.
    - Explicitly pin `width` and `height` XML attributes on the cloned `<svg>`, apply `!important` pixel CSS dimensions on the clone (overriding any baked preview `getComputedStyle` dimensions), and set `img.width` / `img.height` before assigning `img.src` so off-DOM `Image` rasterization uses exact canvas pixel dimensions rather than browser replaced-element defaults (`300x150` on Firefox Mobile, `150x150` on Chromium) when source SVGs declare `width="100%" height="100%"`.
    - The resulting "inert" SVG clone is serialized to an XML string and drawn onto a canvas via an `Image` object for final frame extraction.
    - Captured frames transfer zero-copy via `ImageBitmap`, rejecting and closing bitmaps whose dimensions fail bounds checks or do not match `targetWidth x targetHeight`, falling back to bounded `CAPTURE_RESULT_PIXELS` (`<= 7680px` per side, `<= 7680x4320` total pixels, `width * height * 4` bytes) on `DataCloneError` or when `createImageBitmap` yields an empty `0x0` bitmap (`SvgEngine.capture()` latches `preferPixelTransfer = true` for the session whenever `CAPTURE_RESULT_PIXELS` triggers—including `DataCloneError` and `0x0` retries—and `useRenderer` passes pixel buffers directly to `encoding.worker.ts` via `ADD_FRAME_PIXELS` / `PREPARE_HOLD_PIXELS`), or emitting a sanitized `RENDER_ERROR` notice when `getImageData` raises `SecurityError` on tainted SVGs. `LottieEngine.capture()` mirrors this by validating `ready` / canvas dimensions and emitting raw RGBA `CapturedFrame` pixel buffers from `ctx.getImageData` when `createImageBitmap(canvas)` returns `0x0`.
    - Shared dimension bounds (`MAX_CANVAS_DIMENSION = 7680`, `MAX_CANVAS_PIXELS = 7680 * 4320`, `MAX_FPS = 240`, `DEFAULT_FALLBACK_DIMENSIONS = 1280x720`) and CLI/Web output resolution helpers live in `shared/dimensionUtils.ts`: both `resolveWebOutputDimensions` and `resolveCliOutputDimensions` share `computeScaledPresetDimensions()` for aspect-ratio-preserving `720p` / `1080p` height-fit and `original` scaling (returning `0x0` for non-positive inputs, flooring positive even dimensions `>= 2` when codecs require `yuv420p`, while CLI also accepts explicit `WIDTHxHEIGHT` strings). Web Studio (`useRenderer.ts`) also aligns its trailing hold-frame pose timestamp (`((totalAnimationFrames - 1) / fps) * 1000`) with CLI's `tpad=stop_mode=clone` frame.

### Iframe Lifecycle & Timeout Resilience

To prevent background-tab hangs and stale IPC collisions during `LOAD_SOURCE` and `SEEK` operations:

- **Background-Safe Render Ticks**: `waitForRenderTick()` in `renderer.ts` yields via `MessageChannel` (with explicit port detachment/closure) when `document.hidden` is `true`, and races `requestAnimationFrame` against a `100ms` timer fallback when visible so hidden or occluded tabs never stall frame seeking.
- **Timeout & Request Correlation**: `SvgEngine.ts` tags requests with monotonic `requestId` values, closes stale or oversized `ImageBitmap` payloads, and enforces `SVG_MESSAGE_TIMEOUT_MS` (`45000ms`) with phase-labeled errors (`SCRIPT_LOADED`, `READY`, `SEEKED`, `CAPTURE_RESULT`).

This strategy ensures that what the user sees in the "Live Monitor" is exactly what is captured in the final video output.

## 📄 SEO Data Pipeline

The landing page's structured content (headlines, features, FAQ, format table, code snippets) is assembled at build time by a TypeScript AST pipeline into a gitignored JSON artifact (`web/src/generated/seoDocumentation.json`) consumed by `HeroStrip` and `SeoContent` at runtime.

### Flow

```mermaid
flowchart LR
    A["README.md\n(<!-- seo:*:start/end -->)"] --> S["web/scripts/generate-seo-data.ts\n(unified/remark AST)"]
    B["docs/FAQ.md\n(## <Category> + ### Q: …)"] --> S
    D["docs/data/*.json\n(hero, formats, playgrounds)"] --> S
    S --> J["web/src/generated/seoDocumentation.json\n(gitignored)"]
    J --> C["HeroStrip.tsx & SeoContent.tsx"]
```

### Source files and their roles

| Source                                                       | Field(s) populated         | Parser                                              |
| ------------------------------------------------------------ | -------------------------- | --------------------------------------------------- |
| `docs/data/hero.json`                                        | `headline`, `tagline`      | `isHeroCopy()`                                      |
| `docs/data/formats.json`                                     | `formatComparisons[]`      | `isFormatComparisonArray()` (`FORMAT_CAPABILITIES`) |
| `docs/data/playgrounds.json` + `<!-- seo:playgrounds -->`    | `mcpPlaygroundsSection`    | `parseMcpPlaygroundsSection()`                      |
| `README.md` (`<!-- seo:why:start/end -->`)                   | `features[]`               | `parseWhySection()`                                 |
| `README.md` (`<!-- seo:web-studio-quickstart:start/end -->`) | `quickStartSteps[]`        | `parseQuickStart()`                                 |
| `README.md` (`<!-- seo:cli:start/end -->`)                   | `cliSnippet`, `cliSection` | `parseCliSection()`                                 |
| `README.md` (`<!-- seo:mcp:start/end -->`)                   | `mcpSnippet`, `mcpSection` | `parseMcpSection()`                                 |
| `docs/FAQ.md` (`### Q: …` / `## Q: …`)                       | `faq[]`, `faqCategories[]` | `parseFaq()`                                        |

### Structured UI & format data

The `headline` and `tagline` fields are intentionally **not** sourced from `package.json` — those descriptions are technical npm/GitHub copy and are too long and parenthesis-heavy for display as UI headings. All structured/display SEO metadata (`headline`/`tagline`, format specifications validated against `FORMAT_CAPABILITIES`, and playground badge metadata) lives under [`docs/data/`](../docs/data/) (`hero.json`, `formats.json`, `playgrounds.json`).

### External Surfaces Metadata Sync

Canonical metadata for external public surfaces lives alongside the Web Studio SEO catalogs in [`docs/data/external-surfaces.json`](../docs/data/external-surfaces.json), [`docs/data/dockerhub-overview.md`](../docs/data/dockerhub-overview.md), and [`docs/data/huggingface-readme.md`](../docs/data/huggingface-readme.md):

- **Offline Validation (`npm run validate:surfaces`)**: Executed inside `npm run check:fast` via `scripts/sync-external-surfaces.ts --validate` (`scripts/externalSurfaces.ts`), asserting length/topic limits, `FORMAT_CAPABILITIES` coverage, `mcp.json` env-var parity, `docs/data/playgrounds.json` URL consistency, GPLv3/`THIRD_PARTY_NOTICES.md` disclosures, and `docs/ANALYTICS.md` UTM parameters.
- **Automated CI & Release Sync**: `.github/workflows/ci.yml` (`sync-github-metadata` on `push` to `main`) updates GitHub repository metadata via `REPO_SETTINGS_TOKEN`, while `.github/workflows/release.yml` (`sync-external-surfaces` after `publish-mcp` on `v*` tags) synchronizes GitHub, Docker Hub (`DOCKER_USERNAME` / `DOCKER_PASSWORD`), HuggingFace Space `README.md` (`HF_TOKEN`, plus read-only Python wrapper drift warnings), and opens/updates a Pull Request on `GehDoc/gehdoc.github.io` (`PORTFOLIO_SYNC_TOKEN`) updating `index.html` and `sitemap.xml` `<lastmod>`. Unconfigured tokens skip gracefully with `::notice::`.

### Markdown rendering & sanitization

Markdown sections are parsed via `unified` + `remark-parse` (`mdast` traversal) and converted to HTML at build time using `remark-rehype` (`allowDangerousHtml: false`, stripping raw HTML tags) before serializing with `rehype-stringify`. Inline slots (`features[].descriptionHtml`, `quickStartSteps[]`, `faq[].answerHtml`) serialize without outer `<p>` wrappers so `SeoContent.tsx` never nests `<p>` tags. Because `web/src/generated/seoDocumentation.json` is gitignored, `generate:seo` (`predev`, `prebuild`, `pretype-check`, and `pretest:*` hooks) regenerates it automatically on clean checkouts.

### Adding or editing FAQ entries

Edit [`docs/FAQ.md`](../docs/FAQ.md). Group entries under `## <Category>` headings (or flat) with each question using `### Q:` (or legacy `## Q:`):

```markdown
## Category Name

### Q: Your question here?

Your answer in plain text or inline markdown (bold, code, links).
```

The script splits on `### Q:` / `## Q:` headings, groups them under active `## <Category>` sections, and converts each answer paragraph to HTML automatically.

## 📸 Visual Regression Testing

The `SvgRenderer` component is monitored for visual regressions using native Vitest matchers.

### Running Visual Tests

Snapshots are captured in a headless browser (Chromium) to ensure frame-accurate rendering consistency across different environments.

```bash
# In the web/ directory
npm run test:visual
```

### Updating Baselines

When intentional changes are made to the rendering logic, update the stored snapshots:

```bash
# In the root or web/ directory
npm run test:visual:update
```

### Browser Test Runner & Snapshot Assertions

`web/vitest.visual.config.ts` runs `src/**/*.spec.{ts,tsx}` inside headless Chromium via `@vitest/browser-playwright` (`800x600` viewport). Tests such as `web/src/components/SvgRenderer/SvgRenderer.spec.tsx` capture frame bitmaps to Data URLs and compare deterministic renders using `expect(dataUrl).toMatchSnapshot(...)`.

## 📥 Input Format Contract & Registry (`shared/inputFormats/`)

Just as `shared/formatCapabilities.ts` serves as the single source of truth for **output** formats, `shared/inputFormats/` defines the shared **input** format contract (`InputFormatProvider`, `InputCapability`, `InputProbeContext`, `InputProbeResult`) and `InputFormatRegistry` consumed across CLI, MCP, and Web Studio.

- **Shared Probing, Validation & Base Names**: Providers implement synchronous `canHandle`, `getBaseName`, `validate`, and `probe` methods, accepting optional environment hooks via `InputProbeContext` (such as `domParser` so Node uses `JSDOM` while the browser uses native `DOMParser`). `getBaseName` (backed by `extractInputBaseName`) strips format-declared extensions—including compound extensions such as `.lottie.json`—so CLI and Web Studio derive identical output filenames.
- **Capability Flags**: Input providers declare format capabilities (`isBinary`, `supportsCaptureMethod`, `defaultTelemetryCaptureMethod`, `supportsLivePreview`, `hasNativeFps`). `supportsCaptureMethod` indicates whether the Web Studio exposes the DOM/canvas **Bake & Clean** capture mode selector (`optimal` SVG-inlining vs `high-fidelity` foreignObject): set `true` for SVG and `false` for direct-canvas formats such as Lottie or Rive, which report `defaultTelemetryCaptureMethod` (default `'canvas'`) in `ConversionTracker` telemetry instead of SVG-specific capture modes.
- **Default Registry**: `inputFormatRegistry` pre-registers `SvgInputProvider` (`id: 'svg'`), `LottieInputProvider` (`id: 'lottie-json'`), `DotLottieInputProvider` (`id: 'dotlottie'`, `.lottie` ZIP v1/v2 containers), and `TgsInputProvider` (`id: 'tgs'`, `.tgs` gzipped Lottie). When `contentSample` is present (e.g., inline MCP input or magic-byte sniffing), `InputFormatRegistry.detect()` disambiguates Lottie JSON, dotLottie ZIP, and TGS GZIP containers using `canHandle(meta)`, while `shared/inputFormats/lottieContainer.ts` enforces bounded `fflate` streaming decompression (`Gunzip` / `Unzip`), POSIX traversal rejection, safe raster image inlining (`.svg` blocked), and `LottieInputProvider` SSRF/expression guardrails.
- **CLI & Web Rendering Strategies**:
  - **CLI (`src/inputs/`)**: `CLIInputStrategyRegistry` resolves `CLIRendererStrategy` implementations (`SvgCLIStrategy` using `shared/svgSecurity.ts` CSP + inert `mountSanitizedSvg()` and `src/inputs/requestInterception.ts`, and parameterized `LottieCLIStrategy` registered for `'lottie-json'`, `'dotlottie'`, and `'tgs'`, unpacking/validating animations via `parseAndPrepareLottieAnimationData()` in `shared/inputFormats/lottiePlayerUtils.ts` onto offline `lottie_light_canvas` with `attachStrictPageRequestFilter`) by `provider.capability.id`, isolating Puppeteer page setup and frame seeking from FFmpeg piping and `shouldKey` color-keying in `src/index.ts`.
  - **Web Studio (`web/src/inputs/`, `RendererMonitor`, & Pure TS Engines)**: Keeping `@shared/inputFormats` free of React/JSX for Node CLI/MCP distribution, `web/src/inputs/` (`WebInputAdapter` & `webInputRegistry`) mirrors `src/inputs/` by registering `'svg'`, `'lottie-json'`, `'dotlottie'`, and `'tgs'` adapters (`SvgRenderer`/`SvgEngine` sharing `shared/svgSecurity.ts` `buildSvgSandboxCsp` + `mountSanitizedSvg(..., false)`, `LottieRenderer`/`LottieEngine` + `LottieSamplePreview` unpacking containers via `parseAndPrepareLottieAnimationData()` onto `lottie_light_canvas` emitting unmatted RGBA `ImageBitmap`s). `RendererMonitor` owns the shared monitor shell (`.monitor-viewport`, `.monitor-surface` responsive desktop/mobile sizing, `--monitor-*` variables) without format `if/else` trees, while `useViewportPreview` bridges each engine to `AnimationRendererHandle` with binary-safe `WeakMap` cache keys. SVG's Bake & Clean algorithm stays isolated inside `SvgEngine`/`renderer.ts` and is gated in `ConfigPanel` via `supportsCaptureMethod`.

## 🎥 Extending Output Formats and Transparency Support

This section documents how to add new output formats and manage the alpha channel for transparency.

### Format Capabilities Registry (`shared/formatCapabilities.ts`)

Format definitions, MIME types, primary extensions, extension aliases, `supportsAlpha`, `supportsMetadata`, `supportsLoop`, and `needsColorKeying` capability flags are centralized in `shared/formatCapabilities.ts`. Both the CLI format generators and Web Studio encoders consume this single source of truth, ensuring format metadata remains synchronized across environments.

### Adding New Formats

To add a new output format across CLI and Web Studio:

1. **Central Definition**: Add the format capability entry to `FORMAT_CAPABILITIES` in `shared/formatCapabilities.ts`.
2. **Web Studio Encoder**: Create/update the format class in `web/src/utils/encoders/` (extending `BaseFormat`).
3. **CLI Generator**: Implement `CLIFormatGenerator` in `src/formats/generators/` and register it in `src/formats/registry.ts`.

#### 1. Web Studio Format Registry (`web/src/utils/encoders/`)

- **Single-Format Encoders & Formats (`encoders/{Apng,Gif,Webp}Encoder.ts`)**: Dedicated standalone image encoders and their matching `BaseFormat` implementations live together 1-to-1.
- **Multi-Container Engines & Formats (`encoders/engines/` + `encoders/formats/`)**: Shared adapters (e.g., `engines/MediaBunnyEngine.ts` encapsulating `mediabunny`) sit behind an anti-corruption boundary, while each container format (`formats/{Mp4,Webm,Mkv,Mov}Format.ts`) implements `BaseFormat` and remains independently swappable.
- **Discovery & Registration (`web/src/utils/discoverFormats.ts` & `useDiscoveredFormats.ts`)**: Registers all formats in `formatRegistry`, separates `StaticFormatMetadata` (`getFormatById`) from runtime-probed `DiscoveredVideoFormat` (`discoverFormats` probing `isSupported` + `isAlphaSupported`), and shares one probe result across `Studio` and `ConfigPanel`.

```typescript
// Example: web/src/utils/discoverFormats.ts
const registerFormats = () => {
  if (formatRegistry.getAllFormats().length > 0) return;
  // ...
  formatRegistry.register(new MyNewFormat());
};
```

#### 2. CLI Format Registry (`src/formats/`)

- **CLI Generator Implementation**: Implement `CLIFormatGenerator` in `src/formats/generators/` defining `id`, `extensions`, `supportsAlpha`, `needsColorKeying`, `buildFfmpegArgs(options)`, and optional `postProcess(...)`.
- **Registration**: Register the generator strategy in `src/formats/registry.ts` (`CLIFormatRegistry`).
- **Format Support & Resolution**: `formatRegistry.isSupported(format)` and `formatRegistry.resolveFormatAndExtension(rawFormat, transparent)` dynamically handle CLI format lookup and fallback resolution.

```typescript
// Example: Registering CLI Format Generators in src/formats/registry.ts
export const formatRegistry = new CLIFormatRegistry();
formatRegistry.register(new GifFormatGenerator());
formatRegistry.register(new ApngFormatGenerator());
```

### Animation Looping (`supportsLoop`)

Animated image formats (`webp`, `gif`, `apng`) declare `supportsLoop: true` in `shared/formatCapabilities.ts`. Looping configuration is handled consistently across environments:

- **Web Studio**:
  - `WebpEncoder` writes the `ANIM` loop count directly during single-pass RIFF muxing (`0` for infinite, `1` for play once).
  - `GifEncoder` controls looping on frame 0 using `options.repeat`: setting `repeat: 0` writes the standard Netscape 2.0 application extension block for infinite looping; `repeat: -1` suppresses the block so conforming decoders play once.
  - `ApngEncoder` injects `num_plays` via `setApngNumPlays(buffer, numPlays)` in `shared/apngMetadataInjector.ts`. This directly locates the `acTL` chunk, updates the 4-byte big-endian `num_plays` field (offset +12), and recomputes the chunk's CRC32 checksum over chunk type and data without re-encoding frames.
- **CLI & FFmpeg**:
  - WebP outputs pass `-loop 0` for infinite loops, `-loop 1` for play once (`--no-loop`), or `-loop N`.
  - GIF outputs pass `-loop 0` for infinite loops, `-loop -1` for play once (`--no-loop`), or `-loop N`.
  - aPNG outputs pass `-plays 0` for infinite loops, `-plays 1` for play once (`--no-loop`), or `-plays N`.

### Handling Transparency (Alpha Channel)

- **Canvas Initialization**: Always use `canvas.getContext('2d', { alpha: true })` for transparency support. For non-transparent exports, explicitly fill the background with the chosen color.
- **Encoder Configuration**: When using transparency, ensure `alpha: 'keep'` is passed to the `CanvasSource` configuration. In Web Studio, `web/src/utils/encoders/engines/MediaBunnyEngine.ts` isolates all `mediabunny` imports behind a clean anti-corruption adapter (`MediaBunnyEngine` and `canEncodeWithMediaBunny`), probing candidate codecs sequentially with `Mediabunny.canEncodeVideo` (`latencyMode: 'quality'` when transparent and `contentHint: 'detail'` with automatic `TypeError` fallback), configuring encoding rate via `quality: new Mediabunny.Quality(resolveVideoQuality(options.quality))`, and defensively pinning any missing `VideoColorSpaceInit` fields (`bt709` / `iec61966-2-1` / `bt709` / `fullRange: true`) in `onEncodedPacket` without overwriting browser-populated values so muxers (`colr` / `Colour`) never emit unspecified colorimetry. Dedicated format classes under `web/src/utils/encoders/formats/` (`Mp4Format`, `WebmFormat`, `MkvFormat`, `MovFormat`) declare each container's Web Studio capabilities (`Mp4Format` disables alpha via `BaseFormat`; `WebmFormat` probes WebM codecs; `MkvFormat` constrains transparent exports to Matroska-interoperable `vp9`/`av1`/`vp8`; `MovFormat` constrains alpha probing to `prores` because `IsobmffMuxer` drops `packet.sideData.alpha`). Each format remains independently swappable (e.g., plugging a dedicated ProRes WASM encoder into `MovFormat`), keeping `shared/formatCapabilities.ts` pure for CLI/MCP `MovFormatGenerator` (`-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le`).
- **Web Studio Uniform Quality Presets (`VIDEO_QUALITY_PRESETS`)**: `web/src/utils/encoders/types.ts` defines the canonical preset union (`'low' | 'medium' | 'high' | 'very-high'`, defaulting to `'high'`) exposed uniformly across all formats in `ConfigPanel` and documented per format in `docs/data/formats.json` (`#formats`). Every preset maps monotonically per encoder: `MediaBunnyEngine` (`new Mediabunny.Quality(preset)`), `WebpEncoder` (`0.60` / `0.75` / `0.90` / `0.98`), `GifEncoder` (`64` / `128` / `192` / `256` colors, clamped to `Math.min(maxColors, 255)` when transparent), and `ApngEncoder` (`64` / `128` / `256` quantized colors via `UPNG.encode` `cnum`, or `0` for lossless RGBA at `very-high`).
- **GIF Transparency, Matting & Dithering**: The Web Studio's `GifEncoder` and CLI `GifFormatGenerator` maintain consistent 1-bit transparency ($\alpha < 128$ transparent, $\alpha \ge 128$ opaque):
  - **Alpha-Preserving Edge Matting (`shared/canvasCompositing.ts` & `src/formats/generators/GifFormatGenerator.ts`)**: Semi-transparent edge pixels blend against the selected opaque RGB matte color (`DEFAULT_MATTE_COLOR = '#ffffff'` when omitted on color-keyed transparent exports across both Web Studio and CLI) without inflating destination alpha (`drawImage` $\to$ `destination-over` matte $\to$ `destination-in` mask in Canvas 2D; FFmpeg `format=rgba,split=3[fg][bgsrc][asrc];[bgsrc]drawbox=t=fill:c=0xRRGGBB@1:replace=1[bg];[asrc]alphaextract[alpha];[bg][fg]overlay=format=rgb[rgb];[rgb][alpha]alphamerge` filtergraph in CLI without a second Chromium roundtrip or Node PNG decoding, while `--keep-frames` preserves the raw unmatted Puppeteer PNGs), preventing $\alpha < 128$ pixels from turning into matte-tinted halos.
  - **Streaming Palette Quantization ($O(1)$ Frame RAM), Hold Coalescing & Byte Cap**: Rather than buffering all decoded RGBA frames in memory, `GifEncoder` quantizes and Bayer-dithers frames incrementally in $O(1)$ frame memory (`MAX_GIF_BUFFER_BYTES = 256 MiB` encoded byte cap), holding only one deferred `pendingFrame` and `prevFramePixels` buffer so identical consecutive frames and trailing `prepareHold()` / `addHoldFrame()` ticks extend frame delay in 10ms centisecond units (`targetMs` / `emittedCentiseconds`, splitting across `65535` cs `uint16` boundaries) without duplicate LZW blocks or fractional-FPS drift. When transparency is enabled, opaque pixels ($\alpha \ge 128$) for the current frame are quantized using `rgb565` into the active preset's color budget clamped to 255 (`Math.min(maxColors, 255)` across `64/128/192/256`), reserving index 0 for fully transparent `rgba(0,0,0,0)`. Transparent pixels ($\alpha < 128$) map directly to index 0, eliminating intermediate semi-transparent alpha pollution and edge flickering. Frame 0 writes the Global Color Table while subsequent frames attach per-frame Local Color Tables using a fresh per-frame `colorCache`.
  - **Deterministic Bayer Ordered Dithering**: `GifEncoder` implements `applyBayerPalette` using an 8x8 Bayer dithering matrix and RGB memoization cache to smooth subtle gradients without frame-to-frame noise.
  - **CLI Parity & Streaming Fallback**: CLI FFmpeg rendering mirrors this exact temporal stability via `paletteuse=dither=bayer:bayer_scale=3`. When estimated raw decoded GIF frames (`width * height * 4 * (totalFrames + totalHoldFrames)`) exceed `MAX_CLI_GIF_GLOBAL_PALETTE_BYTES` (`256 MiB`), `GifFormatGenerator` automatically switches from global `palettegen` to streaming `palettegen=stats_mode=single` + `paletteuse=new=1` so FFmpeg RAM remains $O(1)$ per frame.
- **Renderer Script**: The internal renderer iframe clears the capture canvas (`ctx.clearRect`) unconditionally before drawing each SVG frame, while background filling, matte blending, and color keying happen downstream during frame compositing in the Encoding Worker / `MainThreadEncodingSession`.

### Verification of Transparency

To verify if an export correctly contains an alpha channel:

1.  **Metadata Check**: Use `ffprobe`:
    ```bash
    ffprobe -v error -select_streams v:0 -show_entries stream=pix_fmt -of default=noprint_wrappers=1:nokey=1 your-video.webm
    ```
    An output of `yuva420p` or `ya8` confirms alpha support.
2.  **Visual Test**: Import the video into an editor like Figma or DaVinci Resolve and place it over a colored background layer.

### Handling Metadata Injection

The project supports embedding custom Title and Comment/Description metadata across output formats:

- **Video Formats (MP4, WebM, MKV, MOV)**: Managed via per-format classes backed by `engines/MediaBunnyEngine.ts`, passing metadata tags directly to the Mediabunny container multiplexer.
- **Animated WebP (`webp`)**: Implemented in `shared/webpMuxer.ts` (`muxAnimatedWebp`, `computeWebpDeltaRect`, & `injectWebpMetadata`). Web Studio's `WebpEncoder` encodes frames natively via `OffscreenCanvas.convertToBlob({ type: 'image/webp' })` (with `HTMLCanvasElement.toBlob` fallback) across quality presets (`0.60` / `0.75` / `0.90` / `0.98`, vs. CLI `--quality 1..99` lossy and `100` lossless BGRA), keeps Frame 0 full-canvas for clean initialization and loop restarts, crops changed bounding boxes (`computeWebpDeltaRect`, snapping `frameX`/`frameY` down to even offsets and cropping onto a reusable `0x0`-cleaned scratch canvas), collapses visually identical and repeated hold frames (`prepareHold()` / `addHoldFrame()`), deduplicates container-level `ICCP` profiles, stitches frames into `VP8X` + `ANIM` + `ANMF` chunks (`DISPOSE_NONE | NO_BLEND` `0x02` for delta-cropped `WebpEncoder` streams while `muxAnimatedWebp` defaults to `0x03` dispose/no-blend for full-canvas callers), and embeds standard Adobe `XMP ` (`dc:title` / `dc:description`) metadata across both CLI post-processing and Web Studio.
- **Animated PNG (aPNG)**: Implemented in `shared/apngMetadataInjector.ts` (`injectApngMetadata`, re-exported via `ApngEncoder.ts`). Injects standard PNG `tEXt` chunks (`Title` and `Description`) into the binary buffer immediately after the `IHDR` chunk, calculating IEEE 802.3 CRC-32 checksums for each chunk.
- **GIF**: Implemented in `shared/gifMetadataInjector.ts` (`injectGifMetadata`, re-exported via `GifEncoder.ts`). Combines Title and Comment into a single text payload and injects a GIF89a Comment Extension block (`0x21 0xFE` with 255-byte sub-block chunking) directly before the GIF trailer byte (`0x3B`).

### Dedicated Encoding Worker & Memory Management

Web Studio keeps the React UI thread responsive during long exports by offloading frame compositing and video/image encoding via `createEncodingSession()` (`web/src/utils/encodingWorkerClient.ts`):

- **Dedicated Worker Pipeline (`web/src/workers/encoding.worker.ts`)**: When `Worker` and `OffscreenCanvas` are available, `WorkerEncodingSession` spawns a module Worker (`type: 'module'`), registers formats via the DOM-free `registerFormats()` helper (`web/src/utils/discoverFormats.ts`), and transfers each captured `ImageBitmap` zero-copy into the Worker (`ADD_FRAME`). The Worker composites frames onto an `OffscreenCanvas` using the shared pure `compositeFrame` helper and closes every `ImageBitmap` in a `finally` block.
- **Hold Frame Reuse & Buffered Encoder Memory Bounds**: For trailing hold frames, `useRenderer` seeks to the CLI-aligned final pose timestamp `((totalAnimationFrames - 1) / fps) * 1000` and sends `PREPARE_HOLD` once with the final `ImageBitmap` (composited onto `OffscreenCanvas` and immediately closed) followed by lightweight `ADD_HOLD_FRAME` requests with zero extra IPC bitmap transfers. `ApngEncoder` enforces a `MAX_APNG_BUFFER_BYTES` (`256 MiB`) raw RGBA budget (checked prior to `getImageData`), accumulates 1ms timing error (`targetMs` / `emittedMs`), and collapses repeated hold frames via `prepareHold()` / `addHoldFrame()` by extending the final frame's `delay` (splitting across `65535` ms `uint16` `fcTL` chunks without duplicating RGBA buffers). `WebpEncoder` mirrors this hold-frame collapsing (`prepareHold()` / `addHoldFrame()` extending `ANMF` `durationMs` up to `0xffffff` ms and bounding `ANMF` payloads to `MAX_WEBP_BUFFER_BYTES = 256 MiB`), and `GifEncoder` likewise collapses identical/hold frames (`prepareHold()` / `addHoldFrame()` extending a 1-frame deferred `pendingFrame` up to `MAX_GIF_FRAME_CENTISECONDS = 65535` cs and bounding encoded output to `MAX_GIF_BUFFER_BYTES = 256 MiB`).
- **Finalize & Deterministic Teardown**: `FINALIZE` transfers the finished output `ArrayBuffer` zero-copy back to the main thread (`FINALIZE_OK`), shrinks `OffscreenCanvas` to `0x0`, and terminates the Worker. Cancellation (`cancel()`), errors, or React hook unmount (`dispose()`) reject pending IPC requests cleanly and invoke `worker.terminate()` plus `MediaBunnyEngine` `Output.cancel()` / `ApngEncoder` buffer clearing so GPU bitmaps and codecs never leak. When Workers or `OffscreenCanvas` are unavailable (such as JSDOM unit tests), `createEncodingSession()` falls back transparently to `MainThreadEncodingSession`.

### UI Dependency Logic

`FormatSelector` always renders both `Supports Alpha` and `Standard` `<optgroup>` sections without hiding formats, while `ConfigPanel` enforces transparency compatibility:

- **Format Change**: Changing format to one that does not support transparency automatically resets `isTransparent` to `false` and disables the "Transparent Background" checkbox.
- **Transparency Toggle**: Users can toggle transparency whenever the currently selected format declares `supportsAlpha: true`.

Use `FormatSelector.test.tsx` and `ConfigPanel.test.tsx` to verify this logic.

## 🚀 CI/CD Pipeline Design

The `svg-to-video` CI/CD pipeline is designed for high-performance and reliable releases.

### Design Principles

1. **Independent Parallelization**: All CI jobs run concurrently. Test suites are decoupled, ensuring that a slow test suite doesn't throttle the entire pipeline.
2. **Production-Gated Deployment**: Deployment to GitHub Pages is gated by the success of all critical test jobs. This ensures only fully validated code reaches the production environment.
3. **Dependency Synchronization**: We use `actions/cache` keyed on `package-lock.json` to synchronize `node_modules` across parallel jobs. This is more robust than artifact sharing as it preserves binary integrity and path resolution.
4. **Environment Consistency**: By using `docker compose` to run CLI tests, we ensure the rendering engine is tested in a consistent, containerized environment that matches production.

### Workflow Orchestration

- **`.github/workflows/ci.yml`**: Runs the parallel test jobs (`lint-and-type-check`, `npm-package`, `docker-integration-tests`, `unit-tests`, `web-e2e-tests`, `storybook-tests`, `visual-tests`), `build-pages` (builds the static Web Studio + Storybook export, generates the automated demo, and runs `web/scripts/verify-pages-site.mjs`), and `deploy-pages` (deploys to GitHub Pages on `main` only after all required jobs pass).

## 🤖 Model Context Protocol (MCP) & Agent Skill Architecture

The MCP implementation (`src/mcp.ts`) bridges AI coding assistants (Claude Desktop, Cursor, Antigravity, AutoGPT) with the rendering engine.

### Architecture

```
[ AI Agent / LLM ]
       │  (stdio JSON-RPC)
       ▼
[ src/mcp.ts (MCP Server) ]
   ├── inspect_svg_animation ──> [ inputFormatRegistry (shared) ]
   └── render_svg_to_video ────> [ src/index.ts CLI (--json --force) ]
                                        │
                                        ▼
                                [ Puppeteer + FFmpeg ] ──> Output (.mp4/.gif/.webm)
```

1. **Stdio Transport**: The MCP server listens over `stdio` using `@modelcontextprotocol/sdk` (or HTTP/SSE via `supergateway` in container deployments).
2. **Isolated Subprocess Execution & Concurrency Control (`McpProcessRunner`, `RenderSemaphore`, `mcpRenderHelpers`)**: Pre-flight input validation (`prepareRenderInput` in `src/utils/mcpRenderHelpers.ts`) executes before acquiring a concurrency slot so invalid requests fail immediately without creating temp files. When configured (`MCP_MAX_CONCURRENCY`, defaulting to `2` in hosted mode via `src/utils/mcpConfig.ts` and unlimited locally), `RenderSemaphore` (`src/utils/renderSemaphore.ts`) gates `render_svg_to_video` with a bounded FIFO queue (`MCP_MAX_QUEUE_SIZE`, default `4`) and wait timeout (`MCP_QUEUE_TIMEOUT_MS`, default `30s`) wired to `AbortSignal.any([processRunner.signal, extra.signal])`, returning clean `isError: true` busy/timeout responses on saturation while keeping `inspect_svg_animation` unqueued. Inside the slot, `src/mcp.ts` spawns an isolated per-render CLI subprocess (`src/index.ts` / `dist/src/index.js`) via `McpProcessRunner` (`src/utils/mcpProcessRunner.ts`, `MCP_MAX_BUFFER_BYTES = 10 MiB` stdout/stderr cap) with `--json`, `--force`, an explicit `180s` `SIGTERM` timeout, `processRunner.track()` for active task/temp-dir cleanup tracking, `server.onclose` abort handling, and `installSignalHandlers(flushAnalytics)` (`SIGINT` ➔ `130`, `SIGTERM` ➔ `0` with bounded `6s` `SIGKILL` grace fallback and a `7s` (`abortGraceMs + 1_000`) outer `shutdown()` settle bound) so timed-out or interrupted renders trigger `src/index.ts`'s signal handler to close Chromium and FFmpeg cleanly (preserving full process isolation across requests without sharing a warm Chromium browser pool). `--json` suppresses interactive progress logs so stdout stays clean JSON validated by `isLoggerJsonOutput`, while `--force` overwrites existing outputs cleanly in `outDir`.
3. **Media Delivery Modes**:
   - **Local `outDir` (Path-Only)**: When `outDir` is provided in local mode (`!isHosted`), `src/mcp.ts` skips `fs.readFileSync` and Base64 encoding completely, returning only JSON metadata with the persisted `outputFile` path.
   - **Ephemeral / Hosted In-Band Base64**: When `outDir` is omitted (or `MCP_HOSTED=true`), `src/mcp.ts` purges the ephemeral temp directory in `finally`, omits `outputFile`, and returns Base64 `image` or `resource` (`urn:svg-to-video:media`) blocks (enforcing `MCP_HOSTED_MAX_RESPONSE_BYTES`, defaulting to `50 MiB` and configurable via `src/utils/mcpConfig.ts` with `0` to disable, in hosted mode).
4. **Containerized Entrypoint**: Docker environments execute the MCP server in a fully configured container with Chrome, FFmpeg, and multi-language fonts pre-installed.

## 📦 CLI Build Engine & Resilient Browser Launcher

The CLI and MCP server are compiled into standalone, runnable ES Modules in `dist/` (`dist/src/index.js`, `dist/src/mcp.js`) using `tsconfig.build.json`.

### Build Engine & Package Isolation

1. **Compilation**: `npm run build` compiles `src/` and `shared/` TypeScript sources into `dist/`.
2. **Package Whitelist**: `package.json` specifies `"files": ["dist/", "skills/", "README.md", "LICENSE", "THIRD_PARTY_NOTICES.md"]`, ensuring development files (`web/`, `specs/`, `tests/`, `.github/`, source `.ts` files) are excluded from `npm publish`.
3. **Automated Snapshot Testing**: `tests/pack.spec.ts` verifies `npm pack --dry-run` output in CI, ensuring exact file list match and preventing missing or extra files.

### Browser Execution Resolution

The CLI delegates Puppeteer browser management to `PuppeteerDriver` (`src/utils/puppeteerDriver.ts`) using explicit sandbox flags and Puppeteer's built-in lifecycle controls:

1. **Default & Explicit Sandbox Opt-Out**: Keeps Chromium's OS sandbox enabled by default via `resolveSandboxArgs()`, adding `--no-sandbox` and `--disable-setuid-sandbox` only when explicitly requested via `--no-sandbox` or `PUPPETEER_ARGS` (preconfigured in the official `Dockerfile`).
2. **Browser Driver Lifecycle & System Chrome Fallback**: `PuppeteerDriver` configures `protocolTimeout: 30_000` (bounding CDP operations alongside Puppeteer's default `30s` launch timeout), disables Puppeteer's internal signal handlers (`handleSIGINT/SIGTERM/SIGHUP: false`), binds a shared `AbortSignal` to cancel launch or close the active browser, and falls back to `channel: 'chrome'` (system Chrome) only if the managed binary fails to launch without timing out or aborting.
3. **Environment Variable**: Respects `process.env.PUPPETEER_EXECUTABLE_PATH` if provided (e.g. for custom system Chromium binaries in CI/Docker environments).

### Process Signals & Telemetry Flushing

When the CLI completes rendering, encounters an error, or receives a process interrupt signal (`SIGINT`, `SIGTERM`, or `SIGHUP`), execution paths invoke `flushAnalytics()` in `src/utils/analytics.ts` to await active non-blocking Umami HTTP requests before process termination. Upon receiving `SIGINT`, `SIGTERM`, or `SIGHUP`, `withAbortSignals()` (`src/utils/processSignals.ts`) aborts one shared `AbortController` passed to both `PuppeteerDriver` and FFmpeg (`spawn(..., { signal, killSignal: 'SIGKILL' })`), so `PuppeteerDriver.close()` (`5s` timeout with `SIGKILL` fallback on `-child.pid` / `browser.process()`) and FFmpeg teardown unwind cleanly through `renderAndEncodeFrames()`'s `finally` cleanup (unlinking any partial output file), flush pending telemetry payloads, and exit cleanly with status code 130.

### CLI Render Pipeline: Pipelined Render + Encode

The CLI rendering pipeline uses a **single-pass pipelined architecture** where Puppeteer frame capture and FFmpeg encoding run concurrently — no intermediate PNG files are written to disk.

```
Puppeteer (headless Chrome)
  │  screenshot() → Buffer (in-memory PNG)
  │
  ├──► [--keep-frames] → fs.writeFileSync() → outDir/01.png, 02.png … (dynamic zero-padding)
  │
  └──► stdin.write(buffer)
              │
              ▼
        FFmpeg (child_process.spawn)
          -f image2pipe -i pipe:0
              │
              ▼
        outDir/output.mp4 (or .gif, .webm, …)
```

**Key design decisions:**

1. **Puppeteer launches inside `try/finally` before FFmpeg spawns** — `PuppeteerDriver.launch()` and `strategy.setupPage()` initialize the browser/page inside the unified `try/finally` cleanup scope before `child_process.spawn(ffmpegPath, [..., '-f', 'image2pipe', '-i', 'pipe:0', ...], { signal, killSignal: 'SIGKILL' })` opens the encoder pipe. If Puppeteer fails to import or launch, FFmpeg is never spawned (preventing orphaned processes or 0-byte output files).
2. **`optimizeForSpeed: true` PNG capture** — `page.screenshot()` passes `optimizeForSpeed: true` alongside `omitBackground` to reduce per-frame Chromium zlib overhead while preserving RGBA PNG alpha and `--keep-frames` compatibility.
3. **`-f image2pipe`** — tells FFmpeg to treat `stdin` as a stream of concatenated image files rather than a single file. Each write to `stdin` appends one complete PNG.
4. **`writeFrameToStdin(stdin, buffer)`** — a thin wrapper around `stdin.write()`. Resolves/rejects exclusively via the write callback (the callback always fires once data is accepted, regardless of backpressure). The return value of `write()` is intentionally ignored for resolution — it is only a flow-control hint.
5. **`stdin.end()`** after the loop — signals EOF to FFmpeg, causing it to finalize the output container and exit cleanly.
6. **`--keep-frames` flag** — when set, each frame buffer is _also_ written via `getFrameFilename()` using dynamic zero-padding (`padWidth = Math.floor(Math.log10(totalFrames)) + 1`, e.g., `outDir/01.png` for 10 frames or `outDir/001.png` for 100 frames) before being piped to FFmpeg. On failure, any partially written frames are left on disk as a debugging aid.
7. **`postProcess` hook** — called after FFmpeg exits cleanly (exit code 0). Loop flags (`-loop` / `-plays`) are configured up front in `buildFfmpegArgs()`, while `postProcess()` is used by `GifFormatGenerator` (`injectGifMetadata`), `ApngFormatGenerator` (`injectApngMetadata`), and `WebpFormatGenerator` (`injectWebpMetadata`) to inject attribution metadata (`Title`, `Comment`, `Description`).

> [!NOTE]
> **FFmpeg Resolution Architecture**: Executable resolution follows a Puppeteer-style priority:
>
> 1. Explicit CLI `--ffmpeg-path <path>` or `process.env.FFMPEG_PATH` / `process.env.FFMPEG_EXECUTABLE_PATH` override.
> 2. System FFmpeg binary discovered on `$PATH` (`ffmpeg -version`).
> 3. Bundled static binary fallback via `ffmpeg-static` optional dependency.
>    In Docker and CI, high-performance static binaries are provisioned directly from `mwader/static-ffmpeg` (see `Dockerfile` and `.github/actions/setup/action.yml`).

### Encoding Quality & Rate Control Architecture

The CLI format generators implement rate-control strategies suited to each output format:

1. **H.264 / ProRes 4444 Video (`MP4`, `MKV`, `MOV`)**:
   - **Constant Rate Factor (CRF)**: Used by default (`-crf 20`) or when `--crf <val>` is set for opaque `libx264` (`yuv420p`) exports. Focuses on perceptual visual quality.
   - **Target Bitrate**: When `--bitrate <rate>` is supplied without `--crf`, `-crf` is omitted and `-b:v <rate>` is emitted, allowing `libx264` to encode cleanly in target average bitrate mode without rate-control conflicts.
   - **Transparent MOV (`--transparent`)**: `MovFormatGenerator` switches to `-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le` (`ap4h`) for Apple ProRes 4444 alpha channel preservation.
2. **VP9 Video (`WebM`, `MKV`)**:
   - **Row-Based Multithreading**: Passes `-row-mt 1` to `libvpx-vp9` (leaving FFmpeg's thread count automatic and preserving default compression quality without hardcoding `-cpu-used`) so VP9 encoding scales dynamically with host CPU cores.
   - **Constant Quality Mode**: When `--crf <val>` is supplied without bitrate, FFmpeg requires `-crf <val> -b:v 0` to uncap bitrate and enable true constant quality.
   - **Target Bitrate / Constrained Quality**: When `--bitrate` is specified, `-b:v <rate>` is set. If both are passed, VP9 runs in standard Constrained Quality (CQ) mode.
3. **GIF Quantization**:
   - When `--quality <1-100>` is provided, `GifFormatGenerator` maps it to palette size: `Math.max(16, Math.min(256, Math.round((quality / 100) * 256)))`, passing `:max_colors=${colors}` to `palettegen`. This works alongside 8x8 Bayer ordered dithering (`paletteuse=dither=bayer:bayer_scale=3`) to prevent frame crawling.
4. **aPNG Lossless Deflate**:
   - Maps `--quality <1-100>` to zlib `-compression_level` (`1-9`).
5. **Format Permissiveness**:
   - Inapplicable parameters (e.g. `--quality` on MP4 or `--crf` on GIF) are safely ignored by individual format generators without causing FFmpeg errors.
