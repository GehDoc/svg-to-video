# Spec: 333 - Migrate Inline Test & Story Payloads to Shared Fixtures and Establish Golden Rule

**GitHub Issue**: [#333](https://github.com/GehDoc/svg-to-video/issues/333)
**Status**: 🟠 Pending

## 🎯 Objective

Eliminate multi-line and nontrivial inline SVG and Lottie test/story payloads across unit, Storybook, visual, CLI, MCP, and Playwright E2E suites by migrating them to shared files under `tests/fixtures/`, enforce production-bundle isolation, and codify a contributor Golden Rule in `CONTRIBUTING.md` and `AGENTS.md`.

## 🛠 Technical Strategy

- **Core Technologies**: Node.js (`node:fs`, `node:path`, `node:url`), Vite `?raw` module imports (`*.svg?raw`, `*.json?raw`), TypeScript path aliases, ESLint `no-restricted-imports`, Vitest (jsdom & Chromium browser mode), Storybook (`@storybook/react-vite`), Playwright.
- **Fixture Governance Policy (The Golden Rule)**:
  - **Migrate to `tests/fixtures/`**:
    1. Any multi-line (`>= 3` formatted lines) SVG or standalone Lottie JSON literal across `shared/**/*.test.ts`, `src/**/*.test.ts`, `web/src/**/*.test.ts(x)`, `web/src/**/*.spec.tsx`, `web/src/**/*.stories.tsx`, `tests/*.spec.ts`, and `web/tests/*.spec.ts`.
    2. Any Storybook story (`*.stories.tsx`) visual or nontrivial SVG/Lottie payload.
    3. Any static input file written to disk (`fs.writeFileSync` / `Buffer.from(...)`) or passed via `setInputFiles` / CLI args in CLI, MCP, or Playwright E2E tests (including inert static security-boundary fixtures such as `story-malicious-xss.svg`, `lottie-ssrf-external.json`, and `lottie-ssrf-imds.json`).
  - **Keep Inline (Explicitly Permitted Exceptions)**:
    1. **Minimal 1-line stubs** (`<= 120` chars, single line, e.g. `'<svg/>'`, `'<svg width="10" height="10"/>'`, `'<svg><rect/></svg>'`, `'{"w":100,"h":100}'`, `'{bad json'`, `'[]'`, `src/inputs/registry.test.ts` 1-line Lottie strings, `SampleCard.test.tsx:39`).
    2. **Single-line parser/dimension/attribute micro-probes** (`<= 200` chars, single line, 1:1 with test assertion, e.g. `parseSvgDimensions` 1-liners in `shared/analyzeSvgAnimation.test.ts`, `SvgEngine.test.ts` Cases A–E, `SvgInputProvider.test.ts` namespace/script 1-liners).
    3. **Dynamically generated stress, fuzz, or anti-amplification payloads** (e.g., `'x'.repeat(200_000)` and `Array.from({ length: 20 }, ...)` in `shared/analyzeSvgAnimation.test.ts`, `'1'.repeat(50_000)` ReDoS checks in `shared/cssUtils.test.ts`, dynamic entry-limit `zipSync` loops in `shared/inputFormats/lottieContainer.test.ts`).
    4. **Programmatic single-field negative/security mutations** derived from a fixture-loaded base object via object spread (`{ ...base, ... }`) or `gzipSync`/`zipSync` wrapping (e.g., `LottieInputProvider.test.ts` invalid asset/font/repeater/precomp/tangent/offset/static variants, `lottieContainer.test.ts` disguised asset tests).
    5. **Non-file inline DSL/snippet inputs** where no standalone input file format of `svg-to-video` applies (e.g., raw CSS snippets in `shared/cssUtils.test.ts`, synthetic Markdown AST snippets in `web/scripts/generate-seo-data.test.ts`, binary header byte arrays in `tests/helpers/e2e.test.ts` / `lottieContainer.test.ts`, invalid XML fragments like `'<div>not an svg</div>'`).

- **Fixture Loading & Isolation Architecture**:
  - **Node unit tests & Node/Playwright E2E (`shared/**`, `src/**`, `tests/**`, `web/tests/**`)**:
    - Load text fixtures via `fs.readFileSync(path.resolve(...), 'utf8')` anchored to `path.dirname(fileURLToPath(import.meta.url))` / `__dirname` (never `process.cwd()`).
    - Keep `getTestPaths(fixtureName, extension)` in `tests/helpers/e2e.ts` returning `path.join(FIXTURE_DIR_RELATIVE, `${fixtureName}.svg`)` for backwards compatibility with `tests/helpers/e2e.test.ts`. Add a CWD-independent `getFixturePath(fileName)` helper in `tests/helpers/e2e.ts` using `path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures', fileName)` (works identically from root CLI/MCP tests and `web/` Playwright tests).
  - **Browser Vitest, Visual Regression, Storybook & Web Unit Tests (`web/src/**`)**:
    - Import text fixtures via Vite `?raw` imports (`*.svg?raw`, `*.json?raw`, typed in `web/src/svg.d.ts`).
    - Add `@fixtures` alias:
      - `web/tsconfig.json`: `"@fixtures/*": ["./../tests/fixtures/*"]`
      - `web/vitest.config.ts`, `web/vitest.visual.config.ts`, `web/vitest.storybook.ts`: `'@fixtures': path.resolve(dirname, '../tests/fixtures')` (using `dirname` / `__dirname`)
      - `web/.storybook/main.ts`: `'@fixtures': path.resolve(__dirname, '../../tests/fixtures')` (note two directory levels below repo root)
      - If explicit `server.fs.allow` is required in browser/Storybook Vite configs, include `[searchForWorkspaceRoot(process.cwd())]` (never narrow to `tests/fixtures` alone, which would block `web/`, `shared/`, and `node_modules/`).
    - **Production Bundle & Lint Isolation**:
      - Keep `@fixtures` **out** of `web/next.config.js` so Next.js production builds can never resolve test fixtures.
      - Add `no-restricted-imports` rule in `web/eslint.config.js` for non-test/non-story files (`ignores: ['**/*.test.*', '**/*.spec.*', '**/*.stories.*']`) blocking `@fixtures/*` and `**/tests/fixtures/**` so security-boundary fixtures can never be imported into production runtime code.
    - **Snapshot & Prettier Hygiene**:
      - Extract `SvgRenderer.stories.tsx` SVGs verbatim (no minification/reformatting of inner SVG markup) so `web/src/components/SvgRenderer/__snapshots__/SvgRenderer.spec.tsx.snap` passes without `-u` regeneration.
      - Format all new `.json` fixtures with Prettier so `npm run check:fast` passes.

- **Complete File-by-File Migration Plan**:
  1. **`shared/analyzeSvgAnimation.test.ts`**:
     - Migrate all 13 static multi-line SVG templates (12 SMIL/CSS duration/delay/transition/standalone tests at L110–261 + 1 static `bomb` CSS-var bomb at L292) to `tests/fixtures/` via `readSvgFixture(...)`.
     - Keep 1-line stubs/dimension probes (L98, L104, L427–528) and both dynamically generated stress/fuzz tests (`huge` L324, `anims`+`spoof` L371) inline.
  2. **`shared/inputFormats/providers/SvgInputProvider.test.ts`**:
     - Migrate the 6-line CSS-animated `<svg>` (`probe()`) to `tests/fixtures/svg-css-slide.svg` via `fs.readFileSync`. Keep 1-liners inline.
  3. **`shared/inputFormats/providers/LottieInputProvider.test.ts`**:
     - Migrate `minimalValidLottie` to `tests/fixtures/lottie-sample-dot.json` via `fs.readFileSync` (`__dirname` / `import.meta.dirname`, removing `process.cwd()`).
     - Convert `fractionalOffset`, `staticLottie`, and `withTangentsOnly` to spread overrides from the parsed `lottie-sample-dot.json` base, and reuse `tests/fixtures/lottie-warnings.json` for `withUnsupported` instead of duplicating a 15-line inline Lottie payload.
  4. **`shared/inputFormats/providers/DotLottieInputProvider.test.ts`**, **`TgsInputProvider.test.ts`**, **`lottieContainer.test.ts`**:
     - Load base Lottie JSON fixture(s) via `fs.readFileSync` (using `lottie-sample-dot.json` + targeted spread overrides or dedicated `lottie-sticker.json` / `lottie-container-base.json` so exact assertions on `w`, `h`, `fr`, `tgs`, `nm` remain intact) before wrapping in `zipSync`/`gzipSync`.
  5. **`web/src/components/SvgRenderer/SvgRenderer.stories.tsx`**:
     - Migrate all 8 story SVGs (`BackgroundTest`, `TransparentBackgroundTest`, `SMILAnimation`, `CSSAnimation`, `MaliciousXSS`, `AnimationStressTest`, `FilterFidelity`, `StrippedTagsAnimation`) verbatim to `tests/fixtures/story-*.svg` and import via `@fixtures/story-*.svg?raw`.
     - Verify `web/src/components/SvgRenderer/SvgRenderer.spec.tsx` snapshots pass identically without snapshot churn.
  6. **`web/src/components/RenderingView.stories.tsx`**:
     - Migrate 7-line `sample.svg` markup to `tests/fixtures/rendering-view-sample.svg` via `@fixtures/rendering-view-sample.svg?raw`.
  7. **`web/src/components/Studio.spec.tsx`**:
     - Update existing `lottie-warnings.json?raw` import at L15 to `@fixtures/lottie-warnings.json?raw`.
     - Replace 7-line `animatedSvg` (`dur="3s"`) with `@fixtures/smil-basic.svg?raw` (matching 3s opacity SMIL behavior).
  8. **`web/src/components/LottieRenderer/LottieRenderer.test.tsx`** & **`web/src/components/SampleCard.test.tsx`**:
     - Replace the `fs.readFileSync` call at `LottieRenderer.test.tsx:345` (`lottie-warnings.json`) and all 6 multi-line `JSON.stringify({...})` payloads (L52–310) with `@fixtures/*.json?raw` (`lottie-minimal.json` + targeted overrides where `ip`/`op`/`fr`/`w`/`h` vary, removing `node:fs`/`node:path` from this browser-component test).
     - Replace 9-line `JSON.stringify({...})` in `SampleCard.test.tsx:143` with `@fixtures/lottie-minimal.json?raw` (or targeted spread override for `op: 90` / `w: 200`).
  9. **`web/tests/renderer-resilience.spec.ts`**:
     - Migrate `SMIL_CSS_TEST_SVG` (18 lines) to `tests/fixtures/smil-css-resilience.svg` and load via `getFixturePath('smil-css-resilience.svg')` (or `fs.readFileSync` where test-specific download names are asserted).
  10. **`web/tests/smoke.spec.ts`** & **`web/tests/golden-path.spec.ts`**:
      - Migrate inline portrait SVG (`smoke.spec.ts:269`) to `tests/fixtures/portrait-circle.svg` via `getFixturePath`.
      - Migrate inline `portraitLottie` (`golden-path.spec.ts:389`) to `tests/fixtures/lottie-portrait.json` via `getFixturePath`.
  11. **`tests/cli.spec.ts`** & **`tests/mcp.spec.ts`**:
      - Migrate `odd-viewbox.svg` (`cli.spec.ts:943`) to `tests/fixtures/odd-viewbox.svg` using `getTestPaths('odd-viewbox', '.mp4')` (removing temp file write/unlink).
      - Migrate `malicious-lottie.json` (`cli.spec.ts:807`) to `tests/fixtures/lottie-ssrf-external.json` via `getFixturePath`.
      - Migrate `ssrfRes` multi-line Lottie JSON (`mcp.spec.ts:542`) to `tests/fixtures/lottie-ssrf-imds.json` via `fs.readFileSync(getFixturePath('lottie-ssrf-imds.json'), 'utf8')`.
  12. **Contributor Golden Rule Documentation (`CONTRIBUTING.md` & `AGENTS.md`)**:
      - Add **Test Fixtures & Inline Payload Standard** to `CONTRIBUTING.md` (under Coding & Security Standards).
      - Add explicit enforcement of the Test Fixtures Golden Rule to `AGENTS.md` (Core Directives & Subagent PR Review audit).

- **Security & Trust Boundaries**:
  - Test fixtures under `tests/fixtures/` containing security payloads (`story-malicious-xss.svg`, `lottie-ssrf-external.json`, `lottie-ssrf-imds.json`) are strictly inert static test inputs: `tests/` is excluded from npm tarballs (`tests/pack.spec.ts` `FORBIDDEN_PREFIXES`), blocked from production web imports by ESLint (`no-restricted-imports`) and omitted from `web/next.config.js`.
  - Domain names in SSRF fixtures use RFC 2606 `.example` or link-local IMDS test IP `169.254.169.254` strictly in negative validation tests that reject them before any network/browser fetch occurs.

## 🕵️ Subagent Spec Review

_Reviewed by: Principal DevEx & Full-Stack Testing Architect (`075b08bf-91a8-4e7a-bedc-dc1376df3cc7`)_

### 🎯 Architecture & Strategy Assessment

- The `@fixtures/*?raw` Vite/TS alias strategy for browser/Storybook Vitest alongside `fs.readFileSync` / direct fixture paths for Node/Playwright aligns cleanly with existing `svg.d.ts`, `pack.spec.ts`, and `next.config.js` boundaries.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers**: _None identified._
- **🟡 Recommendations** (all adopted into Technical Strategy & Task List above):
  1. Tighten mechanical Golden Rule thresholds (`>= 3` lines for SVG/Lottie fixtures; `<= 120` chars 1-line stubs; `<= 200` chars 1-line parser/dimension micro-probes; `{ ...base, ... }` spread mutations; non-file DSLs like CSS/Markdown/binary headers).
  2. Close remaining multi-line Lottie literals and inconsistent fixture paths (`LottieInputProvider.test.ts` `fractionalOffset`/`staticLottie`/`withTangentsOnly`/`withUnsupported`, `Studio.spec.tsx:15` `@fixtures/lottie-warnings.json?raw`, `LottieRenderer.test.tsx:345` `@fixtures/lottie-warnings.json?raw`, and `analyzeSvgAnimation.test.ts` count correction to 13 static + 2 dynamic).
  3. Keep `getTestPaths()` backwards-compatible with `tests/helpers/e2e.test.ts`, and add a CWD-independent `getFixturePath(fileName)` helper via `fileURLToPath(import.meta.url)` so Playwright (`cwd = web/`) and root tests resolve identically without `process.cwd()`.
  4. If `server.fs.allow` is configured in Vite browser/Storybook configs, use `searchForWorkspaceRoot(process.cwd())`; omit `@fixtures` from `web/next.config.js`; add `no-restricted-imports` in `web/eslint.config.js` blocking `@fixtures/*` and `**/tests/fixtures/**` in production code.
  5. Preserve verbatim SVG markup in `SvgRenderer.stories.tsx` fixtures so `SvgRenderer.spec.tsx` PNG snapshots match without `-u` updates, and Prettier-format all new `.json` fixtures.
- **💡 Suggestions**: Explicitly record audited 1-line inline exceptions (`src/inputs/registry.test.ts`, `SampleCard.test.tsx:39`) and reuse existing fixtures where dimensions/semantics match.

### 🚦 Verdict

- 🟡 Approved with Recommendations (all 🟡 Recommendations adopted into this spec)

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Create initial PR on GitHub and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Fixture Infrastructure, Vite/TS Aliases & ESLint Guardrail**
  - [ ] Add `@fixtures` alias across `web/tsconfig.json`, `web/vitest.config.ts`, `web/vitest.visual.config.ts`, `web/vitest.storybook.ts`, and `web/.storybook/main.ts` (preserving `server.fs.allow` workspace root if configured, leaving `web/next.config.js` untouched)
  - [ ] Add `no-restricted-imports` guardrail in `web/eslint.config.js` forbidding `@fixtures/*` and `**/tests/fixtures/**` outside `*.test.*`, `*.spec.*`, and `*.stories.*`
  - [ ] Add CWD-independent `getFixturePath(fileName)` in `tests/helpers/e2e.ts` (preserving `getTestPaths` backwards compatibility + unit tests in `tests/helpers/e2e.test.ts`)
- [ ] **Migrate Shared & CLI/MCP Unit/E2E Inline Payloads**
  - [ ] Migrate 13 static multi-line SVGs in `shared/analyzeSvgAnimation.test.ts` and 1 in `shared/inputFormats/providers/SvgInputProvider.test.ts` to `tests/fixtures/`
  - [ ] Migrate base Lottie JSON fixtures in `shared/inputFormats/providers/LottieInputProvider.test.ts` (including reusing `lottie-warnings.json` and spreading `fractionalOffset`/`staticLottie`/`withTangentsOnly`), `DotLottieInputProvider.test.ts`, `TgsInputProvider.test.ts`, and `lottieContainer.test.ts` to `tests/fixtures/`
  - [ ] Migrate inline CLI/MCP fixtures in `tests/cli.spec.ts` (`odd-viewbox.svg`, `lottie-ssrf-external.json`) and `tests/mcp.spec.ts` (`lottie-ssrf-imds.json`) to `tests/fixtures/`
- [ ] **Migrate Web Studio Stories, Unit/Visual Tests, and Playwright E2E**
  - [ ] Migrate all 8 story SVGs in `web/src/components/SvgRenderer/SvgRenderer.stories.tsx` verbatim and 1 SVG in `web/src/components/RenderingView.stories.tsx` to `tests/fixtures/` via `@fixtures/*?raw`
  - [ ] Migrate inline SVG/Lottie payloads and normalize fixture imports in `web/src/components/Studio.spec.tsx`, `web/src/components/LottieRenderer/LottieRenderer.test.tsx`, and `web/src/components/SampleCard.test.tsx` via `@fixtures/*?raw`
  - [ ] Migrate inline SVG/Lottie payloads in `web/tests/renderer-resilience.spec.ts`, `web/tests/smoke.spec.ts`, and `web/tests/golden-path.spec.ts` to `tests/fixtures/`
- [ ] **Contributor Golden Rule & Documentation**
  - [ ] Document the Test Fixtures & Inline Payload Standard in `CONTRIBUTING.md` (covering SVGs, Lottie files, non-file inline DSLs like CSS/Markdown, 1-liners, dynamic fuzz payloads, spread mutations, and `fs.readFileSync`/`getFixturePath` vs `?raw`)
  - [ ] Add Test Fixtures Golden Rule enforcement to `AGENTS.md` (Core Directives & Subagent PR Review audit)
  - [ ] Audit remaining Documentation, Security & SEO files (`README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, etc.) to confirm no unintended surface drift
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] Verify all unit, visual snapshot (`SvgRenderer.spec.tsx` without `-u`), Storybook, CLI, MCP, Playwright Web E2E, and pack tests pass cleanly
  - [ ] Complete independent subagent PR review (`git diff main`)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Fast checks: `npm run check:fast` (lint, format including new `.json` fixtures, type-check across root and `web/`)
- [ ] Unit tests: `npm run test:unit` (root + web unit suites)
- [ ] Visual regression & Storybook tests: `npm run test:visual -w web` and `npm run test:storybook:all -w web` (confirming `SvgRenderer.spec.tsx` snapshots match without updates)
- [ ] Web build & Storybook build: `npm run build -w web` and `npm run build-storybook -w web`
- [ ] CLI, MCP, Pack & Web E2E: `npm run test:cli`, `npm run test:mcp`, `npm run test:pack`, and `npm run test:web -w web`

## 🕵️ Subagent PR Review

_Pending implementation._

## 🛡️ Subagent Security Review

_Note: Security review scope will cover static test fixture hygiene, `@fixtures` Vite fs-allow & ESLint production isolation boundaries, and `tests/pack.spec.ts` exclusion verification._

## 📝 Change Log

- _2026-12-20: Initial spec drafted for Issue #333 and updated with Subagent Spec Review recommendations (`075b08bf-91a8-4e7a-bedc-dc1376df3cc7`)._
