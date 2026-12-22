# Spec: 329 - WebCodecs Colorimetry, contentHint & CSP Alignment

**GitHub Issue**: [Part of #329](https://github.com/GehDoc/svg-to-video/issues/329)
**Status**: 🟠 Pending

## 🎯 Objective

Prevent unspecified muxer colorimetry tags (`Colour` / `colr`) in WebCodecs exports, enable `contentHint: 'detail'` and `latencyMode: 'quality'` alpha probing via `Mediabunny.canEncodeVideo` with resilient fallbacks, and tighten Web Studio's Content Security Policy by removing redundant `blob:` from `script-src` while retaining `worker-src 'self' blob:` for Mediabunny's nested `ColorAlphaSplitter` worker.

## 🛠 Technical Strategy

- **Core Technologies**: WebCodecs (`VideoEncoder`, `VideoColorSpaceInit`), Mediabunny (`CanvasSource`, `canEncodeVideo`, `Mp4OutputFormat`, `WebMOutputFormat`, `MkvOutputFormat`, `MovOutputFormat`), Dedicated Web Workers (`encoding.worker.ts` + Mediabunny nested `blob:` `ColorAlphaSplitter` worker), Content Security Policy (`<meta http-equiv="Content-Security-Policy">`), FFprobe (`ffprobe-static`).
- **Architecture**: Web Studio encoding adapter (`web/src/utils/encoders/engines/MediaBunnyEngine.ts`), Web Studio root layout (`web/src/app/layout.tsx`), Web E2E / shared test helpers (`web/tests/rendering-transparency.spec.ts`, `tests/helpers/e2e.ts`).
- **Key Dependencies**: Existing (`mediabunny`, `ffprobe-static`). No new dependencies.
- **Scope Boundary (Plan 1 of 4 for #329)**:
  - **In Scope**: Defensive `VideoColorSpaceInit` pinning, `contentHint: 'detail'` fallback, `canEncodeVideo` alpha codec probing, `web/src/app/layout.tsx` `script-src` CSP tightening, unit & Web E2E colorimetry/CSP tests, and `docs/ARCHITECTURE.md` / `docs/SECURITY.md` updates.
  - **Out of Scope (Deferred to Plans 2–4)**: Quality preset dropdown (`#quality`), CLI `LottieCLIStrategy` direct `<canvas>` capture, and MCP `outDir` path-only delivery. Do **not** use `Closes #329` or `Fixes #329`.
- **State Architecture & Source of Truth**:
  - `DEFAULT_SRGB_COLOR_SPACE` (`{ primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: true }`) is defined as an immutable constant in `MediaBunnyEngine.ts` and applied only to missing/null fields inside `CanvasSource`'s `onEncodedPacket` callback.
  - Codec probing in `resolveEncodableCodec()` is stateless and deterministic per call (`resolution`, `isTransparent`), returning `{ outputFormat, videoCodec, supportsContentHint }` without introducing mutable module-level caches.
- **UI, Interaction & Motion Budget**:
  - Not applicable — no UI components, DOM layout, or CSS styles are added or modified.
- **Security & Trust Boundaries**:
  - **Web Studio CSP Tightening (`web/src/app/layout.tsx`)**: Remove `blob:` from `script-src` in both production (`"script-src 'self' 'unsafe-inline'"`) and development (`"script-src 'self' 'unsafe-inline' 'unsafe-eval'"`), eliminating unnecessary `blob:` script execution on the main document origin while keeping `"worker-src 'self' blob:"` so Dedicated Workers (including Mediabunny's nested `blob:` `ColorAlphaSplitter` worker spawned inside `encoding.worker.ts`) continue operating without CSP violations. `SvgRenderer`'s sandboxed iframe CSP (`web/src/components/SvgRenderer/renderer.html`, `script-src 'nonce-...'`) remains untouched and isolated.
  - **Defensive Metadata Handling (`MediaBunnyEngine.ts`)**: `onEncodedPacket(_packet, meta)` guards against frozen or read-only `meta`, `meta.decoderConfig`, and `meta.decoderConfig.colorSpace` objects by shallow-cloning `colorSpace` (and `decoderConfig` if needed) inside a `try/catch` block and only filling nullish (`??`) properties so browser-supplied values (e.g., `smpte170m`) are never overwritten.

### Implementation Details

1. **Defensive `VideoColorSpaceInit` Pinning (`web/src/utils/encoders/engines/MediaBunnyEngine.ts`)**:
   - Define `DEFAULT_SRGB_COLOR_SPACE: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: true }`.
   - In `CanvasSource` configuration inside `MediaBunnyEngine.init()`, provide `onEncodedPacket: (_packet, meta) => fillMissingColorSpace(meta)`.
   - `fillMissingColorSpace(meta)` returns immediately if `!meta?.decoderConfig`; checks if any of `primaries`, `transfer`, `matrix`, or `fullRange` on `meta.decoderConfig.colorSpace` is `null` or `undefined`; if so, constructs a shallow clone merging existing non-nullish fields with `DEFAULT_SRGB_COLOR_SPACE` via `??` and assigns `meta.decoderConfig.colorSpace = merged` (falling back to cloning `meta.decoderConfig` if `decoderConfig` itself is frozen/read-only), wrapped in `try/catch` so frozen `meta` objects never abort encoding.
2. **`contentHint: 'detail'` & `canEncodeVideo` Alpha Probing (`web/src/utils/encoders/engines/MediaBunnyEngine.ts`)**:
   - Replace `Mediabunny.getFirstEncodableVideoCodec(candidateCodecs, resolution)` in `resolveEncodableCodec()` with sequential iteration over `candidateCodecs` using `Mediabunny.canEncodeVideo(codec, probeOptions)` (because `getFirstEncodableVideoCodec`'s TypeScript signature omits `VideoEncodingAdditionalOptions` such as `latencyMode` and `contentHint`, and `canEncodeVideo` does not automatically set `latencyMode: 'quality'` when `isTransparent` is `true`).
   - Build base probe options `{ width: resolution.width, height: resolution.height, ...(isTransparent ? { latencyMode: 'quality' as const } : {}) }`.
   - For each candidate codec (preserving `outputFormat.getSupportedVideoCodecs()` preference order and short-circuiting immediately on the first match):
     - First probe with `{ ...baseProbeOptions, contentHint: 'detail' }`. If `canEncodeVideo` returns `true`, select `{ videoCodec: codec, supportsContentHint: true }`.
     - If `canEncodeVideo` throws a `TypeError` or returns `false` (since Mediabunny's `canEncodeVideo` catches `VideoEncoder.isConfigSupported` `TypeError`s internally and returns `false`), retry `canEncodeVideo(codec, baseProbeOptions)` without `contentHint`. If that returns `true`, select `{ videoCodec: codec, supportsContentHint: false }`. (Non-`TypeError` errors from `canEncodeVideo` still propagate out of `init()` and are caught as `false` in `canEncodeWithMediaBunny()`. Probing `contentHint: 'detail'` first keeps the supported happy path to 1 probe call.)
   - Note on `VideoEncoder` configuration timing: `canEncodeVideo()` calls `VideoEncoder.isConfigSupported` eagerly during `resolveEncodableCodec()`, whereas `new Mediabunny.CanvasSource(...)` validates option types synchronously and defers `VideoEncoder.configure` to the first `addFrame()` call. Therefore `canEncodeVideo()` probing is the primary runtime gate for `contentHint: 'detail'`.
   - In `MediaBunnyEngine.init()`:
     - Build base `CanvasSource` options `{ codec: videoCodec, bitrate: Mediabunny.QUALITY_HIGH, alpha: options.isTransparent ? 'keep' : 'discard', ...(options.isTransparent ? { latencyMode: 'quality' as const } : {}), onEncodedPacket: (_packet, meta) => fillMissingColorSpace(meta) }` (leaving `QUALITY_HIGH` migration to `Quality` out of scope for Plan 1; handled in Plan 2). Note `onEncodedPacket` runs immediately before `muxer.addEncodedVideoPacket()` so pinned `colorSpace` fields populate `colr` / `Colour` boxes (while `extractVideoCodecString` runs earlier inside `VideoEncoderWrapper.addPacket`).
     - If `supportsContentHint` is `true`, attempt `new Mediabunny.CanvasSource(canvas, { ...baseSourceOptions, contentHint: 'detail' })`; if synchronous validation throws `TypeError`, catch and retry `new Mediabunny.CanvasSource(canvas, baseSourceOptions)` without `contentHint`.
3. **CSP Tightening (`web/src/app/layout.tsx` & `web/scripts/verify-pages-site.mjs`)**:
   - Update `cspContent` in `web/src/app/layout.tsx`:
     - Production: `"script-src 'self' 'unsafe-inline'"`
     - Development: `"script-src 'self' 'unsafe-inline' 'unsafe-eval'"`
     - Preserve `"worker-src 'self' blob:"` and all other directives unchanged.
   - Add a static-build assertion in `web/scripts/verify-pages-site.mjs` that splits `cspContent` by `;` and inspects individual directives (`script-src` does not contain `blob:`, while `worker-src` contains `blob:`).
4. **Tests & Helpers**:
   - `web/src/utils/encoders/engines/MediaBunnyEngine.test.ts`:
     - Replace `getFirstEncodableVideoCodec` mock with `canEncodeVideo` mock; verify `prores` alpha probing for `mov`, `alphaCodecs` filtering for `mkv`/`mp4`, opaque codec probing, and sequential short-circuiting in `getSupportedVideoCodecs()` order.
     - Verify `latencyMode: 'quality'` is passed to both `canEncodeVideo` and `CanvasSource` when `isTransparent` is `true`, and omitted when `false`.
     - Verify `contentHint: 'detail'` is passed by default, and falls back cleanly without `contentHint` on `TypeError` (or `false` with hint) during `canEncodeVideo` probing and on `TypeError` during `CanvasSource` construction, while non-`TypeError` errors still reject `init()`.
     - Verify `onEncodedPacket` fills missing/null `VideoColorSpaceInit` fields (`bt709` / `iec61966-2-1` / `bt709` / `fullRange: true`), preserves existing browser-populated fields (e.g., `smpte170m` / `fullRange: false`), and safely handles frozen `colorSpace` / `decoderConfig` / `meta` objects without throwing.
   - `web/src/utils/discoverFormats.test.ts`:
     - Update the `mediabunny` mock's `canEncodeVideo` stub (`async (codec: string) => codec !== 'prores'`) so `mov.supportsAlpha === false` remains accurate once `MediaBunnyEngine` switches from `getFirstEncodableVideoCodec` to `canEncodeVideo`.
   - `tests/helpers/e2e.ts` & `web/tests/rendering-transparency.spec.ts`:
     - Add a shared `getVideoColorSpaceMetadata(filePath)` helper in `tests/helpers/e2e.ts` querying `ffprobe` (`color_space`, `color_primaries`, `color_transfer`, `color_range`).
     - In `web/tests/rendering-transparency.spec.ts`, assert `color_space: 'bt709'`, `color_primaries: 'bt709'`, `color_transfer: 'iec61966-2-1'`, and `color_range: 'pc'` on exported MP4 (`colr` `'nclx'`) and WebM (opaque & transparent; `MatroskaMuxer` `EBMLId.Colour` `Range = 2`), assert `color_space: 'bt709'`, `color_primaries: 'bt709'`, and `color_transfer: 'iec61966-2-1'` on exported MOV (`colr` `'nclc'` omits `fullRange` in QuickTime), and verify zero `securitypolicyviolation` events during transparent WebM export.
5. **Documentation (`docs/ARCHITECTURE.md`, `docs/SECURITY.md`)**:
   - Document defensive `VideoColorSpaceInit` pinning, `contentHint: 'detail'`, and `latencyMode: 'quality'` alpha codec probing in `docs/ARCHITECTURE.md`.
   - Document tightened main-origin `script-src` (no `blob:`) alongside `worker-src 'self' blob:` for Mediabunny's nested `ColorAlphaSplitter` worker in `docs/SECURITY.md`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`53c522ad-9b80-49da-813b-8628a195b5cf`)_

### 🎯 Architecture & Strategy Assessment

- **Mediabunny Runtime Alignment**: Verified `VideoEncoderWrapper.addPacket()` invokes `onEncodedPacket(packet, meta)` immediately before `muxer.addEncodedVideoPacket()`, feeding both `IsobmffMuxer` (`colr`) and `MatroskaMuxer` (`Colour`). Sequential `canEncodeVideo()` probing cleanly addresses `getFirstEncodableVideoCodec()`'s omitted `VideoEncodingAdditionalOptions` (`latencyMode`, `contentHint`), and `canEncodeVideoMemo` keys separate cache entries for with/without `contentHint`.
- **CSP & Trust Boundaries**: Removing `blob:` from `script-src` while keeping `worker-src 'self' blob:` and `frame-src 'self' blob:` is safe for `encoding.worker.ts` (`'self'`), Mediabunny's nested `ColorAlphaSplitter` `blob:` worker (`worker-src`), and `SvgRenderer`'s isolated iframe (`script-src 'nonce-...'`).
- **Scope Discipline**: Strictly scoped to Plan 1 (`Part of #329`).

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blocker` (Resolved in Spec): Initial draft asserted `color_range: 'pc'` on exported `.mov` files. Mediabunny's `colr()` in `isobmff-boxes.js` branches on `isQuickTime`: MP4 writes `'nclx'` with `fullRange`, whereas MOV writes QuickTime `'nclc'` and omits the `fullRange` byte. **Resolution**: MOV E2E checks assert `color_space: 'bt709'`, `color_primaries: 'bt709'`, and `color_transfer: 'iec61966-2-1'` only, while `color_range: 'pc'` is asserted on MP4 (`'nclx'`) and WebM (`Colour` `Range = 2`).
- `🟡 Recommendation` (Incorporated): Clarified that `canEncodeVideo()` is the primary runtime gate for `contentHint: 'detail'` (since `CanvasSource` defers `VideoEncoder.configure` to the first `addFrame()`), and preserved non-`TypeError` propagation in `init()`.
- `🟡 Recommendation` (Incorporated): Documented the probe-first `contentHint: 'detail'` happy-path trade-off (`1` call per supported codec, fallback without hint only on `false` / `TypeError`).
- `🟡 Recommendation` (Incorporated): Updated `verify-pages-site.mjs` plan to split `cspContent` by `;` and inspect `script-src` and `worker-src` directives individually.
- `🟡 Recommendation` (Incorporated): Noted `onEncodedPacket` runs after `extractVideoCodecString` and before `muxer.addEncodedVideoPacket`.
- `💡 Suggestion` (Incorporated): Kept `QUALITY_HIGH` migration out of Plan 1 (handled in Plan 2) and added sequential short-circuit / preference-order assertions to `MediaBunnyEngine.test.ts`.

### 🚦 Verdict

- `🟢 Approved` (re-verified by `53c522ad-9b80-49da-813b-8628a195b5cf` after resolving the MOV `color_range: 'pc'` blocker and incorporating all recommendations and suggestions).

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Encoder Logic (`MediaBunnyEngine.ts`)**
  - [ ] Implement `fillMissingColorSpace` (`DEFAULT_SRGB_COLOR_SPACE`) in `CanvasSource` `onEncodedPacket` with shallow-clone and `try/catch` protection for frozen metadata
  - [ ] Replace `getFirstEncodableVideoCodec` with sequential `Mediabunny.canEncodeVideo` probing in `resolveEncodableCodec()` passing `latencyMode: 'quality'` (when transparent) and `contentHint: 'detail'` with fallback without `contentHint`
  - [ ] Apply `latencyMode: 'quality'` (when transparent) and `contentHint: 'detail'` (with `TypeError` retry fallback) in `MediaBunnyEngine.init()` `CanvasSource` instantiation
- [ ] **CSP Tightening (`web/src/app/layout.tsx` & `verify-pages-site.mjs`)**
  - [ ] Remove redundant `blob:` from `script-src` in `web/src/app/layout.tsx` while keeping `worker-src 'self' blob:`
  - [ ] Add CSP directive verification in `web/scripts/verify-pages-site.mjs`
- [ ] **Unit & E2E Test Coverage**
  - [ ] Update `web/src/utils/encoders/engines/MediaBunnyEngine.test.ts` for `canEncodeVideo` probing, `latencyMode`, `contentHint` fallback, and `onEncodedPacket` colorimetry pinning (including frozen-object handling)
  - [ ] Update `web/src/utils/discoverFormats.test.ts` `canEncodeVideo` mock parity for `prores`
  - [ ] Add `getVideoColorSpaceMetadata` helper in `tests/helpers/e2e.ts` and assert colorimetry (`bt709` / `iec61966-2-1`, plus `color_range: 'pc'` on MP4/WebM) + zero `securitypolicyviolation` events in `web/tests/rendering-transparency.spec.ts`
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update `docs/ARCHITECTURE.md` (`MediaBunnyEngine` colorimetry, `contentHint`, and `canEncodeVideo` alpha probing)
  - [ ] Audit and update `docs/SECURITY.md` (`script-src` without `blob:` + `worker-src 'self' blob:` for nested `ColorAlphaSplitter` worker)
  - [ ] Confirm `README.md`, `docs/ANALYTICS.md`, `web/src/components/SeoFallback.tsx`, `package.json`, and `mcp.json` require no changes for Plan 1
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] Verify state atomicity, zero stray diffs, and test fixture compliance
  - [ ] Run all verification checks cleanly (`check:fast`, `test:unit`, `test:web`, `test:visual`, `build`)
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Complete independent adversarial security review below (Web Studio CSP & metadata boundary) and resolve any `🔴`/`🟠` findings
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Fast Checks: `npm run check:fast`
- [ ] Unit Tests: `npm run test:unit`
- [ ] Web Studio E2E Tests: `npm run test:web -w web` (verifies MP4/WebM colorimetry including `color_range: 'pc'`, MOV `'nclc'` colorimetry, and zero `securitypolicyviolation` events during transparent WebM export)
- [ ] Visual Tests: `npm run test:visual -w web`
- [ ] Production Build & Pages CSP Check: `npm run build -w web`

## 🕵️ Subagent PR Review

_Pending implementation and `git diff main` review._

## 🛡️ Subagent Security Review

_Pending implementation and adversarial Web Studio CSP/security review._

## 📝 Change Log

- _2026-12-22: Initial Plan 1 spec created from Issue #329 split plans._
