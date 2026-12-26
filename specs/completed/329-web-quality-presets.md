# Spec: 329 - Web Studio Uniform Quality Presets

**GitHub Issue**: [#329](https://github.com/GehDoc/svg-to-video/issues/329) (Part of #329 — Plan 2)
**Status**: 🟢 Completed

## 🎯 Objective

Expose a uniform, persistent Quality preset selector (`'low' | 'medium' | 'high' | 'very-high'`, defaulting to `'high'`) in the Web Studio across all output formats (WebCodecs video formats via Mediabunny, Animated WebP, GIF, and aPNG) with aligned, strictly monotonic quality scales across every format, clear per-format documentation on the application page (`#formats`), and a dedicated spotlight step in the automated demo video.

## 🛠 Technical Strategy

- **Core Technologies**: React 19, TypeScript, Mediabunny (`new Mediabunny.Quality(quality)`), HTML5 Canvas / `OffscreenCanvas` (`convertToBlob` / `toBlob`), `gifenc` (`quantize`), `upng-js` (`UPNG.encode`), Dedicated Web Worker (`encoding.worker.ts`), Unified/Remark (`generate-seo-data.ts`), Playwright + Driver.js (`demo.spec.ts`).
- **Architecture**: Serverless Web Studio UI (`ConfigPanel`, `Studio`, `SeoContent`), reducer-based studio state (`useStudioState`), rendering pipeline (`useRenderer`), worker/main-thread encoding sessions (`encodingWorkerClient.ts`, `encoding.worker.ts`), encoder adapters (`MediaBunnyEngine`, `WebpEncoder`, `GifEncoder`, `ApngEncoder`), and build-time SEO/format comparison catalog (`docs/data/formats.json` → `web/scripts/generate-seo-data.ts`).
- **Key Dependencies**: `mediabunny`, `gifenc`, `upng-js`, `driver.js`.
- **Scope Boundary (Plan 2 Only)**:
  - Strictly covers Plan 2 of `#329`: Web Studio uniform quality preset dropdown (`VIDEO_QUALITY_PRESETS`), aligned deterministic encoder mappings, `#formats` comparison table explanation on the application page, and the `#quality` spotlight step in `web/tests/demo.spec.ts`.
  - Does **not** alter CLI/MCP quality flags, `shared/formatCapabilities.ts`, `ConversionTracker` / analytics schemas, or warm MCP browser pooling.
  - PR links `Part of #329` (must **not** use `Closes #329` or `Fixes #329`).
- **State Architecture & Source of Truth**:
  - Single source of truth in `web/src/utils/encoders/types.ts`:
    - `export const VIDEO_QUALITY_PRESETS = ['low', 'medium', 'high', 'very-high'] as const;`
    - `export type VideoQualityPreset = (typeof VIDEO_QUALITY_PRESETS)[number];`
    - `export const DEFAULT_VIDEO_QUALITY_PRESET: VideoQualityPreset = 'high';`
    - `export function isVideoQualityPreset(value: unknown): value is VideoQualityPreset` (`typeof value === 'string' && (VIDEO_QUALITY_PRESETS as readonly string[]).includes(value)`)
    - `export function resolveVideoQuality(value: unknown): VideoQualityPreset` (returns `value` when valid, otherwise falls back to `DEFAULT_VIDEO_QUALITY_PRESET`).
    - Add `quality: VideoQualityPreset` as a required parameter on `RenderSettings` (`web/src/hooks/useRenderer.ts`) and `ConfigPanelProps` (`quality` + `onQualityChange` in `web/src/components/ConfigPanel.tsx`), keeping optional `quality?: VideoQualityPreset` on `EncoderOptions` (`web/src/utils/encoders/types.ts`) so internal/boundary callers normalize via `resolveVideoQuality()`.
  - Studio config & atomic reset:
    - Add `quality: VideoQualityPreset` to `StudioConfig` (`web/src/types/studio.ts`) and `quality: DEFAULT_VIDEO_QUALITY_PRESET` (`'high'`) to immutable `DEFAULT_STUDIO_CONFIG`.
    - `RESET_STUDIO` in `web/src/hooks/useStudioState.ts` resets `config` atomically via `{ ...DEFAULT_STUDIO_CONFIG }`. `UPDATE_CONFIG` normalizes whenever `'quality' in action.patch` (`...('quality' in action.patch ? { quality: resolveVideoQuality(action.patch.quality) } : {})`) so dispatching `{ quality: undefined }` can never erase `state.config.quality`.
    - `Studio.tsx` passes `quality={quality}` and `onQualityChange={(q) => updateConfig({ quality: resolveVideoQuality(q) })}` to `ConfigPanel`, and includes `quality` in `RenderSettings` passed to `render()`.
- **Boundary Enforcement**:
  - `resolveVideoQuality()` / `isVideoQualityPreset()` is enforced at **every** trust and message boundary without mutating caller input objects:
    1. `ConfigPanel.tsx`: binds `value={resolveVideoQuality(quality)}` on `<select id="quality">` and checks `isVideoQualityPreset(e.target.value)` in `onChange` before invoking `onQualityChange`.
    2. `useRenderer.ts`: normalizes `settings.quality` via `resolveVideoQuality(settings.quality)` when building `EncoderOptions` for `session.init(...)`.
    3. `encodingWorkerClient.ts`: both `WorkerEncodingSession.init()` and `MainThreadEncodingSession.init()` pass normalized `{ ...options, quality: resolveVideoQuality(options.quality) }` prior to dispatching `INIT` / invoking `encoder.init()` (without mutating the caller's `options` object).
    4. `encoding.worker.ts`: `INIT` message handler normalizes `msg.options.quality` via `{ ...msg.options, quality: resolveVideoQuality(msg.options.quality) }` before calling `encoder.init()`.
    5. Each encoder's `init()`: calls `resolveVideoQuality(options.quality)` independently so direct encoder callers cannot bypass normalization, caching resolved encoder parameters for the session and resetting them on `finalize()`/`cancel()`.
- **Aligned Deterministic Encoder Mappings (Strictly Monotonic Across All Formats)**:
  - Intentional breaking alignment so **every** preset (`low < medium < high < very-high`) maps to a distinct, progressively higher quality level across every single format (no duplicate `'high'`/`'very-high'` plateau):
  - **`MediaBunnyEngine` (`web/src/utils/encoders/engines/MediaBunnyEngine.ts`)**:
    - Replaces deprecated `Mediabunny.QUALITY_HIGH` and deprecated `VideoEncodingConfig.bitrate` with `quality: new Mediabunny.Quality(resolveVideoQuality(options.quality))` in `CanvasSource` options (`mp4`, `webm`, `mkv`, `mov`), matching Mediabunny's `0.25` (`low`) / `0.50` (`medium`) / `0.75` (`high`) / `1.00` (`very-high`) perceptual scale.
  - **`WebpEncoder` (`web/src/utils/encoders/WebpEncoder.ts`)**:
    - Maps presets to WebP canvas encoder quality factors:
      - `'low'` → `0.60`
      - `'medium'` → `0.75`
      - `'high'` → `0.90`
      - `'very-high'` → `0.98`
    - Resolves `webpQuality` in `init()` and resets on `finalize()`/`cancel()`. Remains bounded by `MAX_WEBP_BUFFER_BYTES` (`256 MiB`) and `MAX_WEBP_DIMENSION`.
  - **`GifEncoder` (`web/src/utils/encoders/GifEncoder.ts`)**:
    - Maps presets to target palette size:
      - `'low'` → `64` colors
      - `'medium'` → `128` colors
      - `'high'` → `192` colors _(aligned default; distinct from `very-high`)_
      - `'very-high'` → `256` colors _(maximum GIF89a palette)_
    - When `isTransparent` is `true`, strictly clamps `Math.min(maxColors, 255)` before calling `quantize(opaquePixels, ..., { format: 'rgb565' })` so reserved index `0` (`[0, 0, 0, 0]`) never causes palette overflow beyond 256 entries. When `isTransparent` is `false`, passes `maxColors` directly to `quantize()`.
  - **`ApngEncoder` (`web/src/utils/encoders/ApngEncoder.ts`)**:
    - Maps presets to `UPNG.encode` `cnum` color-count argument (`0` = lossless 32-bit RGBA; `> 0` = quantized indexed `PLTE` + `tRNS` palette):
      - `'low'` → `64` colors
      - `'medium'` → `128` colors
      - `'high'` → `256` colors _(aligned default; crisp 8-bit indexed palette, distinct from `very-high`)_
      - `'very-high'` → `0` _(lossless 32-bit RGBA without color quantization)_
    - Passes resolved `cnum` as the 4th argument to `UPNG.encode(buffers, width, height, cnum, delays)`.
- **UI, Application-Page Format Documentation & Demo Video**:
  - **Studio Control (`web/src/components/ConfigPanel.tsx`)**:
    - Place a persistent `<select id="quality">` immediately below `<FormatSelector>` inside `2. Format` (above `#loop-animation`, `#resolution`, and `.grid-3`), applying uniformly across **all** output formats and disabled only when `isOptionsDisabled`.
    - Require `quality: VideoQualityPreset` and `onQualityChange: (q: VideoQualityPreset) => void` in `ConfigPanelProps` (matching all other core Studio controls), and pass them explicitly in `Studio.tsx`, `ConfigPanel.test.tsx`, and `ConfigPanel.stories.tsx`.
    - Option labels clearly describe each preset (`Low`, `Medium`, `High (Default)`, `Very High`), with a static `.hint-text.hint-text--info` helper line noting that `High (Default)` balances quality and size while `Very High` uses maximum palette/lossless aPNG or peak bitrate.
    - Layout stability: persistent control and static helper text in `ConfigPanel` (zero conditional unmounting / CLS).
    - Motion & CSS hygiene: zero inline styles, zero `!important`, zero hover transform/bounce effects; rely on existing semantic `.input-group` styles from `ConfigPanel.scss` and `index.scss`.
  - **Application Page Format Explanation (`docs/data/formats.json`, `web/scripts/generate-seo-data.ts`, `web/src/components/SeoContent.tsx`)**:
    - Add `qualityLevels: string` to `FormatComparisonItem` (`docs/data/formats.json`, validated by `isFormatComparisonArray` in `web/scripts/generate-seo-data.ts` and covered in `generate-seo-data.test.ts`).
    - Render a `Quality Presets` column in the `#formats` `.format-table` in `web/src/components/SeoContent.tsx` **before** `Details` (`Format` | `Codec / Standard` | `Alpha Transparency` | `Quality Presets` | `Best Used For` | `Details`) so `Details` retains `td:last-child { color: var(--text-muted); }` styling, explaining the exact per-format meaning of `Low / Medium / High / Very High` (WebCodecs `0.25 / 0.50 / 0.75 / 1.00` bitrate scale; WebP `0.60 / 0.75 / 0.90 / 0.98`; aPNG `64 / 128 / 256 colors / Lossless RGBA`; GIF `64 / 128 / 192 / 256 colors`, max `255` opaque with transparency).
    - Update `aPNG`'s `description` in `docs/data/formats.json` so it accurately reflects quantized palette (`Low`–`High`) and lossless 24-bit/8-bit RGBA (`Very High`).
    - Preserve `.studio-scroll-cue` visibility within the `1280x720` fold (`LandingView.tsx` remains compact).
  - **Automated Demo Video (`web/tests/demo.spec.ts`)**:
    - Add a Driver.js spotlight step on `#quality` immediately after `#format` (before `#duration`) setting `#quality` to a lower level (`'medium'`) to demonstrate quality selection smoothly top-to-bottom.
    - Rename `#fps` spotlight title from `'Adjust quality'` to `'Set frame rate'` so `#quality` and `#fps` steps are distinct and unambiguous.
- **Security & Trust Boundaries**:
  - Untrusted UI/worker message inputs are coerced via strict allowlist (`isVideoQualityPreset` / `resolveVideoQuality`) before reaching WebCodecs, `convertToBlob`/`toBlob`, `gifenc.quantize`, or `UPNG.encode`.
  - `isFormatComparisonArray` in `web/scripts/generate-seo-data.ts` enforces non-empty string validation on `qualityLevels` at build time.
  - Existing canvas dimension caps (`assertCanvasDimensions`), palette index bounds (`Math.min(maxColors, 255)` on transparent GIFs), and memory caps (`MAX_WEBP_BUFFER_BYTES`, `MAX_GIF_BUFFER_BYTES`, `MAX_APNG_BUFFER_BYTES` = `256 MiB`) are preserved unconditionally across all presets including `'very-high'`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`46da88ab-9388-4e47-bf44-3ea0fe3ef0e1`, following earlier review `104cd1df-ed38-4ac4-9507-3d507c5cfc7a`)_

### 🎯 Architecture & Strategy Assessment

- **Aligned Monotonic Scales**: Eliminating the `'high'`/`'very-high'` plateau across GIF (`64/128/192/256`) and aPNG (`64/128/256/0`) ensures every preset corresponds to a distinct, progressively higher quality level across all 7 formats while preserving `256 MiB` buffer and palette bounds.
- **Mediabunny & UPNG Verification**: Verified `new Mediabunny.Quality(...)` with `VideoEncodingConfig.quality` replaces deprecated `bitrate` / `QUALITY_HIGH`, and verified `UPNG.encode(..., 256, ...)` produces valid indexed `ctype: 3` (`PLTE` + `tRNS`) APNGs compatible with `injectApngMetadata` and `setApngNumPlays`.
- **Visual Snapshot & Layout Safety**: Confirmed `vitest.visual.config.ts` snapshots only `SvgRenderer.spec.tsx`, `LandingView` fold height (`1280x720`) is unaffected by `.config-content` scrolling, and `.config-section:nth-of-type(4)` in `demo.spec.ts` remains intact.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers**: _None._
- **🟡 Recommendations** _(all integrated into the spec above)_:
  1. Update existing unit tests affected by aligned defaults and worker normalization (`GifEncoder.test.ts` lines 136/200 expecting `192` for default/`'high'` and `255`/`256` for `'very-high'`; `MediaBunnyEngine.test.ts` mock `Quality` class; `encodingWorkerClient.test.ts` line 119 expecting `{ ...baseOptions, quality: 'high' }`; `generate-seo-data.test.ts` `sampleFormats` including `qualityLevels`).
  2. Harden `UPDATE_CONFIG` in `useStudioState.ts` whenever `'quality' in action.patch` (even when `action.patch.quality === undefined`).
  3. Place `<select id="quality">` directly below `<FormatSelector>` in `ConfigPanel.tsx` so `demo.spec.ts` scrolls smoothly top-to-bottom (`#format` → `#quality` → `#duration` → `#fps`) and verify `npm run test:demo -w web`.
  4. Insert `Quality Presets` **before** `Details` in `SeoContent.tsx` `#formats` `.format-table` so `td:last-child` continues styling `Details`.
  5. Test real-`UPNG.encode` quantized (`64`/`128`/`256`, `ctype === 3`) and lossless (`0`, `ctype === 6`) APNG roundtrips, add `quality?: VideoQualityPreset` to `RenderOptions` in `web/tests/helpers/web-e2e.ts`, and audit `docs/FAQ.md` (`Q: How do I control output video quality and file size?`) alongside `README.md`.
- **💡 Suggestions**:
  1. Assert quality persistence across format/source switches and reset on `Clear File` / Header Home in `Studio.spec.tsx`.
  2. Include static helper text under `#quality` explaining `High (Default)` vs `Very High` with zero CLS (incorporated in spec).

### 🚦 Verdict

- **🟡 Approved with Recommendations** — All 5 recommendations and suggestions have been integrated into this spec prior to kickoff approval.

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Commit updated spec, push branch `feat/329-web-quality-presets`, and update PR (`Part of #329`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Contracts & State Management**
  - [x] Define `VIDEO_QUALITY_PRESETS`, `VideoQualityPreset`, `DEFAULT_VIDEO_QUALITY_PRESET`, `isVideoQualityPreset`, `resolveVideoQuality`, and `EncoderOptions.quality` in `web/src/utils/encoders/types.ts`
  - [x] Add `quality` to `StudioConfig` & `DEFAULT_STUDIO_CONFIG` (`web/src/types/studio.ts`) and verify atomic reset + `'quality' in action.patch` normalization in `useStudioState.ts`
  - [x] Wire `quality` through `RenderSettings` in `useRenderer.ts` and `Studio.tsx`
  - [x] Enforce non-mutating `resolveVideoQuality()` normalization at worker & main-thread boundaries (`encodingWorkerClient.ts`, `encoding.worker.ts`)
- [x] **Encoder Implementations (Aligned Monotonic Scales)**
  - [x] Update `MediaBunnyEngine.ts` to use `quality: new Mediabunny.Quality(resolveVideoQuality(options.quality))`
  - [x] Update `WebpEncoder.ts` with deterministic preset mapping (`0.60` / `0.75` / `0.90` / `0.98`) cached on `init()`
  - [x] Update `GifEncoder.ts` with aligned preset mapping (`64` / `128` / `192` / `256`) cached on `init()` and transparent `Math.min(maxColors, 255)` clamp
  - [x] Update `ApngEncoder.ts` with aligned `cnum` mapping (`64` / `128` / `256` / `0`) cached on `init()` and passed to `UPNG.encode`
- [x] **UI, Format Table Documentation & Demo Video**
  - [x] Add persistent uniform `<select id="quality">` control directly below `<FormatSelector>` in `web/src/components/ConfigPanel.tsx` (`2. Format` section) with static helper text
  - [x] Update `web/src/components/ConfigPanel.stories.tsx` args/stories explicitly
  - [x] Add `qualityLevels` per format to `docs/data/formats.json`, `web/scripts/generate-seo-data.ts`, and render the `Quality Presets` column before `Details` in `web/src/components/SeoContent.tsx` (`#formats`)
  - [x] Add `#quality` spotlight step selecting `'medium'` in `web/tests/demo.spec.ts` and rename `#fps` title to `'Set frame rate'`
  - [x] Verify layout stability, CSS hygiene (zero `!important`, no inline styles), and motion constraints
- [x] **Tests & E2E Coverage**
  - [x] Update/add unit tests in `MediaBunnyEngine.test.ts`, `WebpEncoder.test.ts`, `GifEncoder.test.ts`, `ApngEncoder.test.ts`, `encodingWorkerClient.test.ts`, `useStudioState.test.ts`, `ConfigPanel.test.tsx`, `Studio.spec.tsx`, `SeoContent.test.tsx`, and `generate-seo-data.test.ts` (`discoverFormats.test.ts` verified unchanged)
  - [x] Add `#quality` Web E2E test coverage in `web/tests/helpers/web-e2e.ts`, `web/tests/smoke.spec.ts`, and `web/tests/rendering-transparency.spec.ts`
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `README.md`, `docs/FAQ.md`, and `docs/ARCHITECTURE.md` (Web Studio aligned quality preset mappings, `#formats` documentation, & encoder details)
  - [x] Audit `docs/SECURITY.md` (preset allowlist coercion & buffer/palette bounds)
  - [x] Audit `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `package.json`
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (single source of truth, atomic reset, no loose duplicate setters)
  - [x] CSS hygiene verified (zero `!important`, semantic variables from `index.scss`)
  - [x] UI stability & motion verified (persistent control across all formats, no layout shifting)
  - [x] Verification tests passing cleanly
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review below (Web Studio encoder/worker/boundary audit)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Fast checks: `npm run check:fast`
- [x] Unit tests: `npm run test:unit`
- [x] Web Studio E2E & Visual tests: `npm run test:web -w web && npm run test:visual -w web`
- [x] Demo video script check: `npm run test:demo -w web`
- [x] Web Studio production build: `npm run build -w web`
- [x] Visual & Interaction Inspection: Verify `#quality` dropdown remains enabled across all output formats (WebM, MP4, MKV, MOV, WebP, GIF, aPNG) when a source is loaded, resets to `'high'` on Clear File / `RESET_STUDIO`, `#formats` table clearly explains quality presets per format, and ConfigPanel/LandingView layouts remain stable.

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`af79cba3-65f5-4cce-b170-664feddbc301`)_

### 🎯 Scope & Diff Verification

- `git diff main` across 36 modified files (`+967 / -89`) strictly matches Plan 2 scope (`VIDEO_QUALITY_PRESETS`, aligned monotonic scales, `#formats` table column, `demo.spec.ts` `#quality` step, tests, and docs/SEO). No CLI/MCP (`src/`, `shared/`), analytics schema, `web/next-env.d.ts`, or debug log diffs present.

### 🛡️ Runtime Safety, Memory & Security

- `DEFAULT_STUDIO_CONFIG` frozen in `web/src/types/studio.ts`; `RESET_STUDIO` resets atomically; `UPDATE_CONFIG` normalizes `'quality' in action.patch`.
- Non-mutating `resolveVideoQuality()` normalization verified across `ConfigPanel`, `useRenderer`, `WorkerEncodingSession`, `MainThreadEncodingSession`, `encoding.worker.ts`, and every encoder's `init()`.
- `MediaBunnyEngine` uses `quality: new Mediabunny.Quality(...)` (no deprecated `bitrate`/`QUALITY_HIGH`); `WebpEncoder`, `GifEncoder`, and `ApngEncoder` cache quality parameters on `init()`, reset on `finalize()`/`cancel()`, and retain `256 MiB` caps and `Math.min(maxColors, 255)` transparent GIF bounds.
- Zero `!important`, zero inline styles, persistent `<select id="quality">` across all formats, and full compliance with the Test Fixtures & Inline Payload Standard.

### 📝 Documentation, Security & SEO Audit

- `README.md`, `docs/FAQ.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/data/formats.json` (plus `generate-seo-data.ts` `qualityLevels` validation), and `web/public/llms.txt` verified synchronized with the aligned monotonic scales.

### 🔍 Findings

- **🔴 Action Required**: _None._
- **🟡 Recommendation**: Keep untracked `node_modules` worktree symlink out of staged commits (stage tracked files + spec explicitly).
- **💡 Suggestion**: Note `discoverFormats.test.ts` verified unchanged in the spec checklist (addressed above).

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditor — Web Studio (`cdaceab5-3985-4011-8692-3781e7509319`)_

### 🧭 Trust Boundary & Surface Assessment

- **Input Coercion**: `isVideoQualityPreset()` enforces `typeof value === 'string'` + `Array.prototype.includes` against `VIDEO_QUALITY_PRESETS`, rejecting prototype-pollution keys (`__proto__`, `constructor`, `toString`), `undefined`, and non-strings across UI, reducer, `useRenderer`, worker client, worker `INIT`, and all encoders without mutating caller objects.
- **DoS & Palette Bounds**: `assertCanvasDimensions`, `MAX_WEBP_DIMENSION`, `MAX_WEBP_BUFFER_BYTES` / `MAX_GIF_BUFFER_BYTES` / `MAX_APNG_BUFFER_BYTES` (`256 MiB`), `MAX_TOTAL_FRAMES` (`216,000`), and transparent GIF `Math.min(maxColors, 255)` + index `0` bounds hold across all presets including `'very-high'`.
- **XSS / Build-Time Validation**: `isFormatComparisonArray()` enforces non-empty string validation on `qualityLevels` and `Object.hasOwn(FORMAT_CAPABILITIES, key)`; `SeoContent.tsx` renders `item.qualityLevels` as a plain React text node.
- **`docs/SECURITY.md` Verification**: All newly documented invariants match the implementation.

### 🔍 Security Findings

- **Web Studio (Import, Previews, Player)**:
  - **🔴 Critical / High**: _None._
  - **🟠 Medium**: _None._
  - **🟡 Low / Hardening**: Unchecked `msg.options` dereference on malformed Worker `INIT` messages (`encoding.worker.ts`) throws a `TypeError` caught cleanly by the outer `try/catch` (`cleanupState` + `ERROR` response); optional `if (!msg.options || typeof msg.options !== 'object')` guard could yield a friendlier error.
  - **💡 Defense-in-Depth**: `WEBP_QUALITY_MAP`, `GIF_MAX_COLORS_MAP`, and `APNG_COLOR_COUNT_MAP` could optionally be wrapped in `Object.freeze(...)` matching `DEFAULT_STUDIO_CONFIG`.

### 🚦 Security Verdict

- **🟢 Approved**

## 📝 Change Log

- _2026-12-25: Initial spec created for Issue #329 Plan 2 on branch `feat/329-web-quality-presets`._
- _2026-12-25: Incorporated Senior Frontend & WebCodecs Engineer spec review recommendations (`Mediabunny.Quality` via `quality` config field, non-mutating worker boundary normalization, `ConfigPanelProps` backwards compatibility, real `UPNG.encode` quantized APNG & `WebpEncoder` test assertions, `web/public/llms.txt` pre-flight check)._
- _2026-12-25: Aligned quality scales strictly across all formats (`GifEncoder`: `64/128/192/256`; `ApngEncoder`: `64/128/256/0` lossless at `very-high`), added per-format `Quality Presets` column in `#formats` (`docs/data/formats.json`, `generate-seo-data.ts`, `SeoContent.tsx`), and added `#quality` demo video step in `web/tests/demo.spec.ts`._
- _2026-12-25: Incorporated second Senior Frontend & WebCodecs Engineer review (`46da88ab-9388-4e47-bf44-3ea0fe3ef0e1`) covering existing test updates, `UPDATE_CONFIG` `{ quality: undefined }` hardening, `#quality` placement, `#formats` column ordering, `demo.spec.ts` scroll smoothness, and `docs/FAQ.md` audit._
- _2026-12-25: Implemented Plan 2, verified all unit, visual, E2E, demo, and build checks, recorded Subagent PR (`af79cba3-65f5-4cce-b170-664feddbc301`) and Security (`cdaceab5-3985-4011-8692-3781e7509319`) reviews, and marked spec `🟡 To be reviewed`._
- _2026-12-26: Addressed GitHub PR #353 review feedback: made `ConfigPanelProps.quality`/`onQualityChange` and `RenderSettings.quality` required, created shared JS fixture builders in `web/src/test/fixtures.ts` (guarded in `web/eslint.config.js`), made `ConfigPanel.test.tsx` format-agnostic using synthetic capability profiles, DRYed up `Studio.spec.tsx` and encoder/renderer tests, and documented JS fixture factories in `CONTRIBUTING.md`._
- _2026-12-26: Fixed main-page documentation coherence findings at their sources: clarified CLI/MCP aPNG zlib compression vs Web Studio palette/lossless presets and Bayer dithering/loop preview wording in `README.md` (and removed redundant `#-web-studio`/`#-cli--docker-tool` heading links from `Multi-Surface Flexibility`), updated `docs/data/formats.json` (`WebCodecs perceptual scale`, removed non-existent `/ AAC` on MP4, clarified MOV/WebP descriptions), added Web Studio Quality presets to `web/src/app/layout.tsx` JSON-LD `featureList`, updated `LandingView.tsx` client-side encoder wording, linked analytics policy in `SeoContent.tsx`, and added `Animated WebP` CLI tab label in `web/scripts/generate-seo-data.ts`._
- _2026-12-26: Received PR approval, bumped version to `0.50.0`, and archived spec to `specs/completed/`._
