# Spec: 2 - Complete CLI Unit & E2E Test Suite

**GitHub Issue**: [#2](https://github.com/GehDoc/svg-to-video/issues/2)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Close the remaining unit, integration, and CLI E2E test gaps identified in the v0.56.0 audit of Issue #2 so frame filename zero-padding, fractional frame-count rounding, missing FFmpeg resolution, `--force` / `-f` overwrite protection, invalid input handling, `--hold` duration/frame counts, and MP4 codec/pixel-format metadata are systematically verified.

## 🛠 Technical Strategy

- **Core Technologies**: Node.js `node:test`, TypeScript (`tsx`), Puppeteer, FFmpeg / `ffprobe-static`.
- **Architecture**: Shared Contracts (`shared/dimensionUtils.ts`), CLI (`src/index.ts`), CLI Utilities (`src/utils/`), CLI Test Helpers (`tests/helpers/cli.ts`), CLI Integration Suites (`tests/cli.spec.ts`, `tests/cli-formats.spec.ts`), and Static Test Fixtures (`tests/fixtures/`).
- **Key Dependencies**: None added (`tsx`, `ffprobe-static`, `node:test`, `node:assert`).
- **Scope Budget & Non-Goals**:
  - **Target files**:
    - `shared/dimensionUtils.ts` (export `getFrameFilename` alongside `getFrameTimeMs` and `getFinalPoseTimeMs`), `shared/dimensionUtils.test.ts` (unit tests for `getFrameFilename` zero-padding across `padWidth` boundaries), and `src/index.ts` (import `getFrameFilename` from `#shared/dimensionUtils.js`, keeping `src/index.ts` export-free and light).
    - `src/utils/validateOptions.test.ts` (fractional `Math.ceil` rounding and `MAX_TOTAL_FRAMES` boundary tests for `validateTotalFrames`).
    - `src/utils/ffmpegResolver.ts` (narrow optional `deps?: ResolveFfmpegDeps` test seam on `resolveFfmpegPath` with required `findSystemFfmpegFn` and `getBundledFfmpegFn` fields) and `src/utils/ffmpegResolver.test.ts` (missing system + missing/present bundled FFmpeg unit tests).
    - `tests/helpers/cli.ts` (keep `force: boolean` required on `CliInvocationOptions` and `buildCliRenderArgs`, while defaulting `force = true` via `CliRunnerOptions` in `renderFixture`, `renderAndProbe`, and `assertCliFailure` so normal E2E tests stay concise and overwrite tests can opt out with `force: false`) and `tests/helpers/cli.test.ts`.
    - `tests/fixtures/malformed-svg.svg` (static broken-XML SVG fixture targeting `SvgInputProvider.validate()`'s `parsererror` path, per [CONTRIBUTING.md#test-fixtures--inline-payload-standard](../../CONTRIBUTING.md#test-fixtures--inline-payload-standard)).
    - `tests/cli.spec.ts` (exact deterministic `--keep-frames` filenames `['1.png', '2.png', '3.png']` within `CONTRIBUTING.md`'s `1–5` frame E2E budget, overwrite prevention using pre-seeded sentinel bytes when `force: false` + overwrite with `-f` (`{ force: false, extraArgs: ['-f'] }`) and `--force`, non-existent `inputPath`, malformed SVG input).
    - `tests/cli-formats.spec.ts` (`--hold` `duration + hold` verification using `fps: '10'`, `duration: '0.2'`, `--hold 0.3` → `5` total frames / `0.5s` via `ffprobe`, and MP4 `h264`/`yuv420p` metadata assertions).
  - **Non-goals**:
    - Do not add new runtime `.ts` modules under `src/` or `shared/` that would alter the `59`-file npm tarball snapshot enforced by `tests/pack.spec.ts`.
    - Do not re-add Puppeteer crash/timeout or `DOCKER_TEST` harness work beyond the 5 scoped items in this spec.
    - Do not modify Web Studio components, public CLI flags, MCP schemas, or dependencies.
- **Security & Trust Boundaries**:
  - No trust boundaries, untrusted-input parsers, CSP headers, or subprocess execution rules are altered.
  - `resolveFfmpegPath`'s `deps?: ResolveFfmpegDeps` is a narrow unit-test injection seam (`findSystemFfmpegFn` and `getBundledFfmpegFn` both required when `deps` is passed); production call sites omit `deps` and retain identical behavior.
  - `src/index.ts` remains a pure, export-free CLI entrypoint calling `main()` directly; `getFrameFilename` resides in `shared/dimensionUtils.ts` alongside `getFrameTimeMs` and `getFinalPoseTimeMs`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems Engineer (`6a33e36a-d93b-46f9-b7fe-2b26aff74823`)_

### 🎯 Architecture & Strategy Assessment

- Scope is tightly bounded to closing Issue #2 CLI unit, integration, and E2E gaps without adding new runtime `.ts` modules under `src/` or `shared/`, preserving `tests/pack.spec.ts`'s `59`-file npm tarball snapshot (`src/**/*.test.ts` is excluded by `tsconfig.build.json`).
- `resolveFfmpegPath(..., deps?: ResolveFfmpegDeps)` and `CliInvocationOptions.force?: boolean` satisfy `CONTRIBUTING.md#interface--optionality-discipline` as a narrow unit-test injection seam and deliberate test-helper default, respectively.
- No trust boundaries, untrusted-input parsers, CSP directives, or `execFileSync`/`spawn` patterns are altered; `tests/fixtures/malformed-svg.svg` follows `CONTRIBUTING.md#test-fixtures--inline-payload-standard`.

### 🔍 Identified Blindspots, Findings & YAGNI Triage

- `🔴 Blocker` — **Item 1 (`--keep-frames` E2E)**: Asserting `001.png–100.png` in E2E requires rendering 100 frames via Puppeteer, violating `CONTRIBUTING.md#cli--mcp-e2e-testing-standards` (`1–5` frames for flag/cleanup E2E tests). **Disposition: Adopted** — keep the `tests/cli.spec.ts` `--keep-frames` E2E test at 3 frames (`['1.png', '2.png', '3.png']`) with exact filename assertion, and test multi-digit zero-padding (`padWidth` `1`–`4`, including `007.png` / `001.png`–`100.png`) in `src/index.test.ts` via `getFrameFilename` (noting for human kickoff confirmation in case 100-frame E2E is explicitly preferred).
- `🟡 Recommendation` — **`isDirectExecution()` `argv[1]` & `realpathSync.native`**: Guard `!process.argv[1]` and use `fs.realpathSync.native` (with `path.resolve` fallback) for symlink and Windows drive-letter normalization. **Disposition: Adopted**.
- `🟡 Recommendation` — **`--hold` E2E `tpad` & 1–5 frame budget**: Verify `--hold` via `ffprobe` container `metadata.duration` and `getFrameCount` using integer frame multiples totaling `<= 5` frames (`fps: '10'`, `duration: '0.2'`, `--hold 0.3` → `5` frames / `0.5s`). **Disposition: Adopted**.
- `🟡 Recommendation` — **Overwrite E2E (`-f` vs `--force` & sentinel pre-seeding)**: Include `'force'` in `buildCliRenderArgs`'s `Pick`, test `-f` via `{ force: false, extraArgs: ['-f'] }`, and pre-seed sentinel bytes at the target `.mp4` path before testing `force: false` overwrite failure and preservation. **Disposition: Adopted**.
- `🟡 Recommendation` — **Malformed SVG fixture & Prettier**: Target `SvgInputProvider.validate()`'s `parsererror` path (`Invalid SVG XML syntax.`) in `tests/fixtures/malformed-svg.svg` and verify `npm run check:fast`. **Disposition: Adopted**.
- `💡 Suggestion` — **Symlinked `cliBin` smoke check in `tests/pack.spec.ts`**: Invoke `node_modules/.bin/svg-to-video` directly in `tests/pack.spec.ts`. **Disposition: Skipped (YAGNI)** — outside the 5 scoped items of Issue #2.

### 🚦 Verdict

- 🟢 Approved _(Blocker resolved and all recommendations verified in re-review by `6a33e36a-d93b-46f9-b7fe-2b26aff74823`)_

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Open draft PR and obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Item 1: Frame Filename Zero-Padding (`getFrameFilename` & `--keep-frames`)**
  - [x] Move and export `getFrameFilename` in `shared/dimensionUtils.ts` and import it in `src/index.ts` (keeping `src/index.ts` export-free)
  - [x] Add co-located unit tests in `shared/dimensionUtils.test.ts` covering `getFrameFilename` zero-padding across `padWidth` boundaries (`1`–`4`, including `007.png` / `001.png`–`100.png`)
  - [x] Assert exact sorted filenames (`['1.png', '2.png', '3.png']`) in `tests/cli.spec.ts` `--keep-frames` test within the `1–5` frame E2E budget
- [x] **Item 2: `validateTotalFrames` Fractional Rounding Unit Tests**
  - [x] Add unit tests in `src/utils/validateOptions.test.ts` for fractional `duration` and `hold` `Math.ceil` rounding and `MAX_TOTAL_FRAMES` boundary/overflow
- [x] **Item 3: `resolveFfmpegPath` Test Seam & Missing FFmpeg Unit Tests**
  - [x] Add narrow optional `deps?: ResolveFfmpegDeps` test seam (`findSystemFfmpegFn`, `getBundledFfmpegFn` required on `ResolveFfmpegDeps`) to `resolveFfmpegPath` in `src/utils/ffmpegResolver.ts`
  - [x] Add unit tests in `src/utils/ffmpegResolver.test.ts` for system-present, missing-system + bundled-present (with logger info), and missing-system + missing-bundled error
- [x] **Item 4: `tests/helpers/cli.ts` `force` Control & Overwrite Guards**
  - [x] Keep `force: boolean` required on `CliInvocationOptions` and `buildCliRenderArgs`, and default `force = true` in `renderFixture` / `renderAndProbe` / `assertCliFailure` (`CliRunnerOptions`) in `tests/helpers/cli.ts`
  - [x] Add unit test coverage in `tests/helpers/cli.test.ts`
  - [x] Add CLI E2E test in `tests/cli.spec.ts` pre-seeding sentinel bytes, verifying overwrite failure & preservation when `force: false`, and verifying overwrite success with `-f` (`{ force: false, extraArgs: ['-f'] }`) and `--force`
- [x] **Item 5: CLI E2E Gaps (Missing Input, Malformed SVG, `--hold`, MP4 Metadata)**
  - [x] Add static fixture `tests/fixtures/malformed-svg.svg` targeting `parsererror`
  - [x] Add CLI E2E tests in `tests/cli.spec.ts` for non-existent `inputPath` and malformed SVG input
  - [x] Add CLI E2E tests in `tests/cli-formats.spec.ts` for `--hold` (`fps: '10'`, `duration: '0.2'`, `--hold 0.3` → `5` frames / `0.5s` via `ffprobe`) and MP4 `h264`/`yuv420p` metadata assertions
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] Interface & optionality discipline verified (`deps?: ResolveFfmpegDeps` is strictly a narrow test seam with required inner fields; `force: boolean` is required on `buildCliRenderArgs` while high-level `CliRunnerOptions` wrappers default `force = true`; no speculative config bags)
  - [x] Scope & YAGNI proportionality verified (`tests/pack.spec.ts` `59`-file invariant preserved; no inline multi-line payloads)
  - [x] Documentation, Security & SEO Pre-Flight audited (no public surface, CLI option, format, or dependency changes)
  - [x] All verification suites passing cleanly (`npm run check:fast`, `npm run test:unit`, `npm run test:cli`, `npm run test:mcp`, `tests/pack.spec.ts` 4/5 local checks)
- [x] **Subagent PR Review & Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] `npm run check:fast` (lint, Prettier format check, TypeScript type-check across root and `web`)
- [x] `npm run test:unit` (Node unit tests including `src/utils/validateOptions.test.ts`, `src/utils/ffmpegResolver.test.ts`, `tests/helpers/cli.test.ts`, `shared/dimensionUtils.test.ts`, and `275/275` `web` tests)
- [x] `npm run test:cli` (`50/50` CLI E2E tests passed after merging `origin/main`)
- [x] `npm run test:pack` (4/5 passed prior to review refactor: `59`-file tarball snapshot, runtime import check, `dist/src/index.js --version`, `dist/src/mcp.js` startup; isolated `--omit=dev` tarball install hit local npm `ETARGET` on `supergateway@^4.5.0`; `59`-file invariant verified post-refactor by `a3398ab1-03c0-4739-9228-51718464708a`)
- [x] `time npm run test:cli && time npm run test:mcp` (`test:cli`: `50/50` in `2m34.167s`; `test:mcp`: `26/26` in `0m36.356s` prior to refactor; post-refactor `npm run build && npm run test:cli` `50/50` passed in `141.7s`)

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`a3398ab1-03c0-4739-9228-51718464708a`; prior review `6cb40d3a-5773-4b6e-b940-60950f7fd116`)_

