# Spec: 327 - Improve Bake & Clean SVG Fidelity, CLI SVG Sizing, and CSS Duration Parsing

**GitHub Issue**: [#327](https://github.com/GehDoc/svg-to-video/issues/327)
**Status**: 🟢 Completed

## 🎯 Objective

Improve Web Studio's Bake & Clean SVG capture fidelity (optimal CSS properties, `@font-face` preservation, `animateColor` stripping, common SMIL `animVal`/`animateMotion` snapshotting, and non-blocking Web Studio warnings), fix `SvgCLIStrategy` CSS root/nested sizing, and harden `analyzeSvgAnimation` CSS duration parsing against nested at-rules and `var(--*)` custom properties—validating every rendering/input fix with a minimal animation test that would fail to capture accurately without the fix.

## 🛠 Technical Strategy

- **Core Technologies**: Sandboxed SVG `<iframe>` (`SvgRenderer` / `SvgEngine`), SVG2 DOM `animVal` / `getCTM` / `getComputedStyle`, Puppeteer (`SvgCLIStrategy`), linear brace/string/comment-aware CSS parsing (`shared/cssUtils.ts`, `shared/analyzeSvgAnimation.ts`), React/Vitest/Playwright.
- **Architecture**:
  1. **Web Studio Bake & Clean Fidelity (`web/src/components/SvgRenderer/renderer.ts`, `renderer.html`, `SvgEngine.ts`, `shared/cssUtils.ts`)**:
     - Expand `OPTIMAL_PROPS` with `'transform-box'`, `'translate'`, `'rotate'`, `'scale'`, `'vector-effect'`, `'paint-order'`, `'marker-start'`, `'marker-mid'`, `'marker-end'`, and `'d'`. This captures CSS-animated `d` and the individual transform and SVG styling properties in `optimal` mode. `d` is skipped when its computed value is `'none'`, so non-path nodes don't get a `d: none` style.
     - Add `'animateColor'` to `STRIPPED_TAGS` (matching `shared/analyzeSvgAnimation.ts`).
     - Extract and preserve `@font-face { ... }` rules via a linear-time brace/string/comment-aware helper `extractSafeFontFaceRules(cssText)` in `shared/cssUtils.ts`, passed into `getRendererScript` like `parsePixelDimension`:
       - **100% self-contained for `.toString()` serialization** (no module-scoped constants or helpers; the safe font `data:` regex is inlined), verified by a `new Function(...)` isolation unit test. All 7 direct `getRendererScript(...)` call sites in `SvgEngine.test.ts` are updated with the new argument.
       - Collects `@font-face` blocks from **all** `<style>` tags (including inside `<defs>` and `@media`) **before** Step 4 strips `<style>`, then injects one sanitized SVG-namespace `<style>` **after** Step 4.
       - Splits `src:` candidates by comma, aware of quotes and parentheses. Keeps only `local(...)` and safe font `data:` URIs, drops unsafe candidates without leaving dangling commas, and drops a rule only when no safe `src` remains.
       - Allowlists descriptors (`font-family`, `src`, `font-style`, `font-weight`, `font-stretch`, `unicode-range`, `font-display`, `font-variation-settings`, `font-feature-settings`, `size-adjust`, `ascent-override`, `descent-override`, `line-gap-override`) and strips `<`/`>` as defense-in-depth.
     - Snapshot SMIL `animVal` attributes and `<animateMotion>` transforms from live SVG elements onto `cloneElement` during Bake. This runs only when the SVG contains SMIL tags, so non-SMIL SVGs pay nothing extra:
       - **Only SMIL-targeted `(element, attributeName)` pairs are snapshotted.** They are resolved from `<animate>` / `<set>` / `<animateTransform>` nodes via `animEl.targetElement`, falling back to `href` / `xlink:href` `#id` and then `parentElement`. Untargeted attributes are never rewritten.
       - Each attribute is read with the matching Web IDL type:
         - `points` → `.animatedPoints` (`SVGPointList`).
         - `viewBox` → `viewBox.animVal`, written only if `width > 0 && height > 0`, so the fallback `viewBox` built at `renderer.ts:354-368` is preserved.
         - `gradientTransform` / `patternTransform` / `transform` → read-only `SVGTransformList.animVal`. Multiply each `getItem(i).matrix` into a `DOMMatrix` and write it as `matrix(...)`; never call `.consolidate()`; skip when `numberOfItems === 0`.
         - `SVGAnimatedLengthList` (`<text>`/`<tspan>` `x`/`y`/`dx`/`dy`) → join each `getItem(i).valueAsString`.
         - `SVGAnimatedLength` (`cx`, `cy`, `r`, `rx`, `ry`, `x`, `y`, `width`, `height`, `x1`, `y1`, `x2`, `y2`, `fx`, `fy`, `fr`, `markerWidth`, `markerHeight`, `refX`, `refY`, `<textPath startOffset>`) → `animVal.valueAsString`.
         - `SVGAnimatedNumber` (`<stop offset>`, `<feOffset dx/dy>`, `pathLength`) → `number`, skipping `pathLength` when it is unset or `0`.
         - `<feGaussianBlur stdDeviation>` → `stdDeviationX` / `stdDeviationY` `.animVal`.
         - `d` → computed CSS `d: path(...)`.
       - **`<animateMotion>` targets** are resolved via `targetElement` / `href` / `<mpath>`-aware fallback. Write the relative CTM (`parent.getCTM().inverse().multiply(el.getCTM())`) to `cloneElement.style.transform`, and in the same step:
         - reset `transform-origin: 0px 0px` and `transform-box: view-box`, because the CTM already includes the origin;
         - clear `translate` / `rotate` / `scale` and remove the `transform` attribute, so transforms are never applied twice.
       - Guards for `<animateMotion>`: target and parent must both be `SVGGraphicsElement`, both CTMs must be non-null, and the parent CTM must be invertible (determinant check plus `try/catch`). If any check fails, the element keeps its baked computed style.
     - Scope `web/src/components/SvgRenderer/renderer.html` root sizing rule from `svg` to `#svg-container > svg` so nested `<svg>` elements inside `<foreignObject>` or nested `<svg>` tags are not stretched to 100%.
  2. **Non-Blocking Web Studio Input/SMIL Warnings (`shared/analyzeSvgAnimation.ts`, `web/src/hooks/useStudioState.ts`, `web/src/components/Studio.tsx`, `web/src/components/ConfigPanel.tsx`)**:
     - Add a pure helper `detectUnsupportedWebSmilAttributes(svgContent, parserOverride?)` in `shared/analyzeSvgAnimation.ts`. It identifies SMIL elements that Web Studio cannot capture: `<animateColor>`, and `<animate>`/`<set>` targeting non-CSS XML attributes outside the snapshotted or CSS-baked set. Warnings are deduplicated per tag/attribute.
     - Web Studio shows these as a clear, non-blocking warning, combined with `validation.warnings` (e.g. `<script>` / inline event handlers):
       - The helper is called only from Web Studio (`Studio.tsx`) for `'svg'` inputs. `SvgInputProvider` stays unchanged, so CLI/MCP (which render SMIL natively via Chromium) are unaffected.
       - `validation.warnings` are kept even when `probe()` throws.
       - Warnings render inside the scrollable `1. Source` section with `role="status"`, never inside `.render-actions`, so the Export button doesn't move.
  3. **CLI SVG CSS Sizing (`src/inputs/SvgCLIStrategy.ts`)**:
     - Update `page.addStyleTag` CSS:
       - Remove the global `* { margin: 0; padding: 0; box-sizing: border-box; }` rule, which clobbers HTML inside `<foreignObject>`.
       - Size `html, body` explicitly (`margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;`).
       - Scope `width: 100%; height: 100%; display: block;` strictly to the root `<svg>` (`body > svg, :root > svg`).
     - This keeps the intended dimensions for standards-mode documents and for nested `<svg>` elements, including inside `<foreignObject>`. Verified locally: under the current rule, a `30x30` `<svg>` inside `<foreignObject>` renders at `200x200`; with the scoped rule it renders at the correct `60x60` (2x viewport scale).
  4. **Hardened CSS Duration Parsing (`shared/analyzeSvgAnimation.ts`)**:
     - Replace the flat `.match(/[^{}]+\{[^{}]+\}/g)` regex with a linear-time ($O(N)$) comment-, string-, and brace-aware CSS block parser that:
       - Skips `@keyframes`, `@-webkit-keyframes`, `@font-face`, `@page`, and `@property` bodies.
       - Recurses into conditional/grouping at-rules (`@media`, `@supports`, `@layer`, `@container`, `@scope`) and nested CSS rule blocks while parsing each block's own declarations independently.
       - Splits declarations on `;` only at quote/paren depth `0` (so `url("data:...;...")` stays intact) and on the first `:` (`indexOf(':')`).
       - Resolves `--custom-property` references (`var(--name)` / `var(--name, fallback)`), checking block-local / inline `style` bindings first and then global ones. **Anti-amplification caps:** `MAX_VAR_DEPTH = 8`, a cycle `Set` (a cycle falls back to the `var()` fallback), at most `MAX_VAR_EXPANSIONS = 64` substitutions per declaration, and an expanded length of at most `MAX_RESOLVED_VALUE_LENGTH = 8192`. When a cap is hit, the declaration is skipped.
       - Enhances `extractTimes` to match leading-dot durations like `.5s`. Negative delays (`-0.5s`, `-.5s`) do not add to duration, and `2step` / `foo2s` do not match.
- **State Architecture & Source of Truth**:
  - Store `sourceWarnings: string[]` inside `StudioSourceState` (`DEFAULT_SOURCE_STATE.sourceWarnings = Object.freeze([])` in `web/src/types/studio.ts`) and clear/replace it atomically inside `studioReducer` (`RESET_STUDIO`, `LOAD_SOURCE`, `LOAD_SAMPLE`). Keep `DEFAULT_STUDIO_CONFIG.captureMethod` unchanged (`'high-fidelity'`).
- **UI, Interaction & Motion Budget**:
  - Non-blocking warning notices render inside `ConfigPanel.tsx` using semantic design tokens (`--warning-text`, `--warning-border`, `--panel`, `--border`) from `web/src/index.scss` with zero `!important`, zero inline styles, and zero hover transform animations. Export button remains enabled (`disabled` is never triggered by warnings).
- **Security & Trust Boundaries**:
  - `@font-face` preservation strictly filters `url(...)` directives to `SAFE_FONT_DATA_URI_RE` (`data:font/...;base64,...` / `data:application/...font...`) and `local(...)`, rejecting `http:`, `https:`, `file:`, `javascript:`, and `data:image/svg+xml` URLs, and re-serializes text via `SVGStyleElement.textContent` + `XMLSerializer` so `</style>` breakout is impossible.
  - Linear-time CSS scanners (`extractSafeFontFaceRules`, CSS rule block parser, `var()` substitution with depth/cycle cap) avoid ReDoS backtracking on untrusted `<style>` blocks.
  - `SvgCLIStrategy` keeps `page.setRequestInterception(true)` and `style.setProperty` without CSS string interpolation.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack Architect & Senior WebCodecs/SVG Renderer Reviewer (`b291675e-6ede-44ff-a45d-aa9c41d85abb`)_

### 🎯 Architecture & Strategy Assessment

- The architecture fits the shared-contract and sandboxing model: pure helpers live in `shared/`, SVG stays isolated in the sandboxed iframe, CLI request interception is kept, and `sourceWarnings` are reducer-owned and shown without layout shift.
- Risks found: SVG2 DOM `animVal` API mismatches, an `<animateMotion>` `transform-origin` / CTM interaction, `.toString()` serialization constraints, and a CSS `var()` fan-out amplification vector.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **SVG2 `animVal` API mismatches**: `.animatedPoints` for points, read-only `SVGTransformList` (no `.consolidate()`), `SVGLengthList` vs `SVGLength` vs `number` dispatch, `pathLength=0`, and `viewBox` clobbering the fallback. → **Resolved**: snapshot only SMIL-targeted pairs, with explicit Web IDL dispatch.
- 🔴 **`<animateMotion>` `transform-origin` double-shift and singular/null CTM**. → **Resolved**: reset origin and transform-box, clear individual transforms, and guard on `SVGGraphicsElement`, non-null CTMs and invertibility.
- 🔴 **`var()` Billion-Laughs amplification**. → **Resolved**: `MAX_VAR_EXPANSIONS = 64` and `MAX_RESOLVED_VALUE_LENGTH = 8192`, in addition to depth and cycle caps.
- 🔴 **`extractSafeFontFaceRules` must be self-contained for `.toString()`, and `SvgEngine.test.ts` call sites need updating**. → **Resolved**: inlined regex, `new Function` isolation test, and all 7 call sites updated.
- 🟡 Multi-candidate `src:` sanitization, a descriptor allowlist, collecting from all `<style>` tags and injecting after Clean. → **Adopted**.
- 🟡 Skip `d: none`; split declarations at depth 0; handle negative delays; local + global `var()` scopes. → **Adopted**.
- 🟡 Keep probe/validation warnings, deduplicate, show in the Source section (no CLS), and note the `StrippedTagsAnimation` snapshot change. → **Adopted**.
- 🟡 Remove the global `*` reset in `SvgCLIStrategy` and assert the scoped selectors in tests. → **Adopted**.
- 💡 Avoid parsing the same SVG multiple times; centralize the safe font regex (note `font/collection` parity); assert at `t=0` and a midpoint. → Midpoint assertions **adopted**; the other two left optional.

### 🚦 Verdict

- 🟡 Approved with Recommendations (all 🔴 Blockers resolved in this revision)

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Create initial PR on GitHub and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Shared CSS & Duration Analysis Hardening**
  - [x] Implement linear-time `extractSafeFontFaceRules` in `shared/cssUtils.ts` with safe font `data:` URI / `local()` filtering and unit tests
  - [x] Replace flat regex in `shared/analyzeSvgAnimation.ts` with linear-time brace/comment/string-aware CSS block & `var(--*)` resolver, plus `detectUnsupportedWebSmilAttributes`, and add unit tests (including nested `@media`/`@keyframes`/CSS nesting/`var(--dur)`/`.5s`)
- [x] **Web Studio Bake & Clean Fidelity & Warnings**
  - [x] Update `OPTIMAL_PROPS` and `STRIPPED_TAGS` (`animateColor`) in `web/src/components/SvgRenderer/renderer.ts`
  - [x] Preserve sanitized `@font-face` rules when stripping `<style>` in Clean (`renderer.ts`, `SvgEngine.ts`)
  - [x] Implement SMIL `animVal` & `<animateMotion>` CTM snapshotting in `renderer.ts` and update `renderer.html` (`#svg-container > svg`)
  - [x] Wire `sourceWarnings` (from `provider.probe()` + `detectUnsupportedWebSmilAttributes`) into `DEFAULT_SOURCE_STATE`, `useStudioState`, `Studio.tsx`, and non-blocking warning UI in `ConfigPanel.tsx` / `ConfigPanel.scss` (with unit tests)
- [x] **CLI SVG Sizing Fix**
  - [x] Update `src/inputs/SvgCLIStrategy.ts` CSS to size `html, body` (`100%`, `overflow: hidden`) and target only root `<svg>` (`body > svg, :root > svg`), updating unit tests in `src/inputs/registry.test.ts`
- [x] **Per-Feature Animation Validation Tests (Must Fail Without Fix)**
  - [x] Add minimal animation E2E / visual tests validating each fix:
    1. `optimal` mode CSS individual transforms + `transform-box: fill-box` + `vector-effect` / `paint-order` / `marker-end` animation
    2. `@font-face` embedded base64 font animation preserved through Clean
    3. Non-CSS SMIL `animVal` animations (`points`, `viewBox`, `d`, `gradientTransform`, `<stop offset>`, `<feGaussianBlur stdDeviation>`, `<textPath startOffset>`, `<animateMotion>`) + `<animateColor>` stripping + non-blocking Web Studio warning for unsupported non-CSS SMIL attributes
    4. CLI SVG animation with `<!DOCTYPE>` / `html, body` height & nested `<svg>` inside `<foreignObject>`
    5. Nested `@media` / `@keyframes` / `var(--dur)` CSS animation duration auto-detection in CLI/probe
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `docs/ARCHITECTURE.md` (Bake & Clean `@font-face` preservation, SMIL `animVal`/`animateMotion` snapshotting, and `OPTIMAL_PROPS` updates)
  - [x] Audit `docs/SECURITY.md` (Verify `@font-face` URI allowlist & `SvgCLIStrategy` claims match implementation)
  - [x] Audit `README.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json` (confirm whether copy changes are needed; no new formats/surfaces added)
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] State atomicity verified (`DEFAULT_SOURCE_STATE.sourceWarnings`, reducer-owned updates)
  - [x] CSS hygiene verified (zero `!important`, semantic variables from `index.scss`)
  - [x] UI stability & motion verified (no layout shifting, non-blocking warning, no hover transforms)
  - [x] Verification tests passing cleanly
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review(s) below (split CLI/Core and Web Studio auditors)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (if needed)
  - [ ] Draft updated Docker Hub Short Description & Overview Markdown (if needed)
  - [ ] Audit/sync HuggingFace Space README & Python app (if needed)

