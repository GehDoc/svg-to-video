---
name: svg-to-video
description: Convert animated SVG files (CSS & SMIL) or Lottie (.json, .lottie, .tgs) animations into high-quality WebM/MP4/MKV/MOV videos, animated transparent WebP, lightweight animated GIFs, or aPNG images with optional alpha-channel background transparency.
tools:
  - name: render_svg_to_video
    description: Convert an animated SVG or Lottie (.json, .lottie, .tgs) animation to video or animated image format.
  - name: inspect_svg_animation
    description: Inspect an SVG or Lottie (.json, .lottie, .tgs) animation to estimate duration, dimensions, and native FPS.
---

# SVG to Video Agent Skill

This skill enables AI agents to render animated vector graphics (SVGs with CSS animations, SMIL keyframes, or Web Animations API, plus Lottie `.json`, `.lottie`, and `.tgs` animations) into binary video and image assets.

## Capabilities

1. **Format Export**: Converts `.svg`, `.json` (Lottie), `.lottie` (dotLottie), and `.tgs` (Telegram stickers) inputs into `webm` (default), `mp4`, `webp`, `gif`, `apng`, `mkv`, and `mov`.
2. **Transparent Backgrounds**: Supports full alpha-channel transparency for `webm`, `mkv`, `mov`, `webp`, `gif`, and `apng`.
3. **Configurable Animation Looping**: Supports loop control for animated formats (`webp`, `gif`, `apng`) via `loop` parameter (0 = infinite [default], 1 or -1 / false = play once, N = loop count).
4. **Auto-Duration Detection**: Automatically detects CSS/SMIL loop durations and Lottie `(op - ip) / fr` timing & `nativeFps`.
5. **Resolution Presets & Custom Dimensions**: Supports `original`, `1080p`, `720p`, custom scaling factors (1x-4x), or formatted resolution strings (e.g., `WIDTHxHEIGHT` like `1080x1920`, `1080x1080`).

## Usage Guidelines for AI Agents

When asked to generate a video or GIF from an SVG, Lottie `.json`, `.lottie`, or `.tgs` animation:

1. **Option A: Via MCP Tools (Recommended)**:
   - Call `inspect_svg_animation` first when examining an unfamiliar input so you can confirm its intrinsic dimensions, duration, native FPS, and loop behavior before rendering.
   - In local mode, pass `.svg`, `.json`, `.lottie`, or `.tgs` directly via `inputFilePath` (`svgFilePath` remains supported), and pass `outDir` when writing to disk to receive path-only JSON metadata (`outputFile`) without Base64 payload bloat (omit `outDir` to receive in-band Base64 media instead).
   - For inline or hosted (`MCP_HOSTED=true`) calls, pass raw SVG XML or Lottie JSON UTF-8 strings via `inputContent` (`svgContent` alias). If you only have a binary `.lottie` (ZIP) or `.tgs` (gzip) file in hosted/inline-only mode, extract/decompress the inner Lottie JSON string first (e.g. `gzip -dc sticker.tgs`, or extract `animations/*.json` / `a/*.json` from `.lottie`) before passing it to `inputContent`.
   - Set `transparent: true` and `format: "webm"`, `"webp"`, or `"gif"` if a transparent overlay or sticker is requested.
   - Set custom `resolution: "1080x1920"` for specific video aspect ratios (e.g. square 1080x1080, vertical 1080x1920).
   - SVG `<script>` tags and `on*` handlers are blocked by default. Only in **local** mode (never in `MCP_HOSTED=true`) for trusted SVGs that procedurally generate DOM/CSS/SMIL on mount, pass `allowScripts: true` to `render_svg_to_video` (or `--allow-scripts` in the CLI; `requestAnimationFrame` loops are not scrubbed frame-by-frame and external network/script URLs remain blocked).

2. **Option B: Via CLI Command**:

   ```bash
   # Animated SVG to transparent WebM
   npx -y -p @gehdoc/svg-to-video svg-to-video input.svg 60 ./out-dir -d 5 --resolution 1080x1920 --format webm --transparent --json

   # Lottie (.json), dotLottie (.lottie), or Telegram sticker (.tgs) to transparent GIF (auto-detected duration)
   npx -y -p @gehdoc/svg-to-video svg-to-video animation.json 30 ./out-dir --format gif --transparent --json
   npx -y -p @gehdoc/svg-to-video svg-to-video sticker.lottie 30 ./out-dir --format gif --transparent --json
   npx -y -p @gehdoc/svg-to-video svg-to-video sticker.tgs 60 ./out-dir --format webm --transparent --json
   ```

3. **Option C: Via Docker (Containerized SSE Server)**:
   ```bash
   docker run --rm -p 8080:8080 --shm-size=2gb gehdoc/svg-to-video mcp
   ```
   Connect your MCP client to `http://localhost:8080/sse`. Both `mcp` and `--mcp` flags are supported (the Docker entrypoint runs MCP in `--hosted` mode, so pass inline `inputContent` — or the deprecated `svgContent` alias — rather than host file paths).
