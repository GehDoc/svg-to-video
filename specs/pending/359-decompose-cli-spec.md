# Spec: 359 - Decompose cli.spec.ts with Shared CLI Render/Probe Helpers

**GitHub Issue**: [#359](https://github.com/GehDoc/svg-to-video/issues/359)
**Status**: 🟠 Pending

## 🎯 Objective

Decompose the monolithic ~1,373-line `tests/cli.spec.ts` (43 test cases) into focused, concern-aligned `tests/cli*.spec.ts` suites well under the ~800-line guideline, and consolidate repeated CLI render, FFprobe inspection, pixel sampling, and failure-assertion boilerplate into composable shared helpers in `tests/helpers/cli.ts`.

## 🛠 Technical Strategy

- **Core Technologies**: Node.js built-in test runner (`node:test`), `tsx`, `node:assert`, `node:fs`, `node:path`, `ffprobe-static`, `ffmpeg`, `pngjs`.
- **Architecture**: Shared CLI E2E test harness (`tests/helpers/cli.ts` + `tests/helpers/e2e.ts`) consumed by modular concern-scoped CLI integration suites (`tests/cli*.spec.ts`) wired into root `package.json` `test:cli`. Existing output conventions (`OUTPUT_DIR_RELATIVE` = `./out-dir-test` in `tests/helpers/e2e.ts`, `tests/mcp.spec.ts`, `web/tests/`, and `tests/cli-lifecycle.spec.ts`) remain unchanged.
- **Key Dependencies**: Existing dev/runtime test dependencies only (`tsx`, `ffprobe-static`, `pngjs`). No new packages.
- **Output Directory Isolation (`./out-dir-test/<suite>`)**:
  - Keep CLI outputs under `OUTPUT_DIR_RELATIVE` (`./out-dir-test`), matching `tests/mcp.spec.ts` (`./out-dir-test/mcp`) and `web/tests/`.
  - Each split suite writes to its own dedicated subdirectory (`path.join(OUTPUT_DIR_RELATIVE, 'cli')`, `'cli-formats'`, `'cli-inputs'`, `'cli-security'`) and creates/removes **only its own subdirectory** in `before()` / `after()`, so suites never delete sibling subdirectories or `./out-dir-test/mcp`.
  - Leave `tests/cli-lifecycle.spec.ts`, `tests/mcp.spec.ts`, `tests/helpers/e2e.ts`, and `web/tests/` untouched.
- **Shared Helpers (`tests/helpers/cli.ts`)**:
  - **Output Path Resolution (`getIsolatedCliPaths`)**: Preserve backwards compatibility for `tests/cli-lifecycle.spec.ts` while generalizing fixture/extension handling: use `path.extname(fixture)` (defaulting to `.svg` only when extensionless) for `inputFile` and `path.parse(resolvedFixture).name` (matching `src/index.ts`) for `outputFile` so `.json`, `.lottie`, `.tgs`, and `.svg` inputs resolve identically on Linux and Windows.
  - **Render & Probe (`renderFixture`, `renderAndProbe`)**:
    - `renderFixture(options)`: Requires `baseOutDir`, `caseName`, `fixture`, and `fps` (`string`), with explicit optional CLI flags (`duration?`, `format?`, `extraArgs?` — where omitting `format` explicitly exercises the CLI default `.webm` output, and non-WebM tests pass an explicit fast format per `CONTRIBUTING.md`). Invokes `runCli`, asserts `status === 0` (with `stderr`) and `fs.existsSync(outputFile)`, and returns `{ result, inputFile, outDir, outputFile }` (compatible with `--json` `data.outputFile === outputFile` assertions).
    - `renderAndProbe(options)`: Calls `renderFixture(options)` and `getProbeMetadata(outputFile)`, returning `{ ...renderResult, metadata }`.
    - `renderFixtureToApng(...)`: Retain existing signature for `tests/cli-lifecycle.spec.ts` by delegating to `renderFixture({ ..., fps: '10', format: 'apng' })`.
  - **Frame Extraction & Pixel Sampling (`sampleFramePixels`, `sampleRenderedPixel`)**:
    - `sampleFramePixels(outDir, outputFile, frameName, timeSec?)`: Extracts a single frame once via `extractFrame` (asserting extraction succeeded) and returns `{ framePath, at(x, y) }` so multi-coordinate assertions on the same timestamp (`color-key-gif`, `default-matte-gif`, `short-hex-matte-gif`, `webp-transparent`, `nested-foreignobject`, `smil-css-resilience`) do not spawn `ffmpeg` multiple times.
    - `sampleRenderedPixel(outDir, outputFile, frameName, x, y, timeSec?)`: Convenience wrapper over `sampleFramePixels` for single-coordinate checks.
  - **Failure Assertions (`assertCliFailure`)**: Runs `runCli` with constructed fixture/flag args, asserts non-zero exit status (exact `expectedStatus` when specified, e.g., `1`, or `!== 0`), and **requires** `expectedStderr: RegExp` (including tightening `nonHexRes` / `translucentRes` matte error assertions to check `stderr`) so unexpected crashes never falsely pass validation tests.
  - **Attribution Helper (`expectAttributionComment`)**: Shared assertion normalizing container probe tag keys (`TAG:description` for aPNG vs. `TAG:comment ?? TAG:COMMENT` for WebM, MP4, GIF, WebP, and Lottie MP4) and matching `^(?:<userComment> \| )?Converted from <InputLabel> by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)$`.
- **Suite Decomposition Plan (All 43 existing tests in `tests/cli.spec.ts` preserved 1-to-1, plus 2 untouched in `tests/cli-lifecycle.spec.ts` = 45 total)**:
  1. **`tests/cli.spec.ts`** _(Core CLI Flags, Machine Output, Duration, Dimensions & Validation — 19 tests, output dir `./out-dir-test/cli`)_:
     - `Version & Help` (1): `--version`
     - `Machine Output (--quiet, --json)` (2): `--quiet`, `--json`
     - `Duration Auto-Detection` (3): `loop-test.svg` auto-duration, nested `@media`/`@supports` CSS `var(--dur)`, missing-duration failure
     - `Resolution, Scaling & Frame Files` (7): `1080p`, `1080x1080`, `1080x1920`, `--scale 2.0`, odd viewBox even-dimension normalization, `--keep-frames` default off, `--keep-frames` explicit on
     - `CLI Flag & Option Validation` (6): invalid `--format`, invalid `--ffmpeg-path`, `--transparent` on `mp4`, invalid `--resolution`, invalid `--bitrate`, out-of-bounds `--crf`
  2. **`tests/cli-formats.spec.ts`** _(Video & Animated Image Formats, Alpha/Matting, Metadata & Quality/Loop Controls — 17 tests, output dir `./out-dir-test/cli-formats`)_:
     - WebM (3): default WebM + progress logs + attribution, transparent WebM (`alpha_mode=1`), `--bitrate 2M --crf 22`
     - MP4 (2): `--bg-color #0000FF`, `--metadata`
     - MOV (1): ProRes 4444 alpha (`--transparent`) & opaque MOV (`libx264` `yuv420p` + `--bg-color`)
     - Animated GIF (7): metadata, transparent GIF, color-keyed transparent GIF + SMIL progression, default `#ffffff` matte, short 3-digit hex `#f00` + non-hex/translucent matte rejections, `--quality 60`, `--no-loop`
     - Animated PNG / aPNG (2): metadata, `--loop 1`
     - Animated WebP (2): transparent + metadata + `--no-loop` + alpha + pixel checks, lossless `--quality 100`
  3. **`tests/cli-inputs.spec.ts`** _(Multi-Format Inputs & Complex DOM/CSS Rendering — 3 tests, output dir `./out-dir-test/cli-inputs`)_:
     - Lottie `.json` -> MP4 (auto-duration, `--scale 2`, metadata, pixel progression)
     - dotLottie `.lottie` & Telegram sticker `.tgs` -> MP4 (distinct attribution, pixel progression) + dotLottie transparent GIF under strict Lottie CSP
     - Nested `<svg>` inside `<foreignObject>` preservation + animation progression
  4. **`tests/cli-security.spec.ts`** _(SSRF Guardrails & SVG CSP Sandboxing — 4 tests, output dir `./out-dir-test/cli-security`)_:
     - Lottie SSRF external asset URL rejection (`lottie-ssrf-external.json`)
     - Strict CLI SVG CSP blocking infinite JS loops, `onload`, `meta-refresh`, DOCTYPE leakage (`svg-csp-hardening.svg`)
     - SVG scripts blocked by default & executed only with `--allow-scripts` (`svg-script-optin.svg`)
     - CSS/SMIL frame seeking & `data:` `@font-face` preservation under strict `script-src none` CSP (`smil-css-resilience.svg`, `font-face-preserve.svg`)
  5. **`tests/cli-lifecycle.spec.ts`** _(Existing suite, 2 tests — untouched)_.
- **Concurrency & CI Resource Budget**:
  - Because `node:test` (`tsx --test`) spawns one worker process per `.spec.ts` file, running 5 `cli*.spec.ts` files concurrently with per-file `CLI_CONCURRENCY=2` in CI could spawn up to `5 × 2 = 10` concurrent Chromium/FFmpeg processes inside Docker's `shm_size: 2gb` (and 5 locally vs. `CONTRIBUTING.md`'s 1-worker local cap).
  - Lock in `--test-concurrency=1` in root `package.json` `"test:cli"`:
    `"test:cli": "tsx --test --test-concurrency=1 tests/cli.spec.ts tests/cli-formats.spec.ts tests/cli-inputs.spec.ts tests/cli-security.spec.ts tests/cli-lifecycle.spec.ts"`
    so suite files run sequentially while preserving `CLI_CONCURRENCY` (`1` local, `2` CI) within each suite.