## 🧪 Verification Plan

- [x] Unit Tests: `npm run test:unit` (covers `shared/cssUtils`, `shared/analyzeSvgAnimation`, `SvgEngine`, `ConfigPanel`, `src/inputs/registry.test.ts`)
- [x] Visual Regression Tests: `npm run test:visual -w web` (including updated/new `SvgRenderer` animation capture assertions). Note: the `StrippedTagsAnimation` midway snapshot (`SvgRenderer.spec.tsx:137-156`) intentionally changed as the `<animateMotion>` circle now moves from `(49.5, 149.4)` to `(274.5, 149.4)` instead of staying frozen at `(5.8, 5.6)`.
- [x] Each per-feature animation test asserts pixels at **both** `t=0` and a midpoint, and was confirmed to fail against `main` when implementation files were temporarily reverted.
- [x] Web Studio E2E Tests: `npm run test:web -w web` (including pixel-verified minimal animations for `optimal` props, `@font-face`, SMIL `animVal`/`animateMotion`, and non-blocking warning behavior)
- [x] CLI Integration Tests: `npm run test:cli` (including pixel-verified CLI animation with nested `<svg>` / `<!DOCTYPE>` sizing and nested CSS `@media`/`var(--dur)` auto-duration)
- [x] Build, Lint, Format & Type-Check: `npm run check:fast`, `npm run build`, `npm run build -w web`, `npm run test:pack`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect & Senior WebCodecs/SVG Renderer Reviewer (`59325525-e4c9-4223-accb-8db2040329dc`); Re-verified after fixes by Independent PR & Security Re-Reviewer (`2c99649f-a9ea-48b4-ad67-d31ff04d3198`) and post-refactor PR & Refactor Re-Reviewer (`57a89b10-cbe0-4957-a22e-bad25564ed9a`)_

