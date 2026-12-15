# Spec: Documentation Accuracy Audit & COI Service Worker Removal

**GitHub Issue**: _None (standalone docs & cleanup branch)_
**Status**: 🟠 Pending

## 🎯 Objective

Correct stale technical claims across project documentation (`docs/ARCHITECTURE.md`, `README.md`, and related metadata) and remove legacy `coi-serviceworker` / `COOP`/`COEP` scaffolding that was carried forward from the initial Web Studio MVP despite `SharedArrayBuffer` never being used at runtime.

## 🔍 Historical Investigation: Why & When `coi-serviceworker` Became Useless

1. **Origin (`Feat/3 serverless mvp (#7)`, commit `7421e16`, March 2026)**:
   - `coi-serviceworker.js` (`v0.1.7`), `coi-serviceworker` in `web/package.json`, and `COOP`/`COEP` dev headers in `web/vite.config.ts` were added at project inception under the assumption that `Mediabunny` needed `SharedArrayBuffer` on GitHub Pages (`specs/completed/3-serverless-mvp.md`).
2. **Why It Was Never Actually Needed**:
   - `Mediabunny` encodes via browser **WebCodecs** (`VideoEncoder` + `CanvasSource`) and never allocates or requires `SharedArrayBuffer` (it only includes passive `instanceof SharedArrayBuffer` type checks in its `BufferSource`/`Sample` input helpers).
   - No file in `web/src/` or `shared/` ever instantiates `SharedArrayBuffer` (the only occurrence in project code is a negative type-guard unit test in `shared/types.test.ts`).
3. **Transition & Drift (`#73` & `#295`)**:
   - During the Next.js App Router migration (`feat: migrate to Next.js App Router (#73)`, commit `0736438`), `coi-serviceworker.js` and `COOP`/`COEP` headers were ported to `web/next.config.js`, `web/src/app/layout.tsx`, `web/.storybook/*`, `web/vitest.visual.config.ts`, and `docs/ARCHITECTURE.md`.
   - When background encoding was later moved into `web/src/workers/encoding.worker.ts` (`#295`, commit `cd61fdd`), frame transport was implemented cleanly via **`Transferable` ownership transfer** (`[bitmap]` and `[buffer]`), which works natively without Cross-Origin Isolation.
   - Keeping `coi-serviceworker.js` now adds an unnecessary cold-start page reload (`coi.doReload()`) on GitHub Pages whenever `window.crossOriginIsolated === false` and imposes `COEP: require-corp` restrictions without any runtime benefit.

## 🛠 Technical Strategy

