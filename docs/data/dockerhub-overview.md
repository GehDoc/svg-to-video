# SVG to Video Converter (`gehdoc/svg-to-video`)

[🌐 **Web Studio**](https://gehdoc.github.io/svg-to-video/?utm_source=dockerhub&utm_medium=readme) • [📦 **npm**](https://www.npmjs.com/package/@gehdoc/svg-to-video) • [🤗 **HuggingFace Space**](https://huggingface.co/spaces/GehDoc/svg-to-video-mcp) • [💻 **GitHub**](https://github.com/GehDoc/svg-to-video) • [🤖 **MCP Registry**](https://registry.modelcontextprotocol.io/v0/servers/io.github.GehDoc%2Fsvg-to-video/versions/latest) • [💖 **GitHub Sponsor**](https://github.com/sponsors/GehDoc) • [📜 **License MIT**](https://github.com/GehDoc/svg-to-video/blob/main/LICENSE) • [⚖️ **Third-Party Notices**](https://github.com/GehDoc/svg-to-video/blob/main/THIRD_PARTY_NOTICES.md)

A high-fidelity multi-arch (`linux/amd64`, `linux/arm64`) tool powered by Chromium and FFmpeg to render animated SVGs (CSS & SMIL) and self-contained Lottie (`.json`, `.lottie`, `.tgs`) animations into video files (WebM, MP4, MKV, MOV) or animated images (WebP, aPNG, GIF) with full alpha-channel background transparency.

---

## 🚀 Quick Start

### 1. Render an SVG or Lottie (`.json`, `.lottie`, `.tgs`) to Video, WebP, aPNG, or GIF (CLI Mode)

Run the container locally to convert an animation file (add `:Z` to `-v` for SELinux / Fedora compatibility):

```bash
# Animated SVG (CSS/SMIL) to transparent WebM (WebM is the default format)
docker run --rm \
  --user $(id -u):$(id -g) \
  --shm-size=2gb \
  -v "$(pwd)":/data:Z \
  gehdoc/svg-to-video /data/input.svg 60 /data -d 5 --transparent

# Animated SVG to transparent animated WebP (play once / no loop)
docker run --rm \
  --user $(id -u):$(id -g) \
  --shm-size=2gb \
  -v "$(pwd)":/data:Z \
  gehdoc/svg-to-video /data/input.svg 60 /data -d 5 --format webp --transparent --no-loop

# Lottie (.json) or dotLottie (.lottie) with auto-detected duration to transparent GIF
docker run --rm \
  --user $(id -u):$(id -g) \
  --shm-size=2gb \
  -v "$(pwd)":/data:Z \
  gehdoc/svg-to-video /data/animation.lottie 30 /data --format gif --transparent

# Telegram Sticker (.tgs) to MP4 (auto-detected duration & native FPS)
docker run --rm \
  --user $(id -u):$(id -g) \
  --shm-size=2gb \
  -v "$(pwd)":/data:Z \
  gehdoc/svg-to-video /data/sticker.tgs 30 /data --format mp4
```

_(Creates `/data/input.webm`, `/data/input.webp`, `/data/animation.gif`, and `/data/sticker.mp4`)._

---

### 2. Run in MCP Server Mode (AI Agent Integration — SSE)

Expose a containerized Server-Sent Events (SSE) MCP server for AI Assistants (Claude Desktop, Cursor, Antigravity) or custom agents:

```bash
docker run --rm \
  -p 8080:8080 \
  --shm-size=2gb \
  gehdoc/svg-to-video mcp
```

_(Connect your MCP client to `http://localhost:8080/sse`). Both `mcp` and `--mcp` flags are supported._

> **Security & Cloud Notes:**
>
> - **Hosted Sandboxing**: The containerized SSE server runs with `--hosted` mode enabled, enforcing in-memory UTF-8 SVG/Lottie JSON processing (`inputContent` / legacy `svgContent`, capped at 10 MiB) and in-band media responses (capped at `50 MiB` by default, configurable or disableable with `0` via `MCP_HOSTED_MAX_RESPONSE_BYTES`) to protect host filesystems. Compressed `.lottie`/`.tgs` archives are supported natively via CLI or local `mcp:stdio` (`inputFilePath`); in `--hosted` mode, extract their inner Lottie JSON before passing to `inputContent`. SVG rendering strips scripts/handlers under `script-src 'none'` CSP and request interception by default (local-only `--allow-scripts` / `allowScripts` opt-in is available in CLI and `mcp:stdio` and forbidden in `--hosted`), and Lottie playback uses sandboxed `lottie_light_canvas` with CSP & request interception (blocking JS expressions, CSS font injection, and external asset URLs).
> - **Concurrency & Queue Protection**: `--hosted` defaults to `MCP_MAX_CONCURRENCY=2`, `MCP_MAX_QUEUE_SIZE=4`, and `MCP_QUEUE_TIMEOUT_MS=30000` (all configurable via `-e`) to protect `/dev/shm` and container memory under concurrent render bursts.
> - **Cloud PaaS Port Binding**: The SSE server defaults to port `8080`, and dynamically binds to `$PORT` if set by cloud container hosts.
> - **Stdio Fallback**: If you require standard I/O rather than SSE, run with `gehdoc/svg-to-video mcp:stdio`.

---

## 📚 Documentation

For advanced parameters, environment variables, and integration details:

- 📖 **[CLI Documentation (`docs/CLI.md`)](https://github.com/GehDoc/svg-to-video/blob/main/docs/CLI.md)** — Options, flags, resolution presets, and process handling.
- 🤖 **[MCP & Agent Guide (`docs/MCP.md`)](https://github.com/GehDoc/svg-to-video/blob/main/docs/MCP.md)** — Tools schema, agent operator prompts, and client configurations.
- 🛡️ **[Security Architecture (`docs/SECURITY.md`)](https://github.com/GehDoc/svg-to-video/blob/main/docs/SECURITY.md)** — Sandboxing, decompression bounds, CSP, and payload limits.

---

## 📄 License

This project is open-source software licensed under the [MIT License](https://github.com/GehDoc/svg-to-video/blob/main/LICENSE).

> **Third-Party Binary Notices**: This Docker image bundles static `ffmpeg` and `ffprobe` binaries from `mwader/static-ffmpeg` (compiled with `libx264` and distributed under **GPLv3**), plus Debian packages (`chromium`, fonts). See [`THIRD_PARTY_NOTICES.md`](https://github.com/GehDoc/svg-to-video/blob/main/THIRD_PARTY_NOTICES.md) (and `/app/THIRD_PARTY_NOTICES.md` / `/app/THIRD_PARTY_GPL-3.0.txt` inside the image) for full license terms, source links, and the GPLv3 Corresponding Source offer.
