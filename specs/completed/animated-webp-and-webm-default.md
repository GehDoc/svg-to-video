# Spec: Animated Transparent WebP Export & WebM Default Format

**Status**: 🟢 Completed

## 🎯 Objective

Add animated transparent **WebP** (`.webp`) export support across the CLI, MCP server, and serverless Web Studio, switch the default output format from `mp4` to `webm` across all surfaces, and synchronize the home page's outdated supported-formats list (`LandingView` & `docs/data/formats.json`) alongside documentation guidelines in `AGENTS.md` and `CONTRIBUTING.md`.

## 🛠 Technical Strategy

- **Core Technologies**:
  - **CLI / MCP**: FFmpeg `libwebp_anim` encoder and `webp` muxer (`-c:v libwebp_anim`, `-f webp`, `-loop`, `-quality`, `-lossless`, `-pix_fmt yuva420p` / `bgra` / `yuv420p`) plus shared TypeScript RIFF `XMP ` metadata post-processing.
  - **Web Studio**: Client-side frame encoding inside the Dedicated Encoding Worker via `OffscreenCanvas.convertToBlob({ type: 'image/webp', quality })` (with promisified `HTMLCanvasElement.toBlob` fallback on `MainThreadEncodingSession`) — zero external runtime/WASM dependencies, zero CSP changes — paired with a pure TypeScript RIFF Animated WebP container muxer (`VP8X` + optional container-level `ICCP` + `ANIM` + `ANMF` chunks + `XMP ` metadata).