### 🎯 Scope & Diff Verification

- Scope matches Issue #327 across `shared/cssUtils.ts`, `shared/analyzeSvgAnimation.ts`, `web/src/components/SvgRenderer/{renderer.ts,renderer.html,SvgEngine.ts}`, `web/src/{types/studio.ts,hooks/useStudioState.ts,components/Studio.tsx,components/ConfigPanel.tsx,components/ConfigPanel.scss}`, `src/inputs/SvgCLIStrategy.ts`, tests, and docs. Zero debug logs remain.
- Stray `web/next-env.d.ts` diff created by `next build` was reverted (`git status` clean).

### 🛡️ Runtime Safety, Memory & Security

- `extractSafeFontFaceRules` is 100% self-contained for `.toString()` serialization (verified via `new Function(...)` tests), extracts `@font-face` blocks once per SVG load (`loadSvgIntoContainer`), and enforces allowlisted descriptors + `local(...)` / base64 font `data:` URIs.
- SMIL `animVal` snapshotting runs only when SMIL nodes exist, resolves targets via lazy `O(1)` ID map, dispatches by SVG2 Web IDL type, clears `!important` priorities before setting `<animateMotion>` CTMs + view-box origin, and checks `Object.prototype.hasOwnProperty.call(...)` on attribute lookup maps.
- `sourceWarnings` is reducer-owned (`DEFAULT_SOURCE_STATE`), rendered inside `#studio-source` with bounded scroll/wrap CSS (`zero !important`, semantic tokens, no hover transforms), and never blocks export.

