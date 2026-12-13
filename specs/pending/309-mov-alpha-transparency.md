# Spec: 309 - Fix MOV Transparency Handling & Browser Preview Fallback

**GitHub Issue**: [#309](https://github.com/GehDoc/svg-to-video/issues/309)
**Status**: 🟠 Pending

## 🎯 Objective

Resolve the Web Studio transparent MOV black-background bug by encapsulating WebCodecs/Mediabunny format limitations strictly inside Web Studio's format declaration objects (keeping `shared/formatCapabilities.ts` clean and preserving CLI/MCP transparent PNG-in-MOV export), add a browser video playback fallback warning in `SuccessView`, and bundle the `AGENTS.md` / `CONTRIBUTING.md` external release sync documentation updates.

## 🔍 Root-Cause & Dependency Investigation Summary

1. **Web Studio MOV Encoder (`web/src/utils/encoders/MediaBunnyEncoder.ts` & `mediabunny@1.66.6`)**:
   - Verified installed `mediabunny` (`1.66.6`, latest on npm `1.66.7`): `MovOutputFormat` (`IsobmffMuxer`) returns `['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores']` from `getSupportedVideoCodecs()`.
   - WebCodecs `VideoEncoder` cannot encode ProRes (`mediabunny/src/media-source.ts`: `proresFormat: null`), so `getFirstEncodableVideoCodec()` selects a browser-encodable codec (`avc` on Chrome/Edge, or `vp9` on Firefox Linux — explaining `codec_name=vp9` in `ffprobe`).
   - With `alpha: 'keep'`, Mediabunny's `VideoSampleSource` splits RGBA frames into color (`yuv420p`) and alpha side data (`packet.sideData.alpha`). However, `IsobmffMuxer` **silently discards `packet.sideData.alpha`** (`hasAlphaChannel` in `IsobmffMuxer` is strictly `ap4h`/`ap4x` ProRes 4444). Transparent pixels are flattened to black `(0,0,0)` in an opaque `yuv420p` stream.
   - **Mediabunny Ecosystem Check (`1.66.6` / `1.66.7`)**: `@mediabunny/prores` is a WASM decoder only (not an encoder). While third-party `prores-wasm-encoder` exists (~38 KB, **LGPL-2.1+**), browser `<video>` elements still cannot decode ProRes 4444 in `SuccessView`, ProRes 4444 produces massive bitrates (~330 Mbps at 1080p30), and adding an LGPL dependency conflicts with keeping the Web Studio lightweight and MIT-licensed.
   - Browser `<video>` elements (Chrome, Firefox, Edge) also cannot decode transparent QuickTime formats (ProRes 4444 or PNG-in-MOV) natively.
2. **CLI / MCP MOV Output (`src/formats/generators/MovFormatGenerator.ts`)**:
   - Verified directly against `tests/fixtures/transparent-loop-test.svg` with `--format mov --transparent`: CLI emits `-c:v png -pix_fmt rgba`, producing `codec_name=png`, `pix_fmt=rgba`, and genuine `rgba(0,0,0,0)` alpha pixels.
   - Opaque CLI MOV emits `-c:v libx264 -pix_fmt yuv420p`.
   - **Target Codec Decision**: Keep CLI transparent MOV on `png` (`rgba`) for lossless RGB accuracy, compact vector file sizes, and universal FFmpeg/NLE compatibility (and keep `prores_ks` `yuva444p10le` as an explicit kickoff option if native macOS QuickTime playback is preferred over lossless PNG-in-MOV).

## 🛠 Technical Strategy

- **Core Technologies**: Shared TypeScript contracts (`shared/`), Mediabunny (`^1.61.3`, resolved `1.66.6`), WebCodecs, React, FFmpeg CLI (`MovFormatGenerator`).
- **Architecture (Zero Leakage Outside Format Declarations)**:
  - **Shared Format Capabilities (`shared/formatCapabilities.ts`) — Unchanged**:
    - `FORMAT_CAPABILITIES.mov.supportsAlpha` remains `true` (accurate for the MOV container and CLI/MCP `-c:v png -pix_fmt rgba`). No Web-specific override flags are added to `FormatCapability`.
  - **Declarative Web Studio Format Objects (`web/src/utils/encoders/types.ts`, `MediaBunnyEncoder.ts`, `discoverFormats.ts`)**:
    - `BaseFormat` accepts optional format-declaration overrides (`BaseFormatOverrides`: `{ supportsAlpha?: boolean; alphaUnsupportedReason?: string }`), defaulting `supportsAlpha` from `FORMAT_CAPABILITIES`.
    - `VideoFormat` (`types.ts` & `discoverFormats.ts`) exposes optional `readonly alphaUnsupportedReason?: string`.
    - `MediaBunnyFormat` accepts `MediaBunnyFormatOptions` (`BaseFormatOverrides & { transparentCodecs?: readonly Mediabunny.VideoCodec[] }`), keeping **all** Mediabunny/WebCodecs limitations encapsulated on the declaration entries in `MEDIABUNNY_FORMATS`:
      - `new MediaBunnyFormat('mp4', Mediabunny.Mp4OutputFormat)`
      - `new MediaBunnyFormat('webm', Mediabunny.WebMOutputFormat)`
      - `new MediaBunnyFormat('mkv', Mediabunny.MkvOutputFormat, { transparentCodecs: ['vp9', 'av1', 'vp8'] })`
      - `new MediaBunnyFormat('mov', Mediabunny.MovOutputFormat, { supportsAlpha: false, alphaUnsupportedReason: 'Transparent MOV requires PNG or ProRes 4444 encoding and is available via CLI/MCP; Web Studio exports opaque MOV.' })`
    - `MediaBunnyFormat.createEncoder()` passes `{ supportsAlpha: this.supportsAlpha, transparentCodecs: this.transparentCodecs }` to `MediaBunnyEncoder` (with `options: MediaBunnyEncoderOptions = {}` default for backwards compatibility).
  - **Format-Agnostic Encoder & Worker Guards (`MediaBunnyEncoder.ts`, `encoding.worker.ts`, `encodingWorkerClient.ts`)**:
    - `MediaBunnyEncoder` has zero hardcoded format IDs (`'mov'`, `'mkv'`):
      - `init()` fails fast before instantiating `BufferTarget`/`Output` if `options.isTransparent && !this.supportsAlpha`.
      - When `options.isTransparent && this.transparentCodecs`, `init()` filters `this.outputFormat.getSupportedVideoCodecs()` by `this.transparentCodecs`, short-circuiting if empty and throwing an actionable error (`'No supported transparent video codec found for this format and resolution.'`) if `getFirstEncodableVideoCodec(...)` returns `null`.
    - `createEncodingWorkerHandler` (`encoding.worker.ts`) and `MainThreadEncodingSession.init()` (`encodingWorkerClient.ts`) generically reject `options.isTransparent && !format.supportsAlpha` before initializing any encoder or canvas.
  - **Format-Agnostic Web Studio UI & Format Presentation (`ConfigPanel.tsx`, `FormatSelector.tsx`, `LandingView.tsx`, `SuccessView.tsx`)**:
    - `FormatSelector` automatically places `MOV` under the `Standard` `<optgroup>` because its registered `VideoFormat.supportsAlpha` is `false`.
    - `ConfigPanel` disables `Transparent Background` for formats with `!isTransparencySupported(format)` (auto-resetting `isTransparent` to `false` via `handleFormatChange`) and reuses its existing conditional hint slot (`{!isTransparencySupported(format) && <p ...>}`), displaying `currentFormatInfo?.alphaUnsupportedReason ?? 'Transparency only supported for formats with alpha channel support.'` with zero format-ID checks.
    - `LandingView` updates the Web Studio hero format presentation:
      - `FORMAT_BADGE_SUBTITLES.mov`: `'QuickTime / Alpha'` ➔ `'QuickTime / H.264'` (matching `mp4: 'H.264'`).
      - `Alpha Channel Transparency` highlight card: `'Full 8-bit alpha support for WebM, MKV, WebP, and aPNG, plus indexed GIF transparency (transparent MOV via CLI/MCP).'`
    - `SuccessView` tracks `<video>` playback/decode errors via `onError` (`previewErrorUrl: string | null`). When `previewErrorUrl === renderedUrl`, replace `<video>` inside `.success-preview` with an accessible inline notice (`role="status"`, rendered on an opaque `var(--panel)` surface for readable contrast even when `isTransparent` is true) explaining that browser preview is unavailable for this format/codec and prompting the user to download `fileName` for local playback.
  - **Public Documentation, Format Comparison Table & SEO Surfaces**:
    - `docs/data/formats.json` (rendered into Web Studio's `#formats` comparison table via `SeoContent.tsx`): update the `MOV` entry to accurately reflect both surfaces (`codec`: `'H.264 / VP9 (Web) • PNG RGBA (CLI)'`, `transparency`: `'CLI / MCP Only (PNG RGBA)'`, `bestFor`: `'macOS / Apple ecosystem, QuickTime, NLE editing pipelines (CLI alpha)'`, `description`: `'QuickTime container tailored for creative suites. Web Studio exports opaque MOV via WebCodecs; CLI and MCP support lossless RGBA PNG transparency.'`).
    - `docs/FAQ.md`: update the Web Studio transparency FAQ (`Select WebM, MKV, WebP, aPNG, or GIF in the Web Studio; use CLI or MCP for transparent PNG-in-MOV`).
    - `README.md`: update `<!-- seo:why:start -->` `Transparent Backgrounds` bullet (`WebM, MKV, WebP, or aPNG`, plus `MOV` via CLI/MCP) so both GitHub README and Web Studio's `Why Use SVG to Video?` section match.
    - `docs/CLI.md` & `docs/MCP.md`: clarify that CLI/MCP transparent `mov` uses lossless `-c:v png -pix_fmt rgba` (noting Web Studio `mov` is opaque).
    - `docs/ARCHITECTURE.md`: document CLI `MovFormatGenerator` (`png`/`rgba` vs `libx264`/`yuv420p`) and Web Studio `MEDIABUNNY_FORMATS` (`mov` opaque override + `mkv` `transparentCodecs`).
    - `web/src/app/layout.tsx` (`jsonLd.featureList`), `web/public/llms.txt`, and `web/src/components/SeoFallback.tsx`: align transparency format lists with Web vs CLI/MCP behavior.
- **State Architecture & Source of Truth**:
  - `shared/formatCapabilities.ts` remains the clean baseline capability registry; Web Studio-specific encoder constraints live exclusively in the `MEDIABUNNY_FORMATS` format declarations (`MediaBunnyEncoder.ts`).
  - `SuccessView` derives `hasPreviewError = previewErrorUrl === renderedUrl`, guaranteeing atomic reset whenever `renderedUrl` changes without effect-based state synchronization.
- **UI, Interaction & Motion Budget**:
  - Layout stability: `ConfigPanel` reuses its existing conditional hint slot; `SuccessView` replaces `<video>` inside the flex `.success-preview` container so action buttons do not shift.
  - Motion constraints: Zero `translateY`/`scale` hover effects.
  - CSS hygiene: Zero `!important` in new/modified styles; use semantic tokens from `web/src/index.scss` (`var(--panel)`, `var(--border)`, `var(--text)`, `var(--text-muted)`).
- **Security & Trust Boundaries**:
  - No new untrusted inputs, dependencies, subprocess arguments, or network calls. Existing `execFileSync` / `spawn` argument arrays and sandboxed iframe isolation remain unchanged.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect & Senior WebCodecs Engineer (`0204c79c-7475-402d-a9bb-0f8d3b1925c3`; prior iteration `d7d54655-d10d-44e2-8616-9815bebc4011`)_

### 🎯 Architecture & Strategy Assessment

- **Zero Leakage & Clean Shared Contract**: Confirmed `shared/formatCapabilities.ts` stays completely untouched (`FORMAT_CAPABILITIES.mov.supportsAlpha` remains `true` for CLI/MCP), while WebCodecs/Mediabunny constraints (`supportsAlpha`, `alphaUnsupportedReason`, `transparentCodecs`) live strictly on `MEDIABUNNY_FORMATS` declaration entries in `web/src/utils/encoders/MediaBunnyEncoder.ts`.
- **`ConfigPanel.tsx` Initial Mount Timing**: `currentFormatInfo` (`getFormatById(format)`) and `isTransparencySupported(format)` execute synchronously against `formatRegistry` after synchronous `registerFormats()`, avoiding race conditions during async `discoverFormats()` loading while keeping fallback compatibility for unit test mocks.
- **`SuccessView` Fallback & State Atomicity**: `hasPreviewError = previewErrorUrl === renderedUrl` resets atomically when `renderedUrl` changes and keeps action buttons layout-stable.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers**: None.
- **🟡 Recommendations (Incorporated into Strategy & Task List)**:
  1. Short-circuit empty `transparentCodecs` filtering in `MediaBunnyEncoder.init()` with a dedicated error message (`'No supported transparent video codec found for this format and resolution.'`), and default `options: MediaBunnyEncoderOptions = {}` for backwards compatibility.
  2. Ensure readable contrast for the `SuccessView` fallback notice when `isTransparent` is true (opaque `var(--panel)` card surface / omitting `--transparent` checkerboard on fallback).
  3. Cover `encodingWorkerClient.test.ts` (worker `INIT` & `MainThreadEncodingSession.init()` rejecting `!format.supportsAlpha` with `isTransparent`), `FormatSelector.test.tsx` (`MOV` under `Standard` when `supportsAlpha: false`), and `ConfigPanel.test.tsx` (`alphaUnsupportedReason` rendering with clean `getFormatById` mock reset).
- **💡 Suggestions**: Update both `codec` and `transparency` fields for `MOV` in `docs/data/formats.json` to keep the generated `SeoContent` format comparison table accurate.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (Recommendations 1–3 incorporated into Strategy and Task List prior to kickoff).

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`0204c79c-7475-402d-a9bb-0f8d3b1925c3`)
  - [ ] Commit updated spec, push branch, and update PR for review
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Logic & Declarative Format Contract**
  - [ ] Add `BaseFormatOverrides` (`supportsAlpha`, `alphaUnsupportedReason`) to `BaseFormat` and `VideoFormat` in `web/src/utils/encoders/types.ts` and propagate `alphaUnsupportedReason` in `web/src/utils/discoverFormats.ts`
  - [ ] Add `MediaBunnyFormatOptions` (`supportsAlpha`, `alphaUnsupportedReason`, `transparentCodecs`) on `MediaBunnyFormat` in `web/src/utils/encoders/MediaBunnyEncoder.ts` and configure `mkv` (`transparentCodecs: ['vp9', 'av1', 'vp8']`) and `mov` (`supportsAlpha: false`, `alphaUnsupportedReason`) directly on `MEDIABUNNY_FORMATS`
  - [ ] Guard `options.isTransparent && !this.supportsAlpha` in `MediaBunnyEncoder.init()`, filter codecs via `this.transparentCodecs` with explicit empty/unsupported transparent codec error, default `MediaBunnyEncoderOptions = {}`, and add generic `!format.supportsAlpha` guards in `encoding.worker.ts` and `encodingWorkerClient.ts`
  - [ ] Add unit tests in `web/src/utils/encoders/MediaBunnyEncoder.test.ts`, `web/src/utils/discoverFormats.test.ts`, `web/src/utils/isTransparencySupported.test.ts`, and `web/src/utils/encodingWorkerClient.test.ts` (keeping `shared/formatCapabilities.ts` unchanged)
- [ ] **Web Studio UI & Preview Fallback**
  - [ ] Update `ConfigPanel.tsx` transparency hint to render `currentFormatInfo?.alphaUnsupportedReason ?? 'Transparency only supported for formats with alpha channel support.'` and test in `ConfigPanel.test.tsx` (with clean mock reset) and `FormatSelector.test.tsx` (`MOV` in `Standard` group)
  - [ ] Update `LandingView.tsx` MOV badge subtitle and Alpha Channel highlight copy
  - [ ] Add `<video>` playback error fallback warning (`previewErrorUrl === renderedUrl`, `role="status"`, opaque `var(--panel)` surface contrast) in `SuccessView.tsx` & `SuccessView.scss` with unit tests in `SuccessView.test.tsx` (including `renderedUrl` reset)
- [ ] **CLI & E2E Verification**
  - [ ] Add CLI integration tests in `tests/cli.spec.ts` for transparent MOV (`codec_name=png`, `pix_fmt=rgba`, alpha pixel check) and opaque MOV (`yuv420p`)
  - [ ] Add Web Studio E2E verification in `web/tests/rendering-transparency.spec.ts` for MOV disabled transparency toggle (including switching from WebM) and opaque MOV background export
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [x] Include `AGENTS.md` and `CONTRIBUTING.md` Docker Hub / HuggingFace live-source-check updates in PR
  - [ ] Update `docs/data/formats.json`, `docs/FAQ.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `README.md` for accurate MOV Web vs CLI/MCP transparency & codec info
  - [ ] Audit `docs/SECURITY.md` and `docs/ANALYTICS.md` (verify no changes needed or update if applicable)
  - [ ] Audit `web/src/app/layout.tsx` (`jsonLd.featureList`), `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `web/package.json` (`description`), and root `package.json` keywords/descriptions for MOV transparency accuracy
  - [ ] Regenerate SEO JSON via `npm run generate:seo -w web` and run `generate-seo-data.test.ts`
  - [ ] Refresh affected `Studio.spec.tsx` visual baselines (`npm run test:visual:update -w web`) after `LandingView` format presentation copy updates
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity verified (single source of truth, atomic reset, no loose duplicate setters)
  - [ ] CSS hygiene verified (zero `!important` in modified/added CSS, semantic variables from `index.scss`)
  - [ ] UI stability & motion verified (no layout shifting, no unprompted hover transforms)
  - [ ] Full verification tests passing cleanly
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Evaluate whether adversarial security review is needed (not touching untrusted parsers/subprocesses/CSP, or run lightweight check if applicable)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Fetch live Docker Hub metadata (`https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/`) and draft surgical diff for Short Description & Overview Markdown
  - [ ] Fetch live HuggingFace Space files (`GehDoc/svg-to-video-mcp`) and audit/sync README & Python wrapper if needed

## 🧪 Verification Plan

- [ ] Shared & Web Unit Tests: `npm run test:unit` (including `shared/formatCapabilities.test.ts`, `discoverFormats.test.ts`, `isTransparencySupported.test.ts`, `MediaBunnyEncoder.test.ts`, `encodingWorkerClient.test.ts`, `ConfigPanel.test.tsx`, `FormatSelector.test.tsx`, `SuccessView.test.tsx`)
- [ ] CLI Integration Tests: `npm run test:cli` (verifying transparent MOV `png`/`rgba` and opaque MOV `libx264`/`yuv420p`)
- [ ] Web Studio E2E & Visual Tests: `npm run test:web -w web` and `npm run test:visual -w web` (verifying MOV transparency control disabled, opaque MOV export, and `LandingView` visual snapshots)
- [ ] Build, Lint, Format & Type-check: `npm run check:fast`, `npm run build`, `npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Pending_

### 🎯 Scope & Diff Verification

- Pending implementation.

### 🛡️ Runtime Safety, Memory & Security

- Pending implementation.

### 📝 Documentation, Security & SEO Audit

- Pending implementation.

### 🔍 Findings

- Pending implementation.

### 🚦 Verdict

- Pending

## 🛡️ Subagent Security Review

_Reviewed by: Pending (N/A unless parser/renderer/subprocess surface changes)_

### 🧭 Trust Boundary & Surface Assessment

- Pending implementation.

### 🔍 Security Findings

- Pending implementation.

### 🚦 Security Verdict

- Pending

## 📝 Change Log

- _2026-12-13: Initial spec drafted for Issue #309 (`fix/309-mov-alpha-transparency`)._
- _2026-12-13: Completed Subagent Spec Review (`d7d54655-d10d-44e2-8616-9815bebc4011`); addressed Blocker #1._
- _2026-12-13: Refactored strategy to keep `shared/formatCapabilities.ts` clean and encapsulate all WebCodecs/Mediabunny overrides strictly inside `MEDIABUNNY_FORMATS` declaration objects; verified `mediabunny@1.66.6` (latest `1.66.7`) and `@mediabunny/prores` decoder-only status._
- _2026-12-13: Completed fresh Subagent Spec Review (`0204c79c-7475-402d-a9bb-0f8d3b1925c3`); incorporated Recommendations 1–3 into Strategy and Task List._
- _2026-12-13: Detailed exact Web Studio format presentation (`LandingView`, `SeoContent` / `docs/data/formats.json`) and documentation/SEO updates plus `Studio.spec.tsx` visual baseline refresh._
