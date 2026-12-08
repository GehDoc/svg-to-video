# Spec: dotLottie (.lottie) & Telegram Sticker (.tgs) Support (Web Studio, CLI & MCP)

**GitHub Issue**: None — Part of [Multi-Format Input Roadmap](./multi-format-input-roadmap.md) (PR 5 of 5)
**Status**: 🟢 Completed

## 🎯 Objective

Extend `svg-to-video` across **Web Studio**, **CLI**, and **MCP** to natively accept, validate, probe, preview, and convert **dotLottie (`.lottie` ZIP containers, v1 & v2)** and **Telegram Animated Stickers (`.tgs` gzipped Lottie JSON)** alongside `.svg` and `.json`, reusing the sandboxed `lottie_light_canvas` rendering pipeline with hardened decompression, path-traversal, and asset SSRF guardrails.

## 🛠 Technical Strategy

- **Core Technologies**: `fflate` (pure-JS zero-dependency streaming gzip/ZIP decompression running synchronously in both Node.js and browser without bundler polyfills), `lottie-web/build/player/lottie_light_canvas`, TypeScript, React 19, Dedicated Encoding Worker, Puppeteer, MCP SDK, Next.js static export.
- **Key Dependencies**: Add `fflate` to root `package.json` and `web/package.json` (synchronizing `package-lock.json`); inspect `tests/pack.spec.ts` to verify npm distribution manifest cleanly includes only intended runtime files.
- **Architecture**:
  - **Shared Hardened Container Unpacker (`shared/inputFormats/lottieContainer.ts`)**:
    - Declare single-source safety limits (`MAX_COMPRESSED_BYTES = 25 MiB`, `MAX_DECOMPRESSED_TGS_BYTES = 16 MiB`, `MAX_ZIP_ENTRIES = 256`, `MAX_ZIP_ENTRY_BYTES = 16 MiB`, `MAX_ZIP_TOTAL_BYTES = 32 MiB`) and reduce chunked streaming slices (`STREAM_CHUNK_BYTES = 4096`) to defeat gzip/zip bombs and minimize transient `fflate` decompression heap amplification.
    - Tighten raster magic-byte verification (`detectSafeRasterMime`) for BMP DIB header validation and 4-byte aligned ISOBMFF `avif`/`avis` brand checks.
  - **Shared Lottie Validator (`shared/inputFormats/providers/LottieInputProvider.ts`)**:
    - Strictly allowlist `fonts.list[].fFamily` (`/^[A-Za-z0-9 _.,-]+$/`, max 128 chars), validate `fStyle`/`fClass`/`fName`/`fOrigin`/`origin` types, block external font origins (`'g'`/`'t'`/`1`/`2`) when `fPath` is non-empty, and restrict data URI whitespace to ASCII `[ \t\r\n]` to defeat main-origin CSS injection into `FontManager.addFonts()` (`document.body`).
    - Enforce `w`/`h` rounding `>= 1`, total pixel budget (`LOTTIE_MAX_PIXELS = 7680 * 4320`), `fr >= LOTTIE_MIN_FPS (0.01)`, max intrinsic duration (`LOTTIE_MAX_DURATION_SECONDS = 3600`), non-empty `segments` rejection, non-object layer rejection, image `asset.w`/`h` bounds, non-precomp non-empty raster `p` requirement, Footage (`t: 3`) rejection, text box width (`sz[0] > 0` when text is non-empty) infinite-loop guard, bounded AST nesting depth (`128`), precomposition cycle detection, repeater copy caps (`1000`), and track-matte count caps (`128`).
  - **CLI & MCP Hardening (`src/`)**:
    - `LottieCLIStrategy.ts`: Inject strict Puppeteer `<meta>` CSP (`default-src 'none'; script-src 'unsafe-inline'; img-src data:; style-src 'unsafe-inline'; font-src data:`), pass `autoloadSegments: false`, and allow `SAFE_FONT_DATA_URI_RE` in `setRequestInterception(true)` alongside `SAFE_RASTER_DATA_URI_RE`.
    - `validateOptions.ts` & `src/index.ts`: Validate `--scale` (`0 < scale <= 4`), `--fps` (`1 <= fps <= 240`), `--duration` (`<= 3600`), post-scaling output dimensions against `MAX_DIMENSION_PIXELS` (`7680`) and pixel/frame budgets, `fs.statSync` file size bounds before `fs.readFileSync`, and bounded `ffmpegStderr`.
    - `src/mcp.ts` & `src/utils/logger.ts`: Enforce hosted payload byte limits _before_ `detectInlineInputProvider()` (`JSON.parse`), stat `inputFilePath` before reading, tighten `isLoggerJsonOutput`, replace synchronous `execFileSync` with bounded-timeout async `execFile`, skip unused `JSDOM` allocation for Lottie, and cap inline Base64 response media size.
  - **Web Studio Hardening (`web/`)**:
    - Add Content-Security-Policy `<meta>` in `web/src/app/layout.tsx`, `autoloadSegments: false` + synchronous-load / generation guards in `LottieEngine.ts` + `LottieSamplePreview.tsx`, file size caps (`MAX_WEB_INPUT_BYTES`) + magic-byte prefix sniffing before `FileReader` in `ConfigPanel.tsx`/`inputFiles.ts`, `{ maxPayloadBytes }` in `Studio.tsx`, pixel/dimension caps in `useRenderer.ts`, hash/length `previewKey` in `useViewportPreview.ts`, and `URL.revokeObjectURL` cleanup.
  - _(Original Container Spec Details Preserved)_:
    - **`decompressGzipBounded(bytes, limitBytes)`**: Feeds `fflate.Gunzip` in bounded 4 KiB chunks (`last = true` on the final chunk to enforce CRC32/ISIZE and reject truncated/trailing-corrupt streams), throwing immediately inside `ondata` when `totalBytes > limitBytes`, and decoding UTF-8 via `TextDecoder('utf-8', { fatal: true })`.
    - **`extractZipEntriesBounded(bytes, limits)`**: Checks PKZIP magic bytes, validates `entryCount <= MAX_ZIP_ENTRIES` and `file.compression === 0 || file.compression === 8` (rejecting encrypted/unsupported methods) _before_ `file.start()`, ignores untrusted ZIP header `originalSize` values by enforcing per-entry and cumulative byte caps inside `file.ondata`, normalizes POSIX entry paths strictly (rejecting `..`, leading `/`, `\`, null bytes, and duplicate paths), and rejects corrupt/truncated streams.
    - **dotLottie v1 & v2 Resolution (`unpackDotLottie(bytes, options?)`)**:
      - Supports `{ inlineAssets?: boolean; maxPayloadBytes?: number }` + `WeakMap<InputBinaryData, ...>` memoization so repeated `canHandle` / `validate` / `probe` / render calls on immutable binary buffers avoid redundant decompression and multi-MB Base64 asset encoding when only dimensions/timing (`inlineAssets: false`) are needed.
      - Sanitizes `manifest.json` `activeAnimationId` and `animations[].id` strictly against path traversal (`/`, `\`, `..`) before resolving v1 (`animations/{id}.json`) or v2 (`a/{id}.json` + `animations/{id}.json`), falling back cleanly to a single animation JSON entry when `manifest.json` is omitted/minimal and emitting a non-fatal warning if multiple animations exist.
      - Handles `assets[]` safely: leaves precomposition entries (`layers` array without `p`/`u`) intact, accepts already-embedded `SAFE_RASTER_DATA_URI_RE` data URIs (`u: ""`, `e: 1`), maps local relative image entries (`images/<p>`, `i/<p>`, `<normalized u>/<p>`) inside the ZIP, verifies safe raster magic bytes regardless of file extension (`png`, `jpeg`/`jpg`, `webp`, `gif`, `bmp`, `avif`), rejects `svg`/HTML/XML/executable payloads or external URLs (`http(s):`, `file:`, `ftp:`, `//`), and Base64-encodes bytes via `Buffer` in Node or binary chunk concatenation followed by a single `btoa(chunks.join(''))` in browser, then validates assembled JSON through `LottieInputProvider`.
    - **`.tgs` Unpacker (`unpackTgs(bytes, maxPayloadBytes?)`)**: Decompresses `.tgs` gzip payload cleanly into raw Lottie JSON string.
    - **`resolveLottieJsonData(source: InputSource): string`**: Unified synchronous helper consumed by `LottieCLIStrategy`, `LottieEngine`, and `LottieSamplePreview` to obtain the canonical Lottie JSON string from `'lottie-json'`, `'dotlottie'`, or `'tgs'` sources identically without duplicating unpack logic.
  - **Input Format Providers (`shared/inputFormats/`)**:
    - **`DotLottieInputProvider` (`shared/inputFormats/providers/DotLottieInputProvider.ts`)**:
      - `id: 'dotlottie'`, `label: 'dotLottie'`, `extensions: ['.lottie']`, `mimeTypes: ['application/x-dotlottie', 'application/zip', 'application/x-zip-compressed']`, `isBinary: true`, `supportsCaptureMethod: false`, `supportsLivePreview: true`, `hasNativeFps: true`, `defaultTelemetryCaptureMethod: 'canvas'`.
      - `canHandle(meta)`: Matches `.lottie` extension (handling `.lottie` without conflating `.lottie.json` since `canHandle` checks trailing extension) or explicit `application/x-dotlottie`; when only `contentSample` bytes exist with generic `.zip`/empty name, inspects ZIP signature (`PK\x03\x04`) and lightweight header/entry verification (`manifest.json` / Lottie markers) so ordinary non-Lottie ZIP archives are rejected cleanly.
      - `validate` & `probe`: Enforces `context?.maxPayloadBytes`, unpacks via `unpackDotLottie`, delegates full Lottie validation & timing/dimension probing to `LottieInputProvider` (forwarding non-fatal bundle/expression warnings).
    - **`TgsInputProvider` (`shared/inputFormats/providers/TgsInputProvider.ts`)**:
      - `id: 'tgs'`, `label: 'TGS'`, `extensions: ['.tgs']`, `mimeTypes: ['application/x-tgs', 'application/gzip', 'application/x-gzip']`, `isBinary: true`, `supportsCaptureMethod: false`, `supportsLivePreview: true`, `hasNativeFps: true`, `defaultTelemetryCaptureMethod: 'canvas'`.
      - `canHandle(meta)`: Matches `.tgs` / `application/x-tgs`, or when ambiguous/gzip MIME with binary `contentSample`, checks gzip magic (`0x1f 0x8b`) and verifies inflated JSON passes Lottie shape check.
      - `validate` & `probe`: Enforces `context?.maxPayloadBytes`, unpacks via `unpackTgs`, delegates full Lottie validation & probing to `LottieInputProvider`.
    - Register both providers in `createDefaultInputFormatRegistry()` (`shared/inputFormats/registry.ts`) and export from `shared/inputFormats/index.ts`. Verify `InputFormatRegistry.detect` priority keeps `.lottie.json` routed to `lottie-json` and `.lottie` routed to `dotlottie`.
  - **CLI & Rendering Reuse (`src/inputs/`)**:
    - Preserve `CLIRendererStrategy.formatId: string` contract (`src/inputs/types.ts`, `src/inputs/registry.test.ts`): parameterize `LottieCLIStrategy` (`constructor(readonly formatId: string = 'lottie-json')`) to register `'lottie-json'`, `'dotlottie'`, and `'tgs'` in `CLIInputStrategyRegistry.registerDefaults()`, resolving JSON via `resolveLottieJsonData(source)` and passing UTF-8 JSON to `lottie_light_canvas` with `setRequestInterception(true)` still enabled.
    - Avoid redundant buffer copying (`new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength)`) in `src/index.ts` and `src/mcp.ts`.
    - Update `detectCliInputProvider` in `src/inputs/registry.ts`: because ZIP EOCD sits at EOF and `.tgs` JSON shape sniffing needs complete JSON, pass `rawBuffer.subarray(0, MAX_COMPRESSED_BYTES)` (up to `MAX_COMPRESSED_BYTES`) instead of a 512-byte prefix whenever ZIP (`0x50 0x4b`) or Gzip (`0x1f 0x8b`) magic bytes are detected on extensionless/ambiguous files.
  - **MCP Server Parameter Strategy — Option 2: File Path Native + Text Inline (`src/mcp.ts` & `mcp.json`)**:
    - **`inputFilePath` / `svgFilePath` (local stdio mode)**: Natively supports `.svg`, `.json`, `.lottie`, and `.tgs` file paths in both `inspect_svg_animation` and `render_svg_to_video` (`fs.readFileSync` -> `detectCliInputProvider` -> zero-copy `Uint8Array` passed directly to `provider.validate`/`probe` and `src/index.ts`). Include non-empty `warnings` in `inspect_svg_animation` JSON output when present.
    - **`inputContent` / `svgContent` (inline & `MCP_HOSTED=true`)**: Kept strictly UTF-8 text (SVG XML or Lottie JSON) with **no** Base64 binary decoding in `src/mcp.ts`, preserving hosted safety against pre-decode Base64 DoS and keeping the JSON-RPC schema clean.
    - **Explicit LLM Guidance**:
      - Parameter descriptions (`INPUT_FILE_PATH_PARAM`, `INPUT_CONTENT_PARAM`), `docs/MCP.md`, and `skills/svg-to-video/SKILL.md` state clearly: use `inputFilePath` for `.lottie`/`.tgs` in local mode, or extract/decompress the inner Lottie JSON string first (`gzip -dc sticker.tgs` for `.tgs`, or extracting `animations/*.json` / `a/*.json` from `.lottie` ZIP) before passing UTF-8 JSON to `inputContent` in hosted/inline-only mode.
      - Update `detectInlineInputProvider` so any archive/binary signature (`PK\x03\x04`, `\x1f\x8b`, `UEsDB`, `H4sI`, or `data:application/...;base64,...`) passed to `inputContent` never falls back to `'svg'` and instead returns a clear, LLM-actionable error instructing either `inputFilePath` (local mode) or extracting the inner Lottie JSON string (`hosted`/inline mode).
    - **Manifest (`mcp.json`)**: Keep description `<= 100` chars (`"Convert animated SVG (CSS/SMIL) and Lottie (.json/.lottie/.tgs) to video or image."` — 84 chars; note inline hosted MCP uses `.json` while local CLI/MCP accepts `.lottie`/`.tgs` files).
  - **Web Studio Reuse (`web/src/`)**:
    - Register `dotlottie` (`badgeLabel: 'DOTLOTTIE'`, `testId: 'lottie-renderer'`) and `tgs` (`badgeLabel: 'TGS'`, `testId: 'lottie-renderer'`) adapters in `web/src/inputs/registry.ts`, both backed by `LottieRenderer` and `LottieSamplePreview`.
    - Extend `UseViewportPreviewOptions` (`web/src/hooks/useViewportPreview.ts`) with `formatIds?: readonly string[]` (falling back to `formatId`) so `LottieRenderer` (`LottieRenderer/index.tsx`) accepts `['lottie-json', 'dotlottie', 'tgs']`, remove the `typeof inputSource.data !== 'string'` restriction, and compute binary-safe `previewKey`s using `WeakMap<InputBinaryData, number>` object identity + `formatId` + `byteLength` + `width` + `height` (never `${inputSource.data}`).
    - Add optional `formatId?: string` to `SamplePreviewProps` (`web/src/inputs/types.ts`), pass `formatId={sample.formatId}` in `SampleCard.tsx`, and update `LottieSamplePreview.tsx` + `LottieEngine.ts` to unpack via `resolveLottieJsonData({ formatId, data })`.
    - Update strict registry/UI/pack/SEO contracts: `shared/inputFormats/registry.test.ts` (4 capabilities), `tests/pack.spec.ts` (`REQUIRED_FILES` + count `44`), `web/src/utils/inputFiles.test.ts`, `web/src/components/Dropzone.test.tsx`, and `web/scripts/generate-seo-data.ts` (add explicit `.lottie` / `dotlottie` and `.tgs` / `telegram` tab branches _before_ the generic `'lottie'` branch, plus updated `tagline`).
- **State Architecture & Source of Truth**:
  - `inputFormatRegistry` (`shared/inputFormats/registry.ts`) remains the single source of truth for extensions, MIME types, `isBinary`, `supportsCaptureMethod`, `hasNativeFps`, and labels; `webInputRegistry` (`web/src/inputs/registry.ts`) remains the single Web adapter lookup covered by `registry.test.ts` parity assertions.
  - Binary uploads use existing `useStudioState` (`LOAD_SOURCE` + atomic `RESET_STUDIO`) with zero new mutable flags or parallel state stores.
- **UI, Interaction & Motion Budget**:
  - No layout-shifting DOM mounts or hover transforms; `Dropzone`, `SampleCard`, and `RendererMonitor` preserve existing deterministic layouts, CSS custom properties, and zero `!important` rules.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect (`609fb362-21b7-41d8-bcfa-551acd018173`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed `shared/inputFormats/lottieContainer.ts` + dedicated `DotLottieInputProvider` / `TgsInputProvider` + `lottie_light_canvas` reuse fits `InputFormatRegistry`, `CLIInputStrategyRegistry`, and `webInputRegistry` cleanly. Cross-checking against disk files caught 4 integration/security blindspots (Blockers) and 4 structural/contract recommendations — all resolved in the Technical Strategy & Task List above.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blockers** _(All Resolved in Spec)_:
  1. `useViewportPreview.ts:52-63` & `LottieRenderer/index.tsx:18-24`: Updated spec to support `formatIds` (`['lottie-json', 'dotlottie', 'tgs']`), remove `typeof data !== 'string'` guard, and fingerprint binary payloads safely without `[object ArrayBuffer]` collisions.
  2. `SamplePreviewProps` (`web/src/inputs/types.ts:13-16`) & `SampleCard.tsx:25`: Added optional `formatId?: string` so `LottieSamplePreview` can call `resolveLottieJsonData`.
  3. `src/mcp.ts`: Simplified per maintainer Option 2 choice — `.lottie` and `.tgs` are natively supported via `inputFilePath` (local mode), while `inputContent` stays UTF-8 text (`SVG` / `Lottie JSON`) with LLM extraction guidance in schemas, `SKILL.md`, and archive error messages (removing `'svg'` fallback on archive signatures and Base64 decoding risk).
  4. `detectCliInputProvider` (`src/inputs/registry.ts:24-35`): Changed sniff slice for ZIP/Gzip magic bytes to `rawBuffer.subarray(0, MAX_COMPRESSED_BYTES)` so EOCD/JSON sniffing never truncates valid archives.
- 🟡 **Recommendations** _(Adopted in Spec)_:
  1. Preserve `CLIRendererStrategy.formatId: string` contract (`src/inputs/types.ts:12`, `src/inputs/registry.test.ts:20`) by parameterizing `LottieCLIStrategy` constructor.
  2. Add `{ inlineAssets: false }` + `WeakMap<InputBinaryData, ...>` memoization in `lottieContainer.ts` to avoid 3x–4x redundant decompression and image Base64 allocation across `validate`/`probe`/render.
  3. Enforce strict `fflate.Gunzip` chunked streaming CRC checks, pre-`file.start()` ZIP entry/compression checks (`0`/`8`), manifest ID traversal sanitization, precomposition preservation, and modulo-3-aligned `btoa` encoding.
  4. Account for exact contract updates in `tests/pack.spec.ts` (44 files), `shared/inputFormats/registry.test.ts` (4 capabilities), `web/src/utils/inputFiles.test.ts`, `web/src/components/Dropzone.test.tsx`, and `web/scripts/generate-seo-data.ts` tab labels.
- 💡 **Suggestions** _(Adopted in Spec)_:
  1. Surface non-fatal `validation.warnings` in MCP `inspect_svg_animation`, use zero-copy `Buffer` `Uint8Array` views, and document `dotlottie`/`tgs` bounds in `docs/SECURITY.md` & `docs/ANALYTICS.md`.

### 🚦 Verdict

- 🟢 Approved (all 4 blockers resolved in the spec; recommendations and suggestions incorporated)

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Commit initial spec, push branch, and open PR (`gh pr create` — PR #301)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Infrastructure & Dependencies**
  - [x] Add `fflate` to root `package.json`, `web/package.json`, and `package-lock.json` (`npm install`); verify `npm run test:pack`
  - [x] Create bounded fixture `.lottie` and `.tgs` samples in `tests/fixtures/` (plus programmatic v1/v2 embedded raster fixtures in unit tests)
- [x] **Shared Format Providers & Hardened Container Unpacker (`shared/inputFormats/`)**
  - [x] Implement `shared/inputFormats/lottieContainer.ts` (streaming size-capped gzip/ZIP extraction, traversal rejection, dotLottie v1/v2 manifest & safe raster data-URI inlining, `.svg` asset rejection, `resolveLottieJsonData`)
  - [x] Implement `DotLottieInputProvider` and `TgsInputProvider`, register in `shared/inputFormats/registry.ts`, and export in `shared/inputFormats/index.ts`
  - [x] Add thorough unit tests (`lottieContainer.test.ts`, `DotLottieInputProvider.test.ts`, `TgsInputProvider.test.ts`, `registry.test.ts`) covering v1/v2 dotLottie, embedded PNG assets, `.tgs`, zip-bomb/gzip-bomb size caps, path traversal (`../`), blocked `.svg` / `http:` assets, and `.lottie.json` vs `.lottie` precedence
- [x] **CLI & MCP Integration (`src/`)**
  - [x] Register `'dotlottie'` and `'tgs'` in `CLIInputStrategyRegistry` (`src/inputs/registry.ts`) using `LottieCLIStrategy` + `resolveLottieJsonData`, and widen binary archive magic-byte sniffing in `detectCliInputProvider`
  - [x] Support `.lottie` & `.tgs` file paths natively via `inputFilePath` in `src/mcp.ts`, keep `inputContent` strict UTF-8 text with explicit LLM extraction guidance in schemas/`SKILL.md`/runtime errors, and surface non-fatal `warnings` in `inspect_svg_animation`
  - [x] Add CLI (`tests/cli.spec.ts`) and MCP (`tests/mcp.spec.ts`) integration tests verifying `.lottie` and `.tgs` conversion, `inspect_svg_animation` (`inputFormat`, `nativeFps`, `warnings`), actionable inline archive guidance errors, and security rejection of malicious archives
- [x] **Web Studio Integration (`web/`)**
  - [x] Register `'dotlottie'` and `'tgs'` in `web/src/inputs/registry.ts` and generalize `LottieEngine` (`LottieEngine.ts`), `LottieSamplePreview.tsx`, and `useViewportPreview.ts` cleanly for binary `InputSource` payloads
  - [x] Verify binary `ConfigPanel` / `Dropzone` / `Studio` handling (`ArrayBuffer` / `Uint8Array`), `sourceLabel` attribution, and Playwright E2E coverage (`web/tests/golden-path.spec.ts`) uploading real `.lottie` and `.tgs` files
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `README.md`, `docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, `docs/FAQ.md`, `skills/svg-to-video/SKILL.md`, and `web/public/llms.txt`
  - [x] Update `mcp.json`, `package.json` (`description` & `keywords`), `web/package.json`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/scripts/generate-seo-data.ts` (distinct `.lottie` / `.tgs` CLI tab matchers & `tagline`), and regenerated `web/src/data/seoDocumentation.json`
  - [x] Update strict manifest/registry assertions (`tests/pack.spec.ts`, `shared/inputFormats/registry.test.ts`, `web/src/utils/inputFiles.test.ts`, `web/src/components/Dropzone.test.tsx`)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity, CSS hygiene, UI stability, and resource cleanup (`ImageBitmap.close()`, Puppeteer, temp dirs) verified
  - [x] Full verification suite passing cleanly after final edit
- [x] **External Security Audit Hardening (`🔴` / `🟠` CLI, Core & Web Studio)**
  - [x] Shared Core & CLI/MCP: `fonts.list` `fFamily` CSS-injection allowlist, `segments`/asset/text-box/repeater/precomp-cycle/depth DoS guards, `4 KiB` chunked decompression + tighter BMP/AVIF magic checks, `LottieCLIStrategy` CSP + font interception alignment, `validateOptions`/`src/index.ts` scale/fps/dimension/stat caps (`page.addScriptTag` compositing without `new Function`), and `src/mcp.ts` pre-parse byte cap + async `execFile` timeout
  - [x] Web Studio: CSP `<meta>` in `layout.tsx`, pre-read file size caps + prefix sniffing, `Studio.tsx` `maxPayloadBytes`, `LottieEngine.ts` & `LottieSamplePreview.tsx` `autoloadSegments: false` + load-generation/error/bounds guards, `useRenderer.ts` pixel budget, `URL.revokeObjectURL` cleanup, and `docs/SECURITY.md` update
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security reviews below (CLI/Core + Web Studio) and resolve all `🔴` / `🟠` findings
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Fast Quality Check: `npm run check:fast`
- [x] Unit Tests: `npm run test:unit` (Shared unpacker/providers, CLI strategies, Web inputs/engines/components)
- [x] Pack, CLI & MCP Integration Tests: `npm run test:pack && npm run test:cli && npm run test:mcp`
- [x] Production Build, Storybook, Visual & E2E: `NODE_ENV=production npm run build -w web && npm run test:storybook -w web && npm run test:visual -w web && npx playwright test --config=web/playwright.config.ts --workers=1 --reporter=list`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect (`28a6dffa-6e08-458d-9207-648621fc55c8`, full `git diff main` audit)_

### 🎯 Scope & Diff Verification

- Audited the full diff against `main` (`fflate`, `shared/inputFormats/lottieContainer.ts`, `DotLottieInputProvider.ts`, `TgsInputProvider.ts`, `src/inputs/`, `src/index.ts`, `src/mcp.ts`, `web/src/hooks/useViewportPreview.ts`, `web/src/components/LottieRenderer/`, `web/src/inputs/`, `SampleCard.tsx`, docs, SEO metadata, and unit/CLI/MCP/E2E tests). Confirmed strict scope adherence, zero debug `console.*` leaks, zero `!important` or inline CSS regressions, and full Option 2 MCP compliance.

### 🛡️ Runtime Safety, Memory & Security

- Verified bounded `fflate` streaming decompression (`Gunzip` with RFC 1952 `ISIZE` trailer validation and fatal UTF-8 decode; `Unzip` + `UnzipInflate` enforcing entry count `256`, compression `0`/`8`, per-entry `16 MiB` and total `32 MiB` byte limits, POSIX traversal rejection, duplicate check, and truncated stream rejection).
- Verified dotLottie v1/v2 manifest resolution with `activeAnimationId` traversal guard, raster magic-byte sniffing blocking SVG/XML disguises, precomposition preservation, modulo-safe Base64 encoding, and `WeakMap` cache keying.
- Verified Option 2 `src/mcp.ts` binary archive detection (`isInlineBinaryArchive`, zero `'svg'` fallback, `INLINE_ARCHIVE_HINT`), `useViewportPreview` binary `WeakMap` fingerprint keys + clean `dispose()`, and Playwright `.lottie`/`.tgs` end-to-end exports.

### 📝 Documentation, Security & SEO Audit

- Verified `mcp.json`, `package.json`, `web/package.json` (`140` chars), `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `README.md`, `docs/{ARCHITECTURE,CLI,MCP,SECURITY,ANALYTICS,FAQ}.md`, `skills/svg-to-video/SKILL.md`, `web/scripts/generate-seo-data.ts`, and `web/src/data/seoDocumentation.json`.

### 🔍 Findings

- 🔴 **Action Required**: None.
- 🟡 **Recommendations** _(All Addressed)_:
  1. Completed full post-edit verification run and transitioned `specs/pending/dotlottie-tgs-support.md` status from `🔵 In Progress` to `🟡 To be reviewed`.
  2. Updated `render_svg_to_video` and `inspect_svg_animation` top-level descriptions in `src/mcp.ts` to mention `.lottie` and `.tgs` explicitly.
- 💡 **Suggestions** _(All Addressed)_:
  1. Removed empty `sawFinal` no-op branch in `shared/inputFormats/lottieContainer.ts`.
  2. Used case-insensitive `pVal.toLowerCase().startsWith('data:')` in `resolveDotLottieAssets`.
  3. Updated remaining `.lottie`/`.tgs` mentions in `docs/MCP.md` and `skills/svg-to-video/SKILL.md`.

### 🚦 Verdict

- 🟢 Ready for Human Review — Follow-up verification audit (`a6986763-0963-4af6-8d76-cb652e919ed3`) caught 1 `🔴` blocker (`src/index.ts:707` `new Function` under `LottieCLIStrategy` CSP for `--format gif --transparent --bg-color`), which was replaced with `page.addScriptTag` (`window.__compositeFrame`), plus all `🟡` recommendations (whitespace-only `fPath` & raw `fFamily` regex, keyframe `.e` repeater checks, `LottieEngine` `7680` preview clamp) and `💡` suggestions (`ftyp` box-size bound, iterative precomp DFS, `ConfigPanel` file input reset, `useRenderer` post-finalize cancel check) cleanly resolved and verified.

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`77b52437-d536-4fcf-a197-3c52ea0bd3ca`) + External Web Studio Security Auditor (`f8761233-9f86-40f8-8ddc-a97b08687460`); Security PR verification by Staff Full-Stack Architect (`a6986763-0963-4af6-8d76-cb652e919ed3`)_

### 🧭 Trust Boundary & Surface Assessment

- **CLI / MCP / Core**: `lottie_light_canvas` omits `ExpressionManager` (`eval`/`new Function`), `LottieInputProvider` validates schema/AST bounds, `lottieContainer.ts` uses `4 KiB` chunked `fflate` decompression, `LottieCLIStrategy` runs inside ephemeral Chromium with `<meta>` CSP + `setRequestInterception(true)`, and `src/mcp.ts` enforces pre-parse `MAX_HOSTED_PAYLOAD_BYTES` (`10 MiB`) and async `execFile` `180s` timeouts.
- **Web Studio (Import, Previews, Player)**: `ConfigPanel`/`inputFiles.ts` enforce pre-read `25 MiB`/`32 MiB` caps, `Studio.tsx` passes `maxPayloadBytes`, `layout.tsx` enforces a `<meta>` Content-Security-Policy, `useRenderer.ts`/`LottieEngine.ts`/`LottieSamplePreview.tsx` enforce `7680x4320` pixel budgets and `autoloadSegments: false`, and `SampleCard`/`SampleModal` only render static build-time sample imports (`web/src/utils/samples.ts`).

### 🔍 Security Findings _(All `🔴` & `🟠` Resolved)_

- **CLI / MCP / Core (`77b52437-d536-4fcf-a197-3c52ea0bd3ca`)**:
  - 🔴 Blocked `fonts.list[].fFamily` CSS injection (`SAFE_FONT_FAMILY_RE`), moved hosted MCP `MAX_HOSTED_PAYLOAD_BYTES` check before `detectInlineInputProvider()` (`JSON.parse`) and replaced `execFileSync` with async `execFile` + `SIGKILL` timeout, and capped `--scale` (`<= 4`), `--fps` (`<= 240`), duration (`<= 3600s`), output dimensions (`7680x4320`), total frames (`216,000`), repeater copies (`1000`), and cyclic precomp AST graphs.
  - 🟠 Added `fs.statSync` pre-read caps, reduced `STREAM_CHUNK_BYTES` to `4096`, enforced integer `w`/`h >= 0.5` and non-empty `segments` rejection, tightened `isLoggerJsonOutput`, and allowed `SAFE_FONT_DATA_URI_RE` with `<meta>` CSP in `LottieCLIStrategy.ts`.
  - 🟡 Tightened BMP DIB headers & ISOBMFF 4-byte aligned AVIF checks and ASCII base64 whitespace.
- **Web Studio (`f8761233-9f86-40f8-8ddc-a97b08687460`)**:
  - 🔴 Resolved `fonts.list[].fFamily` main-origin CSS injection and single-file DoS (`TextProperty` `sz[0] <= 0` infinite loop, `assets[].w`/`h` offscreen buffer bomb, repeater/track-matte caps).
  - 🟠 Added `<meta http-equiv="Content-Security-Policy">` (`web/src/app/layout.tsx`), blocked same-origin `segments`/empty-`p`/`t: 3` requests (`autoloadSegments: false` + validator rules), enforced pre-read `file.size` caps and `maxPayloadBytes` in `ConfigPanel`/`Studio`, fixed `LottieEngine` `loadGeneration` increment & canvas disposal, and aligned `docs/SECURITY.md`.
  - 🟡 Added `isMismatchedBinaryTextPayload` detection, direct `LottieEngine`/`LottieSamplePreview` validation & canvas clamping, FNV-1a fingerprint `previewKey`s, and `URL.revokeObjectURL` cleanup.
  - 💡 `LottieRenderer` runs `lottie_light_canvas` in the document origin protected by AST/font validation + CSP; isolating Lottie playback into an opaque-origin `<iframe>` (matching `SvgRenderer`) remains a clean future hardening option.

### 🚦 Security Verdict

- 🟢 Approved with Hardening (all `🔴 Critical / High` and `🟠 Medium` findings from both external auditors resolved and verified across atomic CLI/Core and Web Studio commits)

## 📝 Change Log

- 2026-12-08: Initial spec drafted for PR 5 (`.lottie` & `.tgs` Support across Web Studio, CLI, and MCP) on branch `feat/dotlottie-tgs-support`.
- 2026-12-08: Addressed all 4 Staff Full-Stack Architect spec blockers (`609fb362-21b7-41d8-bcfa-551acd018173`) — `useViewportPreview` multi-format & binary cache key, `SamplePreviewProps.formatId`, `MCP_HOSTED` pre-decode Base64 caps + binary fallback removal, and `detectCliInputProvider` archive sniff ceiling — and incorporated all recommendations/suggestions (`🟢 Approved`).
- 2026-12-08: Updated MCP strategy to Option 2 per maintainer decision (`inputFilePath` accepts `.lottie`/`.tgs` natively; `inputContent` remains UTF-8 text with explicit LLM extraction guidance in schemas, `SKILL.md`, and archive errors).
- 2026-12-08: Implemented `lottieContainer.ts` (`fflate`), `DotLottieInputProvider`, `TgsInputProvider`, CLI & MCP integration, Web Studio binary viewport/preview wiring, docs/SEO updates, full unit/CLI/MCP/E2E coverage, and resolved all Subagent PR Review (`28a6dffa-6e08-458d-9207-648621fc55c8`) findings; verified full local suite and marked `🟡 To be reviewed`.
- 2026-12-08: Applied all 10 findings from external technical documentation audit (`26d33bb4-32bb-49cf-8e5a-ffbed475d203`) across `dotlottie-tgs-support.md`, `multi-format-input-roadmap.md`, `CONTRIBUTING.md`, `LandingView`, `SECURITY.md`, `ANALYTICS.md`, `README.md`, `generate-seo-data.ts`, `MCP.md`, `skills/svg-to-video/SKILL.md`, and `ARCHITECTURE.md`.
- 2026-12-08: Re-opened to `🔵 In Progress` to apply two atomic security hardening commits covering findings from independent CLI/Core (`77b52437-d536-4fcf-a197-3c52ea0bd3ca`) and Web Studio (`f8761233-9f86-40f8-8ddc-a97b08687460`) external security audits.
- 2026-12-08: Integrated mandatory adversarial security reviews into `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md` (`68b06f3`), resolved follow-up `a6986763-0963-4af6-8d76-cb652e919ed3` findings (including `page.addScriptTag` compositing under Lottie CSP), recorded `## 🛡️ Subagent Security Review`, and restored status to `🟡 To be reviewed`.
- 2026-12-08: Prepared release `v0.48.0`, bumped package versions, and archived spec to `specs/completed/dotlottie-tgs-support.md` (`🟢 Completed`).
