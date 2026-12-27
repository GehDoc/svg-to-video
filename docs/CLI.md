# CLI Usage

The tool is built to run in a headless environment, making it perfect for CI/CD pipelines or server-side automation.

- 📦 **npm Package**: [`@gehdoc/svg-to-video`](https://www.npmjs.com/package/@gehdoc/svg-to-video)
- 🐳 **Docker Hub Image**: [`gehdoc/svg-to-video`](https://hub.docker.com/r/gehdoc/svg-to-video)

### 🌐 Remote / Published Usage (Users)

```bash
# Run on-demand via npx from npmjs registry
npx -y -p @gehdoc/svg-to-video svg-to-video <inputPath> <fps> <outDir> [options]

# Custom video resolution (e.g., vertical video 1080x1920 or square video 1080x1080)
npx -y -p @gehdoc/svg-to-video svg-to-video input.svg 60 ./out --resolution 1080x1920

# Run official Docker image from Docker Hub
docker run --rm --user $(id -u):$(id -g) --shm-size=2gb -v $(pwd):/data:Z gehdoc/svg-to-video /data/<inputPath> <fps> /data/<outDir> [options]

# Start the stdio MCP server via CLI subcommand
npx -y -p @gehdoc/svg-to-video svg-to-video mcp
```

### 🛠 Local Development & Building (Contributors)

```bash
# Build TypeScript CLI source and run compiled ES module locally
npm run build && node dist/src/index.js <inputPath> <fps> <outDir> [options]

# Fast development execution directly from TypeScript source
npx tsx src/index.ts <inputPath> <fps> <outDir> [options]
```

> **Contributor Note**: For detailed local building, testing, Docker image creation, and tarball verification instructions, please see **[CONTRIBUTING.md](../CONTRIBUTING.md#commands--testing-strategy)**.

## Arguments

| Argument    | Description                                                   |
| ----------- | ------------------------------------------------------------- |
| `inputPath` | Path to the input `.svg`, `.json`, `.lottie`, or `.tgs` file. |
| `fps`       | Frames per second (e.g., 60).                                 |
| `outDir`    | Directory to save frames and video.                           |

## Options

| Option                  | Default                                               | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-d, --duration <secs>` | _auto-detected_                                       | Desired animation duration in seconds. If omitted, duration is auto-detected from SVG styles/attributes or Lottie/dotLottie/TGS timing (`(op - ip) / fr`).                                                                                                                                                                                                                                                                                                       |
| `--format <format>`     | `webm`                                                | Output format: `webm`, `mp4`, `mkv`, `mov`, `webp`, `gif`, `apng`, or `png`.                                                                                                                                                                                                                                                                                                                                                                                     |
| `-h, --hold <seconds>`  | `0`                                                   | Number of seconds to freeze the last frame at the end of the video.                                                                                                                                                                                                                                                                                                                                                                                              |
| `-f, --force`           | `false`                                               | Overwrite the output video if it already exists.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `--resolution <preset>` | `original`                                            | Resolution preset (`720p`, `1080p`, `original`) or custom dimension string (`WIDTHxHEIGHT`, e.g., `1080x1920`, `1080x1080`).                                                                                                                                                                                                                                                                                                                                     |
| `--scale <number>`      | `1`                                                   | Scale factor for original resolution (1-4). Only used with `--resolution original`.                                                                                                                                                                                                                                                                                                                                                                              |
| `--transparent`         | `false`                                               | Render with a transparent background (supported for `webm`, `mkv`, `mov` via `ProRes 4444`, `webp`, `gif`, `apng`; note Web Studio `mov` exports opaque only). Can be used with `--bg-color` for formats requiring color keying (e.g., `gif`).                                                                                                                                                                                                                   |
| `--bg-color <hex>`      | _none_ (or `#ffffff` for transparent `gif`)           | Background hex RGB/RGBA color for the video (e.g., `#ffffff`, `#000000`, `#11223380`). If omitted on opaque exports, no background fill is applied. When combined with `--transparent` for `gif`, requires an opaque hex RGB color (defaulting to `#ffffff` when omitted, matching Web Studio) applied inside FFmpeg's filtergraph to remove anti-aliased edge halos.                                                                                            |
| `--metadata <items...>` | _none_                                                | Metadata tags to inject (e.g., `--metadata title=MyVideo`). Mandatory attribution is automatically appended to the 'comment' tag for video and image exports.                                                                                                                                                                                                                                                                                                    |
| `--bitrate <rate>`      | _none_                                                | Target video bitrate (e.g. `5M`, `2000k`) for video formats (`mp4`, `webm`, `mkv`, `mov`). When omitted, video encoders default to CRF constant quality mode.                                                                                                                                                                                                                                                                                                    |
| `--crf <value>`         | `20` (opaque `libx264`: mp4/mkv/mov)                  | Constant Rate Factor (`0`-`63`) for video formats (e.g. `18`-`28`). Ignored if `--bitrate` is explicitly set without `--crf`.                                                                                                                                                                                                                                                                                                                                    |
| `--quality <level>`     | `85` (webp), `100` (gif)                              | Quality/compression level (`1`-`100`) for animated exports (`webp` lossy quality 1-99 or lossless RGBA at 100, `gif` palette max colors from 16 to 256, `apng` zlib compression from 1 to 9).                                                                                                                                                                                                                                                                    |
| `--loop <count>`        | `0` (infinite)                                        | Number of times to loop animated formats (`webp`, `gif`, `apng`). Default is `0` (infinite). Set `1` or `-1` for play once, or `N` for loop count.                                                                                                                                                                                                                                                                                                               |
| `--no-loop`             | `false`                                               | Disable looping for animated formats (`webp`, `gif`, `apng`), playing once. Shorthand for `--loop 1` (WebP/aPNG) or `--loop -1` (GIF).                                                                                                                                                                                                                                                                                                                           |
| `--allow-scripts`       | `false`                                               | Allow inline `<script>` and `on*` event handlers inside SVG inputs during local rendering (unsafe; scripts are blocked by default via `script-src 'none'` CSP and `--allow-scripts` is forbidden when `MCP_HOSTED` is active). Inline `<script>` blocks execute upon DOM mount (`DOMContentLoaded`/`window.onload` do not re-fire).                                                                                                                              |
| `--no-sandbox`          | _auto (sandboxed on desktop; off in containers/root)_ | Disable Chromium's OS sandbox (`--no-sandbox --disable-setuid-sandbox`). Desktop hosts keep Chromium's sandbox enabled by default; container runtimes (Docker, Podman, Kubernetes), root UID, and kernels with unprivileged user namespaces disabled automatically apply `--no-sandbox`. Pass this flag (or `PUPPETEER_ARGS="--no-sandbox"`) in AppArmor-restricted desktop environments such as Ubuntu 24.04+ if bundled Chromium fails sandbox initialization. |
| `--keep-frames`         | `false`                                               | Preserves the intermediate Puppeteer `.png` frames (`--transparent` saves raw unmatted RGBA frames before FFmpeg GIF edge matting).                                                                                                                                                                                                                                                                                                                              |
| `--ffmpeg-path <path>`  | _auto_                                                | Explicit path to custom FFmpeg binary executable (overrides system `PATH` and `FFMPEG_PATH`).                                                                                                                                                                                                                                                                                                                                                                    |
| `-q, --quiet`           | `false`                                               | Suppress interactive progress output.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `--silent`              | `false`                                               | Alias for `--quiet`.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `--json`                | `false`                                               | Output final conversion result as JSON (implies quiet mode).                                                                                                                                                                                                                                                                                                                                                                                                     |

> **Note on Video Quality & Rate-Control Parameters**: `--bitrate`, `--crf`, and `--quality` do not have universal default values because their relevance depends on the selected output format. Omitting them allows each format generator to select its native default rate-control mode (e.g., pure CRF 20 for MP4/MKV, native VP9 quality for WebM, 256-color palette for GIF) without triggering conflicting encoder flags.

> **Note on CLI GIF Memory Bounds**: When estimated raw decoded GIF frames (`width × height × 4 × (totalFrames + totalHoldFrames)`) fit within `256 MiB`, the CLI uses FFmpeg's global `palettegen` for a single shared palette. Above `256 MiB`, it automatically switches to per-frame streaming `palettegen=stats_mode=single` with `paletteuse=new=1` (and logs a warning) so FFmpeg memory stays bounded.

## Environment Variables

| Variable                                 | Scope   | Description                                                                                                                                                                                                           |
| ---------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DO_NOT_TRACK`                           | Runtime | Set to `1` or `true` to opt out of anonymous Umami telemetry event tracking.                                                                                                                                          |
| `FFMPEG_PATH` / `FFMPEG_EXECUTABLE_PATH` | Runtime | Explicit path to host FFmpeg binary executable (overrides system `PATH`; `FFMPEG_PATH` takes precedence if both are set).                                                                                             |
| `PUPPETEER_EXECUTABLE_PATH`              | Runtime | Explicit path to host Chrome or Chromium binary executable for rendering fallback.                                                                                                                                    |
| `PUPPETEER_ARGS`                         | Runtime | Additional whitespace-separated arguments passed directly to the Puppeteer `launch` method (e.g., `--proxy-server`, `--disable-gpu`). Including `--no-sandbox` also appends `--disable-setuid-sandbox` automatically. |

## Output Handling & Process Signals

The tool creates the output file in the specified `<outDir>`. The filename matches your input base name with the format's primary extension (`.webm`, `.mp4`, `.mkv`, `.mov`, `.webp`, `.gif`, or `.apng` for `--format apng`; `.png` is emitted when `--format .png` is passed explicitly). By default, it will **fail** if the destination file already exists to prevent accidental overwrites. Use `-f` to bypass this.

- **Input:** `my-animation.svg` (default)
- **Result:** `./out-dir/my-animation.webm`

- **Input:** `my-animation.svg` (`--format webp --transparent`)
- **Result:** `./out-dir/my-animation.webp`

- **Input:** `my-animation.svg` (`--format gif`)
- **Result:** `./out-dir/my-animation.gif`

- **Input:** `my-animation.json` (`--format apng`)
- **Result:** `./out-dir/my-animation.apng`

> **Rendering Backends**: Headless capture selects `SvgCLIStrategy` (isolated HTML5 CSP shell via `shared/svgSecurity.ts` blocking scripts by default unless `--allow-scripts` is passed locally, plus pre-mount DOM sanitization and request/navigation interception) for SVGs and `LottieCLIStrategy` (sandboxed `lottie_light_canvas` with `page.setRequestInterception(true)` and shared `lottiePlayerUtils`) for Lottie `.json`, `.lottie` (dotLottie), and `.tgs` animations.

### Process Cancellation (SIGINT / SIGTERM)

If execution is interrupted (e.g. via `Ctrl+C` / `SIGINT` or `SIGTERM`), the CLI cleanly cancels rendering (aborting any in-flight browser launch), terminates FFmpeg (`SIGKILL` if still alive) with a 5-second bounded exit wait, closes the Puppeteer browser via `closeBrowserSafely()` (5-second timeout with process-group `SIGKILL` fallback so wedged CDP sockets never hang), removes any partial output file, emits a `conversion-cancel` telemetry event, flushes analytics, and exits with status code 130.