- **Core Technologies**: Next.js Static Export (`output: 'export'`), WebCodecs, Dedicated Web Workers (`Transferable` `ImageBitmap`/`ArrayBuffer`), Vitest Browser Mode, Storybook.
- **Architecture**:
  1. **Remove Unused `coi-serviceworker` & `COOP`/`COEP` Scaffolding**:
     - Delete `web/public/coi-serviceworker.js` and remove `<script src="./coi-serviceworker.js" async />` from `web/src/app/layout.tsx`.
     - Remove `<script src="../coi-serviceworker.js"></script>` from `web/.storybook/preview-head.html`.
     - Remove `async headers()` (`Cross-Origin-Opener-Policy` / `Cross-Origin-Embedder-Policy`) from `web/next.config.js`, `config.server.headers` from `web/.storybook/main.ts`, and `server.headers` from `web/vitest.visual.config.ts`.
     - Remove `"coi-serviceworker": "^0.1.7"` from `web/package.json` and refresh `package-lock.json` via `npm install`.
     - Add a lightweight `useEffect` cleanup in `web/src/components/Providers.tsx` to unregister any legacy `coi-serviceworker.js` Service Worker registration (`reg.active?.scriptURL` / `waiting` / `installing` ending with `/coi-serviceworker.js`) for returning GitHub Pages visitors, and add unit coverage for the cleanup helper.
     - Audit and remove `'wasm-unsafe-eval'` from `script-src` in `web/src/app/layout.tsx` if all Web Studio / Playwright checks pass without it.
     - _(Note: `specs/pending/package-json-sanitization.md` queued sourcing `coi-serviceworker.js` from `node_modules`; removing `coi-serviceworker` supersedes that sub-task, so PR notes will flag coordination with that branch.)_
  2. **Reconcile Documentation Inaccuracies**:
     - **`docs/ARCHITECTURE.md`**:
       - Replace "Server-Side Rendering (SSR)" and `next/dynamic` (`ssr: false`) claims with accurate documentation of Next.js App Router static export (`output: 'export'` in `web/next.config.js`), the client-side `mounted` hydration guard in `web/src/app/page.tsx` (`pre-mount static fallback` instead of `SSR fallback`), and real `typeof window === 'undefined'` guards (e.g., `web/src/utils/stickyCoordinator.ts` instead of non-existent transparency checks).
       - Replace the `SharedArrayBuffer` & `COOP`/`COEP` / `coi-serviceworker.js` section with accurate documentation of `Transferable` `ImageBitmap` and `ArrayBuffer` transfers across `SvgEngine` (`<iframe>`), `encodingWorkerClient.ts`, and `encoding.worker.ts` (plus legacy SW unregistration).
       - Update the Visual Regression Testing section to match `web/vitest.visual.config.ts` and `toMatchSnapshot()` in `web/src/components/SvgRenderer/SvgRenderer.spec.tsx` (removing the non-existent `screenshotOptions: { threshold: 0.1 }` example).
       - Update the CI/CD job list to match actual job IDs in `.github/workflows/ci.yml`.
       - Update the MCP Architecture section (`src/mcp.ts`) to reflect the actual `--json --force` CLI invocation (`--json` implies quiet mode in `Logger`).
       - Clarify metadata helper ownership (`shared/apngMetadataInjector.ts` and `shared/gifMetadataInjector.ts` wrapped by `ApngEncoder.ts` / `GifEncoder.ts`).
     - **`README.md` (and SEO-generated outputs)**:
       - Line 41 (`Privacy-First`): Replace inaccurate "and WebAssembly" claim with the actual client-side stack (**WebCodecs**, Dedicated Web Workers, and **OffscreenCanvas**), as `mediabunny`, `fflate`, `gifenc`, `upng-js`, and `lottie-web` run purely in JS/TS + browser Canvas/WebCodecs without `.wasm` binaries.
     - **Full Docs & SEO Pre-Flight Audit**:
       - Audit `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`, `docs/FAQ.md`, `docs/ANALYTICS.md`, `CONTRIBUTING.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `package.json`, and `mcp.json` for any remaining stale references (`SharedArrayBuffer`, `WebAssembly`, `coi-serviceworker`, `SSR`).
- **Security & Trust Boundaries**:
  - Verify `web/src/app/layout.tsx` Content-Security-Policy remains intact after removing `coi-serviceworker.js`, and verify `SvgRenderer` `<iframe sandbox="allow-scripts">` isolation, `encoding.worker.ts` `ImageBitmap.close()` cleanup, and Web Studio E2E / visual regression suites continue passing without `COOP`/`COEP`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`b96f62d7-225f-4fa8-be40-7fab33b0aed0`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed zero `.wasm` binaries and zero runtime `SharedArrayBuffer` usages across `web/`, `shared/`, `mediabunny`, `fflate`, `gifenc`, `upng-js`, and `lottie-web`. `encoding.worker.ts` & `encodingWorkerClient.ts` use `Transferable` `ImageBitmap` / `ArrayBuffer` ownership transfer, which requires no Cross-Origin Isolation.
- Confirmed `SvgRenderer` (`<iframe sandbox="allow-scripts">` with `blob:` opaque `'null'` origin and `postMessage` validation) and Umami analytics continue operating safely without `COOP`/`COEP`, and `web/tests/helpers/web-e2e.ts` `gotoIsolated()` only wraps `page.goto(url)`.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers**: None.
- **🟡 Recommendations**:
  1. Unregister legacy `coi-serviceworker.js` Service Worker registrations on mount in `web/src/components/Providers.tsx` so returning GitHub Pages users do not keep stale v0.1.7 SW fetch interception active.
  2. Audit and remove `'wasm-unsafe-eval'` from `web/src/app/layout.tsx` `cspContent` (`script-src`) if verified clean.
  3. Make the **Web Studio Subagent Security Review** (`## 🛡️ Subagent Security Review`) unconditional (since `layout.tsx` CSP and `COOP`/`COEP` headers change), and align verification with CI (`npm run test:storybook:all -w web`, `verify-pages-site.mjs`, and zero `coi-serviceworker` references in `web/out/` / `web/storybook-static/`).
  4. Also fix `docs/ARCHITECTURE.md` line 19 (non-existent transparency utility check -> `web/src/utils/stickyCoordinator.ts`), line 39 (`SSR fallback` -> `pre-mount static fallback`), and coordinate with `specs/pending/package-json-sanitization.md`.