- **Architecture**:
  - **Shared Format Capabilities (`shared/formatCapabilities.ts`)**:
    - Narrow `FORMAT_CAPABILITIES` typing using `as const satisfies Record<string, FormatCapability>` (and export `FormatId = keyof typeof FORMAT_CAPABILITIES`) so format parity maps in UI components fail to compile if any format is omitted.
    - Add `webp` entry to `FORMAT_CAPABILITIES`:
      - `id: 'webp'`, `label: 'WebP'`, `extension: '.webp'`, `extensions: ['.webp']`, `mimeType: 'image/webp'`
      - `supportsAlpha: true`, `supportsMetadata: true`, `supportsLoop: true`, `needsColorKeying: false`
    - Because `mimeType` is `image/webp` (`isImageMimeType(...) === true`), Web Studio `SuccessView` automatically previews results in `<img>` and MCP automatically returns an in-band `image` content block.
  - **Shared WebP RIFF Muxer & Metadata Injector (`shared/webpMuxer.ts`)**:
    - Pure TypeScript, DOM-free, zero-dependency module usable in both Node.js (CLI) and Web Worker / Browser (Web Studio).
    - **Constants & Bounds**:
      - `MAX_WEBP_DIMENSION = 16_383` (WebP bitstream limit) and `MAX_WEBP_CHUNKS = 100_000` (chunk iteration guard).
      - Validate `buf.length >= 12`, `RIFF` / `WEBP` FourCC magic, `riffSize >= 4 && 8 + riffSize <= buf.length` (clamping chunk iteration to `8 + riffSize`), `width`/`height` in `[1, MAX_WEBP_DIMENSION]`, and `totalBytes - 8 <= 0xFFFFFFFF` before allocation so `DataView.setUint32` never wraps.
    - `extractWebpFramePayload(bytes: Uint8Array)`:
      - Parses RIFF `WEBP` chunks with strict unsigned bounds checks (`offset + 8 <= end`, `chunkSize <= end - offset - 8`), skips `VP8X`/`ANIM`/`EXIF`/`XMP `, captures optional `ICCP` chunk once, extracts compressed bitstream chunks (`ALPH`, `VP8 `, `VP8L`), and throws if no `VP8 ` or `VP8L` bitstream chunk is present.
      - Detects `hasAlpha` via presence of an `ALPH` chunk or `VP8L` header alpha bit (`0x2F` signature + `(bytes[4] & 0x10) !== 0`).
    - `buildXmpPacket(metadata, version?, sourceLabel?)`:
      - Sanitizes text by stripping XML 1.0 disallowed C0 control chars (`0x00–0x08`, `0x0B–0x0C`, `0x0E–0x1F`), `0x7F`, and unpaired UTF-16 surrogates, then XML-escapes `&`, `<`, `>`, `"`, `'`.
      - Wraps `<x:xmpmeta>` in standard Adobe `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>...<?xpacket end="w"?>` markers with `<dc:title>` (when `metadata?.title?.trim()` is non-empty) and `<dc:description>` containing `mergeMetadataComments(metadata?.comment?.trim() || undefined, version, sourceLabel)` so attribution is consistently embedded (matching MP4/WebM).
    - `muxAnimatedWebp(frames, options)`:
      - Builds the animated RIFF `WEBP` container in a **single pass** (including optional `XMP ` chunk directly at assembly time to avoid extra 256 MiB–scale buffer copies in the Web Worker):
        - `VP8X` (10 bytes): flags (`Animation 0x02` | `Alpha 0x10` if any frame has alpha | `ICCP 0x20` if `iccpChunk` present | `XMP 0x04` if XMP packet included), canvas `width - 1` (24-bit LE), `height - 1` (24-bit LE).
        - Optional single `ICCP` chunk (if captured from frame 0, even-padded).
        - `ANIM` (6 bytes): explicit 4-byte `[B, G, R, A]` background color (`[0, 0, 0, 0]` when transparent, or parsed hex RGB + `0xff` when opaque — no endianness-ambiguous 32-bit hex literals), `loopCount` (`uint16 LE`: `0` = infinite, `1` = play once, `N` = loop N times).
        - `ANMF` per frame (16-byte header + frame payload padded to even byte length): `x=0`, `y=0`, `w - 1`, `h - 1`, `durationMs` (24-bit LE, clamped `[1, 0xFFFFFF]`), flags `0x03` (`do not blend` bit `0x02` + `dispose to background` bit `0x01` so transparent frames never bleed across frames). Always uses `VP8X` + `ANIM` + `ANMF` even for 1-frame exports so `supportsLoop` and `ImageDecoder` behave uniformly.
        - Optional `XMP ` chunk (even-padded) at the end of the container.
    - `injectWebpMetadata(webpBytes, metadata, version?, sourceLabel?)` (used by CLI `postProcess` and standalone WebP files):
      - Strips any pre-existing `XMP ` chunks, appends the new even-padded `XMP ` chunk, and updates `VP8X` flags (`flags |= 0x04`).
      - If the input WebP has no `VP8X` chunk (e.g., a single-frame `VP8 ` or `VP8L` output), promotes it to `VP8X` by parsing canvas `width - 1` / `height - 1` from the `VP8 ` keyframe header (sync code `0x9D 0x01 0x2A`, 14-bit LE width/height) or `VP8L` header (`0x2F` signature + 14-bit LE dims) and setting `Alpha 0x10` if `VP8L` alpha bit or `ALPH` chunk is present, then updates the top-level `RIFF` size.
  - **CLI & MCP Support (`src/formats/generators/WebpFormatGenerator.ts`, `src/formats/registry.ts`, `src/mcp.ts`)**:
    - Implement `WebpFormatGenerator extends BaseCLIFormatGenerator('webp')`:
      - `buildFfmpegArgs(options)`:
        - Standard `-hide_banner -loglevel warning -y` and `image2pipe` / `-framerate` / `-i` / `tpad` hold filter.
        - Codec: `-c:v libwebp_anim`.
        - Quality & Pixel Format:
          - When `options.quality === 100`: `-lossless 1 -pix_fmt bgra` (true lossless RGBA).
          - Otherwise: `-lossless 0`, `-quality <options.quality ?? 85>`, and `-pix_fmt <transparent ? 'yuva420p' : 'yuv420p'>` (preserves full 8-bit alpha without FFmpeg RGB-to-YUV conversion warnings).
        - Loop (`supportsLoop: true`): `-loop 0` (infinite, default), `-loop 1` (play once for `--no-loop`, `loop: false`, `loop: 1`, or `loop: -1`), or `-loop N`.
        - Output muxer: `-f webp <outputFullPath>`.
      - `postProcess(outputFilePath, options)`: extracts `title` / `comment` using `m.slice('title='.length)` / `m.slice('comment='.length)` (preserving `=` in metadata strings), reads generated WebP, and calls `injectWebpMetadata(...)` so title and attribution/comment are reliably embedded (since FFmpeg's `webp` muxer ignores `-metadata` tags).
    - Register `WebpFormatGenerator` in `src/formats/registry.ts`.
    - Update `src/index.ts` CLI description to include `WebP`, and enforce `MAX_WEBP_DIMENSION` (`16383`) check or let FFmpeg/validator reject cleanly if exceeded.
    - Update `src/mcp.ts` `render_svg_to_video` schema: derive `format.enum` dynamically from `formatRegistry.getAll().map((g) => g.id)` (or `Object.keys(FORMAT_CAPABILITIES)`), update tool description, `transparent` description, `quality` description (noting `webp` defaults to lossy `85` and `100` enables lossless RGBA), and `loop` descriptions (`WebP, aPNG, GIF`).
  - **Web Studio Support (`web/src/utils/encoders/WebpEncoder.ts`, `web/src/utils/discoverFormats.ts`, `web/src/components/ConfigPanel.tsx`)**:
    - Implement `WebpFormat extends BaseFormat('webp')`:
      - `isSupported(resolution)`:
        - Returns `false` if `resolution.width > 16_383 || resolution.height > 16_383`.
        - SSR-guarded (`typeof OffscreenCanvas !== 'undefined'` or `typeof document !== 'undefined'`).
        - Caches a module-level `Promise<boolean>` browser capability probe: creates `OffscreenCanvas(1, 1)`, obtains `getContext('2d')` before `convertToBlob` (avoiding contextless `InvalidStateError`), calls `convertToBlob({ type: 'image/webp' })`, releases `canvas.width = canvas.height = 0` in `finally`, and verifies `blob.type === 'image/webp'` (automatically disabling WebP in `FormatSelector` on browsers that fall back to `image/png`, such as older Safari).
    - Implement `WebpEncoder implements VideoEncoder`:
      - `init(options, canvas)`: stores options and canvas reference (`OffscreenCanvas` in Dedicated Worker, `HTMLCanvasElement` in `MainThreadEncodingSession`). Tracks cumulative `targetMs` and `emittedMs` to prevent per-frame integer-ms rounding drift (`frameMs = Math.max(1, Math.round(targetMs) - emittedMs)`).
      - `addFrame(_timestampMs, durationMs)`: encodes the current canvas via `encodeCanvasToWebpBlob(canvas, 0.9)` (branching cleanly between `OffscreenCanvas.convertToBlob` and promisified `HTMLCanvasElement.toBlob`, rejecting if `blob === null || blob.type !== 'image/webp'`), extracts compact compressed bitstream chunks via `extractWebpFramePayload()`, enforces `MAX_WEBP_BUFFER_BYTES = 256 * 1024 * 1024` (256 MiB Worker heap cap), and stores `{ payload, durationMs }`.
      - `finalize()`: calls single-pass `muxAnimatedWebp(...)` with `loopCount: options.loop === false ? 1 : 0`, `backgroundColor`, `metadata`, `version: pkg.version`, and `sourceLabel`, clears frame references in `finally` to minimize peak Worker heap pressure, and returns `new Blob([buffer], { type: mimeType })`.
      - `cancel()`: releases buffered frames, `iccpChunk`, `canvas`, and `options`.
    - Register `new WebpFormat()` in `web/src/utils/discoverFormats.ts`.
    - Update `ConfigPanel.tsx` disabled loop tooltip (`WebP, aPNG, GIF`).
  - **Default Format Shift (`mp4` -> `webm`)**:
    - **Web Studio**:
      - `web/src/types/studio.ts`: set `DEFAULT_STUDIO_CONFIG.format = 'webm'` and `DEFAULT_SOURCE_STATE.fileName = 'animation.webm'`.
      - `web/src/components/ConfigPanel.tsx`: align fallback extension when `currentFormatInfo` is undefined to `.webm` (derived from `getFormatById(DEFAULT_STUDIO_CONFIG.format)?.extension ?? '.webm'`).
      - `web/tests/helpers/web-e2e.ts`: update `exportStudioVideo` default `format` to `'webm'` and always call `page.selectOption('#format', format)` when `format` is explicitly provided.
    - **CLI & MCP**:
      - Confirmed both currently default to `'mp4'` when opaque and `'webm'` when `--transparent` (`src/formats/registry.ts` lines 59–63 and `src/mcp.ts` line 191).
      - Update `CLIFormatRegistry.resolveFormatAndExtension(rawFormat, transparent)` in `src/formats/registry.ts` to default unconditionally to `'webm'` when `rawFormat` is omitted.
      - Update `src/mcp.ts` `render_svg_to_video` schema `format` description/default to `'webm'`.
    - **Test Alignment for `mp4` -> `webm` Default**:
      - Update `src/formats/registry.test.ts`, `tests/helpers/e2e.ts` (`getTestPaths` default `extension = '.webm'`), `tests/helpers/e2e.test.ts`, `tests/cli.spec.ts`, `tests/mcp.spec.ts`, `web/src/components/ConfigPanel.test.tsx`, `web/src/components/Studio.spec.tsx`, `web/tests/smoke.spec.ts`, and `web/tests/golden-path.spec.ts`.
  - **Testing Strategy for Animated WebP (`tests/helpers/e2e.ts`, `tests/cli.spec.ts`, `web/tests/*.spec.ts`)**:
    - Because `ffprobe-static` and `ffmpeg` (`webp_pipe`) cannot decode animated WebP (`ANIM`/`ANMF` chunks), `tests/helpers/e2e.ts` **must bypass `ffprobe`/`ffmpeg` when `filePath.endsWith('.webp')`**:
      - `getProbeMetadata`: parse `VP8X` dimensions/alpha flags and `XMP ` `<dc:title>` / `<dc:description>` tags directly from RIFF chunks.
      - `getFrameCount`: count `ANMF` chunks directly in the RIFF container.
      - `hasAlphaStream`: check `VP8X` alpha bit (`0x10`) or `ALPH` / `VP8L`-with-alpha chunks in the RIFF container.
      - In Web Studio Playwright tests (`rendering-transparency.spec.ts`, `metadata-integrity.spec.ts`), verify pixel colors and alpha transparency across frames directly via Chromium's native `ImageDecoder` (`new ImageDecoder({ data, type: 'image/webp' })`) on `http://localhost`!
      - In CLI integration tests (`tests/cli.spec.ts`), verify animated WebP structure (RIFF `VP8X` alpha/animation/XMP bits, `ANIM` loop count `0` vs `1`, `ANMF` frame count, `XMP ` title/comment) and single-frame `ANMF` pixel decoding (via `ImageDecoder` in headless Chromium or single-frame WebP extraction through `ffmpeg -i` on an extracted single-frame RIFF wrapper).
  - **Home Page Format List Synchronization, Styling & Documentation Guidelines**:
    - Update `docs/data/formats.json` to include all 7 supported output formats (`WebM`, `MP4`, `MKV`, `MOV`, `WebP`, `aPNG`, `GIF`), and update `web/scripts/generate-seo-data.ts` (`isFormatComparisonArray`) + `web/scripts/generate-seo-data.test.ts` to reject duplicate format entries and enforce 100% coverage of `FORMAT_CAPABILITIES`.
    - Update `web/src/index.scss` (light and dark mode `:root` / `[data-theme="dark"]` blocks), `web/src/components/SeoContent.scss`, and `web/src/components/LandingView.scss` with WCAG-compliant semantic color tokens (`--format-webp-bg`/`--format-webp-text`, `--format-mkv-bg`/`--format-mkv-text`, `--format-mov-bg`/`--format-mov-text`) and `.pill-webp` / `.pill-mkv` / `.pill-mov` / `.format-webp` / `.format-mkv` / `.format-mov` rules.
    - Update `web/src/components/LandingView.tsx`:
      - Render the "Supported Export Formats" pills from a `Record<FormatId, { subtitle: string }>` map keyed strictly by `FormatId` (`keyof typeof FORMAT_CAPABILITIES`) so all 7 formats (`WebM`, `MP4`, `MKV`, `MOV`, `WebP`, `aPNG`, `GIF`) are always rendered and compile-time checked against `FORMAT_CAPABILITIES`, and verify this in `LandingView.test.tsx` (also verifying `.studio-scroll-cue` visibility at 1280×720).
      - Update the "Alpha Channel Transparency" highlight text to reflect transparent formats (`WebM, MKV, MOV, WebP, aPNG, and GIF`).
    - Update `AGENTS.md` (Directive 6) and `CONTRIBUTING.md` (SEO & Metadata Audit Checklist) to explicitly require auditing and updating **both `docs/data/formats.json` and `web/src/components/LandingView.tsx`** (plus format badge tokens in `index.scss` / `LandingView.scss` / `SeoContent.scss`) whenever output formats are added or changed.
- **State Architecture & Source of Truth**:
  - Single source of truth for Web Studio defaults remains `DEFAULT_STUDIO_CONFIG` and `DEFAULT_SOURCE_STATE` in `web/src/types/studio.ts` consumed by `useStudioState`.
  - Single source of truth for output format metadata remains `FORMAT_CAPABILITIES` in `shared/formatCapabilities.ts` (`as const satisfies Record<string, FormatCapability>`).
  - Atomic reset contract preserved via `RESET_STUDIO` action.
- **UI, Interaction & Motion Budget**:
  - Layout stability: `LandingView` format pills wrap cleanly (`flex-wrap: wrap`) within the 1280×720 viewport fold without clipping `.studio-scroll-cue`; `ConfigPanel` Loop Animation toggle remains permanently mounted and disabled for non-looping formats (`!supportsLoop`), automatically enabling for `webp`.
  - Motion constraints: Zero unprompted `translateY` or `scale` hover transforms on format pills or controls.
  - CSS hygiene: Zero `!important`; use semantic CSS variables from `web/src/index.scss` across Light and Dark themes.
- **Security & Trust Boundaries**:
  - RIFF WebP parser (`shared/webpMuxer.ts`) enforces strict unsigned 32-bit chunk bounds (`buf.length >= 12`, `riffSize >= 4 && 8 + riffSize <= buf.length`, `offset + 8 <= end`, `chunkSize <= end - offset - 8`, `MAX_WEBP_CHUNKS = 100_000`, `totalBytes - 8 <= 0xFFFFFFFF`, `width/height <= 16_383`) before allocation or slicing.
  - XMP XML builder strips XML-disallowed C0 controls (`0x00–0x08`, `0x0B–0x0C`, `0x0E–0x1F`), `0x7F`, and lone UTF-16 surrogates, and XML-escapes `&`, `<`, `>`, `"`, `'` to prevent malformed XML or injection inside XMP payloads.
  - Web Worker `WebpEncoder` validates `blob.type === 'image/webp'`, enforces `MAX_WEBP_BUFFER_BYTES = 256 * 1024 * 1024`, caches `isSupported` probe cleanly, and releases all frame buffers in `finally` and `cancel()`.
  - CLI `WebpFormatGenerator` passes typed argument arrays to `spawn`/`execFileSync` (no shell interpolation) and updates `docs/SECURITY.md` with RIFF bounds, XMP sanitization, and Worker memory caps.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect (`2a91f391-3d28-4dd2-92fd-b11d3a45dfb5`)_

### 🎯 Architecture & Strategy Assessment

- Evaluated shared contract symmetry across `shared/formatCapabilities.ts`, CLI/MCP (`libwebp_anim` + `webp` muxer), Web Studio (`OffscreenCanvas.convertToBlob` + pure-TS RIFF muxer), homepage format synchronization (`LandingView.tsx`, `docs/data/formats.json`), and the `mp4` → `webm` default transition.
- Initial draft Verdict was **`🔴 Needs Revision`** due to 4 concrete blockers and 5 recommendations; all blockers and recommendations have been addressed directly in the Technical Strategy and Task List above (and recorded below).

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers (Resolved in Spec Revision)**:
  1. `HTMLCanvasElement` fallback compatibility (`toBlob` vs `convertToBlob`), `blob.type === 'image/webp'` verification, `getContext('2d')` before `convertToBlob` on probe canvas, cached probe `Promise<boolean>`, and `16,383` px WebP max dimension guard in `WebpEncoder.ts`.
  2. Missing light/dark CSS tokens (`--format-{webp,mkv,mov}-{bg,text}`) in `web/src/index.scss` and badge/pill rules in `SeoContent.scss` and `LandingView.scss`.
  3. RIFF WebP container spec details in `shared/webpMuxer.ts`: promoting `VP8 ` / `VP8L` to `VP8X` (keyframe dims + alpha flag), strict RIFF bounds + uint32 overflow guards + `XMP ` deduplication, throwing if no `VP8 `/`VP8L` chunk, and explicit `[B, G, R, A]` 4-byte writes in `ANIM`.
  4. Bypassing `ffprobe`/`ffmpeg` for `.webp` in `tests/helpers/e2e.ts` (since `ffprobe-static`/`ffmpeg` cannot decode `ANIM`/`ANMF` animated WebP), plus enumerating all `mp4` → `webm` default test updates (`smoke.spec.ts`, `golden-path.spec.ts`, `tests/helpers/e2e.test.ts`, `tests/cli.spec.ts`).
- **🟡 Recommendations (Incorporated in Spec Revision)**:
  1. Single-pass `XMP ` chunk assembly inside `muxAnimatedWebp()` and `MAX_WEBP_BUFFER_BYTES = 256 MiB` to avoid 3×–4× heap pressure in the Worker.
  2. Cumulative frame-duration rounding compensation (`targetMs` / `emittedMs`) in `WebpEncoder.addFrame()` to prevent +2% duration drift at 60fps.
  3. `as const satisfies Record<string, FormatCapability>` typing + `FormatId` union + duplicate/completeness validation in `generate-seo-data.ts` and `generate-seo-data.test.ts`.
  4. `ConfigPanel.tsx` loop tooltip `(WebP, aPNG, GIF)`, `src/mcp.ts` accurate `quality`/`loop`/`transparent` docs, `src/index.ts` description, `m.slice('comment='.length)` in `WebpFormatGenerator.postProcess`, and consistent attribution `<dc:description>` injection.
  5. `docs/SECURITY.md` audit for RIFF bounds/XMP/Worker caps, 1280×720 fold check for `.studio-scroll-cue`, `ConfigPanel.stories.tsx`, and `test:visual:update`.
- **💡 Suggestions (Incorporated)**:
  - Derive `src/mcp.ts` `format.enum` dynamically from `formatRegistry` / `FORMAT_CAPABILITIES`, wrap `<x:xmpmeta>` in `<?xpacket ...?>` markers (stripping `0x7F` & lone UTF-16 surrogates), and uniformly emit `VP8X` + `ANIM` + `ANMF` even for 1-frame exports.

### 🚦 Verdict

- **`🟡 Approved after Addressing Blockers`** (Initial review `2a91f391-3d28-4dd2-92fd-b11d3a45dfb5` returned `🔴 Needs Revision`; all 4 blockers and 5 recommendations have been incorporated into the spec prior to kickoff).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`2a91f391-3d28-4dd2-92fd-b11d3a45dfb5`)
  - [x] Address all `🔴 Blocker` findings in the spec
  - [x] Commit initial spec, push branch, and open PR (`gh pr create`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Shared Contracts & RIFF WebP Muxer/Metadata**
  - [x] Narrow `FORMAT_CAPABILITIES` (`as const satisfies`, `FormatId` union) and add `webp` capability definition in `shared/formatCapabilities.ts`; update `shared/formatCapabilities.test.ts`
  - [x] Implement pure TypeScript single-pass RIFF WebP muxer & XMP (`<?xpacket?>`) metadata injector in `shared/webpMuxer.ts` with strict bounds checks (`MAX_WEBP_DIMENSION`, `MAX_WEBP_CHUNKS`, uint32 overflow guard), `VP8 `/`VP8L` promotion, `[B, G, R, A]` `ANIM` encoding, and XML/control-char sanitization
  - [x] Add unit tests in `shared/webpMuxer.test.ts` covering alpha detection, `VP8X`/`ANIM`/`ANMF` chunk structure, loop counts (`0` vs `1`), `ICCP` deduplication, XMP metadata injection/XML escaping, `VP8`/`VP8L` promotion, and malformed RIFF rejection
- [x] **CLI & MCP Support + WebM Default**
  - [x] Implement `src/formats/generators/WebpFormatGenerator.ts` (`libwebp_anim`, `yuva420p`/`bgra` lossless at quality 100, `-loop`, `slice` metadata parsing + XMP post-processing)
  - [x] Register `WebpFormatGenerator` and update `resolveFormatAndExtension` default from `'mp4'` to `'webm'` in `src/formats/registry.ts`
  - [x] Update `src/index.ts` CLI description to include `WebP` and verify `--format webp` / `--quality` / `--loop` / `--no-loop` / `--transparent` / 16,383 px dimension bounds
  - [x] Update `src/mcp.ts` schema (dynamic `format.enum` including `'webp'`, default `'webm'`, updated tool, `transparent`, `quality`, and `loop` descriptions)
  - [x] Update `tests/helpers/e2e.ts` (bypass `ffprobe`/`ffmpeg` for `.webp` via RIFF inspection & default `extension = '.webm'`), `tests/helpers/e2e.test.ts`, `src/formats/registry.test.ts`, `src/utils/validateOptions.test.ts`, `tests/cli.spec.ts`, and `tests/mcp.spec.ts`
- [x] **Web Studio WebP Encoder & WebM Default**
  - [x] Implement `web/src/utils/encoders/WebpEncoder.ts` (`WebpEncoder` with `OffscreenCanvas.convertToBlob` + `HTMLCanvasElement.toBlob` fallback, `blob.type === 'image/webp'` check, cumulative duration drift fix, `256 MiB` buffer cap, single-pass `muxAnimatedWebp`; `WebpFormat` with `getContext('2d')` cached capability probe and `16,383` px cap)
  - [x] Register `WebpFormat` in `web/src/utils/discoverFormats.ts` and update `web/src/utils/discoverFormats.test.ts`
  - [x] Update `DEFAULT_STUDIO_CONFIG.format` and `DEFAULT_SOURCE_STATE.fileName` to `'webm'` in `web/src/types/studio.ts`, fallback extension and loop tooltip `(WebP, aPNG, GIF)` in `web/src/components/ConfigPanel.tsx`
  - [x] Add unit tests in `web/src/utils/encoders/WebpEncoder.test.ts`
  - [x] Update existing unit, Storybook & E2E tests (`ConfigPanel.test.tsx`, `ConfigPanel.stories.tsx`, `Studio.spec.tsx`, `web/tests/helpers/web-e2e.ts`, `web/tests/smoke.spec.ts`, `web/tests/golden-path.spec.ts`, `web/tests/rendering-transparency.spec.ts`, `web/tests/metadata-integrity.spec.ts`) to cover WebP transparency/metadata/looping (via `ImageDecoder`) and WebM default
- [x] **Home Page Format List, Styling & Documentation Guidelines**
  - [x] Update `docs/data/formats.json` to include all 7 formats (`WebM`, `MP4`, `MKV`, `MOV`, `WebP`, `aPNG`, `GIF`), enforce uniqueness & completeness in `web/scripts/generate-seo-data.ts`, and update `web/scripts/generate-seo-data.test.ts`
  - [x] Add semantic light/dark CSS tokens (`--format-{webp,mkv,mov}-{bg,text}`) in `web/src/index.scss` and badge/pill rules in `SeoContent.scss` and `LandingView.scss`
  - [x] Update `web/src/components/LandingView.tsx` (keyed by `FormatId` against `FORMAT_CAPABILITIES`, updated alpha highlight text) and `LandingView.test.tsx` (assert all `FORMAT_CAPABILITIES` formats rendered & 1280×720 fold check); update visual baselines via `npm run test:visual:update -w web` if needed
  - [x] Add explicit format-list sync reminder (`LandingView.tsx`, `docs/data/formats.json`, and format CSS tokens) to `AGENTS.md` and `CONTRIBUTING.md`
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `README.md` (top-level capabilities under "🌟 Why SVG to Video?", CLI & Web quickstarts) & `docs/ARCHITECTURE.md`
  - [x] Update `docs/CLI.md`, `docs/MCP.md`, `docs/FAQ.md`, and `skills/svg-to-video/SKILL.md`
  - [x] Update `docs/SECURITY.md` (RIFF chunk bounds, XMP XML sanitization, Worker `256 MiB` buffer cap) and audit `docs/ANALYTICS.md`
  - [x] Update `web/src/app/layout.tsx` (`title`, `keywords`, `jsonLd.featureList`), `web/src/components/SeoFallback.tsx`, and `web/public/llms.txt`
  - [x] Update `package.json`, `web/package.json`, and `mcp.json` (if within 100-char MCP description limit)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (`DEFAULT_STUDIO_CONFIG`, atomic reset, no loose duplicate setters)
  - [x] CSS hygiene verified (zero `!important`, semantic variables across light & dark themes)
  - [x] UI stability & motion verified (no layout shifting, `.studio-scroll-cue` visible within 1280×720 fold, no unprompted hover transforms)
  - [x] Full verification suite passing (`npm run check`)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent adversarial security review(s) (CLI/Core & Web Studio)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit` (root + `shared/` + `web/`, including `webpMuxer.test.ts`, `WebpEncoder.test.ts`, `formatCapabilities.test.ts`, `registry.test.ts`, `generate-seo-data.test.ts`, `LandingView.test.tsx`)
- [x] CLI & MCP Integration Tests: `npm run test:cli` and `npm run test:mcp` (verifying animated transparent WebP output, RIFF `VP8X`/`ANIM`/`ANMF`/`XMP ` structure, loop/quality flags, and WebM default)
- [x] Web Studio E2E & Visual Tests: `npm run test:web -w web` (verifying WebP transparency via Chromium `ImageDecoder`, XMP metadata integrity, and WebM default), `npm run test:storybook:all -w web`, `npm run test:visual -w web`
- [x] Build & Lint: `npm run check:fast`, `npm run build`, `npm run build -w web`, `npm run test:pack`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect (`36467d2a-beef-4e49-9ef0-a134485dc2e1`)_

- **`🔴 Action Required` (Resolved)**:
  1. Remove untracked auto-generated `web/AGENTS.md` (`next build` / `next dev` artifact) prior to staging/commit.
- **`🟡 Recommendations` (Resolved)**:
  1. Synced `docs/data/hero.json` tagline (`WebM, MP4, MKV, MOV, WebP, aPNG, or GIF`) and regenerated `web/src/generated/seoDocumentation.json`.
  2. Updated `docs/ARCHITECTURE.md` `postProcess` section to document `WebpFormatGenerator` (`injectWebpMetadata`).
  3. Added strict `ANMF` subchunk bounds checking in `parseWebpInfo` and `Number.isFinite(frame.durationMs)` validation in `muxAnimatedWebp` (`shared/webpMuxer.ts`).
  4. Updated spec checkboxes and transitioned status to `🟡 To be reviewed`.
- **`💡 Suggestions` (Applied)**:
  - Switched `web/scripts/generate-seo-data.ts` format check to `!Object.hasOwn(FORMAT_CAPABILITIES, key)` and wrapped `muxAnimatedWebp` in `try ... finally` inside `WebpEncoder.finalize()`.
- **Verdict**: **`🟢 Ready for Human Review`** _(initial verdict `🔴 Action Required` solely due to untracked `web/AGENTS.md`; all required and recommended items resolved and verified)._

## 🛡️ Subagent Security Review

### 1. CLI, MCP & Shared Core Security Audit

_Reviewed by: CLI & Core Security Auditor (`babe4c30-2e71-4410-a2d2-ed2a1ebfe5f7`)_

- **`🔴 Critical / High`**: None.
- **`🟠 Medium` (Resolved & Tested)**:
  1. Enforced strict `ANMF` subchunk boundary, `ALPH` (`>= 1` byte), `VP8L` (`>= 5` bytes), and hoisted `DataView` bounds in `parseWebpInfo` (`shared/webpMuxer.ts`).
  2. Enforced `1..MAX_WEBP_DIMENSION` (`16,383`) & 10-byte `VP8X` validation across `parseWebpInfo` and `injectWebpMetadata` (existing `VP8X` + promotion paths), and validated `VP8 ` keyframe headers & single-bitstream uniqueness in `extractWebpFramePayload` (`shared/webpMuxer.ts`), covered by `shared/webpMuxer.test.ts`.
- **`🟡 Low / Hardening` (Applied where in scope)**:
  - Added `U+FFFE`/`U+FFFF` XML noncharacter stripping, bounded XMP metadata text & O(N) `indexOf` XMP parsing (`shared/webpMuxer.ts`), explicit `inputFilePath`/`svgFilePath` hosted check (`src/mcp.ts`), and `50 MiB` raw-file pre-Base64 wording precision in `docs/SECURITY.md`. Remaining strict primitive coercion improvements for pre-existing CLI/MCP flags noted as follow-up hardening.
- **Verdict**: **`🟡 Approved with Hardening Recommendations`** _(both `🟠 Medium` findings resolved and verified via unit, CLI WebP, and MCP tests)._

### 2. Web Studio & SEO Build Pipeline Security Audit

_Reviewed by: Web Studio Security Auditor (`24f58a6f-09e2-4c8b-95f5-7f378cc8c7f9`)_

- **`🔴 Critical / High`**: None.
- **`🟠 Medium` (Resolved & Tested)**:
  1. Refactored `muxAnimatedWebp()` (`shared/webpMuxer.ts`) to pre-compute exact container byte size and write `VP8X`/`ICCP`/`ANIM`/`ANMF`/`XMP ` directly into a single pre-sized `Uint8Array`, eliminating ~3× intermediate heap amplification in the Dedicated Encoding Worker.
- **`🟡 Low / Hardening` (Applied where in scope)**:
  - Enforced `Number.isInteger` dimension validation in `WebpEncoder.init` and `WebpFormat.isSupported`, `Number.isFinite(durationMs) && durationMs > 0` in `WebpEncoder.addFrame`, `ANMF` framing + `ICCP` accounting against `MAX_WEBP_BUFFER_BYTES`, and safe `mimeType || 'image/webp'` fallback (`web/src/utils/encoders/WebpEncoder.ts`). Pre-existing UI input bounds (`duration`/`hold`/`maxLength`) and Markdown link scheme checks noted as out-of-scope hardening suggestions.
- **Verdict**: **`🟡 Approved with Hardening Recommendations`** _(the `🟠 Medium` memory amplification finding and all `WebpEncoder` hardening items resolved and verified via unit and Playwright E2E tests)._

## 📝 Change Log

- 2026-12-13: Initial spec drafted by Antigravity.
- 2026-12-13: Updated spec to resolve all 4 blockers and incorporate recommendations from Subagent Spec Review (`2a91f391-3d28-4dd2-92fd-b11d3a45dfb5`).
- 2026-12-13: PR #308 created and developer kickoff approved (`🟠 Pending` ➔ `🔵 In Progress`).
- 2026-12-13: Implementation, documentation/SEO/security pre-flight, independent PR & security reviews, and post-remediation verification completed (`🔵 In Progress` ➔ `🟡 To be reviewed`).
- 2026-12-13: Addressed all 6 PR review comments one-by-one (`e9a5929`), formalized threaded PR reply requirements (`84da104`), bumped version to `0.49.0`, and archived spec on developer approval (`🟡 To be reviewed` ➔ `🟢 Completed`).
