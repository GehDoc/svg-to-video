# Frequently Asked Questions

## Web Studio

### Q: Are my SVG or Lottie files uploaded to any external server?

No. The Web Studio runs 100% client-side inside your browser using WebCodecs, Dedicated Web Workers, the Web Animations API, and a sandboxed Lottie canvas renderer (`lottie_light_canvas`). Your source files and exported video frames never leave your local device.

### Q: How does frame scrubbing work for CSS and SMIL animations?

The engine mounts your SVG in an isolated offscreen canvas, programmatically pauses all CSS and SMIL animations, and advances the animation timeline frame by frame (e.g. at 24, 30, or 60 FPS) to guarantee 100% frame accuracy without skipped frames.

### Q: Are duration and frame rate (FPS) detected automatically?

Yes. For CSS and SMIL SVGs, the tool estimates total animation duration and intrinsic dimensions automatically. For Lottie (`.json`), dotLottie (`.lottie`), and Telegram sticker (`.tgs`) files, it also reads the composition's embedded frame rate (`fr`) and pre-fills the Studio FPS control (clamped cleanly for browser export) and MCP `inspect_svg_animation` `nativeFps` field.

### Q: How does the Web Studio render high-quality, flicker-free GIFs without a server?

Most browser-based GIF tools either snap colors coarsely (causing color banding) or use error diffusion dithering (which produces moving, noisy speckles across frames). The Web Studio features an in-browser encoder with custom 8x8 Bayer ordered dithering and 16-bit `rgb565` palette quantization. This disperses narrow color transitions smoothly without temporal fluttering, delivering FFmpeg-grade GIF quality directly inside your browser.

### Q: How do I preserve transparent backgrounds in exported videos?

In the **Web Studio**, select **WebM**, **MKV**, **WebP**, **aPNG**, or **GIF** as your output format, check the "Transparent Background" toggle, and ensure your source animation does not cover the viewport with an opaque background shape. For transparent **MOV** (`ProRes 4444`), use the **CLI** or **MCP** server.

### Q: How do I disable looping for animated WebPs, GIFs, or aPNGs?

In the **Web Studio**, uncheck the **Loop Animation** toggle under the Output Format selector (enabled for animated formats like WebP, GIF, and aPNG; disabled for video formats). In the **CLI**, use `--no-loop` (or `--loop 1` / `--loop -1`). In the **MCP** server, set `"loop": false` or `"loop": 1`.

## CLI, Docker & MCP Automation

### Q: Can I automate conversions in CI/CD pipelines or AI agents?

Yes! You can use the official CLI tool (`npx -y -p @gehdoc/svg-to-video svg-to-video`), the Docker image (`gehdoc/svg-to-video`), or connect to the Model Context Protocol (MCP) server for Claude Desktop, Cursor, and Antigravity.

### Q: Do I need to manually install FFmpeg to use the CLI?

No. The CLI automatically uses system FFmpeg if present on your `$PATH`, or falls back to a bundled static FFmpeg binary out of the box. You can also specify a custom binary path using `--ffmpeg-path <path>` or the `FFMPEG_PATH` environment variable.

### Q: How do I control output video quality and file size?

In the **Web Studio**, use the **Quality** selector (`Low`, `Medium`, `High`, `Very High`)—available uniformly across every export format—to balance file size and fidelity (WebCodecs bitrate scaling for WebM/MP4/MKV/MOV, `0.60`–`0.98` lossy factors for WebP, `64`–`256` palette colors for GIF, and `64`/`128`/`256` quantized colors or lossless RGBA at `Very High` for aPNG). In the **CLI** and **MCP** tools, you can fine-tune output size and fidelity using `--bitrate <rate>` (e.g. `5M`, `2000k`), Constant Rate Factor `--crf <0-63>` (e.g. `18` for near-lossless, `20` by default, `28` for compact), or `--quality <1-100>` for animated WebP (`85` default lossy, `100` lossless RGBA), GIF (color palette quantization), and aPNG (zlib compression).

### Q: Does SVG to Video execute `<script>` tags inside SVGs?

No by default. For security, Web Studio, CLI, and Hosted MCP (`MCP_HOSTED=true`) strip `<script>` tags and inline `on*` event handlers and enforce a strict `script-src 'none'` (or nonce-isolated) Content Security Policy. Power users converting trusted local SVGs that procedurally build DOM elements, CSS animations, or SMIL timelines via inline `<script>` can opt in locally using `--allow-scripts` in the **CLI** or `allowScripts: true` in **local MCP** (forbidden in Hosted MCP and unavailable in Web Studio; note that external `<script src>`, network requests, `DOMContentLoaded`/`window.onload`, and frame-accurate scrubbing of `requestAnimationFrame` loops are not supported).
