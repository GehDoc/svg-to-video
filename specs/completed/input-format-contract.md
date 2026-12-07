# Spec: Shared Input Format Contract & Registry

**GitHub Issue**: None — Part of [Multi-Format Input Roadmap](./multi-format-input-roadmap.md) (PR 1 of 5)
**Status**: 🟢 Completed

## 🎯 Objective

Establish an input-format-agnostic contract and capability registry in `shared/` so CLI, MCP, and Web Studio can validate, probe, and classify animation inputs uniformly without hardcoding SVG assumptions, while preserving 100% existing SVG rendering behavior.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript (`Node16` ESM at root via `tsconfig.build.json`; `bundler` resolution in `web/tsconfig.json`). All internal relative imports inside `shared/` MUST use explicit `.js` extensions for `Node16` compatibility, and all types must adhere to `@typescript-eslint/no-explicit-any: error`.
- **Architecture**: Single Source of Truth in `shared/inputFormats/` (mirroring `shared/formatCapabilities.ts`), decoupling input validation, probing, and capability flags from environment-specific rendering engines (`SvgRenderer` with Bake & Clean on Web, Puppeteer on CLI).
- **Contract Design (`shared/inputFormats/types.ts`)**:
  - `InputBinaryData`: `ArrayBuffer | Uint8Array` (also covers Node `Buffer` without forcing pooled `.buffer` slicing).
  - `InputData`: `string | InputBinaryData`
  - `InputSource`: `{ formatId: string; data: InputData; fileName?: string }`
  - `InputCapability`: `{ readonly id: string; readonly label: string; readonly extensions: readonly string[]; readonly mimeTypes: readonly string[]; readonly isBinary: boolean; readonly supportsCaptureMethod: boolean; readonly supportsLivePreview: boolean; readonly hasNativeFps: boolean }`
  - `InputProbeContext`: optional environment hooks (e.g., `domParser?: typeof DOMParser` for Node `JSDOM` vs browser `DOMParser`, plus optional `maxPayloadBytes?: number` safety bound).
  - `InputValidationResult`: `{ valid: boolean; reason?: string; warnings?: string[] }`
  - `InputProbeResult`: `{ width: number; height: number; isDimensionsDetected: boolean; duration?: number; hasAnimation: boolean; nativeFps?: number; aspectRatio: AspectRatio; warnings?: string[]; metadata?: Record<string, unknown> }` (`metadata` preserves format-specific hints such as MCP's `hasStyles` without breaking the shared contract).
  - `InputFormatProvider`: synchronous interface (`readonly capability: InputCapability`, `canHandle(meta: { fileName?: string; mimeType?: string; contentSample?: InputData }): boolean`, `validate(data: InputData, context?: InputProbeContext): InputValidationResult`, `probe(data: InputData, context?: InputProbeContext): InputProbeResult`). Synchronous contracts remain compatible with PR 5 by using synchronous `fflate` (`unzipSync` / `gunzipSync`) in both Node and browser.
- **Registry (`shared/inputFormats/registry.ts`)**:
  - `InputFormatRegistry` with fluent `register(provider): this` (overwriting by `provider.capability.id`, mirroring `CLIFormatRegistry`), `get(id)`, `getByExtension(ext)` (case-insensitive, with or without leading dot), `getByMimeType(mimeType)`, `detect(meta)`, `getAllCapabilities()`, and `getSupportedExtensions()`.
  - `detect(meta)` precedence: when `contentSample` is present, matching candidates by extension/MIME must still satisfy `provider.canHandle(meta)` (preventing generic `.json` / `application/json` false positives once Lottie is registered); falls back to scanning registered providers via `canHandle(meta)`.
  - Export a pre-populated default `inputFormatRegistry` (with `SvgInputProvider` registered) alongside the `InputFormatRegistry` class for isolated unit testing.
- **SVG Provider (`shared/inputFormats/providers/SvgInputProvider.ts`)**:
  - Declares `supportsCaptureMethod: true`, `supportsLivePreview: true`, `hasNativeFps: false`, `isBinary: false`.
  - `validate(data, context?)`: always rejects binary input (`typeof data !== 'string'`), checks `context?.maxPayloadBytes` (UTF-8 byte length) if provided, parses XML via `DOMParser` (`context?.domParser`), rejects `<parsererror>` documents and non-`<svg>` root elements (`doc.documentElement?.tagName.toLowerCase() !== 'svg'`), and records non-fatal `warnings` for `<script>` or inline `on*` event attributes (preserving backwards compatibility with existing SVG inputs).
  - `probe(data, context?)`: delegates to `parseSvgDimensions`, `analyzeSvgAnimation`, and `calculateAspectRatio` from `shared/analyzeSvgAnimation.ts` without duplicating parsing logic or altering existing exports; sets `hasAnimation: duration !== undefined && duration > 0`, throws on invalid SVG XML (matching `parseSvgDimensions`), and attaches `metadata: { hasStyles: data.includes('<style>') }`.
- **Generalized Renderer Message Types (`shared/types.ts`)**:
  - Add input-agnostic `LOAD_SOURCE` (`LoadSourcePayload`: `{ formatId: string; content: InputData; width: number; height: number; timeMs: number }`) alongside backwards-compatible `LOAD_SVG` (`LoadSvgPayload`) so PR 2 can migrate `SvgRenderer`, CLI, and MCP incrementally without breaking existing callers.
  - **Self-Containment Invariant (`isRendererMessage`)**: `web/src/components/SvgRenderer/index.tsx` serializes `isRendererMessage.toString()` directly into the sandboxed iframe `<script>`. Therefore `isRendererMessage` MUST remain 100% self-contained (zero references to module-level helpers, constants, or imports), MUST guard `ImageBitmap` via `typeof ImageBitmap !== 'undefined'` for Node/JSDOM unit tests, and MUST check `ArrayBuffer` / `Uint8Array` realm-safely (e.g., `Object.prototype.toString.call(...)`).
- **Test Runner & Packaging (`package.json`, `tests/pack.spec.ts`)**:
  - Update root `package.json` `test:unit` script from `vitest run shared/*.test.ts` to `vitest run shared/` (directory filter, since Vitest v4 treats positional args as substring/path filters rather than globs) so nested tests under `shared/inputFormats/` execute automatically across all depths.
  - Update `tests/pack.spec.ts` (`REQUIRED_FILES` and expected count `31` → `35`) to account for the 4 compiled files under `dist/shared/inputFormats/`.
- **Key Dependencies**: Zero new runtime dependencies; consumed via `#shared/inputFormats/index.js` (CLI/MCP) and `@shared/inputFormats` (Web).

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect (`e34ae388-1dee-4cf2-b96f-e5ca8af2a982`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed `shared/inputFormats/` mirrors `shared/formatCapabilities.ts` and `src/formats/registry.ts`, cleanly decoupling CLI (`JSDOM`), Web (`DOMParser`), and future binary/canvas inputs (`Lottie`) while keeping existing `shared/analyzeSvgAnimation.ts` and `LOAD_SVG` callers 100% backwards-compatible.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker** _(Resolved in spec)_: `tests/pack.spec.ts` hardcodes exact npm pack file count (`31` → `35` with 4 new `dist/shared/inputFormats/*.js` files) — added to Task List & Technical Strategy.
- 🔴 **Blocker** _(Resolved in spec)_: Unquoted `vitest run shared/**/*.test.ts` under POSIX `/bin/sh` only expands 1 directory level, silently skipping depth-0 and depth-2 tests — changed to quoted `vitest run "shared/**/*.test.ts"`.
- 🔴 **Blocker** _(Resolved in spec)_: `isRendererMessage` (`shared/types.ts`) is serialized with `.toString()` into the sandboxed iframe `<script>` in `SvgRenderer/index.tsx` — mandated 100% self-containment, `typeof ImageBitmap !== 'undefined'`, realm-safe `ArrayBuffer`/`Uint8Array` checks, and a `new Function('return ' + isRendererMessage.toString())()` test case.
- 🟡 **Recommendation** _(Adopted)_: Added `Uint8Array` alongside `ArrayBuffer` (`InputBinaryData`) to accommodate Node `Buffer` without pooled-buffer bugs; committed to synchronous `validate`/`probe` (paired with synchronous `fflate` in PR 5); refined `detect(meta)` `canHandle` precedence for shared `.json`; specified `SvgInputProvider` `<parsererror>`, root `<svg>` tag, and non-fatal `<script>` warning rules.
- 💡 **Suggestion** _(Adopted)_: Added `metadata?: Record<string, unknown>` on `InputProbeResult` (preserving MCP `hasStyles`), fluent `register(): this` overwrite semantics, and explicit zero-`any` ESLint reminder.

### 🚦 Verdict

- 🟢 Approved (re-verified after resolving all 3 blockers and adopting recommendations)

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above (`🟢 Approved` / `🟡 Approved with Recommendations`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Infrastructure & Contract Types**
  - [x] Define `InputBinaryData`, `InputData`, `InputCapability`, `InputSource`, `InputProbeContext`, `InputValidationResult`, `InputProbeResult`, and `InputFormatProvider` in `shared/inputFormats/types.ts`
  - [x] Implement `InputFormatRegistry` and default `inputFormatRegistry` instance in `shared/inputFormats/registry.ts`
  - [x] Create barrel export `shared/inputFormats/index.ts`
  - [x] Update root `package.json` `test:unit` script to `vitest run shared/`
  - [x] Update `tests/pack.spec.ts` `REQUIRED_FILES` and expected package file count (`31` → `35`)
- [x] **SVG Input Provider & Shared Types**
  - [x] Implement `SvgInputProvider` in `shared/inputFormats/providers/SvgInputProvider.ts` delegating to `shared/analyzeSvgAnimation.ts`
  - [x] Register `SvgInputProvider` in `inputFormatRegistry`
  - [x] Extend `shared/types.ts` with `LOAD_SOURCE` / `LoadSourcePayload` and update self-contained `isRendererMessage` type guard (preserving `LOAD_SVG` compatibility)
- [x] **Unit Tests**
  - [x] Add `shared/inputFormats/registry.test.ts` covering registration, overwrite semantics, lookup by ID/extension/MIME, and `detect(meta)` precedence with `canHandle`
  - [x] Add `shared/inputFormats/providers/SvgInputProvider.test.ts` covering binary rejection, `maxPayloadBytes`, `<parsererror>` / root `<svg>` validation, non-fatal `<script>` warnings, dimension/duration probing, `hasStyles` metadata, and `domParser` hook parity (`JSDOM` vs browser-like)
  - [x] Add `shared/types.test.ts` verifying `isRendererMessage` across `LOAD_SOURCE`, `LOAD_SVG`, `CAPTURE_RESULT`, malformed payloads, and `new Function('return ' + isRendererMessage.toString())()` iframe isolation
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `docs/ARCHITECTURE.md` (document `shared/inputFormats/` alongside `shared/formatCapabilities.ts` if appropriate for PR 1)
  - [x] Audit `docs/SECURITY.md` (verify input validation / type guards remain strict)
  - [x] Audit `docs/ANALYTICS.md` (no telemetry payload changes in PR 1)
  - [x] Confirm `README.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `mcp.json`, and `package.json` keywords require no user-facing format changes yet (new user-facing formats arrive in PR 4)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] No duplication between `shared/analyzeSvgAnimation.ts` and `SvgInputProvider`
  - [x] State atomicity / UI / CSS hygiene (N/A — no UI changes in PR 1)
  - [x] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run build`, `npm run test:pack`)
- [x] **Subagent PR Review & Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Automated Test: `npm run test:unit` (root, recursive `vitest run shared/`, and `web` workspace)
- [x] Build & Package Verification: `npm run build` and `npm run test:pack` (verifies `tsconfig.build.json` compiles `shared/inputFormats/` into `dist/shared/` and passes updated pack snapshot)
- [x] Fast Quality Check: `npm run check:fast` (lint, prettier, type-check across root and `web`)

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect (`c27c95ec-6c20-402d-aba2-de9294a02a20`)_

### 🎯 Scope & Diff Verification

- Verified all changes are strictly scoped to PR 1 (`shared/inputFormats/`, `shared/types.ts`, `shared/types.test.ts`, `package.json`, `tests/pack.spec.ts`, `docs/ARCHITECTURE.md`, and `specs/pending/`), with zero stray diffs, debug logs, or premature PR 2+ edits in `src/` or `web/`.
- Verified `.js` relative ESM imports across `shared/` for `Node16` compatibility and zero `any` types (`@typescript-eslint/no-explicit-any: error`).

### 🛡️ Runtime Safety, Memory & Security

- Confirmed `isRendererMessage` (`shared/types.ts`) is 100% self-contained for `.toString()` iframe injection in `web/src/components/SvgRenderer/index.tsx` and uses realm-safe checks for `ImageBitmap`, `ArrayBuffer`, and `Uint8Array`.
- Confirmed `SvgInputProvider` delegates parsing and duration analysis cleanly to `shared/analyzeSvgAnimation.ts` without duplication.
- Verified `npm run check:fast`, `npm run test:unit`, and `npm run test:pack` (35-file `npm pack --dry-run` snapshot + compiled CLI/MCP ESM execution) pass cleanly.

### 📝 Documentation, Security & SEO Audit

- Verified `docs/ARCHITECTURE.md` documents `shared/inputFormats/` accurately; `docs/SECURITY.md`, `docs/ANALYTICS.md`, `README.md`, and SEO metadata surfaces require no user-facing format changes in PR 1.

### 🔍 Findings

- 🔴 **Action Required**: None.
- 🟡 **Recommendations** & 💡 **Suggestions** _(All adopted)_: Added direct tests for `isInputBinaryData` and `getInputByteLength` (`shared/inputFormats/types.test.ts`), added cross-realm/mocked `ImageBitmap` branch tests (`shared/types.test.ts`), normalized `provider.capability.id` in `detect()`'s deduplication set (`shared/inputFormats/registry.ts`), and handled namespace-prefixed `<svg:svg>` root elements via `localName` (`shared/inputFormats/providers/SvgInputProvider.ts`).

### 🚦 Verdict

- 🟢 Ready for Human Review

## 📝 Change Log

- 2026-12-06: Initial spec created for PR 1 (Shared Input Format Contract & Registry).
- 2026-12-06: Merged `main` (`v0.44.3` SDD subagent review process) and updated spec structure before Subagent Spec Review.
- 2026-12-06: Addressed Staff Full-Stack Architect spec review blockers (`tests/pack.spec.ts`, quoted `"shared/**/*.test.ts"`, self-contained `isRendererMessage` iframe invariant) and adopted contract recommendations (`Uint8Array` support, sync `fflate` alignment, `detect` precedence, `SvgInputProvider` edge cases).
- 2026-12-06: Implemented PR 1, verified `check:fast`, `test:unit`, and `test:pack`, completed Subagent PR Review (`🟢 Ready for Human Review`), adopted all review suggestions, and marked `🟡 To be reviewed`.
- 2026-12-07: Approved via combined PR #292 / PR #294 review (`v0.45.0`) and archived to `specs/completed/input-format-contract.md`.
