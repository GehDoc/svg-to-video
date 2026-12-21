# Spec: Optimize CLI & MCP Test Execution Speed

**GitHub Issue**: N/A
**Status**: 🟠 Pending

## 🎯 Objective

Significantly reduce `npm run test:cli` and `npm run test:mcp` wall-clock execution time—which grew over the past two weeks due to switching the default format to single-threaded `libvpx-vp9` and doubling cold-spawned Puppeteer+FFmpeg test runs—while preserving full test coverage and strict Docker/CI hermeticity.

## 📊 Observed Baseline (`main` @ `be12311`)

- `npm run test:cli`: **2m 18s** (`137.7s`, 40 tests, 44 CLI subprocess spawns, 33 full Puppeteer+FFmpeg renders).
- `npm run test:mcp`: **34.6s** (`34.3s`, 16 tests, 23 `callTool` invocations, 9 full `render_svg_to_video` CLI subprocess renders + 2 MCP server spawns).
- Root bottlenecks measured directly:
  1. **`npx tsx` wrapper + eager `puppeteer`/`jsdom` module load**: `npx tsx src/index.ts --version` takes **~2.14s** (`node --import tsx` takes **~1.48s**, `node dist/src/index.js` takes **~0.97s**). Non-render CLI error/version tests spend **1.55s–1.95s** each before failing validation. Across ~56 CLI/MCP `npx tsx` spawns, `npx` + eager imports account for over half of total runtime.
  2. **Default format switch to `libvpx-vp9` without speed/threading flags (`e339fbd`, PR #308)**: Switching the default format from `mp4` (`libx264`) to `webm` (`libvpx-vp9` with no `-deadline`, `-cpu-used`, or `-row-mt 1`) shifted **13 CLI tests**—including `1080p` (`1920x1080`), `1080x1080`, `1080x1920`, and `--scale 2.0` (`1000x600`) at 24 frames each—onto single-threaded default `libvpx-vp9` (~1.89s FFmpeg time alone for 24×1080p frames vs ~1.30s with `-deadline good -cpu-used 4 -row-mt 1`).
  3. **Strict sequential execution & unvalidated MCP fast-fail**: `tests/cli.spec.ts` runs all 40 tests serially because several tests share output filenames under `./out-dir-test`, and `src/mcp.ts` does not run `validateOptions` (`quality`, `crf`, `bitrate`, `loop`) before spawning the CLI subprocess (causing the `quality: 0` negative test to take `1.54s`).

## 🛠 Technical Strategy

- **Core Technologies**: Node.js (`node:test`), `tsx`, Puppeteer, FFmpeg (`libvpx-vp9`), Docker CI (`node:24-trixie-slim`).
- **Architecture**: CLI (`src/index.ts`, `src/formats/`), MCP Server (`src/mcp.ts`), and Integration Test Suites (`tests/cli.spec.ts`, `tests/mcp.spec.ts`).
- **Hermetic Runner & Direct `tsx` Execution**:
  - Replace `npx tsx` spawns in `tests/cli.spec.ts`, `tests/mcp.spec.ts`, and `src/mcp.ts` (dev `.ts` fallback) with `process.execPath` invoking the resolved `tsx/cli` entrypoint (`createRequire(import.meta.url).resolve('tsx/cli')`), completely eliminating `npm exec` / `npx` startup overhead (~0.65s per spawn) while remaining 100% compatible with Docker CI (`Dockerfile` keeps `tsx` in `dependencies` under `/app/node_modules`, which Node resolves when `CWD=/app/data` without `devDependencies`).
  - In `src/mcp.ts`, resolve `tsx/cli` lazily _inside_ the `if (cliIndexPath.endsWith('.ts'))` branch (using `const require = createRequire(import.meta.url)` so `tests/pack.spec.ts`'s AST scanner audits it cleanly without touching module resolution in compiled `dist/src/mcp.js`).
  - Route the two raw `spawnSync('npx', ...)` calls in `tests/cli.spec.ts` (`1080x1080`, `1080x1920`) through `runCli(...)` so `NODE_ENV: 'test'` is consistently set.
- **Lazy-Load Heavy Runtime Modules (`puppeteer`, `jsdom`) & Safe Browser/FFmpeg Lifecycle**:
  - Dynamically `await import('puppeteer')` inside `launchBrowser()` in `src/index.ts` (resolving `LaunchOptions` type via `import type`) and dynamically `await import('jsdom')` only when `provider.capability.supportsCaptureMethod` is `true` (in `src/index.ts`, and cached via a module-level `cachedDomParser` helper in `src/mcp.ts` across repeated SVG tool calls). Fast-path invocations (`--version`, `--help`, invalid CLI options/paths/formats, and Lottie validation/SSRF rejection) exit immediately without paying `puppeteer` or `jsdom` startup cost.
  - Ensure `launchBrowser()` in `src/index.ts` runs inside the `try { ... } finally` cleanup scope (or spawn FFmpeg after `launchBrowser()` resolves) so an error during dynamic import or browser launch never leaves an orphaned FFmpeg child process.
- **In-Process MCP Option Validation (`src/mcp.ts`)**:
  - Hoist `fps`, `hold`, and shared `validateOptions()` checks (`duration`, `scale`, `resolution`, `transparent`, `bgColor`, `format`, `bitrate`, `crf`, `quality`, `loop`) in `src/mcp.ts` immediately _after_ the `typeof` parameter type guards and `isHosted` path-rejection guard (preserving `trackSecurityRejection()` telemetry and hosted sandboxing), and _before_ `fs.mkdtempSync`, writing inline `inputContent`, `JSDOM`, or `provider.validate()`.
  - Standardize `scale` error messaging on `validateOptions()`'s canonical CLI message (`Scale factor must be a positive finite number <= 4.`) and update the matching assertion in `tests/mcp.spec.ts` (`badScaleRes`) so CLI and MCP maintain strict message parity. Keep `loop` validation identical to CLI `validateOptions()` (no extra format-specific rejection).
- **Multithreaded VP9 Encoding Flags (`WebmFormatGenerator`, `MkvFormatGenerator`)**:
  - Pass `-deadline good -cpu-used 4 -row-mt 1` to `libvpx-vp9` in `WebmFormatGenerator.ts` and transparent `MkvFormatGenerator.ts`, accelerating WebM/transparent-MKV encoding in both production and tests while maintaining `good`-deadline rate control (trading a negligible compression-efficiency margin for significantly faster multi-threaded encoding, documented in `docs/ARCHITECTURE.md`).
- **Async `runCli`, Isolated Test Output Directories, Strict 2-Slot Concurrency & Right-Sized Frame Counts**:
  - Convert `runCli()` in `tests/cli.spec.ts` from blocking `spawnSync` to async `child_process.spawn` returning `{ status, stdout, stderr }` (using argument arrays, never shell strings) and update CLI test callbacks to `async` / `await runCli(...)` so `node:test` concurrency actually executes concurrently without blocking the event loop.
  - Isolate per-test output directories under `outputDir` using `path.join(outputDir, '<unique-case>')` (preserving `path.join` normalization expected by `--json` `data.outputFile` assertions) so parallel tests never collide on shared filenames (`font-test.webm`, `loop-test.webm`, `transparent-loop-test.webp`).
  - Enforce a strict **2-slot maximum concurrency bound** via an explicit 2-slot async semaphore in `runCli()` combined with `{ concurrency: 2 }` on leaf suites (keeping outer `describe('CLI Functionality', { concurrency: 1 }, ...)` or flattened leaf execution so nested `describe` blocks never multiply concurrency beyond `2` simultaneous Chromium+FFmpeg processes, safely within Docker `shm_size: 2gb`).
  - Right-size excessive frame counts on tests that only verify dimensions, scaling, CLI flags, metadata, or frame-file cleanup (e.g., `1080p`, `1080x1080`, `1080x1920`, `--scale 2.0`, `--keep-frames`/`no-keep-frames` with `>= 2` frames, `loop-test` auto-detect, `transparent-test` WebM keeping `-d 2` at lower FPS so `duration >= 2.0` still holds, `mcp.spec.ts` `1080x1080` and ephemeral WebM), while keeping `transparent-loop-test` GIF at `-d 1` and `>= 12 fps` so `extractFrame(..., 0.9)` continues verifying end-of-animation circle progression.
- **Security & Trust Boundaries**:
  - All subprocess invocations continue using `execFile` / `spawn` with argument arrays (zero shell string concatenation).
  - Pre-spawn validation in `src/mcp.ts` strictly enforces the same bounds as `src/index.ts` (`validateOptions`), and `tests/pack.spec.ts` verifies `dist/` imports remain clean under `--omit=dev`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems Engineer + Principal DevEx Engineer (`8924765b-6e98-4c50-8db7-37beca88dada`)_

### 🎯 Architecture & Strategy Assessment

- The spec accurately diagnoses the primary runtime bottlenecks (`npx` wrapper overhead, eager `puppeteer`/`jsdom` imports, single-threaded default `libvpx-vp9`, sequential CLI tests, and unvalidated MCP option fast-fails) and proposes high-leverage, Docker-hermetic optimizations. Core choices (`tsx/cli` via `createRequire`, dynamic `puppeteer`/`jsdom` imports, `validateOptions()` in `src/mcp.ts`, and VP9 `-deadline good -cpu-used 4 -row-mt 1`) align with `tests/pack.spec.ts` and `Dockerfile` (`tsx` is in `dependencies` and survives `npm prune --omit=dev`).

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blocker 1 — `spawnSync` blocks the event loop & nested `describe` concurrency multiplies processes (`tests/cli.spec.ts`)**: `spawnSync` freezes the Node event loop (zero real parallelism under `{ concurrency: 2 }`), and placing `{ concurrency: 2 }` on outer `describe('CLI Functionality', ...)` multiplies across child `describe` blocks (`2 × 2 = 4+` concurrent browsers). _Resolved in revised spec_: convert `runCli()` to async `spawn` with an explicit 2-slot async semaphore and `{ concurrency: 1 }` on outer suites / `{ concurrency: 2 }` on leaf suites.
- **🔴 Blocker 2 — MCP `scale` error-message mismatch (`src/mcp.ts` vs `validateOptions.ts`)**: `tests/mcp.spec.ts` (`badScaleRes`) asserts `/Scale must be a finite positive number/i`, whereas `validateOptions.ts` throws `'Scale factor must be a positive finite number <= 4.'`. _Resolved in revised spec_: standardize `src/mcp.ts` on `validateOptions()` and align the `tests/mcp.spec.ts` assertion with the canonical CLI message.
- **🟡 Recommendation 1 — Lazy `require.resolve('tsx/cli')` in `src/mcp.ts`**: Resolve inside `if (cliIndexPath.endsWith('.ts'))` using `const require = createRequire(import.meta.url)` so compiled `dist/src/mcp.js` never touches it while `tests/pack.spec.ts` still audits the specifier. _Incorporated._
- **🟡 Recommendation 2 — Hoist `validateOptions()` ahead of `mkdtempSync` & `JSDOM` in `src/mcp.ts`**: Avoid unnecessary temp-dir and DOM work on invalid inputs (also rejecting empty `bitrate: ""` / `resolution: ""`), while keeping `loop` rules identical to CLI. _Incorporated._
- **🟡 Recommendation 3 — Safe lazy imports, FFmpeg cleanup, and `JSDOM` caching**: Ensure `launchBrowser()` in `src/index.ts` is inside the `try`/`finally` cleanup scope (or FFmpeg spawns after `launchBrowser()`) and cache `DOMParser` across MCP SVG calls. _Incorporated._
- **🟡 Recommendation 4 — VP9 trade-off & docs/tests sync**: Document `-cpu-used 4 -row-mt 1` trade-off in `docs/ARCHITECTURE.md` and assert args in `src/formats/registry.test.ts`. _Incorporated._
- **🟡 Recommendation 5 — Test isolation `path.join` normalization, frame guardrails & `docs/SECURITY.md`**: Use `path.join` for `--json` `outputFile` parity, preserve `-d 2` on `transparent-test` WebM and `-d 1` / `>= 12 fps` on `transparent-loop-test` GIF, keep `--keep-frames >= 2`, and update `docs/SECURITY.md` example (`npx` reference). _Incorporated._
- **💡 Suggestions**: Note `tsx/cli` spawns one inner Node process (still removes ~0.65s `npx` overhead cleanly via documented `"./cli"` export); keep short-lived `e2e.ts` `ffprobe`/`ffmpeg` helpers synchronous after `await runCli(...)`.

### 🚦 Verdict

- **🔴 Needs Revision** on initial draft (both `🔴 Blockers` and all `🟡 Recommendations` above have been addressed in the revised Technical Strategy and Task List prior to PR creation and developer kickoff).

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Address both `🔴 Blockers` and `🟡 Recommendations` in the revised spec
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Direct `tsx` Invocation, Lazy Module Loading & MCP Pre-Validation**
  - [ ] Resolve `tsx/cli` via `createRequire` + `process.execPath` in `tests/cli.spec.ts`, `tests/mcp.spec.ts`, and lazily inside `.ts` branch of `src/mcp.ts`
  - [ ] Convert `runCli()` in `tests/cli.spec.ts` to async `spawn` with a strict 2-slot async semaphore and route all CLI spawns (including `1080x1080` and `1080x1920`) through `runCli(...)` so `NODE_ENV: 'test'` is uniform
  - [ ] Lazy-load `puppeteer` and `jsdom` in `src/index.ts` (and cache lazy `jsdom` `DOMParser` in `src/mcp.ts`), ensuring `launchBrowser()` cannot orphan a spawned FFmpeg process
  - [ ] Hoist `fps`, `hold`, and `validateOptions()` in `src/mcp.ts` ahead of `mkdtempSync`/`JSDOM` and align `badScaleRes` assertion in `tests/mcp.spec.ts` with canonical CLI `Scale factor` message
- [ ] **VP9 Encoder Speed & Threading**
  - [ ] Add `-deadline good -cpu-used 4 -row-mt 1` to `libvpx-vp9` in `WebmFormatGenerator.ts` and transparent `MkvFormatGenerator.ts`
  - [ ] Update unit tests in `src/formats/registry.test.ts`
- [ ] **Test Isolation, Bounded Concurrency & Frame-Count Optimization**
  - [ ] Isolate per-test output directories in `tests/cli.spec.ts` using `path.join(outputDir, ...)` to eliminate file collisions
  - [ ] Enable bounded `{ concurrency: 2 }` on leaf suites (with `{ concurrency: 1 }` outer suite + 2-slot `runCli` semaphore) in `tests/cli.spec.ts`
  - [ ] Right-size frame counts/FPS on non-encoding structural tests in `tests/cli.spec.ts` and `tests/mcp.spec.ts` while preserving all behavioral assertions (`duration >= 2.0`, `0.9s` GIF progression, `--keep-frames >= 2`, metadata, alpha)
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Document VP9 `-deadline good -cpu-used 4 -row-mt 1` encoding trade-off in `docs/ARCHITECTURE.md`
  - [ ] Audit `docs/SECURITY.md` (update subprocess invocation example and MCP validation symmetry)
  - [ ] Verify `npm run test:pack` and `npm run check:fast`
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review (`git diff main`)
  - [ ] Complete independent subagent security review for CLI/MCP subprocess & validation changes
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (if applicable)
  - [ ] Audit Docker Hub & HuggingFace Space (if applicable)

## 🧪 Verification Plan

- [ ] Automated Tests: `time npm run test:cli && time npm run test:mcp` — verify 100% pass rate and measure wall-clock speedup vs baseline (`137.7s` CLI / `34.3s` MCP).
- [ ] Unit & Package Tests: `npm run test:unit` and `npm run test:pack` pass cleanly.
- [ ] Docker Hermeticity Verification: verify `tests/cli.spec.ts` and `tests/mcp.spec.ts` pass under Docker Compose (`docker compose run` / CI check).
- [ ] Build & Lint: `npm run check:fast` and `npm run build` pass with zero warnings.

## 🕵️ Subagent PR Review

_Pending implementation._

## 🛡️ Subagent Security Review

_Pending implementation._

## 📝 Change Log

- 2026-12-21: Initial spec created by Antigravity; updated to resolve independent subagent review blockers (`async` `runCli` + 2-slot concurrency cap, MCP `validateOptions` scale message parity) and recommendations.