### 🎯 Scope & Diff Verification

- Confirmed `git diff origin/main` (`14` changed entries across `shared/dimensionUtils.ts`, `shared/dimensionUtils.test.ts`, `src/index.ts`, `src/utils/`, `tests/helpers/`, `tests/fixtures/`, `tests/cli*.spec.ts`, and this spec) strictly matches `Scope Budget & Non-Goals`.
- Verified `src/index.ts` is completely export-free and calls `main().catch(...)` directly without `isDirectExecution()`, with `getFrameFilename` cleanly colocated in `shared/dimensionUtils.ts` and unit-tested in `shared/dimensionUtils.test.ts`.
- Verified `ResolveFfmpegDeps` requires both `findSystemFfmpegFn` and `getBundledFfmpegFn`, and `CliInvocationOptions.force` is required (`force: boolean`) with every internal caller in `tests/cli*.spec.ts` and `tests/helpers/cli.test.ts` updated explicitly.

### 🛡️ Runtime Safety, Memory & Security

- Confirmed `src/index.test.ts` removal and `tsconfig.build.json` exclusions preserve `tests/pack.spec.ts`'s `59`-file npm tarball snapshot (`54` compiled `.js` files + `5` package root files).
- Confirmed temp-dir cleanup in `src/utils/ffmpegResolver.test.ts` (`afterEach`) and `suiteOutDir` cleanup in `after()`, and verified all E2E cases use isolated per-test directories within the `1–5` frame `mp4` budget.

