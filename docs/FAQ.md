# Frequently Asked Questions

## Web Studio

### Q: Are my SVG or Lottie files uploaded to any external server?

No. The Web Studio runs 100% client-side inside your browser using WebCodecs, Dedicated Web Workers, the Web Animations API, and a sandboxed Lottie canvas renderer (`lottie_light_canvas`). Your source files and exported video frames never leave your local device.

### Q: How does frame scrubbing work for CSS and SMIL animations?

The engine mounts your SVG in an isolated offscreen canvas, programmatically pauses all CSS and SMIL animations, and advances the animation timeline frame by frame (e.g. at 24, 30, or 60 FPS) to guarantee 100% frame accuracy without skipped frames.

### Q: Are duration and frame rate (FPS) detected automatically?

Yes. For CSS and SMIL SVGs, the engine estimates total animation duration and intrinsic dimensions automatically.

For Lottie (`.json`), dotLottie (`.lottie`), and Telegram stickers (`.tgs`), it also reads the embedded frame rate (`fr`) to pre-fill the Studio FPS control (clamped for browser export) and the MCP `inspect_svg_animation` `nativeFps` field.

### Q: How does the Web Studio render high-quality, flicker-free GIFs without a server?

Most browser-based GIF tools snap colors coarsely (causing banding) or use error-diffusion dithering (creating moving speckles across frames).

The Web Studio uses an in-browser encoder with 8x8 Bayer ordered dithering and 16-bit `rgb565` palette quantization, producing smooth color transitions without temporal shimmer.

### Q: How do I preserve transparent backgrounds in exported videos?

In **Web Studio**, choose **WebM**, **MKV**, **WebP**, **aPNG**, or **GIF**, enable **Transparent Background**, and ensure your source file has no opaque full-canvas background shape.

Need transparent **MOV** (`ProRes 4444`)? Use the **CLI** or **MCP** server.

### Q: How do I disable looping for animated WebPs, GIFs, or aPNGs?

Looping controls apply to animated image formats (**WebP**, **GIF**, and **aPNG**):

**Web Studio:** Uncheck **Loop Animation** under Output Format. · **CLI:** Pass `--no-loop` (or `--loop 1` / `--loop -1`). · **MCP:** Set `"loop": false` or `"loop": 1`.

## CLI, Docker & MCP Automation

### Q: Can I automate conversions in CI/CD pipelines or AI agents?

Yes! Automate conversions with our [CLI documentation](https://github.com/GehDoc/svg-to-video/blob/main/docs/CLI.md) ([npm package](https://www.npmjs.com/package/@gehdoc/svg-to-video)), the [Docker Hub image](https://hub.docker.com/r/gehdoc/svg-to-video), or the [Model Context Protocol (MCP) guide](https://github.com/GehDoc/svg-to-video/blob/main/docs/MCP.md) for Claude Desktop, Cursor, and Antigravity.

You can also test MCP conversions directly in your browser on [HuggingFace Spaces](https://huggingface.co/spaces/GehDoc/svg-to-video-mcp) or [Glama.ai](https://glama.ai/mcp/servers/GehDoc/svg-to-video).

### Q: Do I need to manually install FFmpeg to use the CLI?

No. The CLI automatically uses system FFmpeg if present on your `$PATH`, or falls back to a bundled static FFmpeg binary out of the box. You can also specify a custom binary path using `--ffmpeg-path <path>` or the `FFMPEG_PATH` environment variable.

### Q: How do I control output video quality and file size?

**Web Studio:** Pick a uniform **Quality** preset (`Low`, `Medium`, `High`, or `Very High`) for any format—scaling WebCodecs bitrates for video, lossy factors (`0.60–0.98`) for WebP, palette colors (`64–256`) for GIF, and quantized colors (`64/128/256`) or lossless RGBA (`Very High`) for aPNG.

**CLI & MCP (Video):** Tune target bitrate with `--bitrate <rate>` (e.g. `5M`, `2000k`) or Constant Rate Factor with `--crf <0-63>` (`20` default, `18` near-lossless, `28` compact).

**CLI & MCP (Animated Images):** Pass `--quality <1-100>` to control WebP compression (`85` lossy default, `100` lossless RGBA), GIF palette quantization, and aPNG zlib compression.

### Q: Does SVG to Video execute `<script>` tags inside SVGs?

No by default. For security, **Web Studio**, **CLI**, and **Hosted MCP** (`MCP_HOSTED=true`) strip `<script>` tags and inline `on*` event handlers and enforce a strict `script-src 'none'` (or nonce-isolated) Content Security Policy.

**Local Power Users (CLI & MCP):** Pass `--allow-scripts` in the **CLI** or `allowScripts: true` in **local MCP** to run trusted inline `<script>` blocks on DOM mount (for example, to procedurally generate DOM, CSS, or SMIL nodes). Forbidden in Hosted MCP and unavailable in Web Studio; external `<script src>`, network requests, `DOMContentLoaded`/`window.onload`, and frame-accurate scrubbing of `requestAnimationFrame` loops are not supported.
