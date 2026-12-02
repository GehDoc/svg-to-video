# Spec: Mobile Studio Preview, Navigation & Success View Support Polish

**GitHub Issue**: N/A (not linked to an issue)
**Status**: 🟠 Pending

## 🎯 Objective

Fix the transparent checkerboard preview in Web Studio (matching desktop on mobile in Live Monitor and adding checkerboard support to `SuccessView` on both desktop and mobile), scroll mobile users back to `1. Source` when clicking **Back to Studio**, and polish the `SuccessView` support bar with cohesive GitHub Star & Sponsor actions plus a one-shot celebratory icon animation on export completion.

## 🛠 Technical Strategy

- **Core Technologies**: React 19, TypeScript, SCSS, Next.js static Web Studio
- **Architecture**: Client-side Web Studio components (`Studio.tsx`, `Header.tsx`, `ConfigPanel.tsx`, `SvgRenderer`, `SuccessView.tsx`, `StarButton.tsx`) and shared analytics schema (`shared/analytics-schema.ts`)
- **Key Dependencies**: `react-icons/fa`, existing `StarButton` component, `useStudioState`
- **Root Cause & Design Findings**:
  1. **Transparent Preview Checkerboard Background (`SvgRenderer` + `SuccessView`)**:
     - **Why mobile Live Monitor stays white**: On mobile (`<= 1024px`), `MonitorPanel.scss` sets `height: auto`, while `RenderingView.scss` keeps `height: 100%` and `.monitor-wrapper { flex: 1; min-height: 0; }` (`flex-basis: 0%`), and `SvgRenderer.scss` sets `height: 100%` on `.renderer-monitor` and `.monitor-viewport` (without `overflow: hidden` on `.monitor-viewport`). In Firefox / Gecko (and flex percentage resolution inside `auto`-height column containers), `.monitor-viewport` resolves to `0px` or collapses behind the overflowing `iframe`, exposing `.renderer-monitor`'s `background: var(--bg)` (white in light mode). Additionally, `web/src/components/SvgRenderer/renderer.html` lacks `color-scheme: light dark`, which causes browsers in dark mode to paint an opaque white canvas behind the `<iframe>`. And `iframe` inline `height: dimensions.height` with `maxHeight: '100%'` stretches non-square or large SVGs on mobile.
     - **Fix**:
       - Extract a reusable `@mixin checkerboard-bg` in `web/src/styles/_mixins.scss` (`repeating-conic-gradient(#ccc 0% 25%, #fff 0% 50%)` at `20px 20px`).
       - Move checkerboard styling out of inline `style` in `SvgRenderer/index.tsx` into `SvgRenderer.scss` (`.monitor-viewport--transparent` using `@include checkerboard-bg`), pass user background color cleanly via CSS variable/class, and add `<meta name="color-scheme" content="light dark" />` + `color-scheme: light dark;` to `renderer.html`.
       - Fix mobile `RenderingView.scss` (`height: auto; overflow: visible;` under `@media (max-width: $mobile-breakpoint)`, `flex: none` on `.monitor-wrapper`) and `SvgRenderer.scss` (explicit mobile `min-height` / flex sizing on `.renderer-monitor` and `.monitor-viewport`, plus proper `aspect-ratio` responsive sizing on `iframe` so it matches desktop checkerboard framing on mobile).
       - Apply `@include checkerboard-bg` to `.success-preview--transparent` in `SuccessView.scss` / `SuccessView.tsx` when `isTransparent` is `true`, so both desktop and mobile show the checkerboard behind transparent exported GIFs, aPNGs, and WebMs.
  2. **Mobile "Back to Studio" Scroll Navigation**:
     - On mobile (`<= 1024px`, `$mobile-breakpoint`), `.studio-layout` stacks `ConfigPanel` above `MonitorPanel`. Clicking **Back to Studio** clears `renderedUrl` in `Studio.tsx` (`handleBack`), leaving mobile users scrolled down at `MonitorPanel`.
     - Add `id="studio-source"` to the `"1. Source"` `<section>` in `ConfigPanel.tsx` and, in `Studio.tsx`'s `handleBack`, when `window.matchMedia('(max-width: 1024px)').matches`, smoothly scroll `#studio-source` into view (`scrollIntoView({ behavior: 'smooth', block: 'start' })`), respecting `html { scroll-padding-top: var(--header-height, 48px) }`.
  3. **Success View Support Bar (Sponsor + GitHub Star) & One-Shot Celebration Animation**:
     - Redesign `.success-support` in `SuccessView.tsx` and `SuccessView.scss` from plain unstyled text/link into a clean, responsive (`flex-wrap: wrap`) support strip matching `Header` and `SeoContent`: a short prompt (`Enjoying SVG to Video?`) paired with `<StarButton size="small" location="success-view" />` and a styled Sponsor pill (`<FaHeart /> Sponsor on GitHub ↗`) using `--sponsor-*` tokens.
     - Add `'success-view'` to `ClickStarEventProperties['location']` in `shared/analytics-schema.ts` and `StarButtonProps['location']` in `web/src/components/StarButton/StarButton.tsx`.
     - Pass `isRenderSuccess={!!renderedUrl}` (or celebration trigger prop) from `Studio.tsx` to `Header.tsx` (and `StarButton`), triggering a subtle **one-shot** celebratory animation (`animation-iteration-count: 1`, gentle scale/pop pulse) on the **Heart** and **Star** icons in both the fixed top `Header` bar and `SuccessView`'s support bar right when a render completes, disabled under `@media (prefers-reduced-motion: reduce)`.
