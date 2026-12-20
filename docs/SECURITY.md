# Security Policy & Architecture Guidelines

This document outlines the security architecture, sandboxing model, and pre-flight audit rules for `svg-to-video`.

---

## 🔒 Security Architecture & Sandboxing Model

`svg-to-video` processes CSS/SMIL-animated SVG files and Lottie (`.json`, `.lottie`, `.tgs`) animations, transforming them into video/image assets via Puppeteer and FFmpeg. Because untrusted SVG or Lottie archives may contain embedded scripts (`<script>`), expressions, zip bombs, path traversal, or external URLs, the system is designed with multiple layers of isolation:

### 1. Subprocess Execution & Parameter Safety

- **No Shell Interpolation**: All internal CLI and FFmpeg invocations use `child_process.spawn`, `execFileSync`, or argument arrays (e.g. `child_process.spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] })` or `execFileSync('npx', args)`). Shell execution strings (`child_process.exec('/bin/sh')`) are strictly forbidden to prevent shell injection vulnerabilities.
- **FFmpeg Executable Validation**: Custom FFmpeg paths supplied via `--ffmpeg-path` or `FFMPEG_PATH` / `FFMPEG_EXECUTABLE_PATH` are validated to exist on disk via `fs.existsSync()` before spawning, and are executed directly via typed argument arrays without shell interpolation.
- **Machine Payload Boundaries**: Machine interfaces (`--json`) enforce closed, typed JSON payloads (`LoggerJsonOutput`) validated at runtime with type guards (`isLoggerJsonOutput`) covering output fields (`outputFile`, `format`, `duration`, `fps`, `totalFrames`, `error`).

### 2. Browser, Lottie & Rendering Context Isolation

