# Spec: Shared Input Format Contract & Registry

**GitHub Issue**: None — Part of [Multi-Format Input Roadmap](./multi-format-input-roadmap.md) (PR 1 of 5)
**Status**: 🟠 Pending

## 🎯 Objective

Establish an input-format-agnostic contract and capability registry in `shared/` so CLI, MCP, and Web Studio can validate, probe, and classify animation inputs uniformly without hardcoding SVG assumptions, while preserving 100% existing SVG rendering behavior.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript (Shared / Node.js / Browser)
- **Architecture**: Single Source of Truth in `shared/inputFormats/` (mirroring `shared/formatCapabilities.ts`), decoupling input probing/metadata/capabilities from environment-specific rendering engines (`SvgRenderer` with Bake & Clean on Web, Puppeteer on CLI).
- **Contract Design (`shared/inputFormats/types.ts`)**:
  - `InputSource`: `{ formatId: string; data: string | ArrayBuffer; fileName?: string }`
  - `InputCapability`: `id`, `label`, `extensions`, `mimeTypes`, `isBinary`, `supportsCaptureMethod` (true only for SVG's Bake & Clean vs Optimal capture), `supportsLivePreview`, `hasNativeFps`.
  - `InputProbeContext`: optional environment hooks (e.g., `domParser?: typeof DOMParser` for Node `JSDOM` vs browser `DOMParser`).
  - `InputProbeResult`: `{ width: number; height: number; isDimensionsDetected: boolean; duration?: number; hasAnimation: boolean; nativeFps?: number; warnings?: string[] }`.
  - `InputFormatProvider`: contract implementing `capability`, `canHandle(fileOrMeta)`, `validate(data, context?)`, and `probe(data, context?)`.
- **Registry (`shared/inputFormats/registry.ts`)**:
  - `InputFormatRegistry` with registration, lookup by `id`, extension, MIME type, or content sniffing (`detectInputFormat`), plus helper `getAllInputCapabilities()`.
- **SVG Provider (`shared/inputFormats/providers/SvgInputProvider.ts`)**:
  - Wraps existing `analyzeSvgAnimation`, `parseSvgDimensions`, and `calculateAspectRatio` from `shared/analyzeSvgAnimation.ts` without altering their exported APIs or behavior.
- **Generalized Renderer Message Types (`shared/types.ts`)**:
  - Add input-agnostic `LOAD_SOURCE` (`LoadSourcePayload`) alongside backwards-compatible `LOAD_SVG` (`LoadSvgPayload`) so PR 2 can migrate `SvgRenderer`, CLI, and MCP incrementally without breaking existing callers.
- **Key Dependencies**: Zero new runtime dependencies; uses existing `#shared/*` (CLI) and `@shared/*` (Web) path aliases.

## ✅ Task List

- [ ] **Infrastructure & Contract Types**
  - [ ] Define `InputCapability`, `InputSource`, `InputProbeContext`, `InputProbeResult`, and `InputFormatProvider` in `shared/inputFormats/types.ts`
  - [ ] Implement `InputFormatRegistry` and default registry exports in `shared/inputFormats/registry.ts`
  - [ ] Create barrel export `shared/inputFormats/index.ts`
- [ ] **SVG Input Provider & Shared Types**
  - [ ] Implement `SvgInputProvider` in `shared/inputFormats/providers/SvgInputProvider.ts` delegating to `shared/analyzeSvgAnimation.ts`
  - [ ] Register `SvgInputProvider` in the shared default input registry
  - [ ] Extend `shared/types.ts` with `LOAD_SOURCE` / `LoadSourcePayload` and update `isRendererMessage` type guard (keeping `LOAD_SVG` compatibility)
- [ ] **Unit Tests**
  - [ ] Add `shared/inputFormats/registry.test.ts` covering lookup by ID, extension, MIME type, and content sniffing
  - [ ] Add `shared/inputFormats/providers/SvgInputProvider.test.ts` covering validation, dimension parsing, duration detection, and `domParser` hook parity (both browser-like and `JSDOM` contexts)
  - [ ] Add unit test coverage for `LOAD_SOURCE` in `isRendererMessage`
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Audit `docs/ARCHITECTURE.md` (document `shared/inputFormats/` alongside `shared/formatCapabilities.ts` if appropriate for PR 1)
  - [ ] Audit `docs/SECURITY.md` (verify input validation / type guards remain strict)
  - [ ] Audit `docs/ANALYTICS.md` (no telemetry payload changes in PR 1)
  - [ ] Confirm `README.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, and `package.json` require no user-facing format changes yet (new user-facing formats arrive in PR 4)
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] No duplication between `shared/analyzeSvgAnimation.ts` and `SvgInputProvider`
  - [ ] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run build`)

## 🧪 Verification Plan

- [ ] Automated Test: `npm run test:unit` and `npm run test:unit -w web`
- [ ] Fast Quality Check: `npm run check:fast` (lint, prettier, type-check across root and `web`)
- [ ] Build Check: `npm run build` (verifies `tsconfig.build.json` compiles `shared/inputFormats/` cleanly into `dist/shared/`)

## 📝 Change Log

- 2026-12-06: Initial spec created for PR 1 (Shared Input Format Contract & Registry).