### 📝 Documentation, Security & SEO Audit

- `docs/ARCHITECTURE.md` and `docs/SECURITY.md` accurately match the final implementation and bounds. No new output formats, CLI flags, or dependencies were introduced (`README.md`, `package.json`, `mcp.json`, SEO layout unaffected).

### 🔍 Findings

- `🔴 Action Required` _(initial review)_: Revert stray `web/next-env.d.ts` diff → **Resolved** (`git checkout -- web/next-env.d.ts`).
- `🟡 Recommendations` _(resolved)_: Cleared `!important` before `<animateMotion>` style assignment; merged `validation.warnings` + `probeResult.warnings` defensively in `Studio.tsx`; added `vector-effect: non-scaling-stroke` assertion in `web/tests/svg-fidelity.spec.ts` and midpoint fill assertion in `tests/cli.spec.ts`. (Font `data:` MIME parity between `extractSafeFontFaceRules` and `LottieInputProvider.SAFE_FONT_DATA_URI_RE` left as optional follow-up.)

### 🚦 Verdict

- **🟢 Ready for Human Review** (verified on final diff by `2c99649f-a9ea-48b4-ad67-d31ff04d3198`)

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditors — CLI/Core (`84ff9236-f4cf-47f1-b28f-86042a2707cd`) & Web Studio (`8526d918-824f-40a5-889d-85249d3996e5`); Re-verified after fixes by Independent PR & Security Re-Reviewer (`2c99649f-a9ea-48b4-ad67-d31ff04d3198`)_