- **No Production Code / Security Boundary / UI Changes**: Strictly test-harness and test-documentation refactoring; no changes to `src/`, `shared/`, `web/`, `mcp.json`, or `Dockerfile`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems Engineer and Principal DevEx Engineer (`4a6c0794-e9f3-4c51-aeeb-7155c85d3dc9`)_

### 🎯 Architecture & Strategy Assessment

- The decomposition architecture (`tests/cli.spec.ts`, `tests/cli-formats.spec.ts`, `tests/cli-inputs.spec.ts`, `tests/cli-security.spec.ts`, `tests/cli-lifecycle.spec.ts`), helper consolidation in `tests/helpers/cli.ts`, and `--test-concurrency=1` runner strategy align cleanly with `CONTRIBUTING.md` and Docker CI constraints.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers** (addressed above):
  1. Corrected test count mismatch: `tests/cli.spec.ts` has **43** `test(...)` cases (`19 + 17 + 3 + 4`), not `40` (45 total across `test:cli`).
  2. Made updating `CONTRIBUTING.md` references to `tests/cli.spec.ts` a mandatory Task List deliverable.
- **🟡 Recommendations** (all adopted into Technical Strategy & Task List above):
  1. Generalized `getIsolatedCliPaths` using `path.extname` + `path.parse(resolvedFixture).name` and aligned `renderFixture` optionality discipline (`fps` required, explicit fast `--format` for non-WebM cases, `--json` `outputFile` parity).
  2. Added `sampleFramePixels` returning `{ framePath, at(x, y) }` so multi-coordinate checks on the same timestamp avoid redundant `ffmpeg` spawns.
  3. Explicitly handled container tag-key variance (`TAG:description` for aPNG vs. `TAG:comment ?? TAG:COMMENT`) in `expectAttributionComment`.
  4. Locked in `--test-concurrency=1` in `package.json` `"test:cli"` to respect `CLI_CONCURRENCY` and Docker `shm_size: 2gb`.
  5. Made `tests/helpers/cli.test.ts` mandatory for 1-to-1 unit test co-location (picked up by `tests/**/*.test.ts` in `npm run test:unit`).
  6. Required `expectedStderr: RegExp` in `assertCliFailure` (tightening invalid matte rejection checks).
