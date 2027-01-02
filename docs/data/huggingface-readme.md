---
title: SVG to Video — Live MCP Playground & Integration Hub
emoji: 🎬
colorFrom: indigo
colorTo: blue
sdk: gradio
sdk_version: 6.34.0
python_version: '3.12'
app_file: app.py
pinned: false
license: mit
short_description: Convert SVGs & Lottie (.json/.lottie/.tgs) to Video via MCP
tags:
  - mcp
  - model-context-protocol
  - svg
  - lottie
  - dotlottie
  - tgs
  - video-generation
  - puppeteer
---

# 🎬 SVG to Video — Live MCP Playground & Client

**Turn animated vector graphics (CSS & SMIL SVGs and Lottie `.json`, `.lottie`, `.tgs` animations) into crisp WebM, MP4, MKV, MOV, WebP, aPNG, or GIF files.**

This Space serves two distinct purposes:

1. **⚡ An Interactive Playground:** Test and render animated SVGs and Lottie `.json` animations directly in your browser using our auto-generated UI (extract inner JSON first for `.lottie`/`.tgs` archives).
2. **🔌 An Integration Hub for AI Agents:** Learn how to connect your local AI assistants (Claude Desktop, Cursor) to our Model Context Protocol (MCP) server so LLMs can render video assets programmatically.

---

## ❓ The Problem & The Solution

- **The Problem:** LLMs like Claude or GPT-4o are great at generating code for complex SVG or Lottie animations (glowing loaders, UI banners, vector logos). However, text-based AI models cannot natively render or export those animations into downloadable video (`.mp4`) or image (`.gif`) files.
- **The Solution (`svg-to-video-mcp`):** By attaching this MCP server to your AI agent, your LLM gains native tools to inspect timing/native FPS and convert animations into high-fidelity video or animated image assets directly inside your chat session.

---

## ⚡ How to Use This Space

### Mode 1: Live Interactive Test (Tab 1)

Use the **Live Tool Inspector** tab to test the rendering engine manually. Paste any SVG code (CSS keyframes or native SMIL `<animate>`, `<animateTransform>`) or self-contained Lottie `.json` (for `.lottie` ZIP or `.tgs` gzip files, extract the inner Lottie JSON first), tweak parameters (FPS, duration, resolution, transparency), and click **Run Tool** to generate and preview your video/GIF.

### Mode 2: Connect Local AI Agents (Tab 2)

Copy the configuration snippet below into your AI assistant to give it video-rendering capabilities.

---

## 🔌 Quick Integration Guide (Claude Desktop & Cursor)

Add this block to your local AI agent configuration:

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

### Configuration File Paths

- **Claude Desktop (macOS):** `~/Library/Application Support/Claude/claude_desktop_config.json`

- **Claude Desktop (Windows):** `%APPDATA%\Claude\claude_desktop_config.json`

- **Linux:** `~/.config/Claude/claude_desktop_config.json`

- **Cursor IDE:** Settings ➔ Features ➔ MCP ➔ Add New MCP Server (`type: command`)

### 💡 Execution Modes (`--hosted` Parameter)

The server supports two distinct security and data delivery modes:

- **Standard Local Mode (Recommended for Desktop Agents):**
  - **Config:** `args: ["-y", "-p", "@gehdoc/svg-to-video", "svg-to-video-mcp"]`
  - **Behavior:** Grants your local AI agent full filesystem access and optional `allowScripts: true` opt-in for trusted inline SVG `<script>` blocks. It can read input `.svg`, `.json`, `.lottie`, and `.tgs` files directly from your workspace (`inputFilePath` / legacy `svgFilePath`) and save rendered WebM, MP4, MKV, MOV, WebP, aPNG, or GIF files straight to your project folders (`outDir`).

- **Hosted Sandboxed Mode (`--hosted`):**
  - **Config:** `args: ["-y", "-p", "@gehdoc/svg-to-video", "svg-to-video-mcp", "--hosted"]`
  - **Behavior:** Enforces sandboxing for multi-tenant or web-hosted deployments (like this Hugging Face Space):
    - **No Filesystem or Scripts:** Omits and rejects `inputFilePath`, `svgFilePath`, `outDir`, and `allowScripts`.
    - **Inline UTF-8 Input & In-Band Delivery:** Requires `inputContent` (`svgContent` alias, capped at `10 MiB`; inline `.lottie`/`.tgs` archives return extraction instructions) and returns Base64 media in-band via JSON-RPC.
    - **Renderer Isolation:** SVGs run under strict `script-src 'none'` CSP and inert sanitization; Lottie runs via sandboxed `lottie_light_canvas` (blocking JS expressions, CSS font injection, and external asset/font URLs).
    - **Concurrency Limits:** Defaults to `MCP_MAX_CONCURRENCY=2`, `MCP_MAX_QUEUE_SIZE=4`, and `MCP_QUEUE_TIMEOUT_MS=30000` to protect container memory and `/dev/shm` under concurrent bursts.

---

## 🔗 Official Project Links

- 📦 **npm Package:** [`@gehdoc/svg-to-video`](https://www.npmjs.com/package/%40gehdoc/svg-to-video)

- 🐙 **GitHub Repository:** [GehDoc/svg-to-video](https://github.com/GehDoc/svg-to-video)

- 🌐 **Browser Web Studio:** [gehdoc.github.io/svg-to-video/](https://gehdoc.github.io/svg-to-video/?utm_source=huggingface&utm_medium=space)

- 🤖 **Official MCP Registry:** [`io.github.GehDoc/svg-to-video`](https://registry.modelcontextprotocol.io/?q=io.github.GehDoc%2Fsvg-to-video)
