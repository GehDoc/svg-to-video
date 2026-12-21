# Spec: Optimize CLI & MCP Test Execution Speed

**GitHub Issue**: N/A
**Status**: 🟢 Completed

## 🎯 Objective

Significantly reduce `npm run test:cli` and `npm run test:mcp` wall-clock execution time—which grew over the past two weeks due to switching the default format to `libvpx-vp9` and doubling cold-spawned Puppeteer+FFmpeg test runs—while improving `CONTRIBUTING.md` testing guidelines to prevent future regressions, preserving production WebM encoding quality, and keeping local and Docker CI runs hermetic.

## 📊 Observed Baseline (`main` @ `be12311`)

- `npm run test:cli`: **2m 18s** (`137.7s`, 40 tests, 44 CLI subprocess spawns, 33 full Puppeteer+FFmpeg renders).
- `npm run test:mcp`: **34.6s** (`34.3s`, 16 tests, 23 `callTool` invocations, 9 full `render_svg_to_video` CLI subprocess renders + 2 MCP server spawns).
- Root bottlenecks measured directly:
  1. **`npx tsx` wrapper + eager `puppeteer`/`jsdom` module load**: `npx tsx src/index.ts --version` takes **~2.14s** (`node --import tsx` takes **~1.48s**, `node dist/src/index.js` takes **~0.97s**). Non-render CLI error/version tests spend **1.55s–1.95s** each before failing validation. Across ~56 CLI/MCP `npx tsx` spawns, `npx` + eager imports account for over half of total runtime.
  2. **Default format switch to `libvpx-vp9` (`e339fbd`, PR #308)**: Switching the default format from `mp4` (`libx264`) to `webm` (`libvpx-vp9`) shifted **13 CLI tests**—including `1080p` (`1920x1080`), `1080x1080`, `1080x1920`, and `--scale 2.0` (`1000x600`) at 24 frames each—onto `libvpx-vp9` (~1.89s FFmpeg time alone for 24×1080p frames) even though those tests do not specifically test WebM encoding.
  3. **Strict sequential execution & unvalidated MCP fast-fail**: `tests/cli.spec.ts` runs all 40 tests serially because several tests share output filenames under `./out-dir-test`, and `src/mcp.ts` does not run `validateOptions` (`quality`, `crf`, `bitrate`, `loop`) before spawning the CLI subprocess (causing the `quality: 0` negative test to take `1.54s`).

## 🛠 Technical Strategy

- **Core Technologies**: Node.js (`node:test`), `tsx`, Puppeteer, FFmpeg, Docker CI (`node:24-trixie-slim`).
- **Architecture**: CLI (`src/index.ts`, `src/formats/`), MCP Server (`src/mcp.ts`), Integration Test Suites (`tests/cli.spec.ts`, `tests/mcp.spec.ts`), and Contributor Testing Guidelines (`CONTRIBUTING.md`).
- **Hermetic Runner & Direct `tsx` Execution**:
  - Replace `npx tsx` spawns in `tests/cli.spec.ts`, `tests/mcp.spec.ts`, and `src/mcp.ts` (dev `.ts` fallback) with `process.execPath` invoking the resolved `tsx/cli` entrypoint (`createRequire(import.meta.url).resolve('tsx/cli')`), eliminating `npm exec` / `npx` startup overhead (~0.65s per spawn) while remaining 100% compatible with Docker CI (`Dockerfile` keeps `tsx` in `dependencies` under `/app/node_modules`, which Node resolves when `CWD=/app/data` without `devDependencies`).
  - In `src/mcp.ts`, resolve `tsx/cli` lazily _inside_ the `if (cliIndexPath.endsWith('.ts'))` branch (using `const require = createRequire(import.meta.url)` so `tests/pack.spec.ts`'s AST scanner audits it cleanly without touching module resolution in compiled `dist/src/mcp.js`).
  - Route the two raw `spawnSync('npx', ...)` calls in `tests/cli.spec.ts` (`1080x1080`, `1080x1920`) through `runCli(...)` so `NODE_ENV: 'test'` is consistently set.
- **Lazy-Load Heavy Runtime Modules (`puppeteer`, `jsdom`) & Safe Browser/FFmpeg Lifecycle (Folded from `#324` Item 3a)**:
  - Dynamically `await import('puppeteer')` inside `launchBrowser()` in `src/index.ts` (resolving `LaunchOptions` type via `import type`) and dynamically `await import('jsdom')` only when `provider.capability.supportsCaptureMethod` is `true` (in `src/index.ts`, and cached via a module-level `cachedDomParser` helper in `src/mcp.ts` across repeated SVG tool calls). Fast-path invocations (`--version`, `--help`, invalid CLI options/paths/formats, and Lottie validation/SSRF rejection) exit immediately without paying `puppeteer` or `jsdom` startup cost.
  - **Folded from `#324` Item 3(a)**: Spawn `ffmpegProcess` _after_ `launchBrowser()` (and keep both inside the unified `try { ... } finally` cleanup scope) so a dynamic import or browser-launch failure never orphans an FFmpeg child process or leaves a 0-byte output file.
- **Faster PNG Frame Capture via `optimizeForSpeed: true` (Folded from `#329` Item 2a)**:
  - **Folded from `#329` Item 2(a)**: Pass `optimizeForSpeed: true` in `ScreenshotOptions` (`src/index.ts`), which is natively supported in Puppeteer `v25.8.0` alongside `omitBackground: true` PNG capture and preserves alpha-channel PNG output while reducing per-frame zlib compression overhead in Chromium.
- **In-Process MCP Option Validation (`src/mcp.ts`)**:
  - Hoist `fps`, `hold`, and shared `validateOptions()` checks (`duration`, `scale`, `resolution`, `transparent`, `bgColor`, `format`, `bitrate`, `crf`, `quality`, `loop`) in `src/mcp.ts` immediately _after_ the `typeof` parameter type guards and `isHosted` path-rejection guard (preserving `trackSecurityRejection()` telemetry and hosted sandboxing), and _before_ `fs.mkdtempSync`, writing inline `inputContent`, `JSDOM`, or `provider.validate()`.
  - Standardize `scale` error messaging on `validateOptions()`'s canonical CLI message (`Scale factor must be a positive finite number <= 4.`) and update the matching assertion in `tests/mcp.spec.ts` (`badScaleRes`) so CLI and MCP maintain strict message parity. Keep `loop` validation identical to CLI `validateOptions()`.
- **Preserve Production VP9 Quality & Dynamic Threading; Use Explicit Fast Format on Non-WebM Tests**:
  - Do **not** hardcode `-cpu-used 4` in `WebmFormatGenerator.ts` or `MkvFormatGenerator.ts` (since `-cpu-used` trades production compression quality/size for speed and is not CPU-core scaling). Instead, add `-row-mt 1` to `libvpx-vp9` (verified empirically on 24×1080p frames: `1.955s` ➔ `1.540s` [-21% wall-clock] and `20,457` ➔ `20,148` bytes with FFmpeg's dynamic auto thread pool and zero quality regression).
  - In `tests/cli.spec.ts`, keep explicit WebM default-format verification (e.g., `font-test.svg` default WebM test, `transparent-test.svg` WebM alpha test, and `--bitrate`/`--crf` test), while passing `--format mp4` on non-WebM structural/dimension/flag tests (`1080p`, `1080x1080`, `1080x1920`, `--scale 2.0`, `--quiet`, `--json`, `--bg-color`, `--metadata`, `--keep-frames`, `no-keep-frames`) so default-format changes do not silently shift unrelated tests onto `libvpx-vp9`.
- **Async `runCli`, Isolated Test Output Directories, Dynamic CI / Capped Local Concurrency & Right-Sized Frame Counts**:
  - Convert `runCli()` in `tests/cli.spec.ts` from blocking `spawnSync` to async `child_process.spawn` returning `{ status, stdout, stderr }` (using argument arrays, never shell strings) and update CLI test callbacks to `async` / `await runCli(...)`.
  - Isolate per-test output directories under `outputDir` using `path.join(outputDir, '<unique-case>')` (preserving `path.join` normalization expected by `--json` `data.outputFile` assertions) so parallel tests never collide on shared filenames.
  - Match the repository's `playwright.config.ts` local/CI resource policy: cap local `tests/cli.spec.ts` concurrency to **`1`** (`!process.env.CI`) to avoid exhausting the developer's machine, and allow bounded parallel execution in CI (`process.env.CI ? Math.min(2, os.cpus().length) : 1`, or dynamic `os.availableParallelism()` capped safely within Docker's `shm_size: 2gb`) via an explicit async semaphore + leaf suite concurrency (`{ concurrency: 1 }` on outer `describe`).
  - Right-size excessive frame counts on tests that only verify dimensions, scaling, CLI flags, metadata, or frame-file cleanup (e.g., `1080p`, `1080x1080`, `1080x1920`, `--scale 2.0`, `--keep-frames`/`no-keep-frames` with `>= 2` frames, `loop-test` auto-detect, `transparent-test` WebM keeping `-d 2` at lower FPS so `duration >= 2.0` still holds, `mcp.spec.ts` `1080x1080` and ephemeral WebM), while keeping `transparent-loop-test` GIF at `-d 1` and `>= 12 fps` so `extractFrame(..., 0.9)` continues verifying end-of-animation circle progression.
- **Prevent Future Regressions via `CONTRIBUTING.md` Testing Strategy Updates**:
  - Document explicit CLI/MCP E2E test engineering standards in `CONTRIBUTING.md`:
    1. **No `npx` in tests / uniform `runCli` wrapper**: Always invoke `.ts` entrypoints via `process.execPath` + `tsx/cli`, and route all CLI test spawns through the shared `runCli()` helper (`NODE_ENV: 'test'`).
    2. **Minimal frame & explicit fast-format budget**: Non-codec tests (flags, dimensions, metadata, cleanup) must use minimal frame counts (`1–3` frames) and an explicit fast format (`--format mp4` / `apng`) rather than relying on the default format; exhaustive invalid-input permutations belong in unit tests (`*.test.ts`).
    3. **Isolated per-test output directories & async bounded concurrency**: Never write to shared root filenames in `out-dir-test`; use unique per-test subdirectories (`path.join(outputDir, '<test-slug>')`), async `spawn`, and the local-capped / CI-parallel concurrency helper.
    4. **Performance check gate**: Time `npm run test:cli` / `npm run test:mcp` (or run `npm run benchmark:ci`) when adding E2E tests or changing default formats/encoders.
- **Security & Trust Boundaries**:
  - All subprocess invocations continue using `execFile` / `spawn` with argument arrays (zero shell string concatenation).
  - Pre-spawn validation in `src/mcp.ts` strictly enforces the same bounds as `src/index.ts` (`validateOptions`), and `tests/pack.spec.ts` verifies `dist/` imports remain clean under `--omit=dev`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems Engineer + Principal DevEx Engineer (`8924765b-6e98-4c50-8db7-37beca88dada`)_

### 🎯 Architecture & Strategy Assessment

- The spec accurately diagnoses the primary runtime bottlenecks (`npx` wrapper overhead, eager `puppeteer`/`jsdom` imports, `libvpx-vp9` default-format impact, sequential CLI tests, and unvalidated MCP option fast-fails) and proposes high-leverage, Docker-hermetic optimizations aligned with `tests/pack.spec.ts` and `Dockerfile`.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blocker 1 — `spawnSync` blocks the event loop & nested `describe` concurrency multiplies processes (`tests/cli.spec.ts`)**: _Resolved_: `runCli()` converted to async `spawn` with an explicit concurrency semaphore and `{ concurrency: 1 }` outer suite (`1` locally, bounded parallel in CI).
- **🔴 Blocker 2 — MCP `scale` error-message mismatch (`src/mcp.ts` vs `validateOptions.ts`)**: _Resolved_: standardize `src/mcp.ts` on `validateOptions()` (`Scale factor must be a positive finite number <= 4.`) and align `tests/mcp.spec.ts` (`badScaleRes`).
- **🟡 Recommendations 1–5**: Lazy `require.resolve('tsx/cli')` in `src/mcp.ts`, hoist `validateOptions()` ahead of `mkdtempSync`/`JSDOM`, cache `DOMParser` in `src/mcp.ts`, protect `launchBrowser()` + FFmpeg spawn inside `try`/`finally`, preserve frame-count guardrails and `path.join` normalization, and update `docs/SECURITY.md`. _All incorporated._

### 🚦 Verdict

- **🔴 Needs Revision** on initial draft; revised spec resolves all blockers and recommendations.

---

## 🔗 Cross-Issue Audit (`#324`, `#328`, `#329`)

_Audited by: Cross-Issue & DevEx Auditor (`4ca1f5f3-b8cd-4372-9072-3acf3f2b8972`)_

### 📋 Overlap & Fold-In Summary

- **Issue `#324`** (`fix(security): harden CLI/MCP SVG CSP, browser sandbox flags, process cleanup, and hosted concurrency`):
  - **Folded into this PR**: Item 3(a) — spawn `ffmpegProcess` _after_ `launchBrowser()` inside `try/finally` (`src/index.ts:581-618`) so browser-launch failures never orphan FFmpeg or leave 0-byte files. Also removes the `npx` wrapper layer from dev MCP subprocess spawns (`src/mcp.ts:843-859`).
  - **Left for `#324`**: Item 1 (`SvgCLIStrategy` CSP/JS/WebRTC/infinite-loop hardening), Item 2 (`--no-sandbox` gating and audited `src/mcp.ts` `{ ...process.env }` allowlist), Item 3(b)/(c)/(d) (per-frame Puppeteer timeouts, wedged `handleSignal` fallback, `detached` process-group `SIGKILL` in `src/mcp.ts`), Item 4 (hosted `MCP_HOSTED` concurrency semaphore in `src/mcp.ts`).
- **Issue `#328`** (`feat(formats): remove opaque-only MOV from Web Studio, fix Safari default, and align Web/CLI parity`):
  - **Zero overlap** — all `#328` Web Studio/parity items remain untouched and open.
- **Issue `#329`** (`perf(pipeline): align WebCodecs colorimetry, speed up CLI frame capture, and evaluate MCP browser pooling`):
  - **Folded into this PR**: Item 2(a) (`optimizeForSpeed: true` on `page.screenshot()` in `src/index.ts:631-633`) and Item 3 cold-start mitigation (`tsx/cli` without `npx`, lazy `puppeteer`/`jsdom` imports, cached `DOMParser`, hoisted `validateOptions()`).
  - **Left for `#329`**: Item 1 (`MediaBunnyEngine` colorimetry/alpha/rate controls), Item 2(b) (`LottieCLIStrategy` direct `<canvas>` readback), Item 3 (warm Chromium `browser.createBrowserContext()` pooling and MCP Base64/50 MiB payload delivery redesign).

### 📝 Draft Notes to the Planner (for `#324`, `#328`, `#329`)

- **Note for `#324`**: Document that `fix/cli-mcp-test-performance` resolves FFmpeg orphan cleanup on `launchBrowser()` failure (`src/index.ts:581-618`) and removes the `npx` wrapper layer in dev MCP spawns (`src/mcp.ts:843-859`), while Items 1, 2, 3(b-d), and 4 remain open in `#324`.
- **Note for `#328`**: Confirm zero overlap; note that `MAX_FPS = 240` is already unified in `shared/dimensionUtils.ts:19`.
- **Note for `#329`**: Document that `fix/cli-mcp-test-performance` resolves CLI/MCP cold-start overhead (`npx` removal, lazy `puppeteer`/`jsdom`, cached `DOMParser`, hoisted `validateOptions()`) and `optimizeForSpeed: true` PNG capture (`src/index.ts:631-633`), while `MediaBunnyEngine`, Lottie direct `<canvas>` readback, warm Chromium pooling, and MCP media delivery redesign remain open in `#329`.

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review (`8924765b-6e98-4c50-8db7-37beca88dada`)
  - [x] Complete cross-issue & DevEx audit against `#324`, `#328`, `#329` (`4ca1f5f3-b8cd-4372-9072-3acf3f2b8972`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`) & post planner notes on `#324`, `#328`, `#329` (if approved)
- [x] **Direct `tsx` Invocation, Lazy Module Loading & MCP Pre-Validation**
  - [x] Resolve `tsx/cli` via `createRequire` + `process.execPath` in `tests/cli.spec.ts`, `tests/mcp.spec.ts`, and lazily inside `.ts` branch of `src/mcp.ts`
  - [x] Convert `runCli()` in `tests/cli.spec.ts` to async `spawn` with a bounded semaphore (`1` locally, `2` in CI) and route all CLI spawns (including `1080x1080` and `1080x1920`) through `runCli(...)` so `NODE_ENV: 'test'` is uniform
  - [x] Lazy-load `puppeteer` and `jsdom` in `src/index.ts` (and cache lazy `jsdom` `DOMParser` in `src/mcp.ts`), spawning FFmpeg after `launchBrowser()` inside `try/finally` (`#324` item 3a)
  - [x] Add `optimizeForSpeed: true` to `ScreenshotOptions` in `src/index.ts` (`#329` item 2a) and verify alpha/PNG parity
  - [x] Hoist `fps`, `hold`, and `validateOptions()` in `src/mcp.ts` ahead of `mkdtempSync`/`JSDOM` and align `badScaleRes` assertion in `tests/mcp.spec.ts` with canonical CLI `Scale factor` message
- [x] **VP9 Threading & Non-WebM Test Format Cleanup**
  - [x] Add `-row-mt 1` (dynamic auto threads, zero quality regression) to `libvpx-vp9` in `WebmFormatGenerator.ts` and transparent `MkvFormatGenerator.ts` (without hardcoding `-cpu-used`)
  - [x] Update unit tests in `src/formats/registry.test.ts`
  - [x] Pass explicit `--format mp4` on non-WebM structural/dimension/flag tests in `tests/cli.spec.ts` while keeping dedicated default-WebM coverage
- [x] **Test Isolation, Local/CI Concurrency & Frame-Count Optimization**
  - [x] Isolate per-test output directories in `tests/cli.spec.ts` using `path.join(outputDir, ...)` to eliminate file collisions
  - [x] Right-size frame counts/FPS on non-encoding structural tests in `tests/cli.spec.ts` and `tests/mcp.spec.ts` while preserving all behavioral assertions (`duration >= 2.0`, `0.9s` GIF progression, `--keep-frames >= 2`, metadata, alpha)
- [x] **Testing Strategy, Documentation & Security Pre-Flight**
  - [x] Update `CONTRIBUTING.md` with the 4 CLI/MCP testing strategy standards (no `npx` / shared `runCli`, minimal frame & fast-format budget, isolated per-test dirs + local-capped/CI-parallel concurrency, timing verification)
  - [x] Audit `docs/ARCHITECTURE.md` and `docs/SECURITY.md` (update subprocess invocation example and FFmpeg/browser cleanup notes)
  - [x] Verify `npm run test:pack` and `npm run check:fast`
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent subagent security review for CLI/MCP subprocess & validation changes
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (if applicable)
  - [ ] Audit Docker Hub & HuggingFace Space (if applicable)

## 🧪 Verification Plan

- [x] Automated Tests:
  - `npm run test:cli` (local, `CLI_CONCURRENCY=1`): **40/40 passed in 86.3s** (down from `137.7s` baseline, `-37.3%`).
  - `CI=true npm run test:cli` (`CLI_CONCURRENCY=2`): **40/40 passed in 58.7s** (down from `137.7s` baseline, `-57.4%`).
  - `npm run test:mcp`: **16/16 passed in 25.5s** (down from `34.3s` baseline, `-25.7%`).
- [x] Unit & Package Tests: `npm run test:unit` (all root/shared + 41 Web test files / 231 tests) and `npm run test:pack` (5/5) passed cleanly.
- [x] Docker Hermeticity Verification: verified `tsx/cli` resolution against `dependencies` / `--omit=dev` tarball install (`test:pack`); remote `docker-integration-tests` job verified by PR #345 CI run (`CI/CLI & MCP Integration Tests (Docker)` passed).
- [x] Build & Lint: `npm run check:fast` (`eslint --max-warnings=0`, Prettier, `tsc --noEmit` root + `web`) and `npm run build` passed with zero warnings.

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer + Principal DevEx Engineer (`b7d98052-2aa1-435e-959f-f46af6186f18`)_

### 🎯 Scope & Diff Verification

- All 10 modified code/doc files (`src/index.ts`, `src/mcp.ts`, `src/formats/generators/WebmFormatGenerator.ts`, `src/formats/generators/MkvFormatGenerator.ts`, `src/formats/registry.test.ts`, `tests/cli.spec.ts`, `tests/mcp.spec.ts`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`) strictly match the spec with zero debug logs or stray diffs and full preservation of pixel, alpha, metadata, loop, dimension, duration, `--keep-frames`, and error-path assertions.

### 🛡️ Runtime Safety, Memory & Security

- `launchBrowser()` + `ffmpegProcess` unified `try/finally` cleanup, lazy `puppeteer`/`jsdom` imports, `cachedDomParser` promise caching, async `runCli()` bounded semaphore (`1` locally, `2` in CI), `NODE_ENV: 'test'` uniformity, isolated per-test `outDir`s, and Docker-hermetic `tsx/cli` resolution verified.

### 📝 Documentation, Security & SEO Audit

- `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, and `Test Fixtures & Inline Payload Standard` verified in sync with code.

### 🔍 Findings

- **🟡 Recommendation**: Fix microtask slot-overshoot in `tests/cli.spec.ts` `acquireCliSlot()` / `releaseCliSlot()` by transferring the slot directly to `next()` instead of decrementing before `await` resumption. _Addressed and re-verified (`CI=true npm run test:cli` 58.7s)._

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditor — CLI / MCP / Core (`f218f9b5-4931-441b-ba08-d26ae50e0949`)_

### 🧭 Trust Boundary & Surface Assessment

- **Subprocess & Argument Injection (`src/mcp.ts`, `src/index.ts`, `WebmFormatGenerator.ts`, `MkvFormatGenerator.ts`, `tests/`)**: Verified `process.execPath` + `require.resolve('tsx/cli')` and static FFmpeg `-row-mt 1` argument arrays with zero shell interpolation.
- **Pre-Spawn Validation Symmetry & `MCP_HOSTED=true` (`src/mcp.ts`)**: Verified `typeof` guards, `isHosted` rejection + `trackSecurityRejection()`, hoisted `validateOptions()`, inline byte caps, and `fs.statSync` bounds execute before `mkdtempSync`, `getDomParser()`, or CLI spawning.
- **Process, Temp-Dir & `DOMParser` Lifecycles (`src/index.ts`, `src/mcp.ts`)**: Verified `launchBrowser()` precedes FFmpeg spawn inside `try/finally`, `tempWorkDir` cleanup runs unconditionally in `finally`, and shared inert `DOMParser` carries no cross-request contamination.
- **`docs/SECURITY.md` Claim Verification**: All updated subprocess and lifecycle claims match implementation.

### 🔍 Security Findings

- **CLI / MCP / Core**:
  - **🔴 Critical / High**: None.
  - **🟠 Medium**: None.
  - **🟡 Low / Hardening**:
    1. Defer partial-output `fs.unlinkSync` in `src/index.ts` until after `await ffmpegExitPromise` in `finally` (avoiding transient `EBUSY` on Windows). _Addressed._
    2. Validate `inputFilePath`/`svgFilePath`/`inputContent`/`svgContent` types individually before `??` coalescing and guard `inputFilePath !== undefined` for `isHosted` in `inspect_svg_animation` (`src/mcp.ts`). _Addressed._
  - **💡 Defense-in-Depth**: Pre-spawn `MAX_TOTAL_FRAMES` check in `src/mcp.ts` and promise-cached `getDomParser()` initialization. _Addressed._

### 🚦 Security Verdict

- **🟢 Approved**

## 📝 Change Log

- 2026-12-21: Initial spec created by Antigravity; updated to resolve independent subagent review blockers (`async` `runCli` + bounded concurrency, MCP `validateOptions` scale message parity), incorporate `#324`/`#328`/`#329` cross-issue audit, preserve production VP9 quality (`!CI` capped at 1 worker locally), and add `CONTRIBUTING.md` testing strategy standards.
- 2026-12-21: Developer approved kickoff (`🔵 In Progress`); posted planner notes to GitHub Issues `#324`, `#328`, and `#329`; confirmed `-row-mt 1` yields ~21% VP9 speedup with no quality loss.
- 2026-12-21: Implementation, post-review hardening, verification (`test:cli` 86.3s local / 58.7s CI vs 137.7s baseline; `test:mcp` 25.5s vs 34.3s baseline), and independent PR (`b7d98052`) & Security (`f218f9b5`) reviews complete; transitioned to `🟡 To be reviewed`.
- 2026-12-21: Addressed PR #345 review feedback by extracting shared lazy `JSDOM` loader into `src/utils/domParser.ts` (`resolveDomParserForProvider`), unifying `fps`/`hold`/`validateTotalFrames` validation in `src/utils/validateOptions.ts` across CLI & MCP, updating `tests/pack.spec.ts` (`50` files), and adding a clarifying comment on `createRequire` in `src/mcp.ts`. Re-verified `check:fast`, `test:unit`, `test:pack` (`5/5`), `test:cli` (`40/40`, `89.4s` local), and `test:mcp` (`16/16`, `28.9s`).
- 2026-12-21: Developer approved PR #345; bumped version to `0.49.12` and archived spec to `specs/completed/cli-mcp-test-performance.md` (`🟢 Completed`).
