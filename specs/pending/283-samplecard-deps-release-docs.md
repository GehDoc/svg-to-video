# Spec: 283 - SEO Build Artifact Pipeline, SampleCard Carousel & Dependency Sanitization

**GitHub Issue**: [#283](https://github.com/GehDoc/svg-to-video/issues/283)
**Status**: 🟠 Pending

## 🎯 Objective

Relocate `seoDocumentation.json` to a gitignored build artifact backed by AST-based Markdown parsing (`unified`/`remark-parse`), HTML comment delimiters, and shared structured data; polish Web Studio `SampleCard` presentation (transparent checkerboard, 2nd-slot Lottie placement, and a single-row workspace carousel); sanitize root and web `package.json` dependencies; and finalize the post-release SDD workflow.

## 🛠 Technical Strategy

- **Core Technologies**: Next.js (Static Export), React 19, SCSS (`web/src/index.scss`, `web/src/styles/_mixins.scss`), `unified` + `remark-parse` + `remark-rehype` + `rehype-stringify`, Vitest + Testing Library, Playwright, npm Workspaces.
- **Architecture**:
  1. **SEO Data Pipeline & Build Artifact Relocation ([#283](https://github.com/GehDoc/svg-to-video/issues/283))**:
     - Change `web/scripts/generate-seo-data.ts` output target from `web/src/data/seoDocumentation.json` to `web/src/generated/seoDocumentation.json` (ensuring parent directory creation via `fs.mkdirSync(..., { recursive: true })`), remove tracked `web/src/data/seoDocumentation.json`, and ignore `web/src/generated/` in root `.gitignore`, `.prettierignore`, `web/.gitignore`, and `web/eslint.config.js` (`globalIgnores`).
     - Update imports in `web/src/components/SeoContent.tsx` and `web/src/components/HeroStrip.tsx` to `../generated/seoDocumentation.json`.
     - Wire generation into clean-checkout lifecycles: add `pretype-check`, `pretest:unit`, `pretest:storybook`, `pretest:storybook:all`, `prestorybook`, `prebuild-storybook`, `pretest:visual`, and `pretest:visual:update` hooks in `web/package.json`, and `pretype-check` (`npm run prebuild -w web`) in root `package.json` so `npm run check:fast`, `npm run type-check`, `.husky/pre-commit`, CI jobs, and tests pass on fresh checkouts. Root `npm run build` remains untouched so `Dockerfile` (which omits `web/`) continues to build cleanly.
     - Add semantic HTML comment delimiters in `README.md` (`<!-- seo:why:start/end -->`, `<!-- seo:web-studio-quickstart:start/end -->`, `<!-- seo:cli:start/end -->`, `<!-- seo:mcp:start/end -->`, with `<!-- seo:mcp:end -->` cleanly placed before `<!-- seo:playgrounds:start/end -->`) to decouple copy/heading/emoji edits from extraction.
     - Split pure AST/schema helpers into `web/scripts/seo-parser.ts` (or guard `main()` behind an explicit CLI entrypoint check so importing in tests never calls `process.exit`). Validate exact single-match `<!-- seo:<key>:start/end -->` slices before parsing each slice with `unified` + `remark-parse` (`mdast` traversal), and split HTML serialization into `toInlineHtml` (phrasing nodes without `<p>` wrappers for `<p dangerouslySetInnerHTML=... />` slots in `SeoContent.tsx`) and `toBlockHtml` (for `<div>` slots) via `remark-rehype` (`allowDangerousHtml: false`) + `rehype-stringify`, enforcing an allowlisted URL protocol filter (`https:`, `http:`, `#`, `./`, `/`) on all rendered links.
     - Extract structured data tables/configs into `docs/data/formats.json` (single source of truth for `formatComparisons[]`, validated against `.format-*` keys) and `docs/data/playgrounds.json` (canonical playground metadata/badges cross-checked against `README.md` playground links) using explicit runtime type guards.
     - Add `web/scripts/generate-seo-data.test.ts` covering delimiter extraction, AST inline/block HTML serialization (asserting no nested `<p>` wrappers and safe link protocols), whitespace/emoji variations, `docs/data/*.json` contract assertions, and fail-fast error guards.
  2. **Web Studio Workspace `SampleCard` Presentation & Carousel**:
     - Extend `SamplePreviewProps` (`web/src/inputs/types.ts`) with optional `isTransparent?: boolean`. Pass `isTransparent={sample.isTransparent}` from `SampleCard.tsx` to `<adapter.SamplePreview>` (and fallback `.sample-preview`). Both `SvgSamplePreview.tsx` and `LottieSamplePreview.tsx` apply `.sample-preview--transparent`, styled via `@include checkerboard-bg;` (`web/src/styles/_mixins.scss`) to match `RendererMonitor.scss` and `SuccessView.scss`.
     - Extract shared `.sample-card` styles (including `.sample-preview--transparent`) from `LandingView.scss` into `web/src/components/SampleCard.scss` imported directly by `SampleCard.tsx`, and move `.sample-grid` into `SampleModal.scss` (fixing the `960px` vs `$mobile-breakpoint: 1024px` cascade order so `SampleModal` works standalone and responds cleanly across `> 1024px`, `<= 1024px`, and `<= 640px`).
     - Reorder `SAMPLES` in `web/src/utils/samples.ts` to place `orbit-rings` (`lottie-json`) in the 2nd position (index 1, right after `rocket-launch`), followed by `loading-spinner`, `mechanical-gear`, and `radar-scanner`.
     - Replace `.sample-grid` inside `LandingView.tsx` with a single-row horizontal scroll-snap carousel (`.sample-carousel` + `.sample-carousel-track` with `min-width: 0; max-width: 100%; scrollbar-width: none`, persistent Previous/Next chevron buttons, and JSDOM-safe `ResizeObserver` / `scrollBy` boundary checks with `1-2px` rounding tolerance): 4 visible cards on desktop (`> 1024px`), 2 on tablet (`<= 1024px`), 1 on narrow mobile (`<= 640px`), keeping all `SampleCard`s mounted on one horizontal row without wrapping.
  3. **`package.json` Dependency Sanitization**:
     - Root `package.json`: move `tsx` from `dependencies` to `devDependencies` (production CLI/MCP builds execute compiled JS via `node`); remove unused `ffprobe` and `@vitest/coverage-v8` from `devDependencies`; retain `supergateway` (used by `docker-entrypoint.sh` SSE mode) and `@modelcontextprotocol/*` security overrides (`GHSA-jm63-cq47-j5jp`, `CVE-2026-104850`).
     - `web/package.json`: remove unused `coi-serviceworker` from `dependencies` (`web/public/coi-serviceworker.js` is statically vendored); remove unused `axe-playwright` and `vite-plugin-sitemap` from `devDependencies`; replace `marked` with `unified`, `remark-parse`, `remark-rehype`, `rehype-stringify`, and `@types/mdast` in `devDependencies`.
     - Audit `npm audit` findings (`cross-spawn`, `qs`, `vitest`/`@vitest/browser-playwright`, `eslint`/`typescript-eslint`) and apply safe overrides/updates keeping `vitest` and `@vitest/browser-playwright` strictly lockstepped per `CONTRIBUTING.md`, then regenerate `package-lock.json` via `npm install`.
- **State Architecture & Source of Truth**:
  - `SAMPLES` (`web/src/utils/samples.ts`) remains the single source of truth for sample presets across `LandingView` and `SampleModal`.
  - Carousel navigation state (`canScrollPrev`, `canScrollNext`) is derived purely from the scroll track DOM metrics (`scrollLeft`, `scrollWidth`, `clientWidth`) with a `1-2px` rounding tolerance and cleaned up on unmount (`ResizeObserver.disconnect()` + event listener removal).
  - `docs/data/formats.json`, `docs/data/playgrounds.json`, `README.md`, and `docs/FAQ.md` are the single source of truth feeding `web/src/generated/seoDocumentation.json`.
- **UI, Interaction & Motion Budget**:
  - Layout stability: Carousel Previous/Next buttons remain persistently mounted with `disabled` states at track boundaries (no conditional unmounting or CLS). Keeping samples on one row preserves above-the-fold layout height in `.studio-viewport-fold` (`1280x720`).
  - Motion constraints: Remove the unprompted `transform: translateY(-2px)` hover bump on `.sample-card` (which also prevents top-edge clipping inside `overflow-x: auto`); restrict hover/focus states to `border-color`, `box-shadow`, and `opacity`/`color` transitions, and honor `prefers-reduced-motion: reduce` (`scroll-behavior: auto`).
  - CSS hygiene: Zero `!important`; zero inline `style={{ ... }}`; use semantic tokens from `web/src/index.scss` and `@include checkerboard-bg` from `web/src/styles/_mixins.scss`.
- **Security & Trust Boundaries**:
  - Build-time Markdown-to-HTML sanitization: `remark-rehype` runs with `allowDangerousHtml: false` (default) plus an explicit URL protocol allowlist (`https:`, `http:`, `#`, `./`, `/`), stripping raw HTML tags and unsafe `javascript:`/`data:` links before emitting `web/src/generated/seoDocumentation.json` for `SeoContent.tsx`.
  - Sample preview isolation: `SampleCard` previews (`SvgSamplePreview`, `LottieSamplePreview`) render strictly static bundled `SAMPLES` presets; untrusted user uploads remain isolated in `<iframe sandbox="allow-scripts">` (`SvgRenderer`) or bounded offscreen canvas (`LottieRenderer`). `LottieSamplePreview` retains `MAX_PREVIEW_CANVAS_DIM = 4096` and cleans up `anim.destroy()` + zeroed canvas dimensions on unmount.
  - Supply chain: Moving `tsx` out of production `dependencies` shrinks the npm/Docker runtime footprint; `@modelcontextprotocol/*` overrides and `npm audit` remediation protect CLI/MCP runtime and dev tooling.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect & Senior Frontend/DevEx Reviewer (`6f906788-db5b-4281-9b0d-ad546558fd85`)_

### 🎯 Architecture & Strategy Assessment

- **SEO Artifact & AST Pipeline (`#283`)**: Relocating `seoDocumentation.json` to gitignored `web/src/generated/seoDocumentation.json` with `pretype-check`/`pretest:*` hooks cleanly eliminates git churn while keeping root `npm run build` and `Dockerfile` (which omits `web/` and runs `npm run build` + `npm prune --omit=dev --no-workspaces`) untouched.
- **SampleCard Presentation & Carousel**: Adding `isTransparent?: boolean` to `SamplePreviewProps` and reusing `@include checkerboard-bg` aligns previews with `RendererMonitor.scss` and `SuccessView.scss`; moving `orbit-rings` to index 1 keeps Lottie prominent in the initial desktop/tablet fold; removing `translateY(-2px)` prevents clipping inside `overflow-x: auto`.
- **Dependency Sanitization**: Verified safe to move `tsx` to root `devDependencies` (`src/mcp.ts` only invokes `'tsx'` on `.ts` sources), remove unused `ffprobe`, `@vitest/coverage-v8`, `coi-serviceworker`, `axe-playwright`, and `vite-plugin-sitemap`, and keep `supergateway` + `@modelcontextprotocol/*` security overrides.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blockers`: _None._
- `🟡 Recommendations` (incorporated into Technical Strategy & Task List above):
  1. Split AST HTML serialization into `toInlineHtml` (no `<p>` wrapper) vs `toBlockHtml` to avoid nested `<p><p>` in `SeoContent.tsx`.
  2. Enforce single-match raw delimiter slicing (`<!-- seo:<key>:start/end -->`) before `remarkParse`, and close `seo:mcp:end` cleanly before `seo:playgrounds:start`.
  3. Extract pure parser/schema helpers out of top-level `process.exit` (or guard `main()`) so `generate-seo-data.test.ts` never terminates the Vitest worker.
  4. Extract `.sample-card` into `SampleCard.scss` and move `.sample-grid` into `SampleModal.scss`, fixing the `960px` vs `$mobile-breakpoint` (`1024px`) cascade order.
  5. Guard `ResizeObserver` and `Element.prototype.scrollBy` in JSDOM, enforce `min-width: 0; max-width: 100%` on mobile carousel track, use `1-2px` scroll-boundary tolerance, and verify `smoke.spec.ts` / `golden-path.spec.ts` under `scroll-snap-type: x mandatory`.
  6. Add `pretest:visual:update` in `web/package.json` and `web/src/generated` in root `.prettierignore`; verify `npm run check:fast` with `web/src/generated/` deleted.
  7. Enforce a Markdown link URL protocol allowlist (`https:`, `http:`, `#`, `./`, `/`) in the AST/rehype pass and explicit runtime type guards on `docs/data/{formats,playgrounds}.json`.
  8. Keep `vitest` and `@vitest/browser-playwright` strictly lockstepped during `npm audit` remediation.
  9. Sync `CONTRIBUTING.md` (SEO Data Pipeline & Markdown Source Contract sections) alongside `docs/ARCHITECTURE.md`.
- `💡 Suggestions`:
  - Hide `.sample-carousel-track` scrollbars (`scrollbar-width: none`) while ensuring keyboard `Tab` focus scrolls cards into view and Storybook `addon-a11y` `color-contrast` passes on carousel buttons in both themes; confirm `demo.spec.ts` (`1280x720`) preserves `.studio-viewport-fold` fit.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (all 9 recommendations folded into the Technical Strategy and Task List above).

## ✅ Task List

- [x] **Branch & Process Docs Preparation (`AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`)**
  - [x] Move External Surfaces sync into post-release (`Directive 8` / `Step 7`) and add 20-topic swap + Docker Hub + HuggingFace rules cleanly
- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Run independent Subagent Spec Review (`invoke_subagent`) and record verdict above
  - [ ] Commit spec, push branch, open PR (`gh pr create`), and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **SEO Build Artifact Relocation & AST Pipeline ([#283](https://github.com/GehDoc/svg-to-video/issues/283))**
  - [ ] Add `docs/data/formats.json` & `docs/data/playgrounds.json` as structured sources of truth with runtime type guards
  - [ ] Add semantic `<!-- seo:*:start/end -->` delimiters in `README.md`
  - [ ] Refactor `web/scripts/generate-seo-data.ts` (and pure `web/scripts/seo-parser.ts`) to AST parsing (`unified` / `remark-parse` / `remark-rehype` / `rehype-stringify`), split inline vs block HTML + URL protocol allowlist, output to `web/src/generated/seoDocumentation.json`, and remove tracked `web/src/data/seoDocumentation.json`
  - [ ] Ignore `web/src/generated/` (`/.gitignore`, `/.prettierignore`, `web/.gitignore`, `web/eslint.config.js`), update imports in `SeoContent.tsx` & `HeroStrip.tsx`, and add `pretype-check` / `pretest:*` lifecycle hooks
  - [ ] Create `web/scripts/generate-seo-data.test.ts` unit & contract test suite
- [ ] **Web Studio `SampleCard` Presentation & Carousel**
  - [ ] Add `isTransparent` prop to `SamplePreviewProps`, `SampleCard`, `SvgSamplePreview`, and `LottieSamplePreview` with `@include checkerboard-bg` (`.sample-preview--transparent`)
  - [ ] Extract `web/src/components/SampleCard.scss` and move `.sample-grid` to `SampleModal.scss` (fixing breakpoint order)
  - [ ] Move Lottie sample (`orbit-rings`) to 2nd position in `web/src/utils/samples.ts`
  - [ ] Implement single-row horizontal carousel in `LandingView` (persistent disabled nav controls, JSDOM-safe `ResizeObserver` & `scrollBy`, `1-2px` boundary tolerance, `min-width: 0` containment, zero `translateY` hover bump, zero `!important`, zero inline styles)
  - [ ] Add/update unit & interaction tests (`SampleCard.test.tsx`, `LandingView.test.tsx`, `SampleModal.test.tsx`, Storybook/a11y, and Web E2E verification)
- [ ] **`package.json` Dependency Sanitization**
  - [ ] Sanitize root `package.json` (`tsx` -> `devDependencies`; remove unused `ffprobe` & `@vitest/coverage-v8`; preserve `supergateway` & MCP overrides)
  - [ ] Sanitize `web/package.json` (remove unused `coi-serviceworker`, `axe-playwright`, `vite-plugin-sitemap`; replace `marked` with `unified`/`remark-*`/`rehype-*`)
  - [ ] Remediate `npm audit` vulnerabilities safely keeping `vitest` & `@vitest/browser-playwright` lockstepped, sync `package-lock.json`, and verify `npm run test:pack`
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update `docs/ARCHITECTURE.md` (SEO Data Pipeline diagram & source table) and `CONTRIBUTING.md` (Markdown delimiter contract, `docs/data/*.json`, & clean-checkout hooks)
  - [ ] Audit `README.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, and `mcp.json`
- [ ] **Subagent PR & Security Reviews and Review Handover (`🟡 To be reviewed`)**
  - [ ] Run independent Subagent PR Review (`git diff main`)
  - [ ] Run independent Subagent Security Review (pipeline XSS/HTML stripping & URL allowlist, sample preview trust boundaries, dependency audit)
  - [ ] Mark spec `🟡 To be reviewed`, commit, push, and update PR with verdicts & verification evidence
- [ ] **Post-Approval Archival & External Surfaces Release Sync**
  - [ ] Bump version (`package.json`, `web/package.json`, `package-lock.json`), archive spec to `specs/completed/`, wait for CI, post Release Notes, merge & tag
  - [ ] Sync GitHub metadata/topics, Docker Hub copy, and HuggingFace Space (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [ ] Clean-checkout simulation: Delete `web/src/generated/` and run `npm run check:fast` and `npm run build -w web` to prove `pre*` hooks regenerate the artifact cleanly.
- [ ] Unit & Contract Tests: `npm run test:unit` (including `web/scripts/generate-seo-data.test.ts`, `SampleCard.test.tsx`, `LandingView.test.tsx`, `SampleModal.test.tsx`, `HeroStrip.test.tsx`, `SeoContent.test.tsx`, `Studio.spec.tsx`).
- [ ] Package & CLI/MCP Tests: `npm run test:pack`, `npm run test:cli`, `npm run test:mcp`, plus `npm audit --omit=dev`.
- [ ] Storybook, Visual & Web E2E Tests: `npm run test:storybook:all -w web`, `npm run test:visual -w web`, and `npm run test:web -w web` (verifying Orbit Rings 2nd position, transparent sample checkerboard in light/dark themes, single-row carousel layout, and mobile E2E).

## 🕵️ Subagent PR Review

_Reviewed by: [Pending]_

## 🛡️ Subagent Security Review

_Reviewed by: [Pending]_

## 📝 Change Log

- 2026-12-09: Created branch `fix/283-samplecard-deps-release-docs`, updated post-release external surfaces workflow across `AGENTS.md`, `CONTRIBUTING.md`, and `specs/template.md`, and initialized placeholder spec `specs/pending/283-samplecard-deps-release-docs.md`.
- 2026-12-09: Completed Technical Strategy, Task List, and Verification Plan covering Issue #283, `SampleCard` checkerboard/ordering/carousel, and `package.json` dependency sanitization; incorporated Subagent Spec Review (`6f906788-db5b-4281-9b0d-ad546558fd85`) recommendations.