- **💡 Note on Output Directory Alignment (User Feedback)**:
  - Dropped the initially proposed `os.tmpdir()` output-location migration and `tests/cli-lifecycle.spec.ts` changes to stay strictly focused on Issue #359; split CLI suites stay under `./out-dir-test/<suite>` (`OUTPUT_DIR_RELATIVE`), matching `tests/mcp.spec.ts` (`./out-dir-test/mcp`) and `web/tests/`.

### 🚦 Verdict

- 🟡 Approved with Recommendations _(All `🔴 Blockers` and `🟡 Recommendations` incorporated, and output-directory scope aligned with existing `./out-dir-test` convention.)_

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Commit updated spec, push branch, and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Shared CLI Test Helpers (`tests/helpers/cli.ts` & `tests/helpers/cli.test.ts`)**
  - [ ] Add `renderFixture`, `renderAndProbe`, `sampleFramePixels`, `sampleRenderedPixel`, `assertCliFailure`, and `expectAttributionComment` in `tests/helpers/cli.ts`
  - [ ] Generalize `getIsolatedCliPaths` (`path.extname` + `path.parse().name`) and keep `renderFixtureToApng` backwards-compatible via delegation
  - [ ] Create `tests/helpers/cli.test.ts` for 1-to-1 unit coverage of pure path/arg/attribution helpers (verified under `npm run test:unit`)
