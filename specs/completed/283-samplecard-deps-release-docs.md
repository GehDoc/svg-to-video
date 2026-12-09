# Spec: 283 - SEO Build Artifact Pipeline & SampleCard Carousel

**GitHub Issue**: [#283](https://github.com/GehDoc/svg-to-video/issues/283)
**Status**: 🟢 Completed

## 🎯 Objective

Relocate `seoDocumentation.json` to a gitignored build artifact backed by AST-based Markdown parsing (`unified`/`remark-parse`/`remark-rehype`/`rehype-stringify`), HTML comment delimiters, and shared structured data; polish Web Studio `SampleCard` presentation (transparent checkerboard, 2nd-slot Lottie placement, and a single-row workspace carousel); and finalize the post-release SDD workflow. _(General `package.json` sanitization, override audits, and `coi-serviceworker` sourcing were split into [package-json-sanitization.md](./package-json-sanitization.md).)_

## 🛠 Technical Strategy

- **Core Technologies**: Next.js (Static Export), React 19, SCSS (`web/src/index.scss`, `web/src/styles/_mixins.scss`), `unified` + `remark-parse` + `remark-rehype` + `rehype-stringify`, Vitest + Testing Library, Playwright, npm Workspaces.
- **Architecture**:
  1. **SEO Data Pipeline & Build Artifact Relocation ([#283](https://github.com/GehDoc/svg-to-video/issues/283))**:
     - Change `web/scripts/generate-seo-data.ts` output target from `web/src/data/seoDocumentation.json` to `web/src/generated/seoDocumentation.json` (ensuring parent directory creation via `fs.mkdirSync(..., { recursive: true })`), remove tracked `web/src/data/seoDocumentation.json`, and ignore `web/src/generated/` in root `.gitignore`, `.prettierignore`, `web/.gitignore`, and `web/eslint.config.js` (`globalIgnores`).
     - Update imports in `web/src/components/SeoContent.tsx` and `web/src/components/HeroStrip.tsx` to `../generated/seoDocumentation.json`.
     - Wire generation via a single `"generate:seo": "tsx scripts/generate-seo-data.ts"` script in `web/package.json` referenced by `predev`, `prebuild`, `pretype-check`, `pretest:unit`, `pretest:storybook`, `pretest:storybook:all`, `prestorybook`, `prebuild-storybook`, `pretest:visual`, and `pretest:visual:update` (and root `package.json` `"pretype-check": "npm run generate:seo -w web"`) so `npm run check:fast`, `npm run type-check`, `.husky/pre-commit`, CI jobs, and tests pass on fresh checkouts. Root `npm run build` remains untouched so `Dockerfile` (which omits `web/`) continues to build cleanly.
     - Add semantic HTML comment delimiters in `README.md` (`<!-- seo:why:start/end -->`, `<!-- seo:web-studio-quickstart:start/end -->`, `<!-- seo:cli:start/end -->`, `<!-- seo:mcp:start/end -->`, with `<!-- seo:mcp:end -->` cleanly placed before `<!-- seo:playgrounds:start/end -->`) to decouple copy/heading/emoji edits from extraction.
     - Keep `web/scripts/generate-seo-data.ts` as a single concise (~320-line) module guarded by `isDirectEntrypoint` (`fs.realpathSync`). Validate exact single-match `<!-- seo:<key>:start/end -->` slices before parsing each slice with `unified` + `remark-parse`, serialize via one shared `renderHtml(nodes, inline)` helper (`remark-rehype` `allowDangerousHtml: false` + `rehype-stringify`, unwrapping synthetic `<p>` tags for inline slots), and omit unnecessary HAST anchor-rewriting boilerplate on repo-owned Markdown.
     - Replace `marked` in `web/package.json` `devDependencies` with `unified`, `remark-parse`, `remark-rehype`, `rehype-stringify`, and `@types/mdast` (Option A — single AST pipeline, `devDependencies`-only).
     - Extract structured data tables and display copy into `docs/data/hero.json` (`headline`, `tagline`), `docs/data/formats.json` (`formatComparisons[]`, validated against `FORMAT_CAPABILITIES` from `@shared/formatCapabilities`), and `docs/data/playgrounds.json` (canonical playground metadata/badges cross-checked against `README.md`).
     - Add `web/scripts/generate-seo-data.test.ts` covering delimiter extraction, AST inline/block HTML serialization (asserting no nested `<p>` wrappers and raw HTML stripping), `docs/data/*.json` contract assertions against `FORMAT_CAPABILITIES`, and fail-fast error guards.
  2. **Web Studio Workspace `SampleCard` Presentation & `Carousel` Component**:
     - Make `formatId: string` mandatory on `SamplePreviewProps` (`web/src/inputs/types.ts`) and keep `.sample-preview` / `.sample-preview--transparent` (`@include checkerboard-bg`) owned by `SampleCard.tsx` (`data-playing` + `sample.isTransparent`) so `SvgSamplePreview.tsx` and `LottieSamplePreview.tsx` render content directly without duplicating container framing or transparency props.
     - Extract shared `.sample-card` styles (including `.sample-preview--transparent`) from `LandingView.scss` into `web/src/components/SampleCard.scss` imported directly by `SampleCard.tsx`, and move `.sample-grid` into `SampleModal.scss` (fixing the `960px` vs `$mobile-breakpoint: 1024px` cascade order so `SampleModal` works standalone and responds cleanly across `> 1024px`, `<= 1024px`, and `<= 640px`).
     - Reorder `SAMPLES` in `web/src/utils/samples.ts` to place `orbit-rings` (`lottie-json`) in the 2nd position (index 1, right after `rocket-launch`), followed by `loading-spinner`, `mechanical-gear`, and `radar-scanner`.
     - Extract a dedicated, single-concern `Carousel` component (`web/src/components/Carousel/Carousel.{tsx,scss,test.tsx,stories.tsx,stories.scss}`) for horizontal scroll-snap presentation (`.carousel-track` with `min-width: 0; max-width: 100%; scrollbar-width: none`, persistent Previous/Next chevron buttons, JSDOM-safe `ResizeObserver` / `scrollBy` / `columnGap` step math with `2px` rounding tolerance): 4 visible cards on desktop (`> 1024px`), 2 on tablet (`<= 1024px`), 1 on narrow mobile (`<= 640px`), keeping all `SampleCard`s mounted on one horizontal row inside `LandingView.tsx`. Document the single-responsibility component extraction rule in `CONTRIBUTING.md`.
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

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect & Senior Frontend/DevEx Reviewer (`6f906788-db5b-4281-9b0d-ad546558fd85`)_

### 🎯 Architecture & Strategy Assessment

- **SEO Artifact & AST Pipeline (`#283`)**: Relocating `seoDocumentation.json` to gitignored `web/src/generated/seoDocumentation.json` with `pretype-check`/`pretest:*` hooks cleanly eliminates git churn while keeping root `npm run build` and `Dockerfile` (which omits `web/` and runs `npm run build` + `npm prune --omit=dev --no-workspaces`) untouched.
- **SampleCard Presentation & Carousel**: Adding `isTransparent?: boolean` to `SamplePreviewProps` and reusing `@include checkerboard-bg` aligns previews with `RendererMonitor.scss` and `SuccessView.scss`; moving `orbit-rings` to index 1 keeps Lottie prominent in the initial desktop/tablet fold; removing `translateY(-2px)` prevents clipping inside `overflow-x: auto`.
- **Scope Refinement**: General `package.json` dependency sanitization, override audits, and `coi-serviceworker` sourcing were split into [package-json-sanitization.md](./package-json-sanitization.md) per developer review, retaining only Option A Markdown AST `devDependencies` (`unified`, `remark-parse`, `remark-rehype`, `rehype-stringify`, replacing `marked`) in this spec.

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
  8. Sync `CONTRIBUTING.md` (SEO Data Pipeline & Markdown Source Contract sections) alongside `docs/ARCHITECTURE.md`.
- `💡 Suggestions`:
  - Hide `.sample-carousel-track` scrollbars (`scrollbar-width: none`) while ensuring keyboard `Tab` focus scrolls cards into view and Storybook `addon-a11y` `color-contrast` passes on carousel buttons in both themes; confirm `demo.spec.ts` (`1280x720`) preserves `.studio-viewport-fold` fit.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (all relevant recommendations folded into Technical Strategy and Task List above; general dependency audit deferred to `specs/pending/package-json-sanitization.md`).

## ✅ Task List

- [x] **Branch & Process Docs Preparation (`AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`)**
  - [x] Move External Surfaces sync into post-release (`Directive 8` / `Step 7`) and add 20-topic swap + Docker Hub + HuggingFace rules cleanly
- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Run independent Subagent Spec Review (`invoke_subagent`) and record verdict above
  - [x] Commit spec, push branch, open PR (`gh pr create`), split `package-json-sanitization.md`, and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **SEO Build Artifact Relocation & AST Pipeline ([#283](https://github.com/GehDoc/svg-to-video/issues/283))**
  - [x] Replace `marked` with `unified`, `remark-parse`, `remark-rehype`, `rehype-stringify`, and `@types/mdast` in `web/package.json` `devDependencies` (Option A)
  - [x] Add `docs/data/hero.json`, `docs/data/formats.json`, & `docs/data/playgrounds.json` as structured sources of truth (validated against `FORMAT_CAPABILITIES`)
  - [x] Add semantic `<!-- seo:*:start/end -->` delimiters in `README.md`
  - [x] Refactor `web/scripts/generate-seo-data.ts` to a concise AST pipeline (`unified` / `remark-parse` / `remark-rehype` `allowDangerousHtml: false` / `rehype-stringify`), output to `web/src/generated/seoDocumentation.json`, and remove tracked `web/src/data/seoDocumentation.json`
  - [x] Ignore `web/src/generated/` (`/.gitignore`, `/.prettierignore`, `web/.gitignore`, `web/eslint.config.js`), update imports in `SeoContent.tsx` & `HeroStrip.tsx`, and add `pretype-check` / `pretest:*` lifecycle hooks
  - [x] Create `web/scripts/generate-seo-data.test.ts` unit & contract test suite
- [x] **Web Studio `SampleCard` Presentation & `Carousel` Component**
  - [x] Move `.sample-preview` / `.sample-preview--transparent` (`@include checkerboard-bg`) into `SampleCard.tsx`, make `formatId: string` mandatory on `SamplePreviewProps`, and remove unused `isTransparent` / warning comments from `SamplePreview` adapters
  - [x] Extract `web/src/components/SampleCard.scss` and move `.sample-grid` to `SampleModal.scss` (fixing breakpoint order)
  - [x] Move Lottie sample (`orbit-rings`) to 2nd position in `web/src/utils/samples.ts`
  - [x] Extract dedicated `web/src/components/Carousel/` (`Carousel.tsx`, `Carousel.scss`, `Carousel.test.tsx`, `Carousel.stories.tsx`) and integrate into `LandingView.tsx` (persistent disabled nav controls, JSDOM-safe `ResizeObserver` & `scrollBy`, `2px` boundary tolerance, `min-width: 0` containment, zero `translateY` hover bump, zero `!important`, zero inline styles)
  - [x] Add/update unit & interaction tests (`Carousel.test.tsx`, `SampleCard.test.tsx`, `LandingView.test.tsx`, `SampleModal.test.tsx`, Storybook/a11y, and Web E2E verification)
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `docs/ARCHITECTURE.md` (SEO Data Pipeline diagram & source table) and `CONTRIBUTING.md` (Component Architecture & Single Responsibility rule, Markdown delimiter contract, `docs/data/*.json`, & clean-checkout hooks)
  - [x] Audit `README.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, and `mcp.json`
- [x] **Subagent PR & Security Reviews and Review Handover (`🟡 To be reviewed`)**
  - [x] Run independent Subagent PR Review (`git diff main`)
  - [x] Run independent Subagent Security Review (pipeline XSS/HTML stripping & URL allowlist, sample preview trust boundaries)
  - [x] Mark spec `🟡 To be reviewed`, commit, push, and update PR with verdicts & verification evidence
- [x] **Post-Approval Archival & External Surfaces Release Sync**
  - [x] Bump version (`package.json`, `web/package.json`, `package-lock.json`), archive spec to `specs/completed/`, wait for CI, post Release Notes, merge & tag
  - [ ] Sync GitHub metadata/topics, Docker Hub copy, and HuggingFace Space (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Clean-checkout simulation: Deleted `web/src/generated/` and ran `npm run check:fast` and `npm run build -w web` — `pre*` hooks regenerated `web/src/generated/seoDocumentation.json` cleanly.
- [x] Unit & Contract Tests: `npm run test:unit` passed (including `web/scripts/generate-seo-data.test.ts`, `SampleCard.test.tsx`, `LandingView.test.tsx`, `SampleModal.test.tsx`, `HeroStrip.test.tsx`, `SeoContent.test.tsx`, `Studio.spec.tsx`).
- [x] Package & Build Tests: `npm run test:pack` and `npm run build` passed (`test:cli` & `test:mcp` deferred to remote CI `docker-integration-tests` due to local sandbox Puppeteer Chrome download restriction).
- [x] Storybook, Visual & Web E2E Tests: `npm run test:storybook:all -w web` (light & dark), `npm run test:visual -w web`, and `npm run test:web -w web` passed (verifying Orbit Rings 2nd position, transparent sample checkerboard, single-row carousel layout, mobile E2E, and demo recorder).

## 🕵️ Subagent PR Review

_Reviewed by: Independent Staff Full-Stack Architect & Senior Frontend Reviewer (`2ba9e36a-e138-4552-bfb0-7e9d199ec708`)_

### 🎯 Scope & Diff Verification

- Confirmed `git diff main` strictly aligns with `specs/pending/283-samplecard-deps-release-docs.md` (with general `package.json` sanitization cleanly isolated to `specs/pending/package-json-sanitization.md`).
- Verified `web/src/data/seoDocumentation.json` removal, `web/src/generated/` ignores across `.gitignore`, `.prettierignore`, `web/.gitignore`, and `web/eslint.config.js`, Option A AST packages in `web/package.json`, and zero debug logs or stray diffs.

### 🛡️ Runtime Safety, Memory & Security

- Verified `toInlineHtml` / `toBlockHtml` separation prevents nested `<p>` tags, `extractDelimitedBlock` fails fast on missing/duplicate/empty delimiters, `generate-seo-data.ts` guards `main()` with `fs.realpathSync` entrypoint matching, and `LandingView` / `LottieSamplePreview` clean up listeners, `ResizeObserver`, and `AnimationItem` on unmount.
- Verified zero `!important`, zero inline styles, zero `translateY` hover bumps, semantic `index.scss` design tokens, persistent disabled carousel controls, and standalone `.sample-grid` in `SampleModal.scss`.

### 📝 Documentation, Security & SEO Audit

- Verified `README.md` (`<!-- seo:*:start/end -->`), `docs/ARCHITECTURE.md`, and `CONTRIBUTING.md` updates, plus audit confirmation for `docs/SECURITY.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, and `mcp.json`.

### 🔍 Findings

- `🔴 Action Required`: _None._
- `🟡 Recommendations`: Check off Verification Plan items after final test run (`done` above).
- `💡 Suggestions` (applied): Removed redundant inner `role="region"` in `LandingView.tsx`, computed exact `columnGap` in carousel step math, and hardened `generate-seo-data.ts` entrypoint guard with `fs.realpathSync`.

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditor (`8b5bb114-a883-4674-9148-ed11c8d01f04`)_

### 🧭 Trust Boundary & Surface Assessment

- **Build-Time SEO Markdown AST & HTML Pipeline**: Verified `extractDelimitedBlock` uses deterministic `indexOf` slicing (no ReDoS), `remark-rehype` runs with `allowDangerousHtml: false` (stripping raw HTML tags), `sanitizeHastLinks` enforces `isAllowedHref()`, and `isFormatComparisonArray` / `isPlaygroundCatalogArray` validate `docs/data/*.json` via runtime type guards and `Map` lookups.
- **Web Studio `SampleCard` & Previews**: Verified `SamplePreview` receives strictly build-time-bundled `SAMPLES`, untrusted uploads stay isolated in `<iframe sandbox="allow-scripts">` (`SvgRenderer`) or `lottie_light_canvas` (`LottieRenderer` / `LottieSamplePreview` with `MAX_PREVIEW_CANVAS_DIM = 4096`), and `docs/SECURITY.md` claims remain accurate.

### 🔍 Security Findings

- `🔴 Critical / High`: _None._
- `🟠 Medium`: _None._
- `🟡 Low / Hardening` (applied):
  1. Hardened `isAllowedHref` in `web/scripts/seo-parser.ts` with `decodeURIComponent` + ASCII control character and `/\` / `//` rejection (preventing `/%5C` / `/\t/` protocol-relative bypasses).
  2. Stripped Markdown `<img>` elements in `sanitizeHastChildren` (`web/scripts/seo-parser.ts`) since SEO text slots never expect inline Markdown images.
  3. Added explicit trust-boundary JSDoc warnings on `SamplePreviewProps` (`web/src/inputs/types.ts`) and `SvgSamplePreview.tsx`.
- `💡 Defense-in-Depth` (applied): Added `!Array.isArray(item)` guards in `isFormatComparisonArray` and `isPlaygroundCatalogArray`.

### 🚦 Security Verdict

- **🟡 Approved with Hardening** (all `🟡 Low / Hardening` and `💡 Defense-in-Depth` items applied and re-verified).

## 📝 Change Log

- 2026-12-09: Created branch `fix/283-samplecard-deps-release-docs`, updated post-release external surfaces workflow across `AGENTS.md`, `CONTRIBUTING.md`, and `specs/template.md`, and initialized placeholder spec `specs/pending/283-samplecard-deps-release-docs.md`.
- 2026-12-09: Completed Technical Strategy, Task List, and Verification Plan covering Issue #283, `SampleCard` checkerboard/ordering/carousel, and `package.json` dependency sanitization; incorporated Subagent Spec Review (`6f906788-db5b-4281-9b0d-ad546558fd85`) recommendations.
- 2026-12-09: Split general `package.json` sanitization into `specs/pending/package-json-sanitization.md`, locked in Option A (`unified`/`remark-parse`/`remark-rehype`/`rehype-stringify`), and transitioned spec status to `🔵 In Progress` on developer kickoff approval.
- 2026-12-09: Implemented #283 AST SEO pipeline + gitignored `web/src/generated/`, `SampleCard` transparent checkerboard + 2nd-slot Lottie + single-row carousel, and docs updates; completed Subagent PR Review (`2ba9e36a-e138-4552-bfb0-7e9d199ec708`) and Subagent Security Review (`8b5bb114-a883-4674-9148-ed11c8d01f04`), applied all hardening/polish items, verified all suites, and transitioned status to `🟡 To be reviewed`.
- 2026-12-09: Addressed PR #303 review comments: extracted `"generate:seo"` script in `web/package.json`, moved `.sample-preview` wrapper into `SampleCard.tsx` (removing `isTransparent` prop & warning JSDoc from `SamplePreviewProps` and making `formatId` mandatory), extracted dedicated `Carousel` component (`web/src/components/Carousel/`) with stylesheet/tests/stories, and added the Component Architecture & Single Responsibility rule to `CONTRIBUTING.md`.
- 2026-12-09: Addressed SEO review comments on PR #303: extracted `docs/data/hero.json`, validated `docs/data/formats.json` against `FORMAT_CAPABILITIES`, and consolidated `web/scripts/seo-parser.ts` + `generate-seo-data.ts` into one concise ~320-line module.
- 2026-12-09: PR #303 approved; bumped version to `0.48.1` and archived spec to `specs/completed/283-samplecard-deps-release-docs.md`.
