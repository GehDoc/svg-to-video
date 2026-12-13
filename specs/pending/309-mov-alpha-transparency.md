# Spec: 309 - Fix MOV Transparency Handling & Browser Preview Fallback

**GitHub Issue**: [#309](https://github.com/GehDoc/svg-to-video/issues/309)
**Status**: 🟠 Pending

## 🎯 Objective

Resolve the Web Studio transparent MOV black-background bug by aligning browser format alpha capabilities with WebCodecs/Mediabunny muxer reality (while preserving and verifying CLI/MCP transparent PNG-in-MOV export), add a browser video playback fallback warning in `SuccessView`, and bundle the `AGENTS.md` / `CONTRIBUTING.md` external release sync documentation updates.

## 🔍 Root-Cause Investigation Summary

1. **Web Studio MOV Encoder (`web/src/utils/encoders/MediaBunnyEncoder.ts` & `mediabunny@1.61.3`)**:
   - `MOV` uses `Mediabunny.MovOutputFormat` (`IsobmffMuxer`), whose `getSupportedVideoCodecs()` returns `['avc', 'hevc', 'vp9', 'av1', 'vp8', 'prores']`.
   - WebCodecs `VideoEncoder` cannot encode ProRes (`mediabunny/src/media-source.ts`: `proresFormat: null`), so `getFirstEncodableVideoCodec()` picks the first supported browser codec (`avc` on Chrome/Edge, or `vp9` on Firefox Linux — explaining `codec_name=vp9` in `ffprobe`).
   - When `isTransparent: true`, Mediabunny's `VideoSampleSource` splits RGBA frames into color (`yuv420p`) and alpha side data (`packet.sideData.alpha`). However, `IsobmffMuxer` **silently discards `packet.sideData.alpha`** (`hasAlphaChannel` in `IsobmffMuxer` is exclusively `ap4h`/`ap4x` ProRes 4444). Transparent pixels are flattened to black `(0,0,0)` in an opaque `yuv420p` stream.
   - Browser `<video>` elements (Chrome, Firefox, Edge) also cannot decode transparent QuickTime formats (ProRes 4444 or PNG-in-MOV) natively.
2. **CLI / MCP MOV Output (`src/formats/generators/MovFormatGenerator.ts`)**:
   - Verified directly against `tests/fixtures/transparent-loop-test.svg` with `--format mov --transparent`: CLI emits `-c:v png -pix_fmt rgba`, producing `codec_name=png`, `pix_fmt=rgba`, and genuine `rgba(0,0,0,0)` alpha pixels.
   - Opaque CLI MOV emits `-c:v libx264 -pix_fmt yuv420p`.
   - **Target Codec Decision**: Keep CLI transparent MOV on `png` (`rgba`) for lossless RGB accuracy, compact vector file sizes, and universal FFmpeg/NLE compatibility (and keep `prores_ks` `yuva444p10le` as an explicit kickoff discussion option if Apple QuickTime/Final Cut native playback is preferred over lossless PNG-in-MOV).

## 🛠 Technical Strategy

- **Core Technologies**: Shared TypeScript contracts (`shared/`), Mediabunny / WebCodecs, React, FFmpeg CLI (`MovFormatGenerator`).
- **Architecture**:
  - **Shared Format Capabilities (`shared/formatCapabilities.ts`)**:
    - Keep `FORMAT_CAPABILITIES.mov.supportsAlpha = true` so CLI and MCP continue supporting `--format mov --transparent`.
    - Add `readonly supportsWebAlpha?: boolean` to `FormatCapability` (with `mov.supportsWebAlpha = false`), keeping `shared/formatCapabilities.ts` as the single source of truth instead of hardcoding format IDs in UI components.
    - In `web/src/utils/encoders/types.ts` (`BaseFormat`), resolve `this.supportsAlpha = cap.supportsWebAlpha ?? cap.supportsAlpha`.
  - **Encoder Guard (`web/src/utils/encoders/MediaBunnyEncoder.ts`, `encoding.worker.ts`, `encodingWorkerClient.ts`)**:
    - Pass `this.supportsAlpha` from `MediaBunnyFormat.createEncoder()` into `MediaBunnyEncoder` (`constructor(private outputFormat: Mediabunny.OutputFormat, private readonly supportsAlpha = true)`).
    - Fail fast in `MediaBunnyEncoder.init()` (before instantiating `BufferTarget`/`Output`/`CanvasSource`) if `options.isTransparent && !this.supportsAlpha`, and also guard `if (options.isTransparent && !format.supportsAlpha)` in `createEncodingWorkerHandler` (`encoding.worker.ts`) and `MainThreadEncodingSession.init()` (`encodingWorkerClient.ts`) so non-alpha formats reject cleanly with no dangling references.
    - When `options.isTransparent` is true in `MediaBunnyEncoder.init()`, filter `this.outputFormat.getSupportedVideoCodecs()` to alpha-capable WebM/Matroska codecs (`['vp9', 'av1', 'vp8']`) before calling `getFirstEncodableVideoCodec(...)` so `mkv` does not pick `avc` (`H.264`) in Chromium; clean up fields cleanly before throwing if no codec is supported.
  - **Web Studio UI (`ConfigPanel.tsx`, `FormatSelector.tsx`, `LandingView.tsx`, `SuccessView.tsx`)**:
    - `FormatSelector` automatically places `MOV` under the `Standard` (opaque) `<optgroup>` in Web Studio.
    - `ConfigPanel` disables `Transparent Background` when `MOV` is selected (auto-resetting `isTransparent` to `false` via existing `handleFormatChange`) and reuses the existing conditional hint slot (`{!isTransparencySupported(format) && <p ...>}`), deriving the message capability-driven via `getFormatCapability(format)` (`cap?.supportsAlpha && cap.supportsWebAlpha === false` -> explains transparent `MOV` is available via CLI/MCP while Web Studio exports opaque `MOV`, suggesting browser-alpha formats).
    - `LandingView` updates `FORMAT_BADGE_SUBTITLES.mov` and the `Alpha Channel Transparency` highlight card copy to reflect Web Studio alpha formats accurately.
    - `SuccessView` tracks `<video>` playback/decode errors via `onError` (`previewErrorUrl: string | null`). When `previewErrorUrl === renderedUrl`, replace the `<video>` element inside `.success-preview` with an accessible inline notice (`role="status"`) explaining that browser preview is unavailable for this format/codec and prompting the user to download `fileName` for local playback.
- **State Architecture & Source of Truth**:
  - `shared/formatCapabilities.ts` (`FORMAT_CAPABILITIES`) remains the immutable single source of truth for format capability flags across CLI, MCP, and Web Studio.
  - `SuccessView` compares `previewErrorUrl === renderedUrl` rather than syncing state in an effect, guaranteeing atomic reset whenever `renderedUrl` changes.
- **UI, Interaction & Motion Budget**:
  - Layout stability: `ConfigPanel` reuses its existing conditional hint slot (identical behavior to `mp4`); `SuccessView` replaces `<video>` inside the flex `.success-preview` container so action buttons do not shift.
  - Motion constraints: Zero `translateY`/`scale` hover effects.
  - CSS hygiene: Zero `!important` in new/modified styles; use semantic tokens from `web/src/index.scss` (`var(--text)`, `var(--text-muted)`, `var(--panel)`, `var(--border)`).
- **Security & Trust Boundaries**:
  - No new untrusted inputs, subprocess arguments, or network calls. All existing `execFileSync` / `spawn` argument arrays and sandboxed iframe isolation remain untouched.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect & Senior WebCodecs Engineer (`d7d54655-d10d-44e2-8616-9815bebc4011`)_

### 🎯 Architecture & Strategy Assessment

- **Mediabunny MOV Root Cause Verified**: Confirmed `MovOutputFormat.getSupportedCodecs()` returns `[...VIDEO_CODECS, ...AUDIO_CODECS]`, WebCodecs cannot encode ProRes (`proresFormat: null`), and `IsobmffMuxer.getVideoTrackData()` only sets `hasAlphaChannel = true` for `ap4h`/`ap4x` while ignoring `packet.sideData.alpha` completely.
- **Shared Contract Symmetry**: Keeping `FORMAT_CAPABILITIES.mov.supportsAlpha = true` for CLI/MCP and introducing `supportsWebAlpha?: boolean` (consumed by `BaseFormat`) preserves CLI/MCP `--format mov --transparent` (`-c:v png -pix_fmt rgba`) while cleanly disabling alpha for Web Studio `MOV`.
- **Worker / Main-Thread Symmetry**: `createEncodingWorkerHandler` and `MainThreadEncodingSession` handle `isTransparent: false` (`alpha: false`, `backgroundColor` backfill) symmetrically and dispose cleanly on error.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blocker (Addressed in Strategy)**: `MediaBunnyEncoder` only received `outputFormat` and did not receive `this.supportsAlpha` from `MediaBunnyFormat.createEncoder()`. Strategy updated to pass `this.supportsAlpha` into `MediaBunnyEncoder` and also guard `options.isTransparent && !format.supportsAlpha` in `encoding.worker.ts` / `encodingWorkerClient.ts`.
- **🟡 Recommendations (Addressed in Strategy & Task List)**:
  1. Filter `getSupportedVideoCodecs()` to `['vp9', 'av1', 'vp8']` whenever `options.isTransparent` is true (avoiding `WebMOutputFormat extends MkvOutputFormat` ambiguity), and ensure `init()` throws cleanly before `this.output.start()`.
  2. Derive the `ConfigPanel` hint from `getFormatCapability(format)` (`cap?.supportsAlpha && cap.supportsWebAlpha === false`) rather than hardcoding `'mov'`, and accurately describe the conditional hint slot.
  3. In `SuccessView`, replace `<video>` inside `.success-preview` when `previewErrorUrl === renderedUrl` using `role="status"` and semantic tokens (no broken `<video>` box side-by-side).
  4. Explicitly track `web/src/app/layout.tsx`, `web/package.json`, `web/public/llms.txt`, `LandingView.tsx`, and `docs/data/formats.json` in the SEO/docs audit (since `generate-seo-data.ts` validates keys, not alpha prose).
  5. In Web E2E tests, explicitly assert `#transparent` is disabled and unchecked when `MOV` is selected (including switching from `WebM` with transparency enabled).
- **💡 Suggestions**: Add unit tests across `shared/formatCapabilities.test.ts`, `discoverFormats.test.ts`, `isTransparencySupported.test.ts`, `MediaBunnyEncoder.test.ts`, `SuccessView.test.tsx`, and CLI MOV alpha/opaque checks in `tests/cli.spec.ts`.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (Blocker #1 resolved in Technical Strategy above prior to kickoff).

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Commit initial spec, pre-existing `AGENTS.md`/`CONTRIBUTING.md` release-sync doc updates, push branch, and create PR
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Logic & Shared Contract**
  - [ ] Add `supportsWebAlpha?: boolean` to `FormatCapability` in `shared/formatCapabilities.ts` (`mov.supportsWebAlpha = false`) and update `shared/formatCapabilities.test.ts`
  - [ ] Update `BaseFormat` in `web/src/utils/encoders/types.ts` to resolve `cap.supportsWebAlpha ?? cap.supportsAlpha`
  - [ ] Pass `this.supportsAlpha` from `MediaBunnyFormat.createEncoder()` into `MediaBunnyEncoder`, guard `isTransparent` in `MediaBunnyEncoder.init()`, `encoding.worker.ts`, and `encodingWorkerClient.ts`, and filter transparent codecs to `['vp9', 'av1', 'vp8']`
  - [ ] Add unit tests in `web/src/utils/encoders/MediaBunnyEncoder.test.ts`, `web/src/utils/discoverFormats.test.ts`, and `web/src/utils/isTransparencySupported.test.ts`
- [ ] **Web Studio UI & Preview Fallback**
  - [ ] Update `ConfigPanel.tsx` contextual transparency hint via `getFormatCapability(format)` (`cap?.supportsAlpha && cap.supportsWebAlpha === false`)
  - [ ] Update `LandingView.tsx` MOV badge subtitle and Alpha Channel highlight copy
  - [ ] Add `<video>` playback error fallback warning (`previewErrorUrl === renderedUrl`, `role="status"`) in `SuccessView.tsx` & `SuccessView.scss` with unit tests in `SuccessView.test.tsx`
- [ ] **CLI & E2E Verification**
  - [ ] Add CLI integration tests in `tests/cli.spec.ts` for transparent MOV (`codec_name=png`, `pix_fmt=rgba`, alpha pixel check) and opaque MOV (`yuv420p`)
  - [ ] Add Web Studio E2E verification in `web/tests/rendering-transparency.spec.ts` for MOV disabled transparency toggle (including switching from WebM) and opaque MOV background export
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [x] Include `AGENTS.md` and `CONTRIBUTING.md` Docker Hub / HuggingFace live-source-check updates in PR
  - [ ] Update `docs/data/formats.json`, `docs/FAQ.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `README.md` for accurate MOV Web vs CLI/MCP transparency & codec info
  - [ ] Audit `docs/SECURITY.md` and `docs/ANALYTICS.md` (verify no changes needed or update if applicable)
  - [ ] Audit `web/src/app/layout.tsx` (`jsonLd.featureList`), `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `web/package.json` (`description`), and root `package.json` keywords/descriptions for MOV transparency accuracy
  - [ ] Regenerate SEO JSON via `npm run generate:seo -w web` and run `generate-seo-data.test.ts`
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

- [ ] Shared & Web Unit Tests: `npm run test:unit` (including `shared/formatCapabilities.test.ts`, `discoverFormats.test.ts`, `isTransparencySupported.test.ts`, `MediaBunnyEncoder.test.ts`, `ConfigPanel.test.tsx`, `FormatSelector.test.tsx`, `SuccessView.test.tsx`)
- [ ] CLI Integration Tests: `npm run test:cli` (verifying transparent MOV `png`/`rgba` and opaque MOV `libx264`/`yuv420p`)
- [ ] Web Studio E2E Tests: `npm run test:web -w web` (verifying MOV transparency control disabled and opaque MOV export)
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
- _2026-12-13: Completed Subagent Spec Review (`d7d54655-d10d-44e2-8616-9815bebc4011`); addressed Blocker #1 (passing `supportsAlpha` to `MediaBunnyEncoder` and worker/session guards) and incorporated recommendations._
