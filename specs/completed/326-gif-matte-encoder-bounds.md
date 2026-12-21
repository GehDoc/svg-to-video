# Spec: 326 - Fix GIF Matte Compositing Halos, CLI Matte Roundtrip, and Encoder Memory Bounds

**GitHub Issue**: [#326](https://github.com/GehDoc/svg-to-video/issues/326)
**Status**: 🟢 Completed

## 🎯 Objective

Eliminate GIF semi-transparent edge halos caused by alpha-boosting compositing math, remove the expensive per-frame Chromium PNG/Base64 roundtrip for CLI GIF edge matting (with consistent default matte behavior), and enforce deterministic memory caps, hold-frame collapsing, and drift-free frame timing across Web and CLI animated image encoders.

## 🛠 Technical Strategy

- **Core Technologies**: Canvas 2D Porter-Duff compositing (`shared/canvasCompositing.ts`), FFmpeg filtergraph edge matting (`drawbox` + `overlay=format=rgb` + `alphamerge` in `GifFormatGenerator.ts`), Web Studio `ApngEncoder` (`upng-js`) & `GifEncoder` (`gifenc`), Dedicated Encoding Worker (`encoding.worker.ts`), CLI Puppeteer + FFmpeg.
- **Architecture**: Shared pure compositing, hex color parsing, & dimension bounds in `shared/`, Web Studio encoders & worker IPC in `web/src/`, CLI runtime & format generators (`CLIFormatContext`) in `src/`.
- **Key Dependencies**: Zero runtime PNG dependencies (`pngjs` stays strictly in `devDependencies` for E2E test helpers); CLI GIF edge matting runs inside FFmpeg's filtergraph (`tests/pack.spec.ts` remains at `49` shipped files).
- **State Architecture & Source of Truth**:
  - Define `DEFAULT_MATTE_COLOR = '#ffffff'` in `shared/canvasCompositing.ts` so Web Studio (`DEFAULT_STUDIO_CONFIG.backgroundColor = '#ffffff'`) and CLI/MCP (color-keyed `--transparent` exports without `--bg-color`) share a single format-agnostic default matte source of truth.
  - Extend `VideoEncoder` (`web/src/utils/encoders/types.ts`) with optional `prepareHold?()` and `addHoldFrame?(timestampMs, durationMs)` lifecycle hooks so `encoding.worker.ts` and `MainThreadEncodingSession` share one unified hold-frame protocol without duplicating encoder-specific branching.
  - Accumulate timing error explicitly inside `ApngEncoder` (`targetMs` / `emittedMs`) and `GifEncoder` (`targetMs` / `emittedCentiseconds`), validating `Number.isFinite(durationMs) && durationMs > 0` and resetting state cleanly in `init()`, `cancel()`, and `finalize()`.
- **UI, Interaction & Motion Budget**:
  - Layout stability: In `web/src/components/ConfigPanel.tsx`, clarify the background color label (`Edge Matte Color` when `isTransparent && needsColorKeying`) and keep a persistent `.hint-text.hint-text--info` element mounted inside the Background `.input-group` (matching the Capture Method pattern) so toggling `Transparent Background` causes zero conditional DOM shifts (CLS).
  - Motion constraints: No hover transforms (`translateY`/`scale`) or new animations.
  - CSS hygiene: Zero `!important` and zero inline styles; use existing semantic classes (`.hint-text`, `.hint-text--info`) and tokens from `web/src/index.scss`.
- **Security & Trust Boundaries**:
  - Untrusted input bounds: Enforce `MAX_APNG_BUFFER_BYTES = 256 * 1024 * 1024` raw RGBA byte budget (checked _before_ `ctx.getImageData` allocation) in `ApngEncoder`, `MAX_GIF_BUFFER_BYTES = 256 * 1024 * 1024` encoded byte budget in `GifEncoder`, and `MAX_CLI_GIF_GLOBAL_PALETTE_BYTES = 256 * 1024 * 1024` raw frame threshold in `GifFormatGenerator` (falling back to $O(1)$ streaming `palettegen=stats_mode=single` + `paletteuse=new=1` above threshold to prevent multi-GB FFmpeg OOM), alongside shared `MAX_FPS = 240`, `MAX_DURATION_SECONDS = 3600`, and `MAX_TOTAL_FRAMES = 216_000` limits in `shared/dimensionUtils.ts`.
  - Hex-only `bgColor` / matte validation: Enforce hex-only `#RGB` / `#RGBA` / `#RRGGBB` / `#RRGGBBAA` (`parseHexRgba`, `isValidHexColor`, `isOpaqueHexColor` in `shared/cssUtils.ts`) across CLI/MCP/Web Studio, rejecting translucent hex colors on color-keyed transparent `gif` exports, and normalizing CLI GIF matte colors strictly to `0xRRGGBB` literals before passing to FFmpeg `drawbox`.
  - 16-bit container delay guards: Split `ApngEncoder` `fcTL` frame delays exceeding `65535` ms into shared-`ArrayBuffer` entries (without double-counting `totalRawBytes` since `UPNG.encode` reads `bufs` non-destructively), and clamp single-frame `GifEncoder` centisecond delays to `65535` (`655_350` ms) to prevent `uint16` wraparound.

### Detailed Component Design

1. **GIF Edge-Matting Math (`shared/canvasCompositing.ts`)**:
   - Explicitly reset `ctx.globalCompositeOperation = 'source-over'` at the start of `compositeFrame()`.
   - Replace the current `source-in` + `source-over` sequence (which computes $\alpha_{\text{out}} = 1 - (1 - \alpha)^2$) when `needsColorKeying` is true:
     1. `ctx.drawImage(source, 0, 0, width, height)` — writes premultiplied $(\alpha C_s, \alpha)$.
     2. `ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = backgroundColor; ctx.fillRect(0, 0, width, height);` — blends matte behind foreground.
     3. `ctx.fillStyle = DEFAULT_MATTE_COLOR; ctx.fillRect(0, 0, width, height);` — no-op when `backgroundColor` is opaque, and guarantees destination alpha is `1` even when `backgroundColor` has $\alpha_b < 1$ (e.g. `rgba(...)` / `transparent`), preventing alpha erosion.
     4. `ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(source, 0, 0, width, height);` — masks back to original foreground alpha $\alpha$ while preserving the blended RGB color, so $\alpha_{\text{out}} = \alpha$ prior to GIF's `< 128` transparency cutoff.
     5. Reset `ctx.globalCompositeOperation = 'source-over'`.
2. **Web Studio UI Clarification (`web/src/components/ConfigPanel.tsx`)**:
   - When `isTransparent && currentFormatInfo?.needsColorKeying`, label the background color control `Edge Matte Color` (preserving `aria-label="Background color hex code"` on the hex text input for accessibility and test parity).
   - Keep a persistent `.hint-text.hint-text--info` element inside the Background `.input-group` explaining the active behavior (edge matte color for GIF transparency vs solid canvas background vs disabled for alpha-preserving formats).
3. **CLI GIF Matting in FFmpeg & Default Matte Alignment (`src/index.ts`, `src/formats/generators/GifFormatGenerator.ts`)**:
   - Remove the per-frame `page.evaluate()` `<img>.decode()` → `#matte-canvas` → `toDataURL('image/png')` roundtrip and `window.__compositeFrame` injection.
   - Pass optional `bgColor` via `CLIFormatContext` to `GifFormatGenerator`: when `transparent` is `true`, validate `bgColor ?? DEFAULT_MATTE_COLOR` (`#ffffff`) with `isValidHexColor()` + `isOpaqueHexColor()`, convert via `parseOpaqueHexRgb()` to `0xRRGGBB`, and prepend `format=rgba,split=3[fg][bgsrc][asrc];[bgsrc]drawbox=t=fill:c=0xRRGGBB@1:replace=1[bg];[asrc]alphaextract[alpha];[bg][fg]overlay=format=rgb[rgb];[rgb][alpha]alphamerge` before `tpad` / `palettegen`, keeping Puppeteer PNGs raw (so `--keep-frames` saves unmatted PNGs) and avoiding any Node PNG re-encoding or extra runtime dependency (`pngjs` stays in `devDependencies`).
   - Expose optional `getWarnings?(options: CLIFormatContext): string[]` on `CLIFormatGenerator` so `src/index.ts` emits format warnings (such as `GifFormatGenerator` exceeding `256 MiB`) without switching on `generator.id`, and resolve format capabilities via `formatRegistry.resolveFormatAndExtension()` in `src/mcp.ts`.
   - Document default `#ffffff` matte behavior, hex-only `--bg-color` constraints, and `--keep-frames` raw PNG behavior in `docs/CLI.md`, `docs/MCP.md`, `src/index.ts`, and `src/mcp.ts`.
4. **Web `ApngEncoder` Memory Budget, Hold Collapsing & Timing (`web/src/utils/encoders/ApngEncoder.ts`, `types.ts`, `encoding.worker.ts`, `encodingWorkerClient.ts`)**:
   - Add `MAX_APNG_BUFFER_BYTES = 256 * 1024 * 1024` and check `this.totalRawBytes + expectedBytes > MAX_APNG_BUFFER_BYTES` _before_ calling `this.ctx.getImageData()`; on overflow, call `this.cancel()` and throw a descriptive error.
   - Add optional `prepareHold?(): void` and `addHoldFrame?(timestampMs, durationMs): Promise<void>` to `VideoEncoder`, invoked symmetrically by both `encoding.worker.ts` (`PREPARE_HOLD`, `PREPARE_HOLD_PIXELS`, `ADD_HOLD_FRAME`) and `MainThreadEncodingSession` (`prepareHold`, `prepareHoldPixels`, `addHoldFrame`).
   - In `ApngEncoder`, track `holdFrameCaptured` (reset in `init()`, `cancel()`, `finalize()`, and `addFrame()`): `prepareHold()` resets `holdFrameCaptured = false`; the first `addHoldFrame()` captures the hold canvas frame once via `addFrame()` and sets `holdFrameCaptured = true`; subsequent `addHoldFrame()` calls extend `this.frames[this.frames.length - 1].delay` up to `65535` ms per `fcTL` chunk, splitting into shared-`ArrayBuffer` `EncoderFrame` entries only when `delay` would exceed `65535` ms (zero extra RGBA buffer allocation).
   - Accumulate frame duration rounding error (`targetMs` / `emittedMs`, validated finite `> 0`) matching `WebpEncoder`, and guard `65535` ms `fcTL` limits uniformly via a helper.
5. **Web `GifEncoder` Byte Cap & Centisecond Timing (`web/src/utils/encoders/GifEncoder.ts`)**:
   - Add `MAX_GIF_BUFFER_BYTES = 256 * 1024 * 1024`, checking `this.encoder.bytesView?.()?.byteLength ?? 0` after `writeFrame` and throwing after `this.cancel()` if exceeded.
   - Validate `Number.isFinite(durationMs) && durationMs > 0` and accumulate frame-duration rounding error in 10ms centisecond units (`targetMs` / `emittedCentiseconds`), clamping single-frame centiseconds to `[1, 65535]` and emitting `delay: frameCentiseconds * 10` so 24fps (`41.67ms`) and 60fps (`16.67ms`) maintain accurate playback speed without cumulative drift.
6. **CLI `GifFormatGenerator` `palettegen` Memory Bounds (`src/formats/generators/GifFormatGenerator.ts`, `src/index.ts`, `src/formats/types.ts`)**:
   - Export `MAX_CLI_GIF_GLOBAL_PALETTE_BYTES = 256 * 1024 * 1024` and a pure `shouldUseStreamingGifPalette(options)` helper.
   - Add optional `width?`, `height?`, and `totalFrames?` fields on `CLIFormatOptions` (preserving test backwards compatibility); `src/index.ts` supplies all three and emits `logger.warn(...)` when `shouldUseStreamingGifPalette(formatOptions)` is true.
   - When estimated raw frames `width * height * 4 * (totalFrames + ceil(fps * hold))` exceed `MAX_CLI_GIF_GLOBAL_PALETTE_BYTES`, `GifFormatGenerator.buildFfmpegArgs()` automatically switches FFmpeg filtergraph from global `palettegen` (which buffers all decoded frames in `[b]` until EOF) to streaming `palettegen=stats_mode=single` + `paletteuse=new=1` ($O(1)$ frame memory).
   - Document global vs streaming `palettegen` memory trade-off in `docs/CLI.md` and `docs/ARCHITECTURE.md`.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect (`fcfc6219-cbbf-4604-a4e9-c3aa6fba5e2b`)_

### 🎯 Architecture & Strategy Assessment

- Porter-Duff replacement (`drawImage` -> `destination-over` -> `destination-in`) mathematically preserves $\alpha_{\text{out}} = \alpha$ while blending semi-transparent edge pixels against the matte color; `compositePixelBuffer()` cleanly inherits this behavior via its `{ alpha: true }` scratch canvas.
- Moving MIT-licensed `pngjs` to `dependencies` eliminates the per-frame Chromium PNG/Base64 roundtrip, while `DEFAULT_GIF_MATTE_COLOR = '#ffffff'` aligns CLI/MCP and Web Studio without breaking `validateOptions.ts`.
- Optional `prepareHold?()` / `addHoldFrame?()` hooks and 256 MiB caps preserve backwards compatibility for existing video/WebP encoders and mocks.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers (Resolved in Revised Spec)**:
  1. `GifEncoder` buffer-size probe initially referenced non-existent `stream.pos` and missed optional-call syntax `bytesView?.()`, which would throw in `GifEncoder.test.ts` mocks. Updated to `this.encoder.bytesView?.()?.byteLength ?? 0`.
  2. `tests/pack.spec.ts` asserts exact tarball file count (`49`) and `REQUIRED_FILES`; adding `src/utils/mattePng.ts` increases this to `50`. Added updating `tests/pack.spec.ts` to the Task List.
- **🟡 Recommendations (Incorporated into Revised Spec)**:
  1. Handle semi-transparent `backgroundColor` ($\alpha_b < 1$) consistently via a second `'destination-over'` `#ffffff` fill before `'destination-in'` in `compositeFrame()`, resetting `globalCompositeOperation = 'source-over'` upfront, and flattening matte alpha in CLI color resolution.
  2. Check `ApngEncoder` raw byte budget _before_ `ctx.getImageData()`, reset `holdFrameCaptured` across `init`/`cancel`/`finalize`/`addFrame`, validate `durationMs > 0` in both `ApngEncoder` and `GifEncoder`, and split `> 65535` ms `fcTL` delays uniformly without double-counting `totalRawBytes`.
  3. Validate PNG signature + `IHDR` dimensions _before_ `PNG.sync.read()` in `mattePngBuffer()`, use `document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')` in Chromium CSS color resolution (safe inside SVG XML docs), and verify against `'#000000'` / `'#ffffff'` sentinels.
  4. Keep the Background `.hint-text` persistently mounted in `ConfigPanel.tsx` for layout stability; keep `GifFormatGenerator.buildFfmpegArgs()` pure via `shouldUseStreamingGifPalette()`; include `docs/MCP.md` in docs updates.
- **💡 Suggestions (Tracked in Verification & Implementation)**:
  - Add an unmocked `UPNG.encode` + `UPNG.decode` round-trip test for `> 65535` ms collapsed hold delays.
  - Add a CLI E2E test verifying `--format gif --transparent` without `--bg-color` mats against `#ffffff`, and clamp single-frame `GifEncoder` centiseconds to `65535`.

### 🚦 Verdict

- 🔴 Needs Revision (initial draft) ➔ **Blockers & Recommendations addressed in revised spec above before kickoff.**

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Compositing & UI Clarity**
  - [x] Fix `compositeFrame()` in `shared/canvasCompositing.ts` (`destination-over` + `DEFAULT_MATTE_COLOR` fallback + `destination-in`) and export `DEFAULT_MATTE_COLOR = '#ffffff'`
  - [x] Update `shared/canvasCompositing.test.ts` and add real-pixel alpha preservation verification
  - [x] Clarify GIF edge-matte label & persistent hint in `web/src/components/ConfigPanel.tsx` and update `ConfigPanel.test.tsx`
- [x] **CLI FFmpeg Edge Matting & Default Matte Alignment**
  - [x] Keep `pngjs` in `devDependencies` (`tests/pack.spec.ts` `REQUIRED_FILES` & count `49`) and remove temporary `src/utils/mattePng.ts`
  - [x] Move CLI transparent GIF edge matting into `GifFormatGenerator.buildFfmpegArgs()` (`drawbox` + `overlay=format=rgb` + `alphamerge`) via `CLIFormatContext.bgColor` with `parseHexRgba()` validation + `src/formats/registry.test.ts` unit tests
  - [x] Remove per-frame Chromium `#matte-canvas` roundtrip in `src/index.ts`, pipe raw Puppeteer PNGs to FFmpeg (`--keep-frames` preserves unmatted PNGs), and enforce opaque `#RGB`/`#RRGGBB` matte for transparent GIFs across CLI/MCP/Web Studio
- [x] **Encoder Memory Bounds, Hold Collapsing & Timing**
  - [x] Add `MAX_APNG_BUFFER_BYTES` (pre-`getImageData` check), `prepareHold`/`addHoldFrame` hold collapsing (`65535` ms `uint16` splitting), and 1ms duration error accumulation in `ApngEncoder.ts` + unit & unmocked `UPNG.decode` roundtrip tests
  - [x] Wire `prepareHold?()` / `addHoldFrame?()` symmetrically in `web/src/utils/encoders/types.ts`, `encoding.worker.ts`, and `encodingWorkerClient.ts` + tests
  - [x] Add `MAX_GIF_BUFFER_BYTES` (`bytesView?.()?.byteLength ?? 0`) and centisecond duration error accumulation (clamped `[1, 65535]`) in `GifEncoder.ts` + tests
  - [x] Add `MAX_CLI_GIF_GLOBAL_PALETTE_BYTES` + pure `shouldUseStreamingGifPalette()` streaming `palettegen=stats_mode=single` fallback in `GifFormatGenerator.ts` + `src/index.ts` warning + tests
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `src/index.ts` help text, and `src/mcp.ts` `bgColor` schema description
  - [x] Audit `docs/SECURITY.md` (document encoder memory caps and Node PNG pre-decode / matting bounds)
  - [x] Audit `README.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, and `package.json` keywords (verify no drift)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (single source of truth, atomic reset, no loose duplicate setters)
  - [x] CSS hygiene verified (zero `!important`, semantic variables from `index.scss`)
  - [x] UI stability & motion verified (no layout shifting, no unprompted hover transforms)
  - [x] Verification tests passing cleanly
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review(s) below (CLI/Core & Web Studio; resolve all `🔴`/`🟠` findings)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit` (including `shared/canvasCompositing.test.ts`, `shared/cssUtils.test.ts`, `ApngEncoder.test.ts`, `GifEncoder.test.ts`, `encodingWorkerClient.test.ts`, `ConfigPanel.test.tsx`, `src/formats/registry.test.ts`)
- [x] CLI & MCP Integration Tests: `npm run test:cli` and `npm run test:mcp`
- [x] Packaging Snapshot & Runtime Deps: `npm run test:pack`
- [x] Build, Lint, Format & Type-Check: `npm run check:fast`, `npm run build`, and `npm run build -w web`
- [x] Web Studio Visual/E2E Tests: `npm run test:visual -w web` and `npm run test:web -w web` (as applicable)

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect (`cbcb1c79-74fa-4cb5-8231-a8b05908f214`, `147f88c9-7575-48af-a58c-db973a7143c5`, `4e9645e8-432b-4fb7-84a6-2e1e6da05abb`, `e2a5f212-62d8-46bd-9a28-ae0f25a994dc`, `4099b4b7-f8d6-4374-801a-22423860da69`)_

### 🎯 Scope & Diff Verification

- Audited `git diff main` across shared contracts, CLI/Core, Web Studio encoders/worker/UI, tests, `package.json`, `package-lock.json`, and documentation (`docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`).
- Added `parseOpaqueHexRgb()` in `shared/cssUtils.ts` backing `isOpaqueHexColor()` and `GifFormatGenerator.resolveOpaqueFfmpegHexMatte()`, renamed `DEFAULT_GIF_MATTE_COLOR` -> `DEFAULT_MATTE_COLOR`, introduced `CLIFormatGenerator.getWarnings()` to remove the format selector from `src/index.ts`, normalized `src/mcp.ts` pre-validation via `formatRegistry.resolveFormatAndExtension()` (including `isHosted` ordering & `supportsAlpha` error parity), and removed the `'GIF'` reference from `ConfigPanel.tsx` edge-matte hint copy.

### 🛡️ Runtime Safety, Memory & Security

- Porter-Duff `drawImage` -> `destination-over` (matte + `#ffffff` backing) -> `destination-in` preserves source alpha $\alpha$ across `compositeFrame()` and `compositePixelBuffer()`, while FFmpeg `drawbox` + `overlay=format=rgb` + `alphamerge` mirrors exact alpha-preserving edge matting in CLI without Chromium roundtrips or Node PNG decoding.
- `shouldColorKey` (`isTransparent && encoder.needsColorKeying`) cleanly separates opaque GIF solid fills from transparent GIF edge matting in `encoding.worker.ts` and `MainThreadEncodingSession`.
- `ConfigPanel.tsx` uses semantic CSS classes with persistent `.hint-text` layout stability, zero inline styles, and zero `!important`.

### 📝 Documentation, Security & SEO Audit

- `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `src/index.ts`, and `src/mcp.ts` accurately document `#ffffff` default GIF matting, hex-only `--bg-color`/`bgColor` constraints, FFmpeg filtergraph edge matting (`--keep-frames` raw PNGs), 256 MiB encoder caps, and CLI streaming `palettegen=stats_mode=single` fallback.

### 🔍 Findings

- **🔴 Action Required**: None remaining (`mattePng.ts` removed and `package.json` / `package-lock.json` restored to `pngjs` in `devDependencies`).
- **🟡 Recommendations**: Added `GifFormatGenerator` FFmpeg filtergraph matting unit tests in `src/formats/registry.test.ts` and refreshed spec review metadata alongside full CI/test re-verification.
- **💡 Suggestions**: Future polish noted (`aria-describedby` on hex input, CLI negative `--hold` parity, optional `--keep-frames` raw PNG E2E assertion).

### 🚦 Verdict

- 🟢 Ready for Human Review (verified across unit, visual, web E2E, pack, CLI, MCP, and lint/type-check suites)

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`d468dc70-df38-4d9a-9bc5-b026f27b6d28` -> `c85d2417-6764-4cfd-a3bc-d883c631bd0e` -> `9bf6f967-1590-4076-b4d4-c0ed7e731cb0` -> `ae8b85a3-58f9-4629-99a7-cd4736dab4f5`) and External Web Studio Security Auditor (`4a6d5e21-c34a-448e-b077-8546dc461b10` -> `fde56c76-4999-4e84-8924-448152a4413d`)_

