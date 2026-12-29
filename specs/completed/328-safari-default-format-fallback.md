# Spec: 328 - Safari Format Fallback Ownership, Transparency Preservation & Coverage

**GitHub Issue**: [#328](https://github.com/GehDoc/svg-to-video/issues/328) _(Scoped strictly to Bullet 2 per developer direction; Bullets 1 & 3 are out of scope.)_
**Status**: 🟢 Completed

## 🎯 Objective

Centralize browser-capability format fallback inside Web Studio's state reducer (`useStudioState`), preserve alpha transparency when falling back from an unsupported format (such as `webm` on Safari), eliminate transient `supportError` flashes, and add automated Safari-profile tests.

## 🛠 Technical Strategy

- **Core Technologies**: React (`useReducer`), TypeScript, WebCodecs capability discovery (`discoverFormats`), Vitest / Testing Library (`jsdom` + browser Chromium).
- **Architecture**: Serverless Web Studio state management (`useStudioState` + `Studio` + `ConfigPanel` + `FormatSelector`).
- **Confirmed Baseline Finding (Issue #328 Bullet 2 Audit)**:
  - `DEFAULT_STUDIO_CONFIG.format` is `'webm'` (`web/src/types/studio.ts`).
  - `ConfigPanel.tsx` already auto-switches an unsupported active format to `formats.find((f) => f.isSupported)` (which selects `'mp4'` on Safari where `webm` and `webp` are unsupported), and `Studio.tsx` skips `supportError` when `!inputSource`, so Safari does not dead-end on mount.
  - Three secondary gaps remain on `main`:
    1. **Zero test coverage** for Safari-like capability profiles (`webm` and `webp` unsupported, `mkv` alpha unsupported).
    2. **Lost transparency on sample/source fallback**: selecting a transparent `'webm'` sample (e.g., `loading-spinner` with `format: 'webm', isTransparent: true`) on Safari blindly switches to `'mp4'` (`supportsAlpha: false`) and disables transparency instead of preferring an alpha-capable supported format (`'apng'` or `'gif'`).
    3. **Split state ownership & transient `supportError` flash**: `ConfigPanel` runs a child `useEffect` issuing separate `onFormatChange`, `onFileNameChange`, and `onIsTransparentChange` dispatches while `Studio` evaluates `supportError` in its own `useEffect`, causing a 1-frame transient `supportError` dispatch when an unsupported format is loaded with an active source.
- **State Architecture & Source of Truth**:
  - Single source of truth remains `useStudioState` (`DEFAULT_STUDIO_CONFIG`, `DEFAULT_SOURCE_STATE` in `web/src/types/studio.ts`).
  - Add pure format-compatibility and filename derivation helpers in `web/src/hooks/useStudioState.ts`:
    - `selectSupportedFallbackFormat(formats, preferAlpha)`:
      - When `preferAlpha` is `true`, returns the first `DiscoveredVideoFormat` with `isSupported && supportsAlpha` (e.g., `apng` on Safari), falling back to `formats.find((f) => f.isSupported)` only when no alpha-capable supported format exists.
      - When `preferAlpha` is `false`, returns `formats.find((f) => f.isSupported)`.
    - `deriveOutputFileName(inputSource, formatId, discoveredFormats)`:
      - Computes the target download filename on demand from `inputSource` (`inputFormatRegistry.get(inputSource.formatId)?.getBaseName(inputSource.fileName)` with `'animation'` fallback) and the active format's extension (`discoveredFormats` or `getFormatById(formatId)`). Note: `apng.extension` in `shared/formatCapabilities.ts` is `'.png'`.
      - Eliminates premature `fileName` storage in `StudioSourceState`, `SET_FILE_NAME` / `setFileName`, and string extension rewriting in `ConfigPanel.tsx` and `useStudioState.ts`.
    - `reconcileFormatWithDiscovered(config, discoveredFormats)`:
      - If `discoveredFormats` is empty or `config.format` is not yet in `discoveredFormats`, returns `config` unchanged.
      - If `!currentFormat.isSupported`, picks `fallback = selectSupportedFallbackFormat(discoveredFormats, config.isTransparent)`. If found, atomically updates `config.format = fallback.id` and sets `config.isTransparent = false` only when `!fallback.supportsAlpha`.
      - Else if `!currentFormat.supportsAlpha && config.isTransparent`, atomically sets `config.isTransparent = false`.
  - Track `discoveredFormats: readonly DiscoveredVideoFormat[]` inside `StudioState` (updated via new `SYNC_DISCOVERED_FORMATS` action dispatched from `Studio.tsx` whenever `useDiscoveredFormats(targetDim)` resolves).
  - Apply `reconcileFormatWithDiscovered` atomically inside `studioReducer` on:
    - `SYNC_DISCOVERED_FORMATS` (also reconciles if resolution changes make an already-selected format unsupported)
    - `LOAD_SAMPLE` (so `loading-spinner` immediately resolves to `'apng'` + `isTransparent: true` on Safari without a transient `'webm'` render)
    - `LOAD_SOURCE` (normalizing transparency against known capabilities)
    - `RESET_STUDIO` (preserving `discoveredFormats` across reset so `DEFAULT_STUDIO_CONFIG` immediately resolves to the browser's supported default e.g. `'mp4'` without bouncing through `'webm'`)
  - In `Studio.tsx`:
    - Derive `outputFileName` via `useMemo(() => deriveOutputFileName(inputSource, format, stateDiscoveredFormats), ...)` for `handleDownload` and `<MonitorPanel fileName={outputFileName} />`.
    - Dispatch `syncDiscoveredFormats(discoveredFormats)` in its own `useEffect` (outside the `if (!inputSource) return;` guard so mount-time and post-`RESET_STUDIO` discovery reconcile `DEFAULT_STUDIO_CONFIG`).
    - Pass `studioState.discoveredFormats` (as `discoveredFormats`) to `ConfigPanel` and use it in `validationError` so `<FormatSelector>` options and `config.format` transition atomically in the same render.
    - Guard `supportError` evaluation with `currentFormatObj.isSupported || studioState.discoveredFormats.some((f) => f.isSupported) ? null : ...` so a previously active dimension error clears immediately and transient unsupported-format flashes are prevented when a fallback exists.
  - In `ConfigPanel.tsx`:
    - Remove the child `useEffect`, `formatsRef`, and `fileName` / `onFileNameChange` props (since `outputFileName` is derived in `Studio.tsx` and `onInputSourceChange(source, method)` passes `InputSource` directly).
    - Keep `handleFormatChange` solely for user-initiated `<select>` changes in `FormatSelector`, reading from `formats` directly.
- **UI, Interaction & Motion Budget**:
  - Layout stability: No structural or DOM changes; `FormatSelector` remains permanently mounted and disables unsupported options as before.
  - Motion & CSS hygiene: Zero SCSS or animation changes.
- **Security & Trust Boundaries**:
  - No changes to untrusted input parsing, sandboxing, CSP, or encoders; `deriveOutputFileName` delegates base-name extraction to `provider.getBaseName` / `extractInputBaseName` on display `fileName` only.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`0eea4066-1d73-4018-b4b1-7d6cb935449f`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed that moving format compatibility reconciliation into `studioReducer` (`useStudioState.ts`), removing `ConfigPanel`'s child `useEffect` + `formatsRef`, and preserving transparency during fallback cleanly resolves split state ownership and transient `supportError` flashes without breaking `Studio`, `ConfigPanel.stories.tsx`, or Chromium `web/tests/smoke.spec.ts` assumptions.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers**: _None._
- **🟡 Recommendations (Incorporated Above & in Task List)**:
  1. Keep `syncDiscoveredFormats(discoveredFormats)` in its own `useEffect` outside `Studio.tsx`'s `if (!inputSource) return;` guard, and clear `supportError` whenever `currentFormatObj.isSupported || studioState.discoveredFormats.some((f) => f.isSupported)` so prior dimension errors cannot linger.
  2. Handle empty, dotless, and trailing-dot `fileName` values cleanly in `replaceFileExtension` and reuse it in `ConfigPanel.tsx` (`apng.extension` is `'.png'`).
  3. Pass `studioState.discoveredFormats` to `ConfigPanel` and `validationError` in `Studio.tsx` so `<FormatSelector>` options and `config.format` transition atomically in the same render.
  4. Mock `../utils/discoverFormats` safely in `Studio.spec.tsx` (Chromium ESM browser mode) using `vi.mock(..., async (importOriginal) => ...)` and restore `actual.discoverFormats` in `afterEach`.
  5. Align `ConfigPanel.test.tsx` (`mov` + `isTransparent={true}` test) with reducer-owned auto-sync while retaining the user-initiated `fireEvent.change` test.
  6. Use `makeDiscoveredFormat()` from `web/src/test/fixtures.ts` (or a shared Safari profile builder) for test fixtures.
- **💡 Suggestions (Incorporated into Tests)**:
  1. Test `LOAD_SOURCE` arriving before `discoverFormats` resolves (`fileName: 'clip.webm'` -> `SYNC_DISCOVERED_FORMATS` -> `'mp4'` / `'clip.mp4'`).
  2. Assert `screen.queryByRole('alert')` / `.validation-error` never appears in `Studio.spec.tsx` across Safari mount, `loading-spinner` sample load, and `Clear File` reset.

### 🚦 Verdict

- **🟡 Approved with Recommendations** _(all 6 recommendations and suggestions incorporated into the Technical Strategy and Task List)_.

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`0eea4066-1d73-4018-b4b1-7d6cb935449f`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core Logic & State Management**
  - [x] Implement `selectSupportedFallbackFormat`, `deriveOutputFileName`, `reconcileFormatWithDiscovered`, `discoveredFormats` tracking, and `SYNC_DISCOVERED_FORMATS` in `web/src/hooks/useStudioState.ts`; remove `fileName` from `StudioSourceState` (`web/src/types/studio.ts`)
  - [x] Apply format reconciliation atomically in `SYNC_DISCOVERED_FORMATS`, `LOAD_SAMPLE`, `LOAD_SOURCE`, and `RESET_STUDIO`
  - [x] Wire `syncDiscoveredFormats` (outside `!inputSource` guard), derive `outputFileName`, pass `studioState.discoveredFormats`, and update `supportError` guard in `web/src/components/Studio.tsx`
  - [x] Remove child-to-parent fallback `useEffect`, `formatsRef`, and `fileName`/`onFileNameChange` props from `web/src/components/ConfigPanel.tsx`
- [x] **Testing & Coverage**
  - [x] Update unit tests in `web/src/hooks/useStudioState.test.ts` covering `deriveOutputFileName`, Safari-profile mount fallback (`webm` ➔ `mp4`), `LOAD_SOURCE` before discovery followed by `SYNC_DISCOVERED_FORMATS`, transparent sample fallback (`loading-spinner` `webm` + `isTransparent: true` ➔ `apng` keeping transparency & `.png`), opaque fallback when no alpha format is supported, supported-opaque alpha clearing (`mkv`), resolution-change fallback, and `RESET_STUDIO` retaining reconciled default
  - [x] Update `web/src/components/ConfigPanel.test.tsx` & `ConfigPanel.stories.tsx` (align standalone `ConfigPanel` tests with derived `outputFileName` and reducer-owned auto-sync)
  - [x] Add integration tests in `web/src/components/Studio.spec.tsx` simulating a Safari capability profile (`webm`/`webp` unsupported, `mkv` alpha unsupported, mocked via `importOriginal`) across mount (`Export MP4`), `loading-spinner` sample load (`apng` + transparency preserved), Clear File reset (`Export MP4`), and zero transient `.validation-error` / alert flashes
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, SEO files (`web/src/app/layout.tsx`, `SeoFallback.tsx`, `package.json`, `mcp.json`) — confirm N/A (no format matrix, CLI/MCP, security, analytics, or dependency changes)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (single source of truth in `useStudioState`, atomic reset, no child `useEffect` setter bounce)
  - [x] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit -w web`, `npm run test:visual -w web -- src/components/Studio.spec.tsx`)
- [x] **Subagent PR Review & Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Verify whether release sync applies (no public CLI/MCP/format-matrix changes; audit N/A items if released)

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit -w web` (`useStudioState.test.ts`, `ConfigPanel.test.tsx`, `discoverFormats.test.ts`)
- [x] Browser Component Integration Tests: `npm run test:visual -w web -- src/components/Studio.spec.tsx`
- [x] Build & Fast Checks: `npm run check:fast` and `npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`3a4fafa0-c091-4bef-9e23-eda58392e80d`; prior initial-diff review `50d89be2-424a-48e8-bf15-ea5191e7a51f`)_

### 🎯 Scope & Diff Verification

- Verified `git diff main` across 11 files strictly matches Issue #328 Bullet 2 and the PR #367 filename-derivation refactor, with zero debug logs (`console.*`) and zero stray diffs (`SET_FILE_NAME`, `setFileName`, `onFileNameChange`, `replaceFileExtension`, and `StudioSourceState.fileName` completely removed).

### 🛡️ Runtime Safety, Memory & Security

- Confirmed `deriveOutputFileName` safely handles `null` `inputSource`, missing/whitespace `fileName`, dotless/dotful names, unknown providers (via shared `extractInputBaseName`), `.png` for `apng`, and unknown format IDs, while `studioReducer` reconciles format and transparency atomically across `SYNC_DISCOVERED_FORMATS`, `LOAD_SAMPLE`, `LOAD_SOURCE`, and `RESET_STUDIO`.

### 📝 Documentation, Security & SEO Audit

- Confirmed N/A across `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, and SEO metadata files (no format matrix, CLI/MCP, dependency, telemetry, or security boundary changes).

### 🔍 Findings

- **🔴 Action Required**: _None._
- **🟡 Recommendation (Applied)**: Updated `Security & Trust Boundaries` in this spec (replacing stale `replaceFileExtension` reference with `deriveOutputFileName` / `extractInputBaseName`), checked off completed task items, and transitioned status to `🟡 To be reviewed`.
- **💡 Suggestion (Applied)**: Reused `extractInputBaseName` from `@shared/inputFormats` for the unknown-provider fallback in `deriveOutputFileName` (`useStudioState.ts`) and expanded `deriveOutputFileName` edge-case assertions in `useStudioState.test.ts`.

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🎨 Subagent UI/UX Review

_N/A — no UI components, layouts, styles, or user-facing content are added or modified._

## 🛡️ Subagent Security Review

_N/A — no untrusted input parsing, archives, renderers, previews, CSP, CLI subprocesses, or sandboxing boundaries are modified._

## 📝 Change Log

- _2026-12-28: Initial spec created for Issue #328 Bullet 2 (Option B: atomic reducer format reconciliation, transparency-preserving fallback, and Safari-profile test coverage)._
- _2026-12-28: Incorporated Subagent Spec Review (`0eea4066-1d73-4018-b4b1-7d6cb935449f`) recommendations (`replaceFileExtension`, `studioState.discoveredFormats` atomic propagation, `supportError` clearing guard, Chromium ESM mock strategy, and edge-case tests)._
- _2026-12-29: Addressed PR #367 review feedback (`PRRC_kwDORjxKz88AAAABLvyDhg`): replaced premature `source.fileName` storage and `replaceFileExtension` rewriting with pure `deriveOutputFileName` derivation in `Studio.tsx` / `useStudioState.ts`, removed `fileName`/`onFileNameChange` from `ConfigPanel.tsx`, completed Subagent PR Review (`3a4fafa0-c091-4bef-9e23-eda58392e80d`, `🟢 Ready for Human Review`), and transitioned status to `🟡 To be reviewed`._
- _2026-12-29: PR #367 approved by developer; bumped version to `0.54.1` and archived spec (`🟡 To be reviewed` ➔ `🟢 Completed`)._