- [ ] **Decompose `tests/cli.spec.ts` & Adopt Shared Helpers**
  - [ ] Refactor `tests/cli.spec.ts` (19 tests: version, `--quiet`/`--json`, duration auto-detection, resolution/scale/`--keep-frames`, option validation; isolated under `./out-dir-test/cli`) using shared helpers
  - [ ] Extract `tests/cli-formats.spec.ts` (17 tests: WebM, MP4, MOV, GIF, aPNG, WebP, alpha/matting, metadata, bitrate/CRF/quality, loop options; isolated under `./out-dir-test/cli-formats`)
  - [ ] Extract `tests/cli-inputs.spec.ts` (3 tests: Lottie JSON, dotLottie, TGS, and nested `<foreignObject>` `<svg>` rendering; isolated under `./out-dir-test/cli-inputs`)
  - [ ] Extract `tests/cli-security.spec.ts` (4 tests: Lottie SSRF guardrails and SVG CSP / `--allow-scripts` sandboxing; isolated under `./out-dir-test/cli-security`)
  - [ ] Ensure every `tests/cli*.spec.ts` file stays well below ~800 lines and preserves all 43 + 2 = 45 test cases and assertions
- [ ] **Package Scripts & CI Alignment**
  - [ ] Update `package.json` `"test:cli"` to `"tsx --test --test-concurrency=1 tests/cli.spec.ts tests/cli-formats.spec.ts tests/cli-inputs.spec.ts tests/cli-security.spec.ts tests/cli-lifecycle.spec.ts"`
  - [ ] Verify `.github/workflows/ci.yml` runs `npm run test:cli` seamlessly with the split suites
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update `CONTRIBUTING.md` (`test:cli` table row, `CLI Integration Tests` description, and `CLI & MCP E2E Testing Standards` references from `tests/cli.spec.ts` to `tests/cli*.spec.ts`)
  - [ ] Audit `README.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json` metadata/keywords, and `mcp.json` (confirm no public contract/UI/security changes require edits)
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] Verify DRY test helpers and zero duplicate boilerplate across `tests/cli*.spec.ts`
  - [ ] Verify line counts of all `tests/cli*.spec.ts` files (`wc -l`) are well below ~800 lines
  - [ ] Verification tests and `npm run test:cli` timing gate passing cleanly
- [ ] **Subagent PR Review and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Confirm `## 🎨 Subagent UI/UX Review` and `## 🛡️ Subagent Security Review` are `N/A` (pure test-suite decomposition with zero frontend, runtime parser/renderer, CSP, or production code changes)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Automated Test: `time npm run test:cli && time npm run test:mcp` (verifying all 45 split CLI tests pass cleanly without concurrency regression or directory collisions)
- [ ] Unit & Pack Checks: `npm run test:unit && npm run test:pack` (confirming `tests/helpers/cli.test.ts` runs and npm tarball snapshot remains unchanged)
- [ ] Line Count Check: `wc -l tests/cli*.spec.ts tests/helpers/cli.ts` confirming every test file is well below ~800 lines
- [ ] Build & Lint: `npm run check:fast` and `npm run build`

## 🕵️ Subagent PR Review

_Reviewed by: [Pending PR Review]_

### 🎯 Scope & Diff Verification

- Pending implementation.

### 🛡️ Runtime Safety, Memory & Security

- Pending implementation.

### 📝 Documentation, Security & SEO Audit

- Pending implementation.

### 🔍 Findings

- Pending implementation.

### 🚦 Verdict

- Pending implementation.

## 🎨 Subagent UI/UX Review

_Reviewed by: N/A — Test-suite decomposition only; no frontend components, styles, or Web Studio content modified._

### 🚦 UI/UX Verdict

- N/A

## 🛡️ Subagent Security Review

_Reviewed by: N/A — Test-suite decomposition only; no production runtime code, input parsers, renderers, CSP headers, or subprocess handlers modified._

### 🚦 Security Verdict

- N/A

## 📝 Change Log

- _2026-12-27: Initial spec created for Issue #359 and updated with Subagent Spec Review (`4a6c0794-e9f3-4c51-aeeb-7155c85d3dc9`) resolutions._
- _2026-12-28: Rephrased spec to drop `os.tmpdir()` output-location migration and `tests/cli-lifecycle.spec.ts` changes; keep suites under `./out-dir-test/<suite>` (`OUTPUT_DIR_RELATIVE`) matching `tests/mcp.spec.ts` and `web/tests/`._