- **UI, Interaction & Motion Budget**:
  - Layout stability: Keep `SuccessView` compact on desktop (`studio-viewport-fold`) and ensure `.success-actions` / `.success-support` wrap cleanly on narrow mobile screens.
  - Motion constraints: Keep hover states strictly free of unprompted `translateY`/`scale` bumps; the one-shot Heart/Star icon animation runs only once upon export completion (`renderedUrl` transition) and respects `prefers-reduced-motion: reduce`.
  - CSS hygiene: Zero new `!important`; use semantic design tokens from `web/src/index.scss` (`--sponsor*`, `--star*`, `--border`, `--panel`, `--text-muted`) and shared `@mixin checkerboard-bg`.

## ✅ Task List

- [ ] **Infrastructure & Setup**
  - [ ] Create branch `feat/mobile-studio-fixes`, commit initial spec, push, and open PR
- [ ] **Core Logic & State Management**
  - [ ] Extend `ClickStarEventProperties['location']` in `shared/analytics-schema.ts` and `StarButtonProps['location']` in `web/src/components/StarButton/StarButton.tsx` with `'success-view'`
  - [ ] Add `id="studio-source"` to the `1. Source` section in `ConfigPanel.tsx` and update `Studio.tsx` `handleBack` to scroll `#studio-source` into view on mobile (`<= 1024px`)
  - [ ] Wire `isRenderSuccess` / celebration state from `Studio.tsx` to `Header.tsx` and `StarButton` for the one-shot icon animation
- [ ] **UI & Styling Integration**
  - [ ] Add `@mixin checkerboard-bg` (and one-shot `@keyframes` helper if shared) in `web/src/styles/_mixins.scss`
  - [ ] Add `color-scheme: light dark` (`<meta>` and CSS) to `web/src/components/SvgRenderer/renderer.html`
  - [ ] Refactor `SvgRenderer/index.tsx`, `SvgRenderer.scss`, and `RenderingView.scss` to fix mobile checkerboard layout/aspect-ratio and remove static inline styles
  - [ ] Add `.success-preview--transparent` checkerboard styling to `SuccessView.tsx` / `SuccessView.scss` for desktop and mobile
  - [ ] Redesign `.success-support` in `SuccessView.tsx` / `SuccessView.scss` with `<StarButton size="small" location="success-view" />`, styled GitHub Sponsor pill, and one-shot celebratory Heart/Star icon animations (plus `Header.scss` / `StarButton.scss`, respecting `prefers-reduced-motion`)
  - [ ] Update `SuccessView.test.tsx`, `Studio.spec.tsx`, `Header.test.tsx`, and add Playwright mobile/desktop regression tests (Live Monitor & SuccessView checkerboard, Back to Studio scroll to `1. Source`)
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update `docs/ANALYTICS.md` to document `'success-view'` location for `click-star`
  - [ ] Audit `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] CSS hygiene verified (zero new `!important`, semantic variables from `index.scss`)
  - [ ] UI stability & motion verified (no unprompted hover transforms, `prefers-reduced-motion` respected)
  - [ ] Verification tests passing cleanly (`npm run check:fast`, unit tests, and Playwright E2E)

## 🧪 Verification Plan

- [ ] Automated Unit & Component Tests: `npm run test:unit`
- [ ] E2E Browser Verification: Playwright mobile (`375x667`) + desktop (`1280x800`) checks verifying:
  - Checkerboard rendered in `.monitor-viewport` (Live Monitor) and `.success-preview` (`SuccessView`) when `isTransparent` is true on both desktop and mobile
  - Clicking **Back to Studio** on mobile scrolls `#studio-source` (`1. Source`) into the visible viewport below the fixed header
  - `SuccessView` renders both the GitHub Star button and Sponsor button cleanly on mobile and desktop, and one-shot celebratory class is applied on success
- [ ] Build & Lint: `npm run check:fast` (`lint`, `format`, `type-check`) and `npm run build -w web`

## 📝 Change Log

- _2026-12-02: Initial spec created by Antigravity._
- _2026-12-02: Updated spec to include `SuccessView` checkerboard on desktop & mobile, Firefox mobile flex-height root cause, and one-shot Heart/Star success celebration animations._
