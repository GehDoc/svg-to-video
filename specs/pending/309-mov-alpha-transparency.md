# Spec: 309 - Fix MOV Transparency Handling & Browser Preview Fallback

**GitHub Issue**: [#309](https://github.com/GehDoc/svg-to-video/issues/309)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Resolve the Web Studio transparent MOV black-background bug by encapsulating WebCodecs/Mediabunny format limitations strictly inside Web Studio's format declaration objects (keeping `shared/formatCapabilities.ts` clean and upgrading CLI/MCP transparent MOV to Apple ProRes 4444), add a browser video playback fallback warning in `SuccessView`, and bundle the `AGENTS.md` / `CONTRIBUTING.md` external release sync documentation updates.

## 🔍 Root-Cause & Dependency Investigation Summary

1. **Web Studio MOV Encoder (`web/src/utils/encoders/MediaBunnyEncoder.ts` & `mediabunny@1.66.6`)**:
   - Verified installed `mediabunny` (`1.66.6`, latest on npm `1.66.7`): `MovOutputFormat` (`IsobmffMuxer`) returns `['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores']` from `getSupportedVideoCodecs()`.
   - WebCodecs `VideoEncoder` cannot encode ProRes (`mediabunny/src/media-source.ts`: `proresFormat: null`), so `getFirstEncodableVideoCodec()` selects a browser-encodable codec (`avc` on Chrome/Edge, or `vp9` on Firefox Linux — explaining `codec_name=vp9` in `ffprobe`).
   - With `alpha: 'keep'`, Mediabunny's `VideoSampleSource` splits RGBA frames into color (`yuv420p`) and alpha side data (`packet.sideData.alpha`). However, `IsobmffMuxer` **silently discards `packet.sideData.alpha`** (`hasAlphaChannel` in `IsobmffMuxer` is strictly `ap4h`/`ap4x` ProRes 4444). Transparent pixels are flattened to black `(0,0,0)` in an opaque `yuv420p` stream.
   - **Mediabunny Ecosystem Check (`1.66.6` / `1.66.7`)**: `@mediabunny/prores` is a WASM decoder only (not an encoder). While third-party `prores-wasm-encoder` exists (~38 KB, **LGPL-2.1+**), browser `<video>` elements still cannot decode ProRes 4444 in `SuccessView`, ProRes 4444 produces massive bitrates (~330 Mbps at 1080p30), and adding an LGPL dependency conflicts with keeping the Web Studio lightweight and MIT-licensed.
   - Browser `<video>` elements (Chrome, Firefox, Edge) also cannot decode transparent QuickTime formats (ProRes 4444 or PNG-in-MOV) natively.
2. **CLI / MCP MOV Output (`src/formats/generators/MovFormatGenerator.ts`)**:
   - Previously emitted `-c:v png -pix_fmt rgba` for `--transparent`; switched to **Apple ProRes 4444** (`-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le`, codec tag `ap4h`) per Issue #309 and developer decision, producing `codec_name=prores`, `profile=4444`, `pix_fmt=yuva444p12le`, and verified `rgba(0,0,0,0)` alpha pixels.
   - Opaque CLI MOV emits `-c:v libx264 -pix_fmt yuv420p`.

## 🛠 Technical Strategy

- **Core Technologies**: Shared TypeScript contracts (`shared/`), Mediabunny (`^1.61.3`, resolved `1.66.6`), WebCodecs, React, FFmpeg CLI (`MovFormatGenerator`).
- **Architecture (Zero Leakage Outside Format Declarations)**:
  - **Shared Format Capabilities (`shared/formatCapabilities.ts`) — Unchanged**:
    - `FORMAT_CAPABILITIES.mov.supportsAlpha` remains `true` (accurate for the MOV container and CLI/MCP `-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le`). No Web-specific override flags are added to `FormatCapability`.
  - **Declarative Web Studio Format Objects (`web/src/utils/encoders/types.ts`, `MediaBunnyEncoder.ts`, `discoverFormats.ts`)**:
    - `BaseFormat` accepts optional format-declaration overrides (`BaseFormatOverrides`: `{ supportsAlpha?: boolean; alphaUnsupportedReason?: string }`), defaulting `supportsAlpha` from `FORMAT_CAPABILITIES`.
    - `VideoFormat` (`types.ts` & `discoverFormats.ts`) exposes optional `readonly alphaUnsupportedReason?: string`.
    - `MediaBunnyFormat` accepts `MediaBunnyFormatOptions` (`BaseFormatOverrides & { transparentCodecs?: readonly Mediabunny.VideoCodec[] }`), keeping **all** Mediabunny/WebCodecs limitations encapsulated on the declaration entries in `MEDIABUNNY_FORMATS`:
      - `new MediaBunnyFormat('mp4', Mediabunny.Mp4OutputFormat)`
      - `new MediaBunnyFormat('webm', Mediabunny.WebMOutputFormat)`
      - `new MediaBunnyFormat('mkv', Mediabunny.MkvOutputFormat, { transparentCodecs: ['vp9', 'av1', 'vp8'] })`
      - `new MediaBunnyFormat('mov', Mediabunny.MovOutputFormat, { supportsAlpha: false, alphaUnsupportedReason: 'Transparent MOV requires ProRes 4444 encoding and is available via CLI/MCP; Web Studio exports opaque MOV.' })`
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
    - `docs/data/formats.json` (rendered into Web Studio's `#formats` comparison table via `SeoContent.tsx`): update the `MOV` entry to accurately reflect both surfaces (`codec`: `'H.264 / VP9 (Web) • ProRes 4444 (CLI)'`, `transparency`: `'CLI / MCP Only (ProRes 4444)'`, `bestFor`: `'macOS / Apple ecosystem, QuickTime, ProRes/NLE editing pipelines (CLI alpha)'`, `description`: `'QuickTime container tailored for creative suites. Web Studio exports opaque MOV via WebCodecs; CLI and MCP support Apple ProRes 4444 alpha transparency.'`).
    - `docs/FAQ.md`: update the Web Studio transparency FAQ (`Select WebM, MKV, WebP, aPNG, or GIF in the Web Studio; use CLI or MCP for transparent ProRes 4444 MOV`).
    - `README.md`: update `<!-- seo:why:start -->` `Transparent Backgrounds` bullet (`WebM, MKV, WebP, or aPNG`, plus `MOV` `ProRes 4444` via CLI/MCP) so both GitHub README and Web Studio's `Why Use SVG to Video?` section match.
    - `docs/CLI.md` & `docs/MCP.md`: clarify that CLI/MCP transparent `mov` uses `ProRes 4444` (noting Web Studio `mov` is opaque).
    - `docs/ARCHITECTURE.md`: document CLI `MovFormatGenerator` (`prores_ks` `4444` / `yuva444p10le` vs `libx264`/`yuv420p`) and Web Studio `MEDIABUNNY_FORMATS` (`mov` opaque override + `mkv` `transparentCodecs`).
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

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`0204c79c-7475-402d-a9bb-0f8d3b1925c3`)
  - [x] Commit updated spec, push branch, and update PR for review
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Logic & Declarative Format Contract**
  - [x] Add `BaseFormatOverrides` (`supportsAlpha`, `alphaUnsupportedReason`) to `BaseFormat` and `VideoFormat` in `web/src/utils/encoders/types.ts` and propagate `alphaUnsupportedReason` in `web/src/utils/discoverFormats.ts`
  - [x] Add `MediaBunnyFormatOptions` (`supportsAlpha`, `alphaUnsupportedReason`, `transparentCodecs`) on `MediaBunnyFormat` in `web/src/utils/encoders/MediaBunnyEncoder.ts` and configure `mkv` (`transparentCodecs: ['vp9', 'av1', 'vp8']`) and `mov` (`supportsAlpha: false`, `alphaUnsupportedReason`) directly on `MEDIABUNNY_FORMATS`
  - [x] Guard `options.isTransparent && !this.supportsAlpha` in `MediaBunnyEncoder.init()`, filter codecs via `this.transparentCodecs` with explicit empty/unsupported transparent codec error, default `MediaBunnyEncoderOptions = {}`, and add generic `!format.supportsAlpha` guards in `encoding.worker.ts` and `encodingWorkerClient.ts`
  - [x] Add unit tests in `web/src/utils/encoders/MediaBunnyEncoder.test.ts`, `web/src/utils/discoverFormats.test.ts`, `web/src/utils/isTransparencySupported.test.ts`, and `web/src/utils/encodingWorkerClient.test.ts` (keeping `shared/formatCapabilities.ts` unchanged)
- [x] **Web Studio UI & Preview Fallback**
  - [x] Update `ConfigPanel.tsx` transparency hint to render `currentFormatInfo?.alphaUnsupportedReason ?? 'Transparency only supported for formats with alpha channel support.'` and test in `ConfigPanel.test.tsx` (with clean mock reset) and `FormatSelector.test.tsx` (`MOV` in `Standard` group)
  - [x] Update `LandingView.tsx` MOV badge subtitle and Alpha Channel highlight copy
  - [x] Add `<video>` playback error fallback warning (`previewErrorUrl === renderedUrl`, `role="status"`, opaque `var(--panel)` surface contrast) in `SuccessView.tsx` & `SuccessView.scss` with unit tests in `SuccessView.test.tsx` (including `renderedUrl` reset)
- [x] **CLI & E2E Verification**
  - [x] Switch `MovFormatGenerator.ts` transparent MOV to Apple ProRes 4444 (`-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le`) and add unit tests in `src/formats/registry.test.ts`
  - [x] Add CLI integration tests in `tests/cli.spec.ts` for transparent MOV (`codec_name=prores`, `yuva444p10le`/`yuva444p12le`, alpha pixel check) and opaque MOV (`yuv420p`)
  - [x] Add Web Studio E2E verification in `web/tests/rendering-transparency.spec.ts` for MOV disabled transparency toggle (including switching from WebM) and opaque MOV background export
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Include `AGENTS.md` and `CONTRIBUTING.md` Docker Hub / HuggingFace live-source-check updates in PR
  - [x] Update `docs/data/formats.json`, `docs/FAQ.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `README.md` for accurate MOV Web vs CLI/MCP transparency & codec info
  - [x] Audit `docs/SECURITY.md` and `docs/ANALYTICS.md` (verified no changes needed)
  - [x] Audit `web/src/app/layout.tsx` (`jsonLd.featureList`), `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `web/package.json` (`description`), and root `package.json` keywords/descriptions for MOV transparency accuracy
  - [x] Regenerate SEO JSON via `npm run generate:seo -w web` and verify `generate-seo-data.test.ts`
  - [x] Verify `Studio.spec.tsx` visual suite (`npm run test:visual -w web` passed 16/16; no snapshot updates needed)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (single source of truth, atomic reset, no loose duplicate setters)
  - [x] CSS hygiene verified (zero `!important` in modified/added CSS, semantic variables from `index.scss`)
  - [x] UI stability & motion verified (no layout shifting, no unprompted hover transforms)
  - [x] Full verification tests passing cleanly
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review below (Web Studio Security Auditor; resolved all hardening findings)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Fetch live Docker Hub metadata (`https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/`) and draft surgical diff for Short Description & Overview Markdown
  - [ ] Fetch live HuggingFace Space files (`GehDoc/svg-to-video-mcp`) and audit/sync README & Python wrapper if needed

## 🧪 Verification Plan

- [x] Shared & Web Unit Tests: `npm run test:unit` (including `shared/formatCapabilities.test.ts`, `discoverFormats.test.ts`, `isTransparencySupported.test.ts`, `MediaBunnyEncoder.test.ts`, `encodingWorkerClient.test.ts`, `ConfigPanel.test.tsx`, `FormatSelector.test.tsx`, `SuccessView.test.tsx`)
- [x] CLI & MCP Integration Tests: `npm run test:cli`, `npm run test:mcp`, and `npm run test:pack` (verifying transparent MOV `prores`/`yuva444p` and opaque MOV `libx264`/`yuv420p`)
- [x] Web Studio E2E, Visual & Storybook Tests: `npm run test:web -w web`, `npm run test:visual -w web`, and `npm run test:storybook -w web` (verifying MOV transparency control disabled, opaque MOV export, and `LandingView`)
- [x] Build, Lint, Format & Type-check: `npm run check:fast`, `npm run build`, `npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems / WebCodecs Engineer (`7345862f-f1eb-47ad-9c7f-98b8caca2415`; prior Web Studio pass `0e96f6e1-3b3c-4c71-ba10-f9b80c5aca9e`)_

### 🎯 Scope & Diff Verification

- Branch commits (`941aea5`, `475c499`, `e9f8b17`, `e9b8656`) and ProRes 4444 CLI/docs delta align tightly with `specs/pending/309-mov-alpha-transparency.md`, with zero debug logs or stray files remaining.
- `shared/formatCapabilities.ts` is completely untouched; zero format IDs (`mov`, `mkv`) leaked into `MediaBunnyEncoder.init()`, `ConfigPanel.tsx`, `encoding.worker.ts`, or `MainThreadEncodingSession`.
- `MovFormatGenerator.ts` uses safe array-based `child_process.spawn` arguments (`-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le` when transparent; `libx264` `yuv420p` when opaque), matching `src/formats/registry.test.ts` and `tests/cli.spec.ts`.
- `SuccessView.scss` uses semantic CSS tokens (`--panel`, `--warning-border`, `--text`, `--warning-text`, `--text-muted`), zero `!important`, zero inline styles, and zero hover transforms; `SuccessView.tsx` resets fallback state atomically via `previewErrorUrl === renderedUrl`.

### 🛡️ Runtime Safety, Memory & Security

- `MediaBunnyEncoder.init()` fails fast before allocating `BufferTarget`, `Output`, or `CanvasSource`; `encoding.worker.ts` cleans up on `INIT` entry and error; `MainThreadEncodingSession.init()` rejects `!format.supportsAlpha` before creating canvas elements and wraps `encoder.init()` in `try/catch` (`this.cleanup(true)`).
- `MovFormatGenerator.ts` executes FFmpeg with typed argument arrays and zero shell interpolation.

### 📝 Documentation, Security & SEO Audit

- Repo-wide audit confirms zero stale `PNG RGBA` / `PNG-in-MOV` references remain; `README.md`, `docs/data/formats.json`, `docs/FAQ.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `web/public/llms.txt`, `web/src/app/layout.tsx`, and `LandingView.tsx` consistently document opaque Web Studio MOV vs CLI/MCP Apple ProRes 4444 transparent MOV, alongside bundled `AGENTS.md` and `CONTRIBUTING.md` external release-sync updates.

### 🔍 Findings

- **🔴 Action Required**: None.
- **🟡 Recommendation**: None (earlier recommendation on `MainThreadEncodingSession.init()` `try/catch` cleanup and `LandingView.test.tsx` assertions implemented and verified).
- **💡 Suggestion**: Record final ProRes 4444 PR review pass (`7345862f-f1eb-47ad-9c7f-98b8caca2415`) in spec (**Addressed**).

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🛡️ Subagent Security Review

_Reviewed by: External Web Studio Security Auditor (`c2a1f8b5-1957-4720-99af-c667385670ec`)_

### 🧭 Trust Boundary & Surface Assessment

- Audited `SuccessView.tsx` / `SuccessView.scss` (`<video>` `onError` preview fallback), `ConfigPanel.tsx`, `MediaBunnyEncoder.ts`, `encoding.worker.ts`, `encodingWorkerClient.ts`, `docs/SECURITY.md`, and `web/src/app/layout.tsx` CSP.
- `SuccessView` renders React-escaped JSX text (`{fileName}`) with no `dangerouslySetInnerHTML`, preserves `rel="noopener noreferrer"` on external links, and maintains existing upload bounds, pixel limits, and CSP directives untouched.

### 🔍 Security Findings

- **Web Studio (Preview, Worker & Format Enforcement)**:
  - **🔴 Critical / High**: None.
  - **🟠 Medium**: None.
  - **🟡 Low / Hardening (Addressed)**:
    1. Wrapped `await encoder.init(options, canvas)` in `MainThreadEncodingSession.init()` with `try/catch` calling `this.cleanup(true)` for self-contained canvas/encoder cleanup.
    2. Added `overflow-wrap: anywhere` to `.success-preview__fallback-text` in `SuccessView.scss` so long unbroken filenames wrap cleanly.
  - **💡 Defense-in-Depth (Addressed)**: Added pre-`loadSource` `!format.supportsAlpha` guard in `useRenderer.ts`.

### 🚦 Security Verdict

- **🟡 Approved with Hardening** (All Low hardening and Defense-in-Depth items implemented and verified).

## 📝 Change Log

- _2026-12-13: Initial spec drafted for Issue #309 (`fix/309-mov-alpha-transparency`)._
- _2026-12-13: Completed Subagent Spec Review (`d7d54655-d10d-44e2-8616-9815bebc4011`); addressed Blocker #1._
- _2026-12-13: Refactored strategy to keep `shared/formatCapabilities.ts` clean and encapsulate all WebCodecs/Mediabunny overrides strictly inside `MEDIABUNNY_FORMATS` declaration objects; verified `mediabunny@1.66.6` (latest `1.66.7`) and `@mediabunny/prores` decoder-only status._
- _2026-12-13: Completed fresh Subagent Spec Review (`0204c79c-7475-402d-a9bb-0f8d3b1925c3`); incorporated Recommendations 1–3 into Strategy and Task List._
- _2026-12-13: Detailed exact Web Studio format presentation (`LandingView`, `SeoContent` / `docs/data/formats.json`) and documentation/SEO updates plus `Studio.spec.tsx` visual baseline verification._
- _2026-12-13: Implemented declarative Web format contract, encoder/worker/renderer alpha guards, `SuccessView` fallback, CLI/Web E2E & unit tests, and documentation/SEO updates; completed Subagent PR Review (`0e96f6e1-3b3c-4c71-ba10-f9b80c5aca9e`) and Web Studio Security Audit (`c2a1f8b5-1957-4720-99af-c667385670ec`); transitioned status to `🟡 To be reviewed`._
- _2026-12-13: Per developer review, switched CLI transparent MOV in `MovFormatGenerator.ts` from `png` (`rgba`) to Apple ProRes 4444 (`-c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le`), updated docs, `alphaUnsupportedReason`, and unit/CLI/Web E2E tests._
