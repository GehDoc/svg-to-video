# Spec: 329 - Web Studio Uniform Quality Presets

**GitHub Issue**: [#329](https://github.com/GehDoc/svg-to-video/issues/329) (Part of #329 — Plan 2)
**Status**: 🟠 Pending

## 🎯 Objective

Expose a uniform, persistent Quality preset selector (`'low' | 'medium' | 'high' | 'very-high'`, defaulting to `'high'`) in the Web Studio across all output formats (WebCodecs video formats via Mediabunny, Animated WebP, GIF, and aPNG) with deterministic encoder mappings and strict boundary validation.

## 🛠 Technical Strategy

- **Core Technologies**: React 19, TypeScript, Mediabunny (`new Mediabunny.Quality(quality)`), HTML5 Canvas / `OffscreenCanvas` (`convertToBlob` / `toBlob`), `gifenc` (`quantize`), `upng-js` (`UPNG.encode`), Dedicated Web Worker (`encoding.worker.ts`).
- **Architecture**: Serverless Web Studio UI (`ConfigPanel`, `Studio`), reducer-based studio state (`useStudioState`), rendering pipeline (`useRenderer`), worker/main-thread encoding sessions (`encodingWorkerClient.ts`, `encoding.worker.ts`), and encoder adapters (`MediaBunnyEngine`, `WebpEncoder`, `GifEncoder`, `ApngEncoder`).
- **Key Dependencies**: `mediabunny`, `gifenc`, `upng-js`.
- **Scope Boundary (Plan 2 Only)**:
  - Strictly covers Plan 2 of `#329`: Web Studio uniform quality preset dropdown (`VIDEO_QUALITY_PRESETS`) and deterministic encoder mappings.
  - Does **not** alter CLI/MCP quality flags, `shared/formatCapabilities.ts`, `ConversionTracker` / analytics schemas, or warm MCP browser pooling.
  - PR links `Part of #329` (must **not** use `Closes #329` or `Fixes #329`).
- **State Architecture & Source of Truth**:
  - Single source of truth in `web/src/utils/encoders/types.ts`:
    - `export const VIDEO_QUALITY_PRESETS = ['low', 'medium', 'high', 'very-high'] as const;`
    - `export type VideoQualityPreset = (typeof VIDEO_QUALITY_PRESETS)[number];`
    - `export const DEFAULT_VIDEO_QUALITY_PRESET: VideoQualityPreset = 'high';`
    - `export function isVideoQualityPreset(value: unknown): value is VideoQualityPreset` (`typeof value === 'string' && (VIDEO_QUALITY_PRESETS as readonly string[]).includes(value)`)
    - `export function resolveVideoQuality(value: unknown): VideoQualityPreset` (returns `value` when valid, otherwise falls back to `DEFAULT_VIDEO_QUALITY_PRESET`).
    - Add optional `quality?: VideoQualityPreset` on `EncoderOptions` (`web/src/utils/encoders/types.ts`) and `RenderSettings` (`web/src/hooks/useRenderer.ts`) so existing internal callers/tests remain backwards-compatible while normalizing unconditionally at runtime.
  - Studio config & atomic reset:
    - Add `quality: VideoQualityPreset` to `StudioConfig` (`web/src/types/studio.ts`) and `quality: DEFAULT_VIDEO_QUALITY_PRESET` (`'high'`) to immutable `DEFAULT_STUDIO_CONFIG`.
    - `RESET_STUDIO` in `web/src/hooks/useStudioState.ts` resets `config` atomically via `{ ...DEFAULT_STUDIO_CONFIG }`, and `UPDATE_CONFIG` normalizes `action.patch.quality` with `resolveVideoQuality` when `'quality' in action.patch`.
    - `Studio.tsx` passes `quality={quality}` and `onQualityChange={(q) => updateConfig({ quality: resolveVideoQuality(q) })}` to `ConfigPanel`, and includes `quality` in `RenderSettings` passed to `render()`.
- **Boundary Enforcement**:
  - `resolveVideoQuality()` / `isVideoQualityPreset()` is enforced at **every** trust and message boundary without mutating caller input objects:
    1. `ConfigPanel.tsx`: binds `value={resolveVideoQuality(quality)}` on `<select id="quality">` and checks `isVideoQualityPreset(e.target.value)` in `onChange` before invoking `onQualityChange`.
    2. `useRenderer.ts`: normalizes `settings.quality` via `resolveVideoQuality(settings.quality)` when building `EncoderOptions` for `session.init(...)`.
    3. `encodingWorkerClient.ts`: both `WorkerEncodingSession.init()` and `MainThreadEncodingSession.init()` pass normalized `{ ...options, quality: resolveVideoQuality(options.quality) }` prior to dispatching `INIT` / invoking `encoder.init()` (without mutating the caller's `options` object).
    4. `encoding.worker.ts`: `INIT` message handler normalizes `msg.options.quality` via `{ ...msg.options, quality: resolveVideoQuality(msg.options.quality) }` before calling `encoder.init()`.
    5. Each encoder's `init()`: calls `resolveVideoQuality(options.quality)` independently so direct encoder callers cannot bypass normalization, caching resolved encoder parameters for the session and resetting them on `finalize()`/`cancel()`.
- **Deterministic Encoder Mappings**:
  - **`MediaBunnyEngine` (`web/src/utils/encoders/engines/MediaBunnyEngine.ts`)**:
    - Replaces deprecated `Mediabunny.QUALITY_HIGH` and deprecated `VideoEncodingConfig.bitrate` with `quality: new Mediabunny.Quality(resolveVideoQuality(options.quality))` in `CanvasSource` options (`mp4`, `webm`, `mkv`, `mov`).
  - **`WebpEncoder` (`web/src/utils/encoders/WebpEncoder.ts`)**:
    - Maps presets to WebP canvas encoder quality factors:
      - `'low'` → `0.6`
      - `'medium'` → `0.75`
      - `'high'` → `0.9` (matches prior `DEFAULT_WEBP_QUALITY`)
      - `'very-high'` → `0.98`
    - Resolves `webpQuality` in `init()` and resets on `finalize()`/`cancel()`. Remains bounded by `MAX_WEBP_BUFFER_BYTES` (`256 MiB`) and `MAX_WEBP_DIMENSION`.
  - **`GifEncoder` (`web/src/utils/encoders/GifEncoder.ts`)**:
    - Maps presets to target palette size:
      - `'low'` → `64`
      - `'medium'` → `128`
      - `'high'` → `256` (matches prior default)
      - `'very-high'` → `256`
    - When `isTransparent` is `true`, strictly clamps `Math.min(maxColors, 255)` before calling `quantize(opaquePixels, ..., { format: 'rgb565' })` so reserved index `0` (`[0, 0, 0, 0]`) never causes palette overflow beyond 256 entries. When `isTransparent` is `false`, passes `maxColors` directly to `quantize()`.
  - **`ApngEncoder` (`web/src/utils/encoders/ApngEncoder.ts`)**:
    - Maps presets to `UPNG.encode` `cnum` color-count argument (`0` = lossless RGBA, matching prior default):
      - `'low'` → `64`
      - `'medium'` → `256`
      - `'high'` → `0` (lossless RGBA)
      - `'very-high'` → `0` (lossless RGBA)
    - Passes `cnum` as the 4th argument to `UPNG.encode(buffers, width, height, cnum, delays)`.
- **UI, Interaction & Motion Budget**:
  - Add a persistent `<select id="quality">` inside `2. Format` in `web/src/components/ConfigPanel.tsx` that applies uniformly across **all** output formats (no conditional hiding or format-specific disabling for `aPNG`, `GIF`, `WebP`, or WebCodecs formats), disabled only when `isOptionsDisabled`.
  - Keep `ConfigPanelProps` backwards-compatible (`quality?: VideoQualityPreset` defaulting to `DEFAULT_VIDEO_QUALITY_PRESET`, `onQualityChange?: (q: VideoQualityPreset) => void`) while explicitly passing them in `Studio.tsx`, `ConfigPanel.test.tsx`, and `ConfigPanel.stories.tsx`.
  - Option labels clearly describe each preset (`Low`, `Medium`, `High (Default)`, `Very High`).
  - Layout stability: persistent control in `ConfigPanel` (zero conditional unmounting / CLS).
  - Motion & CSS hygiene: zero inline styles, zero `!important`, zero hover transform/bounce effects; rely on existing semantic `.input-group` styles from `ConfigPanel.scss` and `index.scss`.
- **Security & Trust Boundaries**:
  - Untrusted UI/worker message inputs are coerced via strict allowlist (`isVideoQualityPreset` / `resolveVideoQuality`) before reaching WebCodecs, `convertToBlob`/`toBlob`, `gifenc.quantize`, or `UPNG.encode`.
  - Existing canvas dimension caps (`assertCanvasDimensions`), palette index bounds (`Math.min(maxColors, 255)` on transparent GIFs), and memory caps (`MAX_WEBP_BUFFER_BYTES`, `MAX_GIF_BUFFER_BYTES`, `MAX_APNG_BUFFER_BYTES` = `256 MiB`) are preserved unconditionally across all presets including `'very-high'`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`104cd1df-ed38-4ac4-9507-3d507c5cfc7a`)_

### 🎯 Architecture & Strategy Assessment

- **Scope Discipline**: Strictly scoped to Plan 2 (`Part of #329`): uniform `VIDEO_QUALITY_PRESETS` selector across WebCodecs (`mp4`, `webm`, `mkv`, `mov`) and animated image (`webp`, `gif`, `apng`) formats, with no CLI/MCP, `shared/formatCapabilities.ts`, or `ConversionTracker`/analytics schema creep.
- **State Atomicity & Single Source of Truth**: Centralizing `VIDEO_QUALITY_PRESETS`, `VideoQualityPreset`, `DEFAULT_VIDEO_QUALITY_PRESET`, `isVideoQualityPreset`, and `resolveVideoQuality` in `web/src/utils/encoders/types.ts`, storing `quality` in `StudioConfig`/`DEFAULT_STUDIO_CONFIG`, and resetting atomically via `RESET_STUDIO` ensures clean state management.
- **Boundary Validation**: Enforcing allowlist coercion across UI, `useRenderer`, worker/main-thread sessions, worker `INIT`, and individual encoder `init()` prevents unvalidated values from reaching encoders.
- **Encoder Contracts & Memory Bounds**: `WebpEncoder` (`0.6`/`0.75`/`0.9`/`0.98`), `GifEncoder` (`64`/`128`/`256`/`256` with `Math.min(maxColors, 255)` transparency clamp), and `ApngEncoder` (`64`/`256`/`0`/`0` passed to `UPNG.encode`, preserving `tRNS`/quantization bounds) all retain `256 MiB` buffer limits.
- **UI Stability & Selector Compatibility**: Persistent `<select id="quality">` inside `2. Format` using existing `.input-group` styles introduces zero CLS, zero inline styles/`!important`, and preserves `.config-section:nth-of-type(4)` selectors used by `web/tests/demo.spec.ts`.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers**: _None._
- **🟡 Recommendations** _(all addressed in the spec above)_:
  1. Use Mediabunny's non-deprecated `quality` property (`quality: new Mediabunny.Quality(...)`) in `MediaBunnyEngine.ts` instead of deprecated `VideoEncodingConfig.bitrate`.
  2. Update `MediaBunnyEngine.test.ts` mocks to expose a mock `Quality` class instead of `QUALITY_HIGH: 1` (and verify `discoverFormats.test.ts` compatibility).
  3. Keep `ConfigPanelProps` `quality`/`onQualityChange` backwards-compatible (optional with `DEFAULT_VIDEO_QUALITY_PRESET` default) while updating `Studio.tsx`, `ConfigPanel.test.tsx`, and `ConfigPanel.stories.tsx` explicitly.
  4. Test real `UPNG.encode` quantized APNG output (`'low'`/`'medium'` with `loop: false` + `metadata`), exact `WebpEncoder` quality numbers on both `convertToBlob` and `toBlob`, and non-mutating worker/main-thread `options.quality` coercion in `encodingWorkerClient.test.ts`.
  5. Include `web/public/llms.txt` in the Documentation, Security & SEO Pre-Flight checklist per `AGENTS.md` Directive 6.
- **💡 Suggestions**:
  1. Transparent GIF color tables (`Math.min(maxColors, 255)`) pad `65`/`129` entries to `128`/`256` slots in `gifenc`; completely valid and overflow-safe (`Math.min(maxColors, 255)` retained for simplicity).
  2. Defense-in-depth: bind `value={resolveVideoQuality(quality)}` on `<select id="quality">`, normalize `action.patch.quality` in `studioReducer` (`UPDATE_CONFIG`), and guard `isVideoQualityPreset` with `typeof value === 'string'` (incorporated in spec).
  3. Cache resolved encoder quality in `init()` and clear in `finalize()`/`cancel()` (incorporated in spec).
  4. Add `#quality` label visibility assertion to `web/tests/smoke.spec.ts` alongside `web/tests/rendering-transparency.spec.ts` (incorporated in spec).

### 🚦 Verdict

- **🟡 Approved with Recommendations** — All 5 recommendations and applicable defense-in-depth suggestions have been integrated into this spec prior to kickoff approval.

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Commit initial spec, push branch `feat/329-web-quality-presets`, and open PR (`Part of #329`)
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Contracts & State Management**
  - [ ] Define `VIDEO_QUALITY_PRESETS`, `VideoQualityPreset`, `DEFAULT_VIDEO_QUALITY_PRESET`, `isVideoQualityPreset`, `resolveVideoQuality`, and `EncoderOptions.quality` in `web/src/utils/encoders/types.ts`
  - [ ] Add `quality` to `StudioConfig` & `DEFAULT_STUDIO_CONFIG` (`web/src/types/studio.ts`) and verify atomic reset + `UPDATE_CONFIG` normalization in `useStudioState.ts`
  - [ ] Wire `quality` through `RenderSettings` in `useRenderer.ts` and `Studio.tsx`
  - [ ] Enforce non-mutating `resolveVideoQuality()` normalization at worker & main-thread boundaries (`encodingWorkerClient.ts`, `encoding.worker.ts`)
- [ ] **Encoder Implementations**
  - [ ] Update `MediaBunnyEngine.ts` to use `quality: new Mediabunny.Quality(resolveVideoQuality(options.quality))`
  - [ ] Update `WebpEncoder.ts` with deterministic preset mapping (`0.6` / `0.75` / `0.9` / `0.98`) cached on `init()`
  - [ ] Update `GifEncoder.ts` with deterministic preset mapping (`64` / `128` / `256` / `256`) cached on `init()` and transparent `Math.min(maxColors, 255)` clamp
  - [ ] Update `ApngEncoder.ts` with deterministic `cnum` mapping (`64` / `256` / `0` / `0`) passed to `UPNG.encode`
- [ ] **UI & Styling Integration**
  - [ ] Add persistent uniform `<select id="quality">` control in `web/src/components/ConfigPanel.tsx` (`2. Format` section)
  - [ ] Update `web/src/components/ConfigPanel.stories.tsx` args/stories explicitly
  - [ ] Verify layout stability, CSS hygiene (zero `!important`, no inline styles), and motion constraints
- [ ] **Tests & E2E Coverage**
  - [ ] Update/add unit tests in `MediaBunnyEngine.test.ts`, `WebpEncoder.test.ts`, `GifEncoder.test.ts`, `ApngEncoder.test.ts`, `discoverFormats.test.ts`, `encodingWorkerClient.test.ts`, `useStudioState.test.ts`, and `ConfigPanel.test.tsx`
  - [ ] Add `#quality` Web E2E test coverage in `web/tests/helpers/web-e2e.ts`, `web/tests/smoke.spec.ts`, and `web/tests/rendering-transparency.spec.ts`
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update `README.md` (Web Studio quick-start / capabilities if applicable) and `docs/ARCHITECTURE.md` (Web Studio quality preset mapping & encoder details)
  - [ ] Audit `docs/SECURITY.md` (preset allowlist coercion & buffer/palette bounds)
  - [ ] Audit `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `docs/FAQ.md`, `package.json`
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity verified (single source of truth, atomic reset, no loose duplicate setters)
  - [ ] CSS hygiene verified (zero `!important`, semantic variables from `index.scss`)
  - [ ] UI stability & motion verified (persistent control across all formats, no layout shifting)
  - [ ] Verification tests passing cleanly
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Complete independent adversarial security review below (Web Studio encoder/worker/boundary audit)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Fast checks: `npm run check:fast`
- [ ] Unit tests: `npm run test:unit`
- [ ] Web Studio E2E & Visual tests: `npm run test:web -w web && npm run test:visual -w web`
- [ ] Web Studio production build: `npm run build -w web`
- [ ] Visual & Interaction Inspection: Verify `#quality` dropdown remains enabled across all output formats (WebM, MP4, MKV, MOV, WebP, GIF, aPNG) when a source is loaded, resets to `'high'` on Clear File / `RESET_STUDIO`, and preserves ConfigPanel layout without shifts.

## 🕵️ Subagent PR Review

_Pending implementation._

## 🛡️ Subagent Security Review

_Pending implementation._

## 📝 Change Log

- _2026-12-25: Initial spec created for Issue #329 Plan 2 on branch `feat/329-web-quality-presets`._
- _2026-12-25: Incorporated Senior Frontend & WebCodecs Engineer spec review recommendations (`Mediabunny.Quality` via `quality` config field, non-mutating worker boundary normalization, `ConfigPanelProps` backwards compatibility, real `UPNG.encode` quantized APNG & `WebpEncoder` test assertions, `web/public/llms.txt` pre-flight check)._