### 🧭 Trust Boundary & Surface Assessment

- **CLI / Core / Shared Parsers**: `SvgCLIStrategy.ts` preserves `setRequestInterception(true)` and `style.setProperty` without CSS interpolation. `shared/analyzeSvgAnimation.ts` and `shared/cssUtils.ts` enforce linear-time parsing and anti-amplification bounds over untrusted `<style>` and SMIL inputs.
- **Web Studio**: `SvgRenderer` continues isolating untrusted SVGs in `<iframe sandbox="allow-scripts">` with strict `origin`/`source` checks, XML-escaped `<style>` re-injection, and bounded `sourceWarnings` UI rendering.

### 🔍 Security Findings & Resolutions

- **CLI / MCP / Core (`84ff9236-f4cf-47f1-b28f-86042a2707cd`)**:
  - `🔴 High — O(N³) ReDoS in extractSafeFontFaceRules (safeLocalRe / safeFormatRe)`: **Resolved** via non-overlapping character classes and linear `sanitizeFormatClauses` scanner (`50,000`-space regression test in `shared/cssUtils.test.ts`).
  - `🔴 High — CSS rule breakout via unescaped newlines in quoted local()`: **Resolved** by rejecting `[\r\n\f\0]` in `local(...)` / descriptor values, tightening quoted `local()` regexes, and terminating strings on `\n`/`\r`/`\f` per CSS Syntax Level 3 across scanners (`shared/cssUtils.test.ts` regression tests).
  - `🟠 Medium — O(rules × huge_var) amplification in resolveCssVars`: **Resolved** by checking `value.length > MAX_RESOLVED_VALUE_LENGTH` before `.toLowerCase()` and restricting `resolveCssVars` to timing properties (`shared/analyzeSvgAnimation.test.ts` regression test).
  - `🟡 Low`: Guarded `lcmMs === 0` division in `analyzeSvgAnimation`; aligned `docs/SECURITY.md` claims.
