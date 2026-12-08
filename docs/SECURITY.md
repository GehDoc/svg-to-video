# Security Policy & Architecture Guidelines

This document outlines the security architecture, sandboxing model, and pre-flight audit rules for `svg-to-video`.

---

## 🔒 Security Architecture & Sandboxing Model

`svg-to-video` processes CSS/SMIL-animated SVG files and Lottie (`.json`, `.lottie`, `.tgs`) animations, transforming them into video/image assets via Puppeteer and FFmpeg. Because untrusted SVG or Lottie archives may contain embedded scripts (`<script>`), expressions, zip bombs, path traversal, or external URLs, the system is designed with multiple layers of isolation:

### 1. Subprocess Execution & Parameter Safety

- **No Shell Interpolation**: All internal CLI and FFmpeg invocations use `child_process.spawn`, `execFileSync`, or argument arrays (e.g. `child_process.spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] })` or `execFileSync('npx', args)`). Shell execution strings (`child_process.exec('/bin/sh')`) are strictly forbidden to prevent shell injection vulnerabilities.
- **FFmpeg Executable Validation**: Custom FFmpeg paths supplied via `--ffmpeg-path` or `FFMPEG_PATH` / `FFMPEG_EXECUTABLE_PATH` are validated to exist on disk via `fs.existsSync()` before spawning, and are executed directly via typed argument arrays without shell interpolation.
- **Machine Payload Boundaries**: Machine interfaces (`--json`) enforce closed, typed JSON payloads (`LoggerJsonOutput`) validated at runtime with type guards (`isLoggerJsonOutput`) to prevent improper data deserialization.

### 2. Browser, Lottie & Rendering Context Isolation

- **Headless Page Lifecycle**: Each conversion session creates an ephemeral Puppeteer page context (`browser.newPage()`) that is closed upon completion.
- **Lottie (`lottie_light_canvas`) Expression & SSRF Isolation**:
  - Both Web Studio (`LottieRenderer`) and CLI (`LottieCLIStrategy`) exclusively load `lottie-web`'s `lottie_light_canvas` player (which omits `ExpressionManager` so untrusted Lottie `"x"` expressions are never evaluated with `eval`/`new Function`).
  - `LottieInputProvider.validate()` rejects external network/file asset URLs (`assets[].u`, non-embedded `assets[].p`), rejects `data:image/svg+xml` payloads (permitting only raster base64 data URIs), and blocks external font paths (`fonts.list[].fPath`).
  - `DotLottieInputProvider` and `TgsInputProvider` (`shared/inputFormats/lottieContainer.ts`) unpack `.lottie` (ZIP v1/v2) and `.tgs` (gzip) synchronously with bounded `fflate` streaming decompression limits (`25 MiB` compressed archive, `16 MiB` TGS JSON or per-ZIP-entry, `32 MiB` total ZIP output, max `256` entries), strict ZIP path traversal checks (`..`, leading `/`, `\`, null bytes), magic-byte raster image verification (blocking `.svg`/XML disguises inside `.lottie`), and delegated `LottieInputProvider` validation.
  - `LottieCLIStrategy.setupPage()` enables `page.setRequestInterception(true)` to abort external network/file requests inside Chromium and passes Lottie JSON & background options cleanly as structured arguments to `page.evaluate(...)` (avoiding HTML/script interpolation).
- **Temporary Asset Sanitization**: Raw SVG or Lottie JSON strings ingested via MCP or API endpoints are written to isolated temporary directories (`fs.mkdtempSync`) and purged immediately after render completion.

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