- **Headless Page Lifecycle**: Each conversion session creates an ephemeral Puppeteer page context (`browser.newPage()`) that is closed upon completion, with pre-read `fs.statSync` input caps and bounded `--scale` (`<= 4`), `--fps` (`<= 240`), duration (`<= 3600s`), output pixel (`7680x4320`), total frame (`216,000`), and CSS-injection-safe `--bg-color` (`isValidCssColor` in `shared/cssUtils.ts`) limits enforced in `src/utils/validateOptions.ts`, `src/mcp.ts`, and `src/index.ts`. `SvgCLIStrategy.setupPage()` enables `page.setRequestInterception(true)` (blocking external network/`file:` requests while permitting `about:blank` and safe `data:` URIs), scopes injected sizing CSS strictly to `html, body` and the root `<svg>` (`body > svg, :root > svg`), and applies `--bg-color` via `style.setProperty` inside `page.evaluate(...)` without CSS rule interpolation.
- **Anonymous Telemetry Redaction**: `ConversionTracker.failed()` (`shared/rendererTracking.ts`) strips filesystem paths, `file://` URIs, and caps error strings (`<= 256` chars) before dispatching `conversion-failed` payloads.
- **Lottie (`lottie_light_canvas`) Expression, CSS Injection & SSRF Isolation**:
  - Both Web Studio (`LottieRenderer` / `LottieSamplePreview`) and CLI (`LottieCLIStrategy`) exclusively load `lottie-web`'s `lottie_light_canvas` player (which omits `ExpressionManager` so untrusted Lottie `"x"` expressions are never evaluated with `eval`/`new Function`), with `autoloadSegments: false`.
  - `LottieInputProvider.validate()` enforces finite positive integer-compatible root dimensions (`w >= 1`, `h >= 1`), rejects external network/file asset URLs (`assets[].u`, non-embedded `assets[].p`, `assets[].t === 3` footage), rejects `data:image/svg+xml` payloads (permitting only non-empty raster base64 data URIs and bounded `assets[].w`/`h`), strictly allowlists `fonts.list[].fFamily` (`/^[A-Za-z0-9 _.,-]+$/`) and blocks external font origins (`'g'`/`'t'`/`1`/`2`) to defeat CSS injection in `FontManager.addFonts()`, blocks dynamic `segments` XHR loading, and rejects text-wrap infinite loops (`sz[0] <= 0`), cyclic precompositions, excessive repeater copy counts (`> 1000`), and deep AST nesting (`> 128`).
  - `DotLottieInputProvider` and `TgsInputProvider` (`shared/inputFormats/lottieContainer.ts`) unpack `.lottie` (ZIP v1/v2) and `.tgs` (gzip) synchronously with bounded `4 KiB` chunked `fflate` streaming decompression (`25 MiB` compressed archive, `16 MiB` TGS JSON or per-ZIP-entry, `32 MiB` total ZIP output, max `256` entries), strict ZIP path traversal checks (`..`, leading `/`, `\`, null bytes), magic-byte + BMP DIB / ISOBMFF brand raster image verification (blocking `.svg`/XML disguises inside `.lottie`), and delegated `LottieInputProvider` validation.
  - `LottieCLIStrategy.setupPage()` registers `page.on('request', ...)` and enables `page.setRequestInterception(true)` (permitting only `about:blank` and validated raster/font `data:` URIs) **before** calling `page.setContent(...)`, injects a strict `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; script-src 'unsafe-inline'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none';`), and passes Lottie JSON & options as structured arguments to `page.evaluate(...)`.
  - Web Studio (`web/src/app/layout.tsx`) enforces a `<meta http-equiv="Content-Security-Policy">` restricting network, image, font, frame, worker, and media origins, enforces pre-read browser upload size caps (`32 MiB` text / `25 MiB` compressed archives) and pixel budgets (`7680x4320`), and re-validates raw `lottie-json` payloads inside `LottieEngine` / `LottieSamplePreview` in a single `JSON.parse` pass via `parseAndValidateLottie()`. _(Architectural note: `SvgRenderer` isolates SVGs inside `<iframe sandbox="allow-scripts">` with a standalone `<meta http-equiv="Content-Security-Policy">` (`default-src 'none'; script-src 'nonce-<random>'; style-src 'unsafe-inline'; img-src blob: data:; font-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';`) and executes the `'use strict';` renderer bundle inside a single per-mount cryptographic `<script nonce="...">` tag inside the `blob:` iframe document (eliminating `'unsafe-inline'` script execution and avoiding `null`-origin `blob:` subresource blocks), with active `blob:` URLs revoked on unmount/re-mount/`dispose()`, strict `origin`/`source` validation, self-contained `extractSafeFontFaceRules()` sanitization (cached per SVG load with global `64`-rule / `16 MiB` caps, allowlisted descriptors, CSS-Syntax-L3 newline-terminated string scanning, non-overlapping linear-time `local(...)`/`format(...)`/`tech(...)` checks, base64 font `data:` URIs only, and `<`/`>` stripped), self-contained `isRendererMessage` checks covering `CAPTURE.forcePixels`, `ImageBitmap`, and bounded `CAPTURE_RESULT_PIXELS` `ArrayBuffer` transfers, `SvgEngine` dimension bounds `<= 7680x4320` plus stale/empty/oversized/mismatched `ImageBitmap.close()` cleanup and `preferPixelTransfer` latching on `CAPTURE_RESULT_PIXELS`, and strict `ArrayBuffer` / byte-length validation on `ADD_FRAME_PIXELS` / `PREPARE_HOLD_PIXELS` in `encoding.worker.ts`; `SvgSamplePreview` is intended for built-in static samples and parses/sanitizes SVG DOM via `DOMParser` + `document.importNode` without `dangerouslySetInnerHTML`, stripping non-SVG namespaces, active elements, SMIL attribute mutations, `on*` handlers, unsafe CSS, and non-raster data URIs; whereas `LottieRenderer` renders directly on `<canvas>` in the document origin protected by strict `LottieInputProvider` schema/AST validation and page CSP.)_
  - Linear-time CSS duration analysis (`shared/analyzeSvgAnimation.ts`) enforces strict nesting depth (`MAX_CSS_BLOCK_DEPTH = 32`), `var()` recursion (`MAX_VAR_DEPTH = 8`), cycle detection, per-declaration expansion (`MAX_VAR_EXPANSIONS = 64`), and output length (`MAX_RESOLVED_VALUE_LENGTH = 8192`) caps (checked before lowercasing and restricted to timing properties) to prevent Billion-Laughs amplification. `detectUnsupportedWebSmilAttributes()` strips unsafe characters from echoed `attributeName` values, truncates names to `64` chars, and caps warnings at `12` items plus a summary line.
- **RIFF WebP Container & XMP Metadata Bounds**: `shared/webpMuxer.ts` and `WebpEncoder` enforce `MAX_WEBP_DIMENSION` (`16,383` px), `MAX_WEBP_CHUNKS` (`100,000`), unsigned 32-bit RIFF size and chunk-boundary checks (`8 + riffSize <= bytes.length`, uint32 overflow guard before allocation), Worker payload buffer cap (`MAX_WEBP_BUFFER_BYTES = 256 MiB`), `blob.type === 'image/webp'` verification, and XML entity escaping + C0/DEL/lone-surrogate stripping on XMP `dc:title` and `dc:description` payloads.
- **Temporary Asset & MCP Execution Safeguards**: Raw SVG or Lottie JSON strings ingested via MCP enforce `MAX_HOSTED_PAYLOAD_BYTES` (`10 MiB` in hosted mode) and file stat bounds _before_ JSON parsing, execute conversions asynchronously via `execFile` with an explicit `180s` `SIGKILL` timeout so hosted SSE event loops cannot block, cap hosted raw output files at `50 MiB` prior to Base64 encoding, and purge isolated temporary directories (`fs.mkdtempSync`) immediately in `finally`.

### 3. Transport, Network & Hosted Security (`MCP_HOSTED=true`)

- **Stdio & SSE Transports**: The Model Context Protocol (MCP) server operates over standard I/O (`stdio`) by default in local environments, or containerized HTTP/SSE mode via `supergateway` (launched via `docker run gehdoc/svg-to-video mcp`, `docker run gehdoc/svg-to-video --mcp`, or `npm run mcp:sse`) to avoid container stdio corruption and isolate network workloads.
- **Hosted Sandboxing Mode (`MCP_HOSTED=true`)**: When running in hosted or multi-tenant environments, setting `MCP_HOSTED=true` (or passing `--hosted`) automatically enforces path traversal rejection:
  - Omits local filesystem path parameters (`inputFilePath`, `svgFilePath`, and `outDir`) from the MCP tool schemas exposed to clients.
  - Rejects any requests providing local filesystem paths (`inputFilePath`, `svgFilePath`, or custom `outDir`).
  - Restricts rendering input strictly to raw inline `inputContent` (or legacy `svgContent` alias), capped by `MAX_HOSTED_PAYLOAD_BYTES` (`10 MiB`), and rejects binary `.lottie`/`.tgs` archive payloads passed to `inputContent` with explicit archive-extraction guidance (`INLINE_ARCHIVE_HINT`).
  - Cleans up ephemeral `/tmp/` processing directories immediately after generating base64 in-band media responses.
  - Telemetry logs security path rejections under the `file-load` Umami event with `rejectionReason: "path-traversal-blocked"`.
- **Docker Sandboxing**: For cloud agents or untrusted third-party SVG processing, running `svg-to-video` inside Docker (`docker run --rm -p 8080:8080 --shm-size=2gb -e PUPPETEER_ARGS="--no-sandbox" gehdoc/svg-to-video --mcp`) provides complete OS-level container isolation.

---

## 🛡️ Security Audit Checklist for Contributors & Pull Requests

Before merging any PR into `main`, ensure all new or modified code satisfies the following checklist:

1. **Subprocess Calls**:
   - [ ] No string concatenation inside shell execution commands.
   - [ ] `spawn` or `execFileSync` with argument arrays must be used for all child process calls (never raw shell strings).
2. **File System & Temp Cleanup**:
   - [ ] Ephemeral files must use `fs.mkdtempSync` and be cleaned up in a `finally` or `try/catch` block.
   - [ ] Path traversal vectors must be validated when resolving input/output directories.
3. **Browser Lifecycle**:
   - [ ] Browser contexts must close cleanly (`browser.close()`) even if rendering errors out.
4. **Input Validation & Types**:
   - [ ] Subprocess JSON outputs must be validated with runtime type guards (e.g., `isLoggerJsonOutput`).
5. **Client-Side API & External Links**:
   - [ ] External hyperlinks must use `target="_blank"` with `rel="noopener noreferrer"`.
   - [ ] External API queries (e.g., GitHub stargazers query) must validate returned HTTP status and parse typed numerical payloads safely without executing unvalidated data.
