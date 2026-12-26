# Spec: Web Studio Documentation, Presentation & Navigation Polish

**GitHub Issue**: None
**Status**: 🟢 Completed

## 🎯 Objective

Improve the Web Studio's documentation readability, visual presentation, navigation ergonomics, and post-render celebratory affordances across desktop and mobile without introducing JavaScript scroll hacks or breaking existing static/SEO generation contracts.

## 🛠 Technical Strategy

- **Core Technologies**: Next.js (static export), React, TypeScript, SASS/SCSS design tokens, unified/remark Markdown extraction (`web/scripts/generate-seo-data.ts`).
- **Architecture & Scope**:
  1. **Native CSS Smooth Scrolling & Sticky Anchor Offsets (Zero JS Hacks)**:
     - Keep pure CSS smooth scrolling on `html` (`scroll-behavior: smooth; scroll-padding-top: var(--header-height);` with `prefers-reduced-motion: reduce` fallback and `overflow-x: clip` on `html` / `body`).
     - Keep `--header-height: 48px` in `web/src/index.scss` and revert `HeroStrip.scss` (`max-width: none; line-height: 1.4;`) so the Hero header remains compact above the fold; set `scroll-padding-top: calc(var(--header-height, 48px) + 8px)` (`56px`) on `html` so native smooth anchor jumps clear the ~56px fixed `.site-header` without enlarging the Hero strip.
     - Keep `h3` subsection headers (`.automation-subblock__header` and `.faq-category-title`) sticky via `<StickyHeader>` in `web/src/components/SeoContent.tsx` and `SeoContent.scss`, and set explicit `line-height: 1.25` on `.block-header h2, .block-header h3` so `.block-header` renders at `52px` matching the `calc(var(--header-height, 48px) + 52px)` sticky offset of nested `h3` headers.
  2. **Expressive Render-Success Celebrations on Star & Sponsor Buttons**:
     - Upgrade `@mixin icon-celebrate` and add a button-level celebratory pulse/sheen mixin (`@mixin button-celebrate` in `web/src/styles/_mixins.scss`) triggered by `.is-celebrating` on `StarButton` (`web/src/components/StarButton/StarButton.scss`), `.header-sponsor-btn` (`web/src/components/Header.scss`), and `.success-sponsor-btn` (`web/src/components/SuccessView.tsx` adding `.is-celebrating` + `web/src/components/SuccessView.scss`). Remove the trailing `↗` arrow from Sponsor buttons (`.success-sponsor-btn` and `.sponsor-action-btn`) per user preference.
     - Because `StarButton.scss` sets `overflow: hidden`, animate a `box-shadow` spread pulse directly on the button (unclipped by `overflow: hidden`) paired with a subtle inner `::before` light-sheen sweep (`pointer-events: none`) and a multi-beat icon pop/tilt/drop-shadow glow (2–3 beats over ~2–2.5s), so all three buttons render consistently and visibly draw attention after export completion. Strictly honor `@media (prefers-reduced-motion: reduce)` (`animation: none;`) on icons, buttons, and pseudo-elements.
  3. **Documentation Readability & Presentation (Updated in Source MD/JSON Files)**:
     - Apply the external Documentation & Presentation Specialist review findings directly in the source Markdown/JSON files rather than adding text-rewriting hacks in `web/scripts/generate-seo-data.ts`:
       - **`README.md` (`<!-- seo:why -->`)**: De-pack dense parenthetical walls (e.g., the 79-word `Granular Quality & Rate Control` item, `Transparent Backgrounds`, `Universal Animated Formats`, `AI Agent Native`) into concise, scannable single-paragraph bullets (preserving `parseWhySection()`'s single-`<p>` `**Title**: ...` format) and consolidate from 11 to an even 10-card set (5 balanced 2-column rows, eliminating the orphaned 11th card by folding `Copy to Clipboard` + `Metadata Injection` cleanly while preserving **every** capability signal: WebM/MKV/WebP/aPNG/GIF89a alpha + CLI/MCP MOV ProRes 4444, 8x8 Bayer GIF dithering, CSS/SMIL SVG + `.json`/`.lottie`/`.tgs` + auto FPS/dimensions/duration, WAAPI/SMIL/Lottie scrubbing, Studio presets + CLI `--bitrate`/`--crf`/`--quality`, loop control, Base64 Data URL copy, metadata injection incl. WebP XMP, MCP/`SKILL.md`/HuggingFace/Glama playgrounds, client-side WebCodecs/Workers/`OffscreenCanvas` privacy, and Web Studio + CLI/Docker surfaces).
       - **`README.md` (`<!-- seo:web-studio-quickstart -->`)**: Consolidate into 4 crisp, bold-led steps so `.steps-container` renders as a balanced 4-column desktop row / 2×2 tablet grid instead of wrapping 4+1 with an orphaned Step 5.
       - **`docs/FAQ.md`**: Split long single-paragraph answers (especially the 122-word quality FAQ, 56-word auto-detection FAQ, and transparency/looping FAQs) into scannable 2–3 short paragraphs per question using blank lines (leveraging `parseFaq`'s existing `<br /><br />` paragraph support without parser transformations; keeping answers as paragraphs since `parseFaq` skips lists/code blocks), and add `↗`-marked external documentation/package/playground links in _"Can I automate conversions in CI/CD pipelines or AI agents?"_.
       - **`docs/data/hero.json`**: Refine sub-header `tagline` for single-glance readability without altering `HeroStrip.scss` layout/vertical sizing.
       - **`docs/data/formats.json`**: Trim repetitive `qualityLevels`, `bestFor`, and `description` copy (preserving `"Very High (Lossless RGBA)"` for `SeoContent.test.tsx` and `> 10` char contract for `generate-seo-data.test.ts`) so the 6-column format matrix scans cleanly.
       - **`web/src/components/LandingView.tsx`, `LandingView.scss`, `SeoContent.tsx`, `SeoContent.scss`**: Refine `.highlight-card` copy and line-height (`1.45`), constrain prose measure (`max-width: 72ch` on automation prose), restore full `--text` contrast on `.format-table td:last-child`, add `↗` to the external analytics policy link in `#support`, and verify `LandingView.test.tsx` & `Studio.spec.tsx` string assertions stay synchronized.
       - Regenerate `web/src/generated/seoDocumentation.json` via `npm run generate:seo -w web` (or equivalent build script).
  4. **Floating "Back to Top" Button (Desktop & Mobile)**:
     - Create a dedicated component `web/src/components/BackToTopButton/` (`BackToTopButton.tsx`, `BackToTopButton.scss`, `BackToTopButton.test.tsx`, `BackToTopButton.stories.tsx`) per `CONTRIBUTING.md`.
     - Render a native `<a href="#top" aria-label={BACK_TO_TOP_LABEL}>` CTA sharing `BACK_TO_TOP_LABEL` (`"Back to top"`) and visual arrow affordance (`<span aria-hidden="true">↑</span>`) with `SiteFooter.tsx` via `web/src/utils/constants.ts`, triggering native CSS smooth scrolling with zero JS scroll hacks.
     - Visible across desktop and mobile once `#why-title` (`"Why Use SVG to Video?"`) enters the viewport (`getBoundingClientRect().bottom <= window.innerHeight`, falling back to `window.scrollY > 400` when `#why-title` is absent in isolated tests/Storybook; evaluated on mount and via passive `scroll`/`resize` + `requestAnimationFrame`), and hidden when `#site-footer` is visible in viewport (guarded with `typeof IntersectionObserver !== 'undefined'` and `Boolean(document.getElementById('site-footer'))` for JSDOM/Storybook compatibility) so two identical CTAs never stack at the bottom of the page.
     - Clean up rAF, scroll listener, and `IntersectionObserver.disconnect()` on unmount. Maintain layout stability and accessibility: `position: fixed; bottom: 1.5rem; right: 1.5rem; z-index: 40;` (above `.hero-strip` `30`, below `.site-header` `100` and modals `1000`), `visibility: hidden; pointer-events: none; opacity: 0;` when hidden (respecting `prefers-reduced-motion: reduce`), and blur `linkRef.current` if focused before applying `aria-hidden="true"` + `tabIndex={-1}` to prevent `aria-hidden-focus` violations.
  5. **Mobile-Only Sticky Submit Bar in Studio Form (`ConfigPanel`)**:
     - On mobile (`@media (max-width: $mobile-breakpoint)`), `.config-panel` uses `display: contents;` so `.config-content`, `.render-actions`, and `.monitor-panel` stay in natural DOM order (`1. Source`..`5. Metadata`, then `.render-actions`, then `MonitorPanel`) and share `#studio` (`.studio-layout`) as their sticky container.
     - `.render-actions` sets `position: sticky; top: var(--header-height, 48px); bottom: 0; z-index: 25;` with crisp `border-top` / `border-bottom` (no shadow on top): it sticks at the bottom of the screen while scrolling through the configuration fields, un-sticks cleanly at its natural spot between `5. Metadata` and `MonitorPanel`, and then sticks at the top (`top: var(--header-height, 48px)`) with downward `--sticky-shadow` while scrolling across `MonitorPanel`, releasing cleanly once the scroll passes `#studio` into `SeoContent` (and `@media (max-height: 500px)` sets `position: static` for virtual keyboard safety).
     - `StickyCoordinator` walks past `display: contents` parents to resolve `#studio` as the sticky boundary and checks `headerRect.top <= boundaryTop + 2` so `.is-stuck` only triggers when pinned at the top edge (not when pinned at `bottom: 0`), while `useStickyHeader` stabilizes dependencies on primitive fields (`boundaryRef`, `offsetPx`, `disabled`).
  6. **Harmonized Internal Navigation Link Labels**:
     - Introduce a shared single-source-of-truth navigation list (`STUDIO_NAV_SECTIONS`, 5 items including `#top`) and derived `STUDIO_SCROLL_CUE_SECTIONS` (excluding `#top`) in `web/src/utils/constants.ts`, consumed by both `Header.tsx` (desktop `.jump-nav` + `#mobile-nav-drawer`) and `LandingView.tsx` (`.studio-scroll-cue__links`), harmonizing labels:
       - `#top`: `Studio` (Header desktop & mobile drawer)
       - `#how-to-convert`: `How to Convert` (`How to Convert ↓` in LandingView scroll cue)
       - `#formats`: `Formats` (`Formats ↓` in LandingView scroll cue)
       - `#automation`: `CLI & MCP` (`CLI & MCP ↓` in LandingView scroll cue)
       - `#faq`: `FAQ` (`FAQ ↓` in LandingView scroll cue)
     - Backed by a unified typed `STUDIO_SECTIONS` registry in `web/src/utils/constants.ts` (consumed by `Studio.tsx`, `Header.tsx`, `LandingView.tsx`, and `SeoContent.tsx` via `<SeoSection>` so anchor/title IDs and nav labels share a single source of truth).
  7. **Unified External Link Arrows, StickyScrollTable & Scrollable Code Tabs**:
     - Centralize external `↗` arrows for all text `a[target='_blank']` links in `web/src/index.scss` (`::after { content: '\00a0\2197'; }` excluding icon/pill/dropdown buttons `.star-button`, `.header-github-btn`, `.header-sponsor-btn`, `.success-sponsor-btn`, `.sponsor-action-btn`, `.sponsor-btn`, `.splash-link--icon`, `.dropdown-item`), removing duplicated literal `↗` / `&rarr;` characters in `SiteFooter.tsx`, `Header.tsx`, `SeoContent.tsx`, and `docs/FAQ.md`, while decorating external `https?://` Markdown links in `web/scripts/generate-seo-data.ts`.
     - Extract shared `useHorizontalScroll` hook (`web/src/hooks/useHorizontalScroll.ts`) and shared `@mixin scroll-nav-button`, `@mixin focus-ring`, `@mixin sticky-elevation`, `@mixin sticky-fullbleed-bar` in `web/src/styles/_mixins.scss` so directional scroll controls always reserve their own flex-flow space without overlaying or hiding content underneath.
     - Extract generic `StickyScrollTable<T>` (`web/src/components/StickyScrollTable/`) with typed column definitions (`columns`, `rows`, `getRowKey`, `ariaLabel`, `scrollLeftLabel`, `scrollRightLabel`), left/right sticky header-bar scroll buttons, and compositor-native sticky header synchronization (`--block-header-height` measured via `<SeoSection>` in `SeoContent.tsx`).
     - Wrap `DevCard` tabs in strict `HorizontalScroller` (`ariaLabel`, `prevLabel`, `nextLabel` required) with persistent `.copy-snippet-btn` and wrapped `<pre>` code blocks; require explicit `href`, `label`, `revealWhen` (`{ elementId } | { scrollY }`), and optional `footerId` on `BackToTopButton`.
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

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete external Documentation & Presentation Specialist review (`research` subagent `3199b8b3-4ffc-416b-be01-cae106fcd8fd`)
  - [x] Complete independent subagent spec review above (`90508921-1624-402d-a459-b8b7029e5c2d`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Smooth Scrolling & Sticky Architecture**
  - [x] Keep `--header-height: 48px` & `HeroStrip.scss` compact while setting `scroll-padding-top: calc(var(--header-height, 48px) + 8px)` on `html`
  - [x] Keep `h3` subsection headers sticky in `SeoContent.tsx`/`SeoContent.scss` and align `.block-header` `line-height: 1.25` (`52px` total height)
  - [x] Verify desktop `1280×720` fold and anchor scrolling in Playwright
- [x] **Render-Success Celebrations (Star & Sponsor)**
  - [x] Enhance `@mixin icon-celebrate` and add button celebration animation in `web/src/styles/_mixins.scss` (with `prefers-reduced-motion: reduce` support)
  - [x] Apply enhanced celebration styles across `StarButton.scss`, `Header.scss`, and `SuccessView.tsx` / `SuccessView.scss`
  - [x] Verify celebration class & reduced-motion behavior in unit/component tests
- [x] **Documentation Readability & Presentation (Source MD/JSON + Styles)**
  - [x] Update `README.md` (`<!-- seo:why -->` and `<!-- seo:web-studio-quickstart -->`)
  - [x] Update `docs/FAQ.md` with multi-paragraph scannable answers and automation links
  - [x] Update `docs/data/hero.json` and `docs/data/formats.json`
  - [x] Refine presentation styling in `LandingView.tsx`, `LandingView.scss`, and `SeoContent.scss` (keeping `HeroStrip.scss` compact)
  - [x] Regenerate `web/src/generated/seoDocumentation.json` and update affected unit tests (`HeroStrip.test.tsx`, `LandingView.test.tsx`, `SeoContent.test.tsx`)
- [x] **Floating Back-to-Top CTA**
  - [x] Add `BackToTopButton` component (`web/src/components/BackToTopButton/`) with native `<a href="#top">`, `#why-title` visibility trigger across desktop & mobile, footer overlap avoidance, unit tests, and Storybook story
  - [x] Mount `BackToTopButton` in `Studio.tsx` and share CTA label with `SiteFooter.tsx`
- [x] **Mobile Sticky Submit Bar (`ConfigPanel`)**
  - [x] Update `StickyCoordinator` to resolve past `display: contents` boundaries, verify top-edge sticking (`headerRect.top <= boundaryTop + 2`), and stabilize `useStickyHeader` dependencies (with unit tests in `StickyHeader.test.tsx`)
  - [x] Make `.render-actions` `position: sticky; top: var(--header-height, 48px); bottom: 0;` across `#studio` on mobile (`<= $mobile-breakpoint`) so it sticks at bottom over the form, flows naturally after `5. Metadata`, and sticks at top over `MonitorPanel` with downward `--sticky-shadow` only when top-stuck
- [x] **Harmonized Header & Workspace Jump Links**
  - [x] Add shared `STUDIO_NAV_SECTIONS` constant in `web/src/utils/constants.ts`
  - [x] Update `Header.tsx` (desktop + mobile drawer) and `LandingView.tsx` (`.studio-scroll-cue`) to consume shared harmonized labels
  - [x] Update `Header.test.tsx` and `LandingView.test.tsx`
- [x] **External Link Arrows, Sticky Table & Scrollable Code Tabs**
  - [x] Add centralized `a[target='_blank']` arrow rule in `web/src/index.scss` and remove redundant literal arrows in `SiteFooter.tsx`, `Header.tsx`, `SeoContent.tsx`, and `docs/FAQ.md`
  - [x] Extract `useHorizontalScroll` hook (`web/src/hooks/useHorizontalScroll.ts`), DRY SCSS mixins (`@mixin scroll-nav-button`, `@mixin focus-ring`, `@mixin sticky-elevation`, `@mixin sticky-fullbleed-bar`), and strict `HorizontalScroller` (`web/src/components/HorizontalScroller/`)
  - [x] Extract generic `StickyScrollTable<T>` (`web/src/components/StickyScrollTable/`) with sticky header-bar scroll arrows and `<SeoSection>` `--block-header-height` sync
  - [x] Wrap `DevCard` tabs in `HorizontalScroller` with persistent `Copy` button and wrapped `<pre>` code blocks
  - [x] Add `box-sizing: border-box` parity across `.progress-overlay`, `.renderer-monitor`, and `.monitor-wrapper`
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `README.md`, `docs/ARCHITECTURE.md` (documenting `StickyHeader` `display: contents` resolution & `BackToTopButton`), `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `web/public/llms.txt`, `package.json`, `docs/ANALYTICS.md`, and `docs/SECURITY.md`
  - [x] Ensure `npm run check:fast`, `npm run test:unit`, `npm run test:storybook:all -w web`, `npm run test:visual -w web`, `Studio.spec.tsx`, `tests/smoke.spec.ts`, and `npm run build -w web` pass
- [x] **Subagent PR, UI/UX & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent subagent UI/UX review (`99ac6607-e83b-4754-b421-446d2c6b0794`) across 16 desktop/mobile screenshots and TSX/SCSS/content diff; resolve all `🔴 Action Required` and `🟡 Recommendation` findings
  - [x] Document conditional Frontend UI/UX review requirement across `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, and `.github/pull_request_template.md`
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Automated Unit & Component Tests: `npm run test:unit` (including `generate-seo-data.test.ts`, `StickyHeader.test.tsx`, `BackToTopButton.test.tsx`, `HorizontalScroller.test.tsx`, `StickyScrollTable.test.tsx`, `DevCard.test.tsx`, `Header.test.tsx`, `LandingView.test.tsx`, `SeoContent.test.tsx`, `SiteFooter.test.tsx`)
- [x] Storybook & Visual Regression / E2E Tests: `npm run test:storybook:all -w web` (light & dark themes), `npm run test:visual -w web` (`Studio.spec.tsx`), and Playwright smoke suite (`web/tests/smoke.spec.ts`)
- [x] Build & Lint: `npm run check:fast` and `npm run build -w web`
- [x] Manual / Viewport Checks: User-verified browser previews across desktop & mobile (`BackToTopButton`, mobile bottom-then-top sticky `.render-actions`, left/right table header scroll arrows & flicker-free sticky table header, scrollable `DevCard` tabs with persistent Copy button, and centralized `target="_blank"` arrows).

## 🕵️ Subagent PR Review

_Reviewed by: Senior Frontend & WebCodecs Engineer (`79dc0120-e3c5-47e6-8939-dfdb245e6a9b`)_

### 🎯 Scope & Diff Verification

- Diff strictly matches `specs/pending/web-studio-docs-ux.md`; root workspace (`fix/324-svg-cli-csp`) untouched; zero stray debug logs.

### 🛡️ Runtime Safety, Memory & Security

- Cleanups (`scroll`/`resize` listeners, `cancelAnimationFrame`, `ResizeObserver.disconnect()`, `IntersectionObserver.disconnect()`, `copyTimeoutRef`), JSDOM/SSR guards, focus blur before `aria-hidden="true"`, zero `!important`, zero production JSX inline `style={{ ... }}`, `prefers-reduced-motion: reduce`, and `remarkRehype({ allowDangerousHtml: false })` / `rel="noopener noreferrer"` verified.

### 📝 Documentation, Security & SEO Audit

- `README.md`, `docs/FAQ.md`, `docs/data/hero.json`, `docs/data/formats.json`, `docs/ARCHITECTURE.md`, and `web/src/generated/seoDocumentation.json` synchronized cleanly.

### 🔍 Findings

- `🔴 Action Required`: None.
- `🟡 Recommendations` (all resolved in follow-up polish):
  1. Excluded `.dropdown-meta-link` from `a[target='_blank']::after` in `web/src/index.scss` to avoid duplicate arrows in `HeaderDropdown`.
  2. Removed `isMeasured` from `FormatComparisonTable` `useEffect` dependencies and switched underlying `thead` hiding from `visibility: hidden` to `opacity: 0; pointer-events: none;` so screen readers preserve `columnheader` semantics.
  3. Added mobile `scroll-padding-bottom: 5.5rem` on `html` in `web/src/index.scss` so keyboard-focused form controls clear the bottom-sticky mobile bar.
  4. Added `web/src/components/FormatComparisonTable/FormatComparisonTable.stories.tsx` per `CONTRIBUTING.md`.
- `💡 Suggestions` (also applied):
  1. Updated `DevCard` `HorizontalScroller` `contentKey` to track tab IDs/labels (`tabs.map(...).join('|')`).
  2. Updated `BackToTopButton.scss` mobile bottom offset to `max(1rem, env(safe-area-inset-bottom))`.

### 🚦 Verdict

- 🟢 Ready for Human Review (all recommendations and suggestions applied and re-verified)

## 🎨 Subagent UI/UX Review

_Reviewed by: Senior Frontend UI/UX & Accessibility Designer-Engineer (`99ac6607-e83b-4754-b421-446d2c6b0794`)_

### 🖼️ Visual, Responsive & Accessibility Assessment

- Audited 16 rendered desktop (`1280x800` light & dark) and mobile (`390x844` light) Chromium screenshots covering Landing, `Why Use SVG to Video?`, `FormatComparisonTable`, `CLI & MCP` (`DevCard`), `FAQ`, `SiteFooter`, `RenderingView`, and `SuccessView`, alongside `web/src/` SCSS/TSX and `web/scripts/generate-seo-data.ts`.

### 🔍 UI/UX Findings & Resolutions

- **Resolved `🔴 Action Required`**:
  1. **Orphaned `FormatComparisonTable` sticky header**: Removed negative `margin-bottom` from `.format-table-sticky-head` and moved `margin-top: calc(-1 * var(--format-thead-height, 0px) - 1px)` onto `.format-table-shell.is-measured .table-responsive` in `FormatComparisonTable.scss` so `#formats` unsticks cleanly above `#automation`.
  2. **Mobile sticky `h2`/`h3` overlap**: Measured each `.seo-block > .block-header` via `ResizeObserver` into `--block-header-height` in `SeoContent.tsx` and consumed `var(--block-header-height, 52px)` on `.automation-subblock__header` and `.faq-category-title` in `SeoContent.scss`.
  3. **`8px` `.site-header` / `--header-height` sticky clipping**: Tightened `.site-header__bar` vertical padding (`0.375rem`) with `min-height: calc(var(--header-height, 48px) - 1px)` in `Header.scss` so `.site-header` aligns cleanly at `48px` on desktop and mobile.
- **Resolved `🟡 Recommendations`**:
  1. Compacted desktop `BackToTopButton` (`right: 1rem; bottom: 1rem;`) so it clears `.copy-snippet-btn` and rendered mobile (`<= $mobile-breakpoint`) as a compact `40x40` circular `↑` button (`aria-label` preserved).
  2. Decorated `https?://` Markdown links with `target="_blank" rel="noopener noreferrer"` in `web/scripts/generate-seo-data.ts` (`renderHtml`), added test coverage in `generate-seo-data.test.ts`, and removed duplicate literal `↗` characters from `docs/FAQ.md`.
  3. Reduced `.sample-card` shadow to `var(--shadow-sm)`, tightened `.sample-preview` height to `120px`, and expanded `.carousel-track` padding (`4px 4px 10px`) to eliminate shadow clipping (`Carousel.scss`, `SampleCard.scss`).
  4. Added vertical/horizontal focus clearance on `.horizontal-scroller__track` (`padding: 3px 2px`) and inset `:focus-visible` outlines (`outline-offset: -2px`) on `.dev-tab-btn` and `.dev-snippet` (`HorizontalScroller.scss`, `DevCard.scss`).
- **Non-blocking `💡 Suggestions` noted**: Subtle horizontal scroll fade masks (`FormatComparisonTable`, `HorizontalScroller`), dark-mode checkerboard token polish, `SuccessPreview` fit-content width, and disabled primary button contrast tokens.

### 🚦 UI/UX Verdict

- 🟢 Approved (re-inspected on recaptured desktop & mobile screenshots; all `🔴` and `🟡` items verified fixed)

## 📝 Change Log

- _2026-12-26: PR #356 approved by developer; fixed carousel snap-to-zero horizontal padding, bumped version to `0.52.0`, and archived spec to `specs/completed/web-studio-docs-ux.md`._
