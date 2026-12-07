# Spec: Agnostic Renderer & CLI / MCP Pipeline Refactor

**GitHub Issue**: None — Part of [Multi-Format Input Roadmap](./multi-format-input-roadmap.md) (PR 2 of 5, stacked on `feat/input-format-contract` / PR #292)
**Status**: 🟢 Completed

## 🎯 Objective

Migrate the CLI (`src/index.ts`), MCP server (`src/mcp.ts`), and Web Studio (`web/src/`) onto the shared `shared/inputFormats/` contract (`InputFormatRegistry`, `InputFormatProvider`, `InputSource`) and abstract renderer strategies so the entire pipeline operates agnostically of SVG while preserving 100% existing SVG rendering, CLI/MCP compatibility, UI selectors, and visual fidelity.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript, Puppeteer, Next.js / React, Vitest, Playwright
- **Architecture**:
  - **CLI Input Strategy (`src/inputs/`)**:
    - `CLISetupOptions`: `{ width: number; height: number; transparent: boolean; bgColor?: string }` (forward-compatible for PR 4's `LottieCLIStrategy`).
    - `CLIRendererStrategy` (`src/inputs/types.ts`): `{ readonly formatId: string; setupPage(page: Page, source: InputSource, options: CLISetupOptions): Promise<void>; seekFrame(page: Page, timeMs: number): Promise<void> }`.
    - `SvgCLIStrategy` (`src/inputs/SvgCLIStrategy.ts`): encapsulates `page.setContent`, SVG viewport CSS injection (`svg { width: 100%; height: 100%; display: block; }` + background/transparent styles), and `page.evaluate(seekAnimations, timeMs)`.
    - `CLIInputStrategyRegistry` (`src/inputs/registry.ts`): resolves strategy by `provider.capability.id`, decoupled from `src/index.ts`.
    - **Color-Keying Boundary**: `shouldKey` color-keying (`matte-canvas` + `compositeFrame`) remains inside `renderAndEncodeFrames` in `src/index.ts` outside `CLIRendererStrategy`, so all future strategies automatically inherit GIF/color-keyed transparency.
    - **CLI Detection & Read Flow (`src/index.ts`)**:
      1. Detect provider first by file extension (`inputFormatRegistry.detect({ fileName: inputPath })`, **without** passing raw `Buffer` as `contentSample` so `SvgInputProvider.canHandle()` does not reject binary buffers or skip `validate()` on malformed `.svg` files).
      2. Read `rawBuffer = fs.readFileSync(inputPath)`. Only if extension detection returned `undefined`, inspect magic bytes before decoding a UTF-8 head slice as `contentSample` for `inputFormatRegistry.detect({ fileName: inputPath, contentSample })`.
      3. Decode UTF-8 string when `!provider.capability.isBinary` (or pass `Uint8Array` when binary), run `provider.validate(data, { domParser: dom.window.DOMParser })` (exiting via `await logger.fatal(...)` if invalid), then `provider.probe(data, { domParser: dom.window.DOMParser })`.
      4. Preserve exact `--duration` error parity (`'Could not detect duration. Please provide a duration using -d or --duration.'`) when `options.duration === undefined && (probeResult.duration === undefined || probeResult.duration <= 0)`.
  - **MCP Server (`src/mcp.ts`)**:
    - Keep `render_svg_to_video` and `inspect_svg_animation` tool names, descriptions, and `svgFilePath` / `svgContent` schemas unchanged for backwards compatibility (`tests/mcp.spec.ts`).
    - In `inspect_svg_animation`, resolve via `inputFormatRegistry`, validate, and probe via `JSDOM` `DOMParser`, returning identical JSON keys (`hasAnimation`, `estimatedDurationSeconds`, `dimensions`, `hasStyles: Boolean(probeResult.metadata?.hasStyles)`).
    - In `render_svg_to_video`, detect and validate `svgContent` via `inputFormatRegistry` **before** creating `tempWorkDir`, derive temp extension from `provider.capability.extensions[0]`, and keep `fs.rmSync(tempWorkDir, { recursive: true, force: true })` inside `finally`.
  - **Web Studio Agnostic Renderer (`web/src/`)**:
    - `AnimationRendererHandle` (`web/src/types/renderer.ts`): `{ loadSource(source: InputSource, width: number, height: number): Promise<void>; seek(timeMs: number): Promise<void>; capture(method: 'optimal' | 'high-fidelity', transparent: boolean): Promise<ImageBitmap>; isReady(): boolean }` (with `RendererHandle` alias exported from `SvgRenderer/index.tsx` only if needed, though all internal callers/stories/specs migrate to `AnimationRendererHandle`).
    - `SvgRenderer` (`web/src/components/SvgRenderer/index.tsx` & `renderer.ts`):
      - Props use `inputSource?: InputSource | null` instead of `svgContent`; `internalLoad(source: InputSource, width, height)` guards `source.formatId !== 'svg' || typeof source.data !== 'string'` before posting `LOAD_SOURCE` (`{ formatId: 'svg', content: source.data, width, height, timeMs }`) to the iframe.
      - `SvgRenderer/renderer.ts` handles **both** `data.type === 'LOAD_SOURCE'` (verifying `data.payload.formatId === 'svg' && typeof data.payload.content === 'string'`) and legacy `data.type === 'LOAD_SVG'`.
      - Keeps **Bake & Clean** strictly encapsulated inside `SvgRenderer` and preserves `iframe[title="svg-renderer"]`.
    - `RendererMonitor` (`web/src/components/RendererMonitor.tsx`): dispatches on `inputSource?.formatId` (`'svg'` -> `<SvgRenderer />`; safe fallback when `null` or unknown).
    - `Dropzone` & `web/src/utils/inputFiles.ts`: replaces `isSvgFile.ts` with `inputFormatRegistry`-driven `isSupportedInputFile(file)` and `getAcceptedInputTypes()`; `ConfigPanel.tsx` (`processFile` / `handleDrop`) uses `isSupportedInputFile(file)` (fixing the `file.type === 'image/svg+xml'` drop check that drops `.svg` files with empty MIME), reads `readAsArrayBuffer` vs `readAsText` via `provider.capability.isBinary`, strips generic extension, and appends active output format extension.
    - `Studio.tsx`: runs `provider.validate()` before `provider.probe()` and surfaces validation errors cleanly instead of unhandled throws.
    - `useRenderer.ts`: calls `inputFormatRegistry.get(source.formatId)` + `provider.probe(source.data)`, calls `rendererRef.current.loadSource(source, width, height)`, and removes the legacy `parseSvgDimensions` re-export.
    - `InputFormatProvider.getBaseName(fileName)` + shared `extractInputBaseName(fileName, extensions)` helper in `shared/inputFormats/` provides consistent filename basename extraction across both CLI (`src/index.ts`) and Web Studio (`ConfigPanel.tsx`).
    - `InputCapability.supportsCaptureMethod` is documented via JSDoc (controls SVG DOM Bake & Clean `optimal` vs `high-fidelity` capture; `false` for direct-canvas formats like Lottie) alongside optional `defaultTelemetryCaptureMethod?: CaptureMethodType` (`'canvas'` when Bake & Clean does not apply).
    - `fileTracking.ts`: updates `SvgDimensionInfo` / `calculateAspectRatio` integration to accept `InputProbeResult` / generic dimension info and requires mandatory `inputFormat` on `file-load`.
  - **Umami Telemetry Enhancement (`shared/analytics-schema.ts`, `shared/rendererTracking.ts`, `docs/ANALYTICS.md`)**:
    - Make `inputFormat: string` **mandatory** on `FileLoadEventProperties`, `ConversionStartEventProperties`, `ConversionSuccessEventProperties`, `ConversionFailedEventProperties`, `ConversionCancelEventProperties`, `CopyDataUrlEventProperties`, and `DownloadResultEventProperties` (`trackSecurityRejection` passes `'unknown'`).
    - Pass `inputFormat` through `ConversionTracker` (`shared/rendererTracking.ts`), `trackFileLoad` (`fileTracking.ts`), `Studio.tsx` (`handleDownload`), `MonitorPanel.tsx` → `SuccessView.tsx` (`copy-data-url`), `src/index.ts`, and `src/mcp.ts`, and document it in `docs/ANALYTICS.md`.
- **State Architecture & Source of Truth**:
  - `DEFAULT_SOURCE_STATE` & `StudioSourceState` in `web/src/types/studio.ts`: canonical `inputSource: InputSource | null` replaces `svgContent: string | null` across `useStudioState.ts`, `useRenderer.ts`, `Studio.tsx`, `ConfigPanel.tsx`, `MonitorPanel.tsx`, `RenderingView.tsx`, `SampleCard.tsx`, and `samples.ts` (`SamplePreset` uses `formatId` + `data`; `SampleCard.tsx` guards SVG DOM preview on `sample.formatId === 'svg' && typeof sample.data === 'string'`).
  - Atomic reset via `RESET_STUDIO` restores `DEFAULT_SOURCE_STATE` and `DEFAULT_STUDIO_CONFIG` cleanly with no duplicate loose setters.
- **UI, Interaction & Motion Budget**:
  - **Layout stability & Selector Parity**: Keep existing user-facing SVG UI labels/copy (`Drop SVG here or click to upload`, `Only SVG files are supported.`, `Browse sample SVG animations`, `Clear active SVG and return to home screen`) unchanged in PR 2 (until Lottie arrives in PR 4) so Playwright/visual baselines stay intact. `ConfigPanel` gates the `Capture Method` (`Optimal` / `High Fidelity` Bake & Clean) `<select>` with a persistent disabled state (`disabled={isOptionsDisabled || !supportsCaptureMethod}`) and hint text to prevent CLS.
  - **Motion & CSS hygiene**: Zero new inline styles (`style={{ ... }}`), zero `!important`, semantic CSS variables from `web/src/index.scss`, and no unprompted hover transforms.
- **Packaging Snapshot (`tests/pack.spec.ts`)**:
  - Adding `src/inputs/{types,SvgCLIStrategy,registry,index}.ts` produces 4 compiled files in `dist/src/inputs/*.js`; update `REQUIRED_FILES` and expected package count **`35` → `39`**.
- **Key Dependencies**: Consumes `shared/inputFormats/` (`#shared/inputFormats/index.js` in Node CLI/MCP, `@shared/inputFormats` in Web Studio) added in PR #292 (`feat/input-format-contract`).

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect (`30498756-0e9e-4aea-a329-2958eaa0a6b8`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed `CLIRendererStrategy` (`src/inputs/`) cleanly isolates Puppeteer page setup/seeking from FFmpeg stdin piping and `shouldKey` color-keying in `src/index.ts`.
- Confirmed `AnimationRendererHandle` + `RendererMonitor` dispatch keeps **Bake & Clean** encapsulated in `SvgRenderer`, canonical `InputSource` in `StudioSourceState` enforces atomic state, and persistent `disabled` `Capture Method` prevents CLS.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker** _(Resolved in spec)_: Added missing Web Studio test/story/component call sites (`SampleCard.tsx`, `SampleCard.test.tsx`, `SvgRenderer.stories.tsx`, `SvgRenderer.spec.tsx`, `Dropzone.stories.tsx`, `RenderingView.stories.tsx`, `Studio.spec.tsx`) to Technical Strategy and Task List.
- 🔴 **Blocker** _(Resolved in spec)_: Fixed CLI two-step detection/read flow in `src/index.ts` so `inputFormatRegistry.detect({ fileName })` runs before reading `Buffer` (preventing `SvgInputProvider.canHandle(Buffer)` from returning `false` or skipping `validate()` on malformed `.svg` files).
- 🔴 **Blocker** _(Resolved in spec)_: Specified `SvgRenderer/index.tsx` (`formatId === 'svg' && typeof data === 'string'`) guard and dual `LOAD_SOURCE` + `LOAD_SVG` handling in `SvgRenderer/renderer.ts`.
- 🔴 **Blocker** _(Resolved in spec)_: Specified exact npm pack update in `tests/pack.spec.ts` (`REQUIRED_FILES` + count `35` → `39` for `dist/src/inputs/*.js`).
- 🟡 **Recommendation** _(Adopted)_: Preserved user-facing SVG UI labels/`iframe[title="svg-renderer"]` until PR 4, preserved CLI `--duration` & `logger.fatal` error parity, fixed `ConfigPanel` `handleDrop` MIME check + binary `FileReader`, validated before `tempWorkDir` in `src/mcp.ts`, included `width`/`height` in `CLISetupOptions` + `shouldKey` boundary, and scheduled removal of `parseSvgDimensions` re-export from `useRenderer.ts`.
- 💡 **Suggestion** _(Adopted)_: Included `fileTracking.ts` `InputProbeResult` alignment, `RendererMonitor.test.tsx` unit test, and `npm run test:storybook -w web` in Verification Plan.

### 🚦 Verdict

- 🟢 Approved (re-verified after resolving all 4 blockers and adopting recommendations)

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`🟢 Approved` / `🟡 Approved with Recommendations`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **CLI & MCP Pipeline Migration**
  - [x] Create `src/inputs/types.ts`, `src/inputs/SvgCLIStrategy.ts`, `src/inputs/registry.ts`, and `src/inputs/index.ts`
  - [x] Refactor `src/index.ts` to use two-step `inputFormatRegistry` detection/validation/probing (`JSDOM`), `logger.fatal` on invalid inputs, `--duration` parity, and `CLIRendererStrategy`
  - [x] Refactor `src/mcp.ts` (`inspect_svg_animation`, `render_svg_to_video`) to probe/validate via `inputFormatRegistry` before `tempWorkDir` creation while preserving schema parity and `MCP_HOSTED` path security
  - [x] Add CLI input strategy unit tests (`src/inputs/registry.test.ts`) and update `tests/pack.spec.ts` (`REQUIRED_FILES` and `35` → `39` count)
- [x] **Web Studio State, Components & Stories Migration**
  - [x] Define `AnimationRendererHandle` in `web/src/types/renderer.ts` and update `SvgRenderer` (`index.tsx` + `renderer.ts` handling `LOAD_SOURCE` & `LOAD_SVG`) keeping Bake & Clean isolated and `iframe[title="svg-renderer"]` intact
  - [x] Update `StudioSourceState` (`web/src/types/studio.ts`), `useStudioState.ts`, `useRenderer.ts` (removing `parseSvgDimensions` re-export), `fileTracking.ts`, and `samples.ts` to canonical `InputSource`
  - [x] Replace `isSvgFile.ts` with registry-driven `web/src/utils/inputFiles.ts` (`isSupportedInputFile`, `getAcceptedInputTypes`) and update `Dropzone.tsx`
  - [x] Update `Studio.tsx` (validate before probe), `ConfigPanel.tsx` (fix `handleDrop` MIME check, binary `FileReader`, capability-gated persistent disabled `Capture Method`), `MonitorPanel.tsx`, `RenderingView.tsx`, `RendererMonitor.tsx`, and `SampleCard.tsx`
  - [x] Update affected unit tests, Storybook stories, and visual/Playwright specs: `SampleCard.test.tsx`, `SvgRenderer.stories.tsx`, `SvgRenderer.spec.tsx`, `Dropzone.stories.tsx`, `Dropzone.test.tsx`, `RenderingView.stories.tsx`, `ConfigPanel.stories.tsx`, `ConfigPanel.test.tsx`, `Studio.spec.tsx`, `useRenderer.test.ts`, `useRenderer.hook.test.ts`, `inputFiles.test.ts`, and add `RendererMonitor.test.tsx`
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `docs/ARCHITECTURE.md` (document `CLIRendererStrategy`, `AnimationRendererHandle`, and `RendererMonitor` decoupling)
  - [x] Audit `docs/SECURITY.md` (verify temp dir cleanup, `MCP_HOSTED` rejections, and `SvgRenderer` iframe isolation remain intact)
  - [x] Audit `docs/ANALYTICS.md` and update `shared/analytics-schema.ts` / `shared/rendererTracking.ts` (`inputFormat` across `file-load`, `conversion-*`, `copy-data-url`, and `download-result`) + `shared/rendererTracking.test.ts` / `SuccessView.test.tsx`
  - [x] Confirm `README.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `mcp.json`, and `package.json` keywords require no user-facing format changes yet (Lottie arrives in PR 4)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (single `InputSource` source of truth, atomic `RESET_STUDIO`, no dual `svgContent` + `inputSource` duplication)
  - [x] CSS hygiene & UI stability verified (persistent disabled `Capture Method`, unchanged SVG selectors/copy, zero `!important`, zero new inline styles)
  - [x] Verification suites passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:pack`, `npm run test:cli`, `npm run test:mcp`, `npm run test:storybook -w web`, `npm run test:visual -w web`, `npm run test:web -w web`)
- [x] **Review Follow-Ups (PR #294)**
  - [x] Make `inputFormat: string` mandatory across `shared/analytics-schema.ts`, `ConversionTrackerOptions`, `trackFileLoad`, `SuccessViewProps`, `Studio.tsx`, `src/mcp.ts`, and affected tests/stories
  - [x] Add `getBaseName(fileName)` + `extractInputBaseName` to `InputFormatProvider` / `SvgInputProvider` and wire into both `src/index.ts` and `ConfigPanel.tsx`
  - [x] Document `supportsCaptureMethod` JSDoc (Bake & Clean vs direct-canvas formats) in `shared/inputFormats/types.ts` & `docs/ARCHITECTURE.md`, and add `defaultTelemetryCaptureMethod`
  - [x] Update PR 4 in `specs/pending/multi-format-input-roadmap.md` to generalize user-visible `"SVG"` UI copy & test selectors
- [x] **Subagent PR Review & Review Handover**
  - [x] Complete independent subagent PR review below (`git diff feat/input-format-contract`)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Fast Quality Check: `npm run check:fast` (lint, Prettier, TypeScript root & `web`)
- [x] Unit & Package Verification: `npm run test:unit` and `npm run test:pack` (`39` files)
- [x] CLI & MCP Integration: `npm run test:cli` and `npm run test:mcp`
- [x] Web Studio Build, Storybook, Visual & E2E: `npm run build -w web`, `npm run test:storybook -w web`, `npm run test:visual -w web`, and `npm run test:web -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect (`2cbf0667-f361-4616-a204-439f092d5b43` initial; `14b5d165-a8a9-4037-887f-f7e71674f321` final re-verification; `7e781412-5062-45b9-b15a-62ec1504e60a` PR #294 follow-up audit)_

### 🎯 Scope & Diff Verification

- Verified strict alignment with `specs/pending/agnostic-renderer-pipeline.md`, zero stray debug logs, and zero leftover `isSvgFile`, `loadSvg`, or `parseSvgDimensions` re-export couplings.
- Verified PR #294 review follow-ups across `shared/analytics-schema.ts`, `shared/rendererTracking.ts`, `shared/inputFormats/types.ts`, `SvgInputProvider.ts`, `src/index.ts`, `src/mcp.ts`, `ConfigPanel.tsx`, `useRenderer.ts`, `fileTracking.ts`, `SuccessView.tsx`, `MonitorPanel.tsx`, `Studio.tsx`, `docs/ARCHITECTURE.md`, `docs/ANALYTICS.md`, and `specs/pending/multi-format-input-roadmap.md`.

### 🛡️ Runtime Safety, Memory & Security

- Confirmed CLI two-step detection/validation, `fs.statSync(inputPath).isFile()` guard before `readFileSync`, `shouldKey` color-keying boundary, `browser.close()`/`ffmpegProcess` cleanup, `MCP_HOSTED` sandboxing, `SvgRenderer` Bake & Clean isolation + iframe origin checks, and canonical `InputSource` atomicity.
- **Resolved Action-Required Finding**: Removed `supportError` from `Studio.tsx` `useEffect` dependencies so uploading an invalid file while a valid `inputSource` is already loaded preserves the validation alert instead of wiping it, and added a regression test in `Studio.spec.tsx`.
- **Adopted Recommendations**: Wrapped `ImageBitmap.close()` in `try ... finally` in `useRenderer.ts`, shared `detectCliInputProvider` across `src/index.ts` and `src/mcp.ts`, updated stale `svgContent` test descriptions in `ConfigPanel.test.tsx`, resolved sample extensions via `inputFormatRegistry` in `useStudioState.ts`, and added unit tests covering `supportsCaptureMethod=false` telemetry fallback (`useRenderer.hook.test.ts`), `provider.getBaseName` file upload wiring (`ConfigPanel.test.tsx`), and `trackFileLoad` (`fileTracking.test.ts`).

### 📝 Documentation, Security & SEO Audit

- Verified `docs/ARCHITECTURE.md` (`CLIRendererStrategy`, `AnimationRendererHandle`, `RendererMonitor`, `supportsCaptureMethod` Bake & Clean vs direct-canvas docs, `getBaseName`) and `docs/ANALYTICS.md` (mandatory `inputFormat` across `file-load`, `conversion-*`, `copy-data-url`, and `download-result`, plus `high-fidelity` capture method enum) are synchronized.

### 🚦 Verdict

- 🟢 Ready for Human Review (confirmed by `14b5d165-a8a9-4037-887f-f7e71674f321` and `7e781412-5062-45b9-b15a-62ec1504e60a` with zero blockers or action-required items)

## 📝 Change Log

- 2026-12-06: Initial spec drafted for PR 2 (Agnostic Renderer & CLI / MCP Pipeline Refactor, stacked on PR #292 `feat/input-format-contract`).
- 2026-12-06: Resolved Staff Full-Stack Architect spec review blockers (all Web Studio story/spec call sites, CLI two-step detection/read flow, `SvgRenderer` `LOAD_SOURCE` validation, and `tests/pack.spec.ts` `35` → `39` count) and adopted recommendations/suggestions.
- 2026-12-06: Kickoff approved (`🔵 In Progress`) with added requirement to include `inputFormat` across `file-load`, `conversion-*`, `copy-data-url`, and `download-result` Umami telemetry events.
- 2026-12-06: Migrated CLI, MCP, Web Studio, and telemetry onto `shared/inputFormats/`, resolved initial PR review findings, passed all verification suites (`check:fast`, `test:unit`, `test:pack`, `test:cli`, `test:mcp`, `test:visual`, `test:storybook`, `test:web`), obtained `🟢 Ready for Human Review`, and marked `🟡 To be reviewed`.
- 2026-12-07: Addressed PR #294 human review feedback (`🔵 In Progress`): making `inputFormat` mandatory across all Umami schemas, adding `getBaseName` to `InputFormatProvider`, documenting `supportsCaptureMethod=false`, scheduling user-visible copy generalization in PR 4, passing full verification, and re-marking `🟡 To be reviewed` after Staff Full-Stack Architect PR review (`7e781412-5062-45b9-b15a-62ec1504e60a`).
- 2026-12-07: Squash-merged PR #294 into PR #292, approved for `main` release `v0.45.0`, and archived to `specs/completed/agnostic-renderer-pipeline.md`.
