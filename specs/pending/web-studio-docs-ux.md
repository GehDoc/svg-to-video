# Spec: Web Studio Documentation, Presentation & Navigation Polish

**GitHub Issue**: None
**Status**: 🟠 Pending

## 🎯 Objective

Improve the Web Studio's documentation readability, visual presentation, navigation ergonomics, and post-render celebratory affordances across desktop and mobile without introducing JavaScript scroll hacks or breaking existing static/SEO generation contracts.

## 🛠 Technical Strategy

- **Core Technologies**: Next.js (static export), React, TypeScript, SASS/SCSS design tokens, unified/remark Markdown extraction (`web/scripts/generate-seo-data.ts`).
- **Architecture & Scope**:
  1. **Native CSS Smooth Scrolling & Sticky Anchor Offsets (Zero JS Hacks)**:
     - Keep pure CSS smooth scrolling on `html` (`scroll-behavior: smooth; scroll-padding-top: var(--header-height);` with `prefers-reduced-motion: reduce` fallback and `overflow-x: clip` on `html` / `body`).
     - Align `--header-height` in `web/src/index.scss` (`56px`) with `.site-header` (`box-sizing: border-box; min-height: var(--header-height)`) in `web/src/components/Header.scss` so desktop (`16px` root) and mobile (`15px` root) both render at an exact `56px` height and anchor jumps never clip ~8px behind the fixed header; verify `.studio-viewport-fold` still keeps `.studio-scroll-cue` within `<= 720px` at `1280×720` in `web/tests/smoke.spec.ts`.
     - Add CSS `scroll-margin-top` for any nested documentation anchor targets inside `.seo-block` so jumping to a subsection clears both `.site-header` and the sticky `.block-header`.
     - Remove `position: sticky` (and `100vw` negative-margin bleed) from nested subheaders (`.automation-subblock__header` and `.faq-category-title`) in `web/src/components/SeoContent.scss`, and replace their `<StickyHeader>` wrappers with plain `<div>` / `<h3>` elements in `web/src/components/SeoContent.tsx` so `stickyCoordinator` stops evaluating static nodes on every scroll frame and multi-line headings never overlap nested sticky bars.
  2. **Expressive Render-Success Celebrations on Star & Sponsor Buttons**:
     - Upgrade `@mixin icon-celebrate` and add a button-level celebratory pulse/sheen mixin (`@mixin button-celebrate` in `web/src/styles/_mixins.scss`) triggered by `.is-celebrating` on `StarButton` (`web/src/components/StarButton/StarButton.scss`), `.header-sponsor-btn` (`web/src/components/Header.scss`), and `.success-sponsor-btn` (`web/src/components/SuccessView.tsx` adding `.is-celebrating` + `web/src/components/SuccessView.scss`).
     - Because `StarButton.scss` sets `overflow: hidden`, animate a `box-shadow` spread pulse directly on the button (unclipped by `overflow: hidden`) paired with a subtle inner `::before` light-sheen sweep (`pointer-events: none`) and a multi-beat icon pop/tilt/drop-shadow glow (2–3 beats over ~2–2.5s), so all three buttons render consistently and visibly draw attention after export completion. Strictly honor `@media (prefers-reduced-motion: reduce)` (`animation: none;`) on icons, buttons, and pseudo-elements.
  3. **Documentation Readability & Presentation (Updated in Source MD/JSON Files)**:
     - Apply the external Documentation & Presentation Specialist review findings directly in the source Markdown/JSON files rather than adding text-rewriting hacks in `web/scripts/generate-seo-data.ts`:
       - **`README.md` (`<!-- seo:why -->`)**: De-pack dense parenthetical walls (e.g., the 79-word `Granular Quality & Rate Control` item, `Transparent Backgrounds`, `Universal Animated Formats`, `AI Agent Native`) into concise, scannable single-paragraph bullets (preserving `parseWhySection()`'s single-`<p>` `**Title**: ...` format) and consolidate from 11 to an even 10-card set (5 balanced 2-column rows, eliminating the orphaned 11th card by folding `Copy to Clipboard` + `Metadata Injection` cleanly while preserving **every** capability signal: WebM/MKV/WebP/aPNG/GIF89a alpha + CLI/MCP MOV ProRes 4444, 8x8 Bayer GIF dithering, CSS/SMIL SVG + `.json`/`.lottie`/`.tgs` + auto FPS/dimensions/duration, WAAPI/SMIL/Lottie scrubbing, Studio presets + CLI `--bitrate`/`--crf`/`--quality`, loop control, Base64 Data URL copy, metadata injection incl. WebP XMP, MCP/`SKILL.md`/HuggingFace/Glama playgrounds, client-side WebCodecs/Workers/`OffscreenCanvas` privacy, and Web Studio + CLI/Docker surfaces).
       - **`README.md` (`<!-- seo:web-studio-quickstart -->`)**: Consolidate into 4 crisp, bold-led steps so `.steps-container` renders as a balanced 4-column desktop row / 2×2 tablet grid instead of wrapping 4+1 with an orphaned Step 5.
       - **`docs/FAQ.md`**: Split long single-paragraph answers (especially the 122-word quality FAQ, 56-word auto-detection FAQ, and transparency/looping FAQs) into scannable 2–3 short paragraphs per question using blank lines (leveraging `parseFaq`'s existing `<br /><br />` paragraph support without parser transformations; keeping answers as paragraphs since `parseFaq` skips lists/code blocks).
       - **`docs/data/hero.json`**: Tighten `tagline` for single-glance scannability above the fold while preserving input/output coverage (and updating `HeroStrip.test.tsx` if wording shifts).
       - **`docs/data/formats.json`**: Trim repetitive `qualityLevels`, `bestFor`, and `description` copy (preserving `"Very High (Lossless RGBA)"` for `SeoContent.test.tsx` and `> 10` char contract for `generate-seo-data.test.ts`) so the 6-column format matrix scans cleanly.
       - **`web/src/components/LandingView.tsx`, `HeroStrip.scss`, `LandingView.scss`, `SeoContent.scss`**: Refine `.highlight-card` copy and line-height (`1.45`), constrain prose measure (`max-width: 72ch` on automation prose, `88ch` on hero tagline), restore full `--text` contrast on `.format-table td:last-child`, and verify `LandingView.test.tsx` & `Studio.spec.tsx` string assertions stay synchronized.
       - Regenerate `web/src/generated/seoDocumentation.json` via `npm run generate:seo -w web` (or equivalent build script).
  4. **Desktop-Only Floating "Back to Top" Button**:
     - Create a dedicated component `web/src/components/BackToTopButton/` (`BackToTopButton.tsx`, `BackToTopButton.scss`, `BackToTopButton.test.tsx`, `BackToTopButton.stories.tsx`) per `CONTRIBUTING.md`.
     - Render a native `<a href="#top" aria-label={BACK_TO_TOP_LABEL}>` CTA sharing `BACK_TO_TOP_LABEL` (`"Back to top"`) and visual arrow affordance (`<span aria-hidden="true">↑</span>`) with `SiteFooter.tsx` via `web/src/utils/constants.ts`, triggering native CSS smooth scrolling with zero JS scroll hacks.
     - Visible only on desktop (`@media (max-width: $mobile-breakpoint) { display: none; }`) once `window.scrollY > 400` (checked on mount and via passive `scroll` listener + `requestAnimationFrame`), and hidden when `#site-footer` is visible in viewport (guarded with `typeof IntersectionObserver !== 'undefined'` and `Boolean(document.getElementById('site-footer'))` for JSDOM/Storybook compatibility) so two identical CTAs never stack at the bottom of the page.
     - Clean up rAF, scroll listener, and `IntersectionObserver.disconnect()` on unmount. Maintain layout stability and accessibility: `position: fixed; bottom: 1.5rem; right: 1.5rem; z-index: 40;` (above `.hero-strip` `30`, below `.site-header` `100` and modals `1000`), `visibility: hidden; pointer-events: none; opacity: 0;` when hidden (respecting `prefers-reduced-motion: reduce`), and blur `linkRef.current` if focused before applying `aria-hidden="true"` + `tabIndex={-1}` to prevent `aria-hidden-focus` violations.
  5. **Mobile-Only Sticky Submit Bar in Studio Form (`ConfigPanel`)**:
     - On mobile (`@media (max-width: $mobile-breakpoint)`), make `.render-actions` inside `.config-panel` `position: sticky; bottom: 0; z-index: 25;` (above `.config-section h2`'s `20`, below `.site-header`'s `100`) with compact padding (`0.75rem 1rem max(0.75rem, env(safe-area-inset-bottom))`), `gap: 0.5rem`, and capped `.validation-error` height (`max-height: 4.5rem; overflow-y: auto;`), plus `@media (max-width: $mobile-breakpoint) and (max-height: 500px) { position: static; }` so short virtual-keyboard viewports aren't occluded, and mobile `scroll-padding-bottom` on `html` so keyboard-focused inputs clear the sticky bar.
     - Extend `StickyCoordinator` (`web/src/utils/stickyCoordinator.ts`) and `StickyHeader` (`web/src/components/StickyHeader/StickyHeader.tsx`) with `edge?: 'top' | 'bottom'` (default `'top'`), computing symmetric bottom bounds (`containerBottom = isWindow ? window.innerHeight : targetRect.top + targetEl.clientTop + targetEl.clientHeight`, `boundaryBottom = containerBottom - bottomOffset`, `maxTop = boundaryBottom - Math.max(20, headerHeight * 0.7)`, `nextStuck = rect.bottom >= boundaryBottom + 2 && rect.top < maxTop`), and stabilize `useStickyHeader` (`web/src/hooks/useStickyHeader.ts`) dependencies on primitive fields (`boundaryRef`, `offsetPx`, `disabled`, `edge`) to avoid unregister/re-register churn on `ConfigPanel` re-renders. Apply `--sticky-shadow-up` in `web/src/index.scss` when `.render-actions.is-stuck` is active.
  6. **Harmonized Internal Navigation Link Labels**:
     - Introduce a shared single-source-of-truth navigation list (`STUDIO_NAV_SECTIONS`, 5 items including `#top`) and derived `STUDIO_SCROLL_CUE_SECTIONS` (excluding `#top`) in `web/src/utils/constants.ts`, consumed by both `Header.tsx` (desktop `.jump-nav` + `#mobile-nav-drawer`) and `LandingView.tsx` (`.studio-scroll-cue__links`), harmonizing labels:
       - `#top`: `Studio` (Header desktop & mobile drawer)
       - `#how-to-convert`: `How to Convert` (`How to Convert ↓` in LandingView scroll cue)
       - `#formats`: `Formats` (`Formats ↓` in LandingView scroll cue)
       - `#automation`: `CLI & MCP` (`CLI & MCP ↓` in LandingView scroll cue)
       - `#faq`: `FAQ` (`FAQ ↓` in LandingView scroll cue)
- **State Architecture & Source of Truth**:
  - Single source of truth for internal jump navigation (`STUDIO_NAV_SECTIONS`) and shared Back-to-Top label (`BACK_TO_TOP_LABEL`) in `web/src/utils/constants.ts`.
  - Markdown/JSON files (`README.md`, `docs/FAQ.md`, `docs/data/hero.json`, `docs/data/formats.json`) remain the sole source of truth for `web/src/generated/seoDocumentation.json`.
  - `StickyCoordinator` remains the centralized rAF-batched manager for sticky elevation state across top- and bottom-sticky elements.
- **UI, Interaction & Motion Budget**:
  - Layout stability: `BackToTopButton` uses `position: fixed` with opacity/visibility transitions (no DOM insertion shifts); mobile sticky `.render-actions` keeps identical flow box height (`position: sticky` keeps space in flow).
  - Motion constraints: Zero unprompted hover `translateY`/`scale` jumps; celebratory animations only trigger on render completion (`isRenderSuccess` / `SuccessView`) and honor `@media (prefers-reduced-motion: reduce)`.
  - CSS hygiene: Zero `!important`, zero inline `style={{ ... }}` in production components, semantic design tokens from `web/src/index.scss`.
- **Security & Trust Boundaries**:
  - No new untrusted input parsers or network endpoints. `generate-seo-data.ts` continues running `remarkRehype({ allowDangerousHtml: false })` over local repository docs.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`90508921-1624-402d-a459-b8b7029e5c2d`)_

### 🎯 Architecture & Strategy Assessment

- Component boundaries (`BackToTopButton/`, `StickyCoordinator`, `STUDIO_NAV_SECTIONS`), pure CSS smooth scrolling (no JS scroll hacks), CSS hygiene commitments, and the `remarkRehype({ allowDangerousHtml: false })` static-export trust boundary align cleanly with `AGENTS.md` and `CONTRIBUTING.md`.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blockers`: None.
- `🟡 Recommendations`:
  1. **Specify `StickyCoordinator` `edge: 'bottom'` Geometry & Stabilize `useStickyHeader`**: Define symmetric bottom bounds (`containerBottom`, `boundaryBottom`, `maxTop`, `nextStuck = rect.bottom >= boundaryBottom + 2 && rect.top < maxTop`), stabilize `useStickyHeader` dependencies on primitive fields (`boundaryRef`, `offsetPx`, `disabled`, `edge`) to avoid re-registration churn, and add `edge: 'bottom'` tests in `StickyHeader.test.tsx`. _(Addressed in spec strategy & task list above.)_
  2. **Harden Mobile Sticky `.render-actions` Against Height, Virtual Keyboards & Focus Occlusion**: Use compact mobile padding with `env(safe-area-inset-bottom)`, `z-index: 25`, capped `.validation-error` height (`max-height: 4.5rem; overflow-y: auto`), `@media (max-height: 500px) { position: static; }`, and mobile `scroll-padding-bottom` on `html`. _(Addressed in spec strategy above.)_
  3. **Guard `IntersectionObserver` & Prevent Focus/Click Leaks in `BackToTopButton`**: Guard `typeof IntersectionObserver !== 'undefined'` (not polyfilled in JSDOM `web/src/test/setup.ts`), clean up rAF/listeners/`disconnect()`, apply `visibility: hidden; pointer-events: none;`, blur if focused before `aria-hidden="true"`, and use `z-index: 40`. _(Addressed in spec strategy above.)_
  4. **Align `--header-height` (`56px`) Across Desktop & Mobile**: Pair `--header-height: 56px` with `min-height: var(--header-height)` on `.site-header` and verify `1280×720` fold in `smoke.spec.ts`. _(Addressed in spec strategy above.)_
  5. **Keep Celebration Effects Unclipped by `StarButton` `overflow: hidden` & Ensure `SuccessView` Parity**: Use `box-shadow` spread pulse + inner `::before` sheen rather than an outward pseudo-element clipped by `overflow: hidden`, add `is-celebrating` to `.success-sponsor-btn` in `SuccessView.tsx`, and respect `prefers-reduced-motion: reduce`. _(Addressed in spec strategy above.)_
  6. **Preserve All Capability Signals in `README.md` (`<!-- seo:why -->`) & Honor AST/Test Locks**: Keep single-paragraph `**Title**:` bullets in `README.md` and paragraph-only answers in `docs/FAQ.md`; verify `Studio.spec.tsx`, `LandingView.test.tsx`, `HeroStrip.test.tsx`, `Header.test.tsx`, `SeoContent.test.tsx`, and `generate-seo-data.test.ts` stay green. _(Addressed in spec strategy above.)_
- `💡 Suggestions`:
  - Replace `<StickyHeader>` on static nested subheaders in `SeoContent.tsx` with plain `<div>`/`<h3>`. _(Adopted in spec strategy above.)_
  - Export `STUDIO_NAV_SECTIONS`, `STUDIO_SCROLL_CUE_SECTIONS`, and `BACK_TO_TOP_LABEL` from `web/src/utils/constants.ts`. _(Adopted in spec strategy above.)_
  - Audit `docs/ARCHITECTURE.md` during pre-flight for `StickyHeader` / `BackToTopButton` documentation. _(Added to task list below.)_

### 🚦 Verdict

- 🟡 Approved with Recommendations (all 6 recommendations incorporated into Technical Strategy and Task List)

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete external Documentation & Presentation Specialist review (`research` subagent `3199b8b3-4ffc-416b-be01-cae106fcd8fd`)
  - [x] Complete independent subagent spec review above (`90508921-1624-402d-a459-b8b7029e5c2d`)
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Smooth Scrolling & Sticky Architecture**
  - [ ] Align `--header-height` / `.site-header` rendered height and `scroll-padding-top` in `web/src/index.scss` & `Header.scss`
  - [ ] Remove nested sticky positioning on `.automation-subblock__header` & `.faq-category-title` in `SeoContent.scss` and add CSS `scroll-margin-top` if nested anchors are introduced
  - [ ] Verify desktop `1280×720` fold and anchor scrolling in Playwright
- [ ] **Render-Success Celebrations (Star & Sponsor)**
  - [ ] Enhance `@mixin icon-celebrate` and add button celebration animation in `web/src/styles/_mixins.scss` (with `prefers-reduced-motion: reduce` support)
  - [ ] Apply enhanced celebration styles across `StarButton.scss`, `Header.scss`, and `SuccessView.tsx` / `SuccessView.scss`
  - [ ] Verify celebration class & reduced-motion behavior in unit/component tests
- [ ] **Documentation Readability & Presentation (Source MD/JSON + Styles)**
  - [ ] Update `README.md` (`<!-- seo:why -->` and `<!-- seo:web-studio-quickstart -->`)
  - [ ] Update `docs/FAQ.md` with multi-paragraph scannable answers
  - [ ] Update `docs/data/hero.json` and `docs/data/formats.json`
  - [ ] Refine presentation styling in `HeroStrip.scss`, `LandingView.tsx`, `LandingView.scss`, and `SeoContent.scss`
  - [ ] Regenerate `web/src/generated/seoDocumentation.json` and update affected unit tests (`HeroStrip.test.tsx`, `LandingView.test.tsx`, `SeoContent.test.tsx`)
- [ ] **Desktop Floating Back-to-Top CTA**
  - [ ] Add `BackToTopButton` component (`web/src/components/BackToTopButton/`) with native `<a href="#top">`, scroll threshold visibility, footer overlap avoidance, unit tests, and Storybook story
  - [ ] Mount `BackToTopButton` in `Studio.tsx` and share CTA label with `SiteFooter.tsx`
- [ ] **Mobile Sticky Submit Bar (`ConfigPanel`)**
  - [ ] Extend `StickyCoordinator` / `StickyHeader` with `edge?: 'top' | 'bottom'` support and unit tests
  - [ ] Make `.render-actions` sticky at `bottom: 0` on mobile (`<= $mobile-breakpoint`) with `--sticky-shadow-up` elevation in `ConfigPanel.tsx` / `ConfigPanel.scss`
- [ ] **Harmonized Header & Workspace Jump Links**
  - [ ] Add shared `STUDIO_NAV_SECTIONS` constant in `web/src/utils/constants.ts`
  - [ ] Update `Header.tsx` (desktop + mobile drawer) and `LandingView.tsx` (`.studio-scroll-cue`) to consume shared harmonized labels
  - [ ] Update `Header.test.tsx` and `LandingView.test.tsx`
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Audit `README.md`, `docs/ARCHITECTURE.md` (documenting `StickyHeader` `edge` & `BackToTopButton`), `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `package.json`, `docs/ANALYTICS.md`, and `docs/SECURITY.md`
  - [ ] Ensure `npm run check:fast`, `npm run test:unit`, `npm run test:storybook -w web`, `npm run test:visual -w web`, `Studio.spec.tsx`, and `npm run build -w web` pass
- [ ] **Subagent PR Review and Review Handover**
  - [ ] Complete independent subagent PR review (`git diff main`)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Automated Unit & Component Tests: `npm run test:unit` (including `generate-seo-data.test.ts`, `StickyHeader.test.tsx`, `BackToTopButton.test.tsx`, `Header.test.tsx`, `LandingView.test.tsx`, `SeoContent.test.tsx`, `SiteFooter.test.tsx`)
- [ ] Storybook & Visual Regression / E2E Tests: `npm run test:storybook -w web`, `npm run test:visual -w web`, and Playwright smoke/navigation E2E (`web/tests/smoke.spec.ts`)
- [ ] Build & Lint: `npm run check:fast` and `npm run build -w web`
- [ ] Manual / Playwright Viewport Checks: Desktop `1280×720` fold check, internal `#anchor` smooth-scroll landing alignment, desktop floating Back-to-Top appearance/disappearance, mobile `375×812` sticky `.render-actions` behavior inside `.config-panel`, and Star/Sponsor celebration visibility.

## 🕵️ Subagent PR Review

_Pending implementation completion._