### 🧭 Trust Boundary & Surface Assessment

- **CLI / MCP / Core**: `parseHexRgba()`, `isValidHexColor()`, and `isOpaqueHexColor()` (`shared/cssUtils.ts`) strictly validate hex-only `--bg-color` / `bgColor` values in `src/utils/validateOptions.ts` and `src/mcp.ts`, rejecting translucent matte colors on transparent color-keyed `gif` exports. `resolveOpaqueFfmpegHexMatte()` (`GifFormatGenerator.ts`) fails closed on invalid/translucent inputs and normalizes colors strictly to canonical `0x[0-9a-f]{6}` literals before FFmpeg `drawbox` interpolation (no shell execution; no custom PNG decoder in runtime `dependencies`). `GifFormatGenerator` fails safe to $O(1)$ streaming `stats_mode=single` above `256 MiB` or on invalid numeric bounds.
- **Web Studio**: `ApngEncoder` and `GifEncoder` validate integer canvas bounds via `assertCanvasDimensions` and enforce `256 MiB` memory caps (including projected `UPNG.encode` frame-array size and `MAX_APNG_SINGLE_STEP_DURATION_MS` step caps prior to `getImageData()`). `Studio.tsx` and `useRenderer.ts` enforce shared `MAX_DURATION_SECONDS` (`3600s`), `MAX_FPS` (`240`), and `MAX_TOTAL_FRAMES` (`216,000`) bounds.

