# Spec: 328 - Safari Format Fallback Ownership, Transparency Preservation & Coverage

**GitHub Issue**: [#328](https://github.com/GehDoc/svg-to-video/issues/328) _(Scoped strictly to Bullet 2 per developer direction; Bullets 1 & 3 are out of scope.)_
**Status**: 🟡 To be reviewed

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
  - Add pure format-compatibility helpers in `web/src/hooks/useStudioState.ts` (exported for reuse in `ConfigPanel.tsx`):
    - `selectSupportedFallbackFormat(formats, preferAlpha)`:
      - When `preferAlpha` is `true`, returns the first `DiscoveredVideoFormat` with `isSupported && supportsAlpha` (e.g., `apng` on Safari), falling back to `formats.find((f) => f.isSupported)` only when no alpha-capable supported format exists.
      - When `preferAlpha` is `false`, returns `formats.find((f) => f.isSupported)`.
    - `replaceFileExtension(fileName, extension)`: normalizes empty/whitespace names to `'animation'`, uses `lastIndexOf('.')` (`lastDot > 0`) to replace trailing extensions (including trailing dots) while preserving leading-dot names (e.g., `.hidden` ➔ `.hidden.mp4`), and appends the normalized `.ext` when dotless (reused by both `useStudioState.ts` and `ConfigPanel.tsx`'s `handleFormatChange`). Note: `apng.extension` in `shared/formatCapabilities.ts` is `'.png'`.
    - `reconcileFormatWithDiscovered(config, source, discoveredFormats)`:
      - If `discoveredFormats` is empty or `config.format` is not yet in `discoveredFormats`, returns unchanged.
      - If `!currentFormat.isSupported`, picks `fallback = selectSupportedFallbackFormat(discoveredFormats, config.isTransparent)`. If found, atomically updates `config.format = fallback.id`, `source.fileName = replaceFileExtension(source.fileName, fallback.extension)`, and sets `config.isTransparent = false` only when `!fallback.supportsAlpha`.
      - Else if `!currentFormat.supportsAlpha && config.isTransparent`, atomically sets `config.isTransparent = false`.
  - Track `discoveredFormats: readonly DiscoveredVideoFormat[]` inside `StudioState` (updated via new `SYNC_DISCOVERED_FORMATS` action dispatched from `Studio.tsx` whenever `useDiscoveredFormats(targetDim)` resolves).
  - Apply `reconcileFormatWithDiscovered` atomically inside `studioReducer` on:
    - `SYNC_DISCOVERED_FORMATS` (also reconciles if resolution changes make an already-selected format unsupported)
    - `LOAD_SAMPLE` (so `loading-spinner` immediately resolves to `'apng'` + `isTransparent: true` + `'loading-spinner.png'` on Safari without a transient `'webm'` render)
    - `LOAD_SOURCE` (normalizing `fileName` extension / transparency against known capabilities)
    - `RESET_STUDIO` (preserving `discoveredFormats` across reset so `DEFAULT_STUDIO_CONFIG` immediately resolves to the browser's supported default e.g. `'mp4'` without bouncing through `'webm'`)
  - In `Studio.tsx`:
    - Dispatch `syncDiscoveredFormats(discoveredFormats)` in its own `useEffect` (outside the `if (!inputSource) return;` guard so mount-time and post-`RESET_STUDIO` discovery reconcile `DEFAULT_STUDIO_CONFIG`).
    - Pass `studioState.discoveredFormats` (as `discoveredFormats`) to `ConfigPanel` and use it in `validationError` so `<FormatSelector>` options and `config.format` transition atomically in the same render.
    - Guard `supportError` evaluation with `currentFormatObj.isSupported || studioState.discoveredFormats.some((f) => f.isSupported) ? null : ...` so a previously active dimension error clears immediately and transient unsupported-format flashes are prevented when a fallback exists.
  - In `ConfigPanel.tsx`:
    - Remove the child `useEffect` and `formatsRef` that previously mutated parent state via callbacks.
    - Keep `handleFormatChange` solely for user-initiated `<select>` changes in `FormatSelector`, reading from `formats` directly and reusing `replaceFileExtension`.
- **UI, Interaction & Motion Budget**:
  - Layout stability: No structural or DOM changes; `FormatSelector` remains permanently mounted and disables unsupported options as before.
  - Motion & CSS hygiene: Zero SCSS or animation changes.
- **Security & Trust Boundaries**:
  - No changes to untrusted input parsing, sandboxing, CSP, or encoders; `replaceFileExtension` uses non-backtracking string/regex replacement on display `fileName` only.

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
  - [x] Implement `selectSupportedFallbackFormat`, `replaceFileExtension`, `reconcileFormatWithDiscovered`, `discoveredFormats` tracking, and `SYNC_DISCOVERED_FORMATS` in `web/src/hooks/useStudioState.ts`
  - [x] Apply format reconciliation atomically in `SYNC_DISCOVERED_FORMATS`, `LOAD_SAMPLE`, `LOAD_SOURCE`, and `RESET_STUDIO`
  - [x] Wire `syncDiscoveredFormats` (outside `!inputSource` guard), pass `studioState.discoveredFormats`, and update `supportError` guard in `web/src/components/Studio.tsx`
  - [x] Remove child-to-parent fallback `useEffect` and `formatsRef` from `web/src/components/ConfigPanel.tsx`, reusing `replaceFileExtension` in event-driven `handleFormatChange`
- [x] **Testing & Coverage**
  - [x] Add unit tests in `web/src/hooks/useStudioState.test.ts` covering Safari-profile mount fallback (`webm` ➔ `mp4`), `LOAD_SOURCE` before discovery followed by `SYNC_DISCOVERED_FORMATS` (`clip.webm` ➔ `clip.mp4`), transparent sample fallback (`loading-spinner` `webm` + `isTransparent: true` ➔ `apng` keeping transparency & `.png`), opaque fallback when no alpha format is supported, resolution-change fallback, and `RESET_STUDIO` retaining reconciled default
  - [x] Update `web/src/components/ConfigPanel.test.tsx` (align standalone `ConfigPanel` test with reducer-owned auto-sync while verifying disabled transparency UI + hint and user-initiated `handleFormatChange`)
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

_Reviewed by: Senior Frontend & WebCodecs Engineer (`50d89be2-424a-48e8-bf15-ea5191e7a51f`)_

### 🎯 Scope & Diff Verification

- Verified `git diff main` across 9 files strictly matches Issue #328 Bullet 2 scope, with zero debug logs (`console.*`) and zero stray diffs (`web/next-env.d.ts` restored).

### 🛡️ Runtime Safety, Memory & Security

- Confirmed atomic reducer reconciliation across `SYNC_DISCOVERED_FORMATS`, `LOAD_SAMPLE`, `LOAD_SOURCE`, and `RESET_STUDIO` (preserving `discoveredFormats` across resets, no-op short-circuit when `discoveredFormats` is empty), linear-time `lastIndexOf('.')` in `replaceFileExtension`, and safe Chromium ESM `importOriginal` mocking in `Studio.spec.tsx`.

### 📝 Documentation, Security & SEO Audit

- Confirmed N/A across `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, and SEO metadata files (no format matrix, CLI/MCP, dependency, telemetry, or security boundary changes).

### 🔍 Findings

- **🔴 Action Required**: _None._
- **🟡 Recommendation (Applied)**: Added a unit test in `web/src/hooks/useStudioState.test.ts` covering the supported-but-opaque branch (`mkv` with `isTransparent: true` cleared to `false` while keeping `format` and `fileName` intact).
- **💡 Suggestion (Applied)**: Added an empty-array no-op guard in `SYNC_DISCOVERED_FORMATS` (`useStudioState.ts`) and updated the `replaceFileExtension` description in this spec to match `lastIndexOf('.')`.

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🎨 Subagent UI/UX Review

_N/A — no UI components, layouts, styles, or user-facing content are added or modified._

## 🛡️ Subagent Security Review

_N/A — no untrusted input parsing, archives, renderers, previews, CSP, CLI subprocesses, or sandboxing boundaries are modified._

## 📝 Change Log

- _2026-12-28: Initial spec created for Issue #328 Bullet 2 (Option B: atomic reducer format reconciliation, transparency-preserving fallback, and Safari-profile test coverage)._
- _2026-12-28: Incorporated Subagent Spec Review (`0eea4066-1d73-4018-b4b1-7d6cb935449f`) recommendations (`replaceFileExtension`, `studioState.discoveredFormats` atomic propagation, `supportError` clearing guard, Chromium ESM mock strategy, and edge-case tests)._
- _2026-12-28: Implemented Option B, passed checks and tests, completed Subagent PR Review (`50d89be2-424a-48e8-bf15-ea5191e7a51f`, `🟢 Ready for Human Review`), applied review recommendation/suggestions, and transitioned status to `🟡 To be reviewed`._