- **💡 Suggestions**:
  1. Remove the entire empty `async headers()` / `server` blocks in `web/next.config.js`, `web/.storybook/main.ts`, and `web/vitest.visual.config.ts`.
  2. Optionally align `docs/ARCHITECTURE.md` line 296 CI job names with `.github/workflows/ci.yml`.
  3. Keep `gotoIsolated` helper name intact across E2E specs to avoid unrelated diff noise.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (all recommendations incorporated into the Strategy, Task List, and Verification Plan below).

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Commit initial spec, push branch, open PR, and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Remove Unused `coi-serviceworker` & `COOP`/`COEP` Scaffolding**
  - [ ] Delete `web/public/coi-serviceworker.js` and remove script tags from `web/src/app/layout.tsx` and `web/.storybook/preview-head.html`
  - [ ] Remove `async headers()` / `server.headers` blocks from `web/next.config.js`, `web/.storybook/main.ts`, and `web/vitest.visual.config.ts`
  - [ ] Remove `coi-serviceworker` from `web/package.json` and update `package-lock.json` via `npm install`
  - [ ] Add legacy `/coi-serviceworker.js` Service Worker unregistration effect + unit test in `web/src/components/Providers.tsx`
  - [ ] Audit removing `'wasm-unsafe-eval'` from `web/src/app/layout.tsx` `script-src` CSP
- [ ] **Fix Documentation Inaccuracies**
  - [ ] Update `docs/ARCHITECTURE.md` (Next.js static export + `mounted` guard + `stickyCoordinator.ts` SSR guards, `Transferable` Worker IPC instead of `SharedArrayBuffer`/COOP/COEP, Vitest visual snapshot docs, `.github/workflows/ci.yml` job IDs, MCP `--json --force` flags, shared metadata helper attribution)
  - [ ] Update `README.md` (`Privacy-First` WebAssembly claim) and verify `npm run generate:seo -w web` regenerates `seoDocumentation.json` cleanly
  - [ ] Audit `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`, `docs/FAQ.md`, `docs/ANALYTICS.md`, `CONTRIBUTING.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `package.json`, and `mcp.json`
- [ ] **Verification, Subagent Reviews & Handover (`🟡 To be reviewed`)**
  - [ ] Run full verification (`npm run check:fast`, `npm run build`, `npm run build -w web`, `npm run build-storybook -w web`, `npm run test:unit`, `npm run test:visual -w web`, `npm run test:storybook:all -w web`, `npm run test:web -w web`, `verify-pages-site.mjs`)
  - [ ] Complete independent Subagent PR Review (`git diff main`) and mandatory Web Studio Subagent Security Review (CSP + header/SW removal)
  - [ ] Mark spec `🟡 To be reviewed`, push, and update PR description for human review

## 🧪 Verification Plan

- [ ] `npm run check:fast` (ESLint, Prettier, TypeScript across root and `web`)
- [ ] `npm run build && npm run build -w web && npm run build-storybook -w web` (static Next.js + Storybook export build cleanly with zero `coi-serviceworker` references in `web/out/` and `web/storybook-static/`)
- [ ] `node web/scripts/verify-pages-site.mjs <assembled-dir> --skip-demo`
- [ ] `npm run test:unit`
- [ ] `npm run test:visual -w web` and `npm run test:storybook:all -w web` (light & dark themes)
- [ ] `npm run test:web -w web` (Playwright Web Studio E2E tests including WebCodecs/Worker exports)
- [ ] `npm run test:pack` (tarball manifest intact)

## 🕵️ Subagent PR Review

_Reviewed by: [Pending]_

## 🛡️ Subagent Security Review

_Reviewed by: [Pending]_

## 📝 Change Log

- _2026-12-15: Initial spec created after technical review of the dev.to Part 1 article surfaced stale `SharedArrayBuffer`/SSR/`--json --quiet`/`WebAssembly` documentation claims and confirmed `coi-serviceworker` has been unused since initial MVP._