- **Web Studio (`8526d918-824f-40a5-889d-85249d3996e5`)**:
  - `🔴 High — O(N³) ReDoS in extractSafeFontFaceRules`: **Resolved** (same fix as above).
  - `🟠 Medium — Unbounded sourceWarnings count, attributeName length & UI spoofing`: **Resolved** by sanitizing `attrName` to `[A-Za-z0-9_.:-]`, truncating at 64 chars, capping warnings at 12 + summary, using index React keys, and bounding `.source-warnings` (`max-height: 9rem; overflow-y: auto; overflow-wrap: anywhere`).
  - `🟠 Medium — O(S × N) SMIL target lookup DoS in resolveSmilTarget`: **Resolved** via lazy `Map<string, Element>` indexing in `renderer.ts`.
  - `🟡 Low`: Replaced full-string `.toLowerCase()` in `extractSafeFontFaceRules` with `startsWithAsciiInsensitive` (eliminating Unicode `İ` offset drift); cached sanitized `@font-face` rules per SVG load with global `64`-rule / `16 MiB` caps; guarded `CANONICAL_LENGTH_ATTRS` with `Object.prototype.hasOwnProperty.call`.

### 🚦 Security Verdict

- **🟢 Approved** (all `🔴` and `🟠` findings resolved and re-verified on final diff by `2c99649f-a9ea-48b4-ad67-d31ff04d3198`)

## 📝 Change Log

- _2026-12-18: Initial spec drafted for Issue #327._
- _2026-12-18: Resolved 4 subagent review blockers (targeted SVG2 `animVal` dispatch, `<animateMotion>` origin/CTM guards, `var()` expansion caps, self-contained font-face helper) and adopted recommendations._
- _2026-12-20: Implemented all fixes, per-feature failing-on-main animation tests (`web/tests/svg-fidelity.spec.ts`, `tests/cli.spec.ts`), docs updates, and resolved all PR & adversarial security review findings._
- _2026-12-20: Addressed PR #332 review refactors: moved pure CSS helpers to `shared/cssUtils.ts`, extracted `rendererHelpers.ts` and `scriptBuilder.ts`, migrated new PR SVG test inputs to `tests/fixtures/` (`#333` opened for legacy tests, `#334` opened for AST parser evaluation), kept `captureMethod: 'high-fidelity'` default, and re-verified (`57a89b10-cbe0-4957-a22e-bad25564ed9a` → `🟢 Ready for Human Review`)._
- _2026-12-20: Approved by human reviewer; bumped version to `0.49.8` and archived spec to `specs/completed/`._