### 🔍 Security Findings

- **CLI / MCP / Core (`ae8b85a3-58f9-4629-99a7-cd4736dab4f5`)**: `0` Critical/High, `0` Medium; `isHosted` guard ordering, `supportsAlpha` error parity in `src/mcp.ts`, `typeof color === 'string'` guard in `parseHexRgba()`, and `docs/SECURITY.md` wording tightened.
- **Web Studio (`fde56c76-4999-4e84-8924-448152a4413d`)**: `0` Critical/High, `0` Medium (`compositePixelBuffer()` default matte fallback and `fps < 1` Low/Hardening items resolved and verified).

### 🚦 Security Verdict

- 🟢 Approved (both CLI/Core and Web Studio surfaces approved on re-review)

## 📝 Change Log

- _2026-12-20: Initial spec created and updated after Staff Full-Stack Architect subagent spec review (`fcfc6219-cbbf-4604-a4e9-c3aa6fba5e2b`) for Issue #326._
- _2026-12-21: Implemented GIF edge-matting fix, CLI Node PNG matting & `#ffffff` default matte, Web encoder memory bounds/hold collapsing/drift-free timing, CLI streaming `palettegen` fallback, and docs/security updates; resolved all PR & split Security audit findings (`🟡 To be reviewed`)._
- _2026-12-21: Addressed human PR review feedback: restricted CLI/MCP/keyed-GIF background colors to hex RGB/RGBA (`isValidHexColor`/`isOpaqueHexColor`, rejecting translucent matte on keyed GIF and removing `resolveMatteRgb()` / `flattenRgbaOverWhite`), renamed `CLIFormatOptions` to `CLIFormatContext` with JSDoc on render-context fields, shared `MAX_FPS = 240` across CLI and Web Studio, and documented `canvasCompositing.spec.ts`._
- _2026-12-21: Addressed second human PR review pass: renamed `DEFAULT_GIF_MATTE_COLOR` to `DEFAULT_MATTE_COLOR`, added `parseOpaqueHexRgb()` in `shared/cssUtils.ts` backing `isOpaqueHexColor()` and `GifFormatGenerator` validation, added `CLIFormatGenerator.getWarnings()` to decouple `src/index.ts` from `GifFormatGenerator`, generalized `src/mcp.ts` pre-validation via `formatRegistry.resolveFormatAndExtension()`, and removed the `GIF` reference from `ConfigPanel.tsx` edge-matte hint copy._
- _2026-12-21: Approved on PR #337; bumped version to `0.49.11` and archived spec to `specs/completed/326-gif-matte-encoder-bounds.md` (`🟢 Completed`)._