### 📝 Documentation, Security & SEO Audit

- Confirmed no updates are required to `README.md`, `docs/*`, `web/*`, `package.json`, `THIRD_PARTY_NOTICES.md`, `Dockerfile`, or `mcp.json` since no public CLI flags, formats, dependencies, telemetry events, or security boundaries changed.

### 🔍 Findings & YAGNI Triage

- `🔴 Action Required`: None.
- `🟡 Recommendation`: None.
- `💡 Suggestion`: Refresh the historical `src/index.test.ts` reference in `## 🧪 Verification Plan` to `shared/dimensionUtils.test.ts` — **Disposition: Adopted**.

### 🚦 Verdict

- 🟢 Ready for Human Review

## 🎨 Subagent UI/UX Review

_N/A — No frontend components, layouts, styles, or Web Studio user-facing content are modified._

## 🛡️ Subagent Security Review

_N/A — No trust boundaries, untrusted-input parsers, sandboxing, CSP, or subprocess execution rules are altered._

## 📝 Change Log

- 2026-12-31: Initial spec created for GitHub Issue #2 test suite completion.
- 2026-12-31: Updated spec per Subagent Spec Review (`6a33e36a-d93b-46f9-b7fe-2b26aff74823`) to align `--keep-frames` and `--hold` E2E tests with the `1–5` frame budget and adopt `isDirectExecution()` / `-f` / `parsererror` recommendations (`🟢 Approved`).
- 2026-12-31: Implemented Items 1–5, verified `check:fast`, `test:unit`, `test:cli`, `test:mcp`, and `test:pack` (4/5 local checks; `59`-file tarball snapshot passed), completed Subagent PR Review (`6cb40d3a-5773-4b6e-b940-60950f7fd116`, `🟢 Ready for Human Review`), and moved spec to `🟡 To be reviewed`.
- 2027-01-01: Merged `origin/main` (`fd32299`) and addressed all 3 PR review comments on PR #379 (moved `getFrameFilename` to `shared/dimensionUtils.ts` + `shared/dimensionUtils.test.ts` keeping `src/index.ts` export-free without `isDirectExecution()`, made `ResolveFfmpegDeps` fields required, and made `force: boolean` required across `CliInvocationOptions` and all internal callers). Verified with `check:fast`, `test:unit`, `build`, `test:cli`, and Subagent PR Re-Review (`a3398ab1-03c0-4739-9228-51718464708a`, `🟢 Ready for Human Review`).
- 2027-01-01: Addressed follow-up review comment on PR #379 (`CliRunnerOptions` defaulting `force = true` in `renderFixture` / `renderAndProbe` / `assertCliFailure` while keeping `force: boolean` required on `buildCliRenderArgs`).
