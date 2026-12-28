# Model Context Protocol (MCP) & Agent Skill Guide

This document describes how to connect `svg-to-video` to AI Assistants (Claude Desktop, Cursor, Antigravity, AutoGPT) via the Model Context Protocol (MCP) or native Agent Skills.

---

## 🌟 Overview

AI coding assistants frequently generate or process animated vector graphics (SVGs with CSS keyframes/SMIL and Lottie `.json`, `.lottie`, `.tgs` animations). However, running in text/headless contexts, LLMs lack native tools to compile these animations into downloadable video or animated image assets (`.webm`, `.mp4`, `.webp`, `.gif`, `.apng`).

`svg-to-video` provides a standard Model Context Protocol (MCP) server and file-based agent skill (`SKILL.md`) that allow AI assistants to render SVG, Lottie `.json`, dotLottie (`.lottie`), and Telegram sticker (`.tgs`) animations programmatically with high fidelity, background transparency, native FPS reporting, and auto-detected durations.

Official package metadata is published to the [Model Context Protocol Registry](https://registry.modelcontextprotocol.io/?q=io.github.GehDoc%2Fsvg-to-video) via `mcp.json`.

---

## 🚀 Quick Start

Get from zero to rendering videos with your AI Assistant in 3 steps:

### Step 1: Add MCP Server Config

Add `svg-to-video` to your assistant's MCP configuration file (e.g. `claude_desktop_config.json` or Cursor MCP settings):

```json
{
  "mcpServers": {
    "svg-to-video": {
      "command": "npx",
      "args": ["-y", "-p", "@gehdoc/svg-to-video", "svg-to-video-mcp"]
    }
  }
}
```

### Step 2: Prompt Your AI Assistant

Ask your agent to convert an SVG, Lottie `.json`, `.lottie`, or `.tgs` file, or generate a new animated vector graphic:

> _"Convert `examples/example.svg` into a 60fps transparent WebM video with custom resolution 1080x1920."_

### Step 3: Receive Generated Media

The AI assistant invokes `render_svg_to_video` in the background:

- **When `outDir` is supplied (local mode)**: Saves the rendered file into `outDir` and returns **path-only JSON metadata** (`success`, `outputFile`, `duration`, `fps`, `format`, `totalFrames`, `resolution`, `transparent`), omitting Base64 media blocks so large assets stay out of the LLM context window.
- **When `outDir` is omitted (ephemeral local mode or `MCP_HOSTED=true`)**: Renders to a purged temporary directory, omits `outputFile`, and returns JSON metadata plus Base64 media in-band (`image` content for `webp`/`gif`/`apng`, or an embedded `resource` at `urn:svg-to-video:media` for video formats).

---

## ⚙️ Platform Setup Guides

### Claude Desktop

Add the `mcpServers` snippet to `claude_desktop_config.json`:

- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux**: `~/.config/Claude/claude_desktop_config.json`

### Cursor IDE

Open **Cursor Settings > Features > MCP**:

1. Click **+ Add New MCP Server**.
2. **Name**: `svg-to-video`
3. **Type**: `command`
4. **Command**: `npx -y -p @gehdoc/svg-to-video svg-to-video-mcp`

### Dockerized MCP Server (Zero Dependencies)

For cloud agents or sandbox environments without local Chromium or FFmpeg pre-installed:

```bash
# Containerized SSE MCP Server mode (recommended for Docker)
docker run --rm -p 8080:8080 --shm-size=2gb gehdoc/svg-to-video mcp

# Containerized Stdio fallback (for headless pipe/CI automation)
docker run -i --rm --shm-size=2gb gehdoc/svg-to-video mcp:stdio
```

> **Note**: Chromium memory constraints in containerized environments require passing `--shm-size=2gb`. The official Docker image preconfigures `PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` at the container boundary, and `-e PUPPETEER_ARGS="..."` overrides the container's default flags (include `--no-sandbox` if specifying custom flags in Docker). In SSE mode, the port defaults to `8080` (or dynamically matches `$PORT` if set by cloud container hosts). Docker `mcp`, `--mcp`, and `mcp:sse` automatically launch the server with `--hosted` (`MCP_HOSTED` path sandboxing), whereas `mcp:stdio` runs local stdio unless `--hosted` or `MCP_HOSTED=true` is set.

### 🛠 Local Development & Building (Contributors)

To test a local checkout of the repository as an MCP server:

```json
{
  "mcpServers": {
    "svg-to-video-local": {
      "command": "node",
      "args": ["/absolute/path/to/svg-to-video/dist/src/mcp.js"]
    }
  }
}
```

> **Contributor Note**: Always run `npm run build` before launching local compiled MCP servers, or use `npx tsx src/mcp.ts` during active development. See **[CONTRIBUTING.md](../CONTRIBUTING.md#commands--testing-strategy)** for complete instructions.

### 🔒 Security, Telemetry & Privacy

- **Stdio & SSE Transports**: The MCP server supports standard `stdio` (preferred for local shells and agents via `npx` or `node` for lightweight, zero-port execution) or containerized HTTP/SSE mode via `supergateway` (preferred for Docker to prevent stdio stream corruption, accessible at `http://localhost:8080/sse`).
- **Process Cleanup & Sandbox Control**: Each `render_svg_to_video` call spawns an isolated CLI subprocess (`execFile`) with an explicit `180s` `SIGTERM` timeout and parent `AbortSignal` (`SIGINT`/`SIGTERM`/client disconnect) so the CLI cleans up Chromium, FFmpeg, and any partial outputs cleanly. `--no-sandbox` is intentionally never exposed as an MCP tool argument and is controlled solely by host `PUPPETEER_ARGS` (preconfigured in the official `Dockerfile`).
- **Concurrency & Queueing (`RenderSemaphore`)**: In hosted mode (`MCP_HOSTED=true` / `--hosted`), `render_svg_to_video` defaults to `MCP_MAX_CONCURRENCY=2`, `MCP_MAX_QUEUE_SIZE=4`, and `MCP_QUEUE_TIMEOUT_MS=30000` (local mode defaults to unbounded concurrency unless `MCP_MAX_CONCURRENCY` is configured). Excess requests either queue FIFO up to the queue cap/timeout or fail fast with clean `isError: true` busy/timeout messages without creating temporary directories or spawning Chromium/FFmpeg, while `inspect_svg_animation` remains unqueued.
- **Hosted Sandboxing (`MCP_HOSTED=true` / `--hosted`)**: Enforces path traversal and script-execution security by omitting local filesystem parameters (`inputFilePath`, `svgFilePath`, `outDir`) and `allowScripts` from tool schemas and rejecting any local path or script-opt-in arguments in multi-tenant or web environments, ensuring Base64 media delivery. Activated via `MCP_HOSTED=true` environment variable or `--hosted` CLI flag. For details, see **[docs/SECURITY.md](./SECURITY.md)**.
- **Anonymous Telemetry**: Standard usage events (`file-load`, `conversion-start`, `conversion-success`) are reported anonymously to Umami for feature improvement without collecting file contents or PII. To opt out, set `DO_NOT_TRACK=1` in your environment. See **[docs/ANALYTICS.md](./ANALYTICS.md)** for full event schemas and opt-out details.

### 🌿 Environment Variables

The MCP server respects the following environment variables (defined in `mcp.json`):

| Environment Variable            | Format     | Description                                                                                                                                                                                                         | Default                          |
| :------------------------------ | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------- |
| `DO_NOT_TRACK`                  | `string`   | Set to `1` or `true` to opt out of anonymous telemetry collection.                                                                                                                                                  | `0`                              |
| `MCP_HOSTED`                    | `boolean`  | Set to `true` or `1` (or pass `--hosted` CLI flag) to enforce path traversal security sandboxing.                                                                                                                   | `false`                          |
| `MCP_HOSTED_MAX_RESPONSE_BYTES` | `number`   | Maximum rendered file size in bytes allowed for hosted inline Base64 responses (`0` disables the application-level cap, subject to Node.js `buffer.constants.MAX_STRING_LENGTH` and proxy/container memory limits). | `52428800` (`50 MiB`)            |
| `MCP_MAX_CONCURRENCY`           | `number`   | Maximum concurrent `render_svg_to_video` executions (`0` disables the cap).                                                                                                                                         | `2` (hosted) / unlimited (local) |
| `MCP_MAX_QUEUE_SIZE`            | `number`   | Maximum number of queued `render_svg_to_video` requests when concurrency slots are full (`0` disables queueing for immediate busy errors).                                                                          | `4`                              |
| `MCP_QUEUE_TIMEOUT_MS`          | `number`   | Maximum wait time in milliseconds (`1`–`2147483647`) for a queued `render_svg_to_video` request before timing out.                                                                                                  | `30000` (`30s`)                  |
| `PUPPETEER_EXECUTABLE_PATH`     | `filepath` | Custom file path to a system Chromium or Chrome binary.                                                                                                                                                             | —                                |
| `PUPPETEER_ARGS`                | `string`   | Additional command-line flags to pass to Puppeteer Chromium (e.g., `--no-sandbox`; preconfigured to `--no-sandbox --disable-setuid-sandbox` in the official Docker image).                                          | —                                |
| `FFMPEG_PATH`                   | `filepath` | Custom file path to an FFmpeg binary executable (overrides system `PATH`; CLI also checks `FFMPEG_EXECUTABLE_PATH`).                                                                                                | —                                |

---

## 🛠 Exposed MCP Tools

The MCP server (`src/mcp.ts`) exposes two primary tools over `stdio` (or SSE via `supergateway`):

### 1. `render_svg_to_video`

Converts raw SVG or Lottie JSON UTF-8 content (or a local `.svg`, `.json`, `.lottie`, or `.tgs` file path) into a video or animated image file.

| Parameter       | Type                | Default                              | Description                                                                                                                                                                                                                                                              |
| :-------------- | :------------------ | :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inputFilePath` | `string`            | —                                    | Path to the input `.svg`, `.json`, `.lottie`, or `.tgs` file (local mode only; `svgFilePath` remains supported as a deprecated alias).                                                                                                                                   |
| `inputContent`  | `string`            | —                                    | Raw SVG XML or Lottie JSON UTF-8 string (`svgContent` remains supported as a deprecated alias). For `.lottie` (ZIP) or `.tgs` (gzip) files in hosted/inline-only mode, extract the inner Lottie JSON first.                                                              |
| `outDir`        | `string`            | _ephemeral (in-band Base64 only)_    | Local output directory to save the generated file and return path-only JSON metadata (`outputFile`, omitting Base64 media blocks). When omitted (or in hosted mode), renders to a purged temp directory, omits `outputFile`, and delivers Base64 media strictly in-band. |
| `fps`           | `number`            | `60`                                 | Frames per second.                                                                                                                                                                                                                                                       |
| `duration`      | `number`            | _auto-detected_                      | Desired animation duration in seconds.                                                                                                                                                                                                                                   |
| `format`        | `string`            | `webm`                               | Output format (`webm`, `mp4`, `webp`, `gif`, `apng`, `mkv`, `mov`).                                                                                                                                                                                                      |
| `transparent`   | `boolean`           | `false`                              | Enable full alpha-channel background transparency (`webm`, `mkv`, `mov` via `ProRes 4444`, `webp`, `gif`, `apng`). Can be used with `bgColor` for formats requiring color keying (e.g. `gif`).                                                                           |
| `resolution`    | `string`            | `original`                           | Resolution preset (`original`, `1080p`, `720p`) or custom formatted string (e.g. `1080x1080`, `1080x1920`).                                                                                                                                                              |
| `scale`         | `number`            | `1`                                  | Scale factor (1-4) for original resolution.                                                                                                                                                                                                                              |
| `bgColor`       | `string`            | — (`#ffffff` for transparent `gif`)  | Background hex RGB/RGBA color (e.g. `#ffffff` or `#11223380`). When `transparent` is `true`, acts as the opaque edge matte color (`#RGB` or `#RRGGBB`, defaulting to `#ffffff` when omitted) for color-keyed formats (`gif`).                                            |
| `hold`          | `number`            | `0`                                  | Seconds to freeze the final frame.                                                                                                                                                                                                                                       |
| `bitrate`       | `string`            | —                                    | Target video bitrate (e.g., `5M`, `2000k`) for video formats (`mp4`, `webm`, `mov`, `mkv`).                                                                                                                                                                              |
| `crf`           | `number`            | `20` (opaque `libx264`: mp4/mkv/mov) | Constant Rate Factor (`0`-`63`) for video formats (e.g., `18`-`28`).                                                                                                                                                                                                     |
| `quality`       | `number`            | `85` (webp), `100` (gif)             | Quality/compression level (`1`-`100`) for animated exports (`webp` lossy 1-99 or lossless RGBA at 100, `gif` palette max colors 16-256, `apng` zlib compression 1-9).                                                                                                    |
| `loop`          | `number \| boolean` | `0` (infinite)                       | Number of times to loop animated formats (`webp`, `gif`, `apng`), or `false` to disable looping. `0` = infinite, `1` or `-1` / `false` = play once, `N` = loop N times.                                                                                                  |
| `allowScripts`  | `boolean`           | `false`                              | Local mode only (omitted and rejected when `MCP_HOSTED` is active): allow inline `<script>` and `on*` event handlers inside SVG inputs during rendering.                                                                                                                 |

### 2. `inspect_svg_animation`

Inspects an SVG, Lottie JSON, `.lottie`, or `.tgs` input and returns `{ hasAnimation, estimatedDurationSeconds, dimensions, hasStyles, inputFormat, nativeFps, warnings? }` (omitting file path parameters in hosted mode).

| Parameter       | Type     | Description                                                                                                                                                                     |
| :-------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `inputFilePath` | `string` | Path to the input `.svg`, `.json`, `.lottie`, or `.tgs` file (required if `inputContent` is not provided; omitted when `MCP_HOSTED=true`; deprecated alias `svgFilePath`).      |
| `inputContent`  | `string` | Raw SVG XML or Lottie JSON UTF-8 string content (`svgContent` deprecated alias). Extract inner Lottie JSON from `.lottie`/`.tgs` archives before passing inline in hosted mode. |

### 📐 Schema Declaration Guidelines for Future Parameters

When adding new tool parameters in `src/mcp.ts`:

- **Declare Formal JSON Schema Bounds**: Always declare formal validation keywords (`minimum`, `maximum`, `enum`) for constrained numeric or choice parameters rather than relying solely on description text. This allows AI assistants to self-validate inputs and prevents client-side form coercion issues.
- **Document Omission Fallbacks**: If an optional parameter intentionally omits a `default` property (e.g. to let format generators apply context-dependent defaults), its `description` must clearly explain the fallback behavior when omitted.

---

## 🔍 Debugging with MCP Inspector

You can inspect and manually test the MCP server using the official `@modelcontextprotocol/inspector` CLI tool.

### Local Node.js Execution

```bash
npx -y @modelcontextprotocol/inspector node dist/src/mcp.js
```

### Dockerized MCP Inspector Test

```bash
docker run --rm -p 8080:8080 --shm-size=2gb gehdoc/svg-to-video --mcp &
npx -y @modelcontextprotocol/inspector
```

In this writable interface:

1. Click + Add Server (or edit the server card).
2. Choose SSE as the transport type.
3. Set the URL to http://localhost:8080/sse.
4. Click Connect!

---

## 💬 Agent Operator Prompting Guide

Once connected, agent operators can use natural prompts to trigger media rendering:

- **Generate & Convert with Custom Dimensions**:

  > _"Create an animated SVG loader icon with glowing circles, then use `render_svg_to_video` to export it as a 60fps transparent WebM video with 1080x1920 vertical resolution."_

- **GIF Export for Documentation**:

  > _"Take `assets/banner.svg` and export it as an optimized 3-second animated GIF with a transparent background and 1200x630 banner dimensions for GitHub documentation."_

- **Inspect Animation Metadata**:

  > _"Inspect `animation.svg` or `orbit.json` using `inspect_svg_animation` and tell me its detected `inputFormat`, `estimatedDurationSeconds`, `dimensions`, and `nativeFps`."_

- **Convert Lottie / dotLottie / Telegram Stickers**:
  > _"Convert `animation.json`, `sticker.lottie`, or `sticker.tgs` using `render_svg_to_video` into an animated GIF preserving transparency."_

## 🌐 Online Playgrounds & Hosted Sandboxes

### HuggingFace Space (Interactive Demo)

Test the MCP server directly in your browser without local installation: **[GehDoc/svg-to-video-mcp on HuggingFace Spaces](https://huggingface.co/spaces/GehDoc/svg-to-video-mcp)**.

> **Architecture note**: The HuggingFace Space runs a lightweight Python wrapper that invokes the npm package at runtime.

### Glama.ai (Container Sandbox & Deployment)

The server is indexed and deployable on **[Glama.ai (`GehDoc/svg-to-video`)](https://glama.ai/mcp/servers/GehDoc/svg-to-video)**:

- **Command (`cmd argument`)**:
  ```json
  ["mcp-proxy", "--", "node", "dist/src/mcp.js", "--hosted"]
  ```
- **Build Configuration**: When building on Glama, ensure Chromium and fonts are installed via `apt-get`, and symlink `/usr/bin/chromium` to `/opt/google/chrome/chrome` and `/usr/bin/google-chrome` in your build steps so Puppeteer discovers system Chromium out-of-the-box.
