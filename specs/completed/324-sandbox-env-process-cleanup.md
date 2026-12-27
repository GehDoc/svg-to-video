# Spec: 324 - Browser Sandbox Gating and Standard Process Cleanup

**GitHub Issue**: [Part of #324](https://github.com/GehDoc/svg-to-video/issues/324)
**Status**: 🟢 Completed

## 🎯 Objective

Keep Chromium's OS sandbox enabled by default on all hosts (adding `--no-sandbox` / `--disable-setuid-sandbox` only when explicitly requested via `--no-sandbox` or `PUPPETEER_ARGS`, with the container boundary configured explicitly in `Dockerfile`), separate Puppeteer browser lifecycle behind a focused `PuppeteerDriver` (`src/utils/puppeteerDriver.ts`) using Puppeteer 25's built-in options plus a `5s` `SIGKILL` close fallback, coordinate CLI cancellation across Puppeteer and FFmpeg uniformly via a standard `AbortSignal` (`child_process.spawn(..., { signal, killSignal: 'SIGKILL' })`), and encapsulate MCP subprocess execution, task tracking, signal handlers, and `SIGTERM` ➔ `SIGKILL` graceful shutdown in `McpProcessRunner` (`src/utils/mcpProcessRunner.ts`).

## 🛠 Technical Strategy

- **Core Technologies**: Puppeteer 25 (`LaunchOptions.protocolTimeout`, `handleSIGINT/SIGTERM/SIGHUP: false`, `signal: AbortSignal`), Node.js `child_process.spawn` (`signal`, `killSignal: 'SIGKILL'`) & `execFile` (`killSignal: 'SIGTERM'`, `AbortSignal`), TypeScript (`src/utils/puppeteerDriver.ts`, `src/utils/processSignals.ts`, `src/utils/mcpProcessRunner.ts`, `src/index.ts`, `src/mcp.ts`), Docker (`Dockerfile`).
- **Architecture**:
  - **Puppeteer Browser Driver & Sandbox Control (`src/utils/puppeteerDriver.ts`, `Dockerfile`)**:
    - `resolveSandboxArgs(explicitArgs, allowNoSandboxFlag)`:
      - Keeps Chromium's OS sandbox **enabled** by default (no runtime OS, UID, or container-cgroup probing in Node.js).
      - Prepends `['--no-sandbox', '--disable-setuid-sandbox']` (deduplicated) only when explicitly requested via CLI `--no-sandbox` (`options.sandbox === false`) or `PUPPETEER_ARGS`.
      - Official container images set `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` explicitly in `Dockerfile`.
    - `PuppeteerDriver` (`{ browserArgs, protocolTimeoutMs, closeTimeoutMs, signal, executablePath?, launchFn? }` — strictly scoped to Puppeteer, zero FFmpeg or `process.on` coupling):
      - `launch()`: rejects if `signal.aborted`, launches Puppeteer with `protocolTimeout: 30_000`, `handleSIGINT/SIGTERM/SIGHUP: false`, and `signal`, skipping `channel: 'chrome'` fallback if aborted or `TimeoutError` (and closing immediately if aborted mid-launch); subscribes to `signal` `'abort'` to trigger `close()`.
      - `close()`: removes any `'abort'` listener and races `browser.close()` once (`closePromise`) against `5s` `SIGKILL` via `-child.pid` / `child.kill('SIGKILL')`, clearing its timer in `finally`.
  - **CLI Signal Coordination & FFmpeg Cancellation (`src/utils/processSignals.ts`, `src/index.ts`)**:
    - `withAbortSignals()` (`src/utils/processSignals.ts`) registers `SIGINT`/`SIGTERM`/`SIGHUP` once around `run()` via an `AbortController` (`controller.abort()` + `tracker.cancel()`) and passes `controller.signal` uniformly to `PuppeteerDriver`, `renderAndEncodeFrames()`, and `child_process.spawn(ffmpegPath, args, { signal, killSignal: 'SIGKILL' })` (settling `ffmpegExitPromise` on `'close'` when spawned so `fs.unlinkSync(outputFullPath)` runs only after file handles release, or immediately on pre-spawn `'error'`).
    - Unwinds all cancellations cleanly through `renderAndEncodeFrames()`'s single `try/catch/finally` cleanup block and checks `signal.aborted` across launch, FFmpeg spawn/exit, `postProcess`, and `run()` exit (`flushAnalytics()` + `process.exit(130)`).
  - **MCP Subprocess Termination (`src/utils/mcpProcessRunner.ts`, `src/mcp.ts`)**:
    - `McpProcessRunner` takes required `{ timeoutMs, abortGraceMs }` (no speculative `maxBufferBytes` knob; optional `execFileFn` test seam only) per the `CONTRIBUTING.md` optionality discipline rule, wrapping Node `execFile` (`killSignal: 'SIGTERM'`), `AbortSignal` (`SIGTERM` ➔ `SIGKILL` grace fallback + `settled` sync-callback guard), `track()`, `abort()`, `shutdown()`, and `installSignalHandlers()` (`SIGINT` ➔ `130`, `SIGTERM` ➔ `0` with re-entrancy guard).
    - Wired in `src/mcp.ts` via `new McpProcessRunner({ timeoutMs: 180_000, abortGraceMs: 6_000 })`, `processRunner.aborted`, `processRunner.track(...)`, `processRunner.run(...)`, `server.onclose`, and `processRunner.installSignalHandlers(flushAnalytics)`.
- **Explicitly Out of Scope (Rationalized on Issue #324)**:
  - **MCP Child Environment Allowlist**: Preserves `{ ...process.env, SVG_TO_VIDEO_INTERFACE: 'mcp', ...(isHosted ? { MCP_HOSTED: 'true' } : {}) }`. Locally both processes share the same OS user trust boundary, and maintaining a cross-OS/GUI allowlist risks breaking Linux (KDE/GNOME/Wayland/X11), macOS, and Windows setups.
  - **Custom POSIX `-pid` / `SIGKILL` Process-Group Wrapper**: Unnecessary because `src/index.ts` runs an async Node event loop and handles `SIGTERM` directly (`execFile` with `killSignal: 'SIGTERM'` + `AbortSignal` suffices).
  - **PR 3 (`MCP_MAX_CONCURRENCY`)**: Deferred to PR 3 (`Closes #324`).
- **Key Dependencies**: Existing (`puppeteer`, Node built-ins `child_process`, `fs`, `path`). No new dependencies.
- **UI, Interaction & Motion Budget**: Not applicable — no Web Studio UI components or styles are modified.
- **Security & Trust Boundaries**:
  - Chromium runs with its OS sandbox enabled by default unless explicitly opted out (`--no-sandbox` CLI flag or `PUPPETEER_ARGS`, preconfigured in `Dockerfile`); `--no-sandbox` is never exposed in MCP tool schemas.
  - Puppeteer's `30s` `protocolTimeout` and `180s` MCP `SIGTERM` timeout bound hung renders and clean up Chromium/FFmpeg/temp dirs/partial outputs on cancellation or timeout.

## 🕵️ Subagent Spec Review

_Initial spec reviewed by Senior Node.js & Security Reviewer (`c298eb49-9098-4201-bee6-a767c3d90145`); simplified per owner PR #358 review feedback and documented on [Issue #324](https://github.com/GehDoc/svg-to-video/issues/324#issuecomment-8121401471)._

## ✅ Task List

- [x] **Scope Rationalization & Spec Update**
  - [x] Post scope rationale on Issue #324
  - [x] Update spec technical strategy (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Simplify Implementation & Delete Over-Engineered Modules**
  - [x] Delete `src/utils/processGroup.ts`, `src/utils/processGroup.test.ts`, `src/utils/puppeteerLifecycle.ts`, `src/utils/puppeteerLifecycle.test.ts`
  - [x] Revert `src/inputs/requestInterception.ts`, `src/utils/mcpConfig.ts`, `src/utils/mcpConfig.test.ts` to `main`
  - [x] Create concise `src/utils/browserSandbox.ts` and `src/utils/browserSandbox.test.ts`
  - [x] Simplify `src/index.ts` (CLI `--no-sandbox`, `resolveSandboxArgs`, `protocolTimeout: 30_000`, `handleSIGINT/SIGTERM/SIGHUP: false`, `AbortSignal`, `SIGHUP` handler, `isCancelled` checks, `closeBrowserWithFallback`, partial-output unlink)
  - [x] Simplify `src/mcp.ts` (`runCliExecFile` around `execFile` with `killSignal: 'SIGTERM'` + `AbortSignal` on `SIGINT`/`SIGTERM`/`server.onclose`, `activeRenderTasks` graceful shutdown wait, preserving `{ ...process.env }`)
- [x] **Packaging, Tests & Documentation**
  - [x] Update `tests/pack.spec.ts` (`REQUIRED_FILES` & file count `54` ➔ `55` for `dist/src/utils/browserSandbox.js`)
  - [x] Clean up `tests/cli.spec.ts` & `tests/mcp.spec.ts` (keep concise `--no-sandbox`, `SIGTERM`, `SIGINT` CLI checks; remove secret-stripping MCP test)
  - [x] Update `README.md`, `skills/svg-to-video/SKILL.md`, `docs/ANALYTICS.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md`
  - [x] Run `npm run check:fast`, `npm run test:unit`, `npm run build`, `npm run test:cli`, and `npm run test:mcp`
  - [x] Remove Linux/root container heuristics from `src/utils/browserSandbox.ts` and `src/utils/browserSandbox.test.ts` (explicit `--no-sandbox` / `PUPPETEER_ARGS` only)
  - [x] Configure `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` explicitly in `Dockerfile`
  - [x] Update `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md` for explicit container config
  - [x] Re-verify `npm run check:fast`, `npm run test:unit`, `npm run build`, `npm run test:cli`, and `npm run test:mcp`
  - [x] Extract `McpProcessRunner` (`src/utils/mcpProcessRunner.ts`) and unit tests (`src/utils/mcpProcessRunner.test.ts`), wire into `src/mcp.ts`, and update `tests/pack.spec.ts` (`55` ➔ `56`)
  - [x] Re-verify checks after `McpProcessRunner` extraction
  - [x] Document Interface & Optionality Discipline golden rule in `CONTRIBUTING.md` and tighten `McpProcessRunnerOptions` (`timeoutMs`, `abortGraceMs` required; drop `maxBufferBytes` knob)
  - [x] Replace `browserSandbox.*` + inline CLI launch/signal plumbing with `CliRenderDriver` (`src/utils/cliRenderDriver.ts` + `src/utils/cliRenderDriver.test.ts`), simplify `src/index.ts`, and update `tests/pack.spec.ts` & docs
  - [x] Re-verify checks (`check:fast`, `test:unit`, `build`, `test:cli`, `test:mcp`)
  - [x] Move `installSignalHandlers` into `McpProcessRunner` (`src/utils/mcpProcessRunner.ts`), extract shared CLI helpers (`tests/helpers/cli.ts`) + isolated `tests/cli-lifecycle.spec.ts` (`package.json` `test:cli`; full `cli.spec.ts` decomposition tracked in Issue #359), and re-verify suites
  - [x] Replace `CliRenderDriver` (`src/utils/cliRenderDriver.*`) with strictly scoped `PuppeteerDriver` (`src/utils/puppeteerDriver.*`), pass `AbortSignal` uniformly into `PuppeteerDriver` and FFmpeg `spawn(..., { signal, killSignal: 'SIGKILL' })`, update `tests/pack.spec.ts` & docs, and re-verify suites
  - [x] Extract `withAbortSignals()` OS helper into `src/utils/processSignals.ts` + `src/utils/processSignals.test.ts`, update `tests/pack.spec.ts` (`56` ➔ `57`), sync docs, and re-verify suites
- [x] **Subagent PR, Security & Documentation Reviews and Handover**
  - [x] Complete Subagent PR Review (`git diff main`)
  - [x] Complete Subagent Security Review (CLI/Core)
  - [x] Complete Technical Documentation Review
  - [x] Reply one-by-one to PR #358 review threads, push, and mark `🟡 To be reviewed`

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (`src/utils/puppeteerDriver.test.ts`, `src/utils/processSignals.test.ts`, `src/utils/mcpProcessRunner.test.ts`, root, shared, and web suites)
- [x] Package & build verification: `rm -rf dist && npm run build` (`tests/pack.spec.ts` 57-file tarball verified on CI `npm-pack-check`)
- [x] CLI & MCP integration tests: `npm run test:cli` and `npm run test:mcp`
- [x] Fast checks: `npm run check:fast`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`1348e28d-fd4e-4258-a707-4bdb5d78353a`, re-reviewing after `processSignals.ts` extraction; earlier `e635f3fd-baa7-4f99-9625-a0e4b9ddc73b`, `d13d3407-95b1-4dd9-8729-35847adc981f`, `a527f7ef-bb58-4c2a-b92e-e62ae63691b1`, `0f8ddbd1-4424-46e7-95e6-532fcea3648a`, `fc9670a1-04be-45aa-80bd-c485a26ab1bc`, and `96007150-de81-47bb-b03d-61e13df29068`)_

### 🎯 Scope & Diff Verification

- Confirmed `withAbortSignals()` extraction (`src/utils/processSignals.ts` + `src/utils/processSignals.test.ts`), `PuppeteerDriver` (`src/utils/puppeteerDriver.ts` + `src/utils/puppeteerDriver.test.ts`), native `AbortSignal` FFmpeg `spawn(..., { signal, killSignal: 'SIGKILL' })` cleanup in `src/index.ts`, strict optionality compliance, `tests/pack.spec.ts` (`57` files), `tests/cli-lifecycle.spec.ts`, and `McpProcessRunner`.

### 🔍 Findings & Verdict

- Zero `🔴 Action Required` findings; ran `tsc --noEmit`, ESLint (`--max-warnings=0`), Prettier, and `tsx --test` (`11/11` across `processSignals`, `puppeteerDriver`, and `mcpProcessRunner`). Synced remaining spec bookkeeping before commit.
- **Verdict**: **🟢 Ready for Human Review** (`1348e28d-fd4e-4258-a707-4bdb5d78353a`).

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`6aee9058-7f02-43b9-8225-ac6ef364ec48`, re-reviewing after `processSignals.ts` extraction; earlier `7e1eac01-ca5f-4da3-8ec2-fb5fb571f35d`, `7c796c9d-d77c-4732-aa44-f08642424c2f`, `a13dc4d1-6ea9-4678-bf85-1b7c6c6e340a`, `a0c4aa6f-ffb3-498b-a972-29b6f1c36a62`, `f185fb34-4c54-4202-9530-6b2d655501c5`, and `5328a13c-7d11-4c44-90ce-71a24c825cd0`)_

### 🧭 Trust Boundary & Surface Assessment

- Verified default Chromium OS sandbox, explicit `Dockerfile` `ENV PUPPETEER_ARGS`, unexposed MCP `--no-sandbox` boundary, `withAbortSignals()` (`src/utils/processSignals.ts`) duplicate-signal protection & clean listener detach, `PuppeteerDriver` abort/close teardown, `spawn(..., { signal, killSignal: 'SIGKILL' })` `'close'` settlement before `unlinkSync`, tail-end abort guards, `McpProcessRunner`, and `docs/SECURITY.md` parity.

### 🚦 Security Verdict

- **🟢 Approved with Minor Hardening** (`6aee9058-7f02-43b9-8225-ac6ef364ec48`; `🔴 Critical / High`: None, `🟠 Medium`: None).

## 📚 Subagent Documentation Review

_Reviewed by: Senior Technical Documentation & Architecture Specialist (`8fa76010-5f39-4379-bfe1-e0078fb9628c`, full `docs/ARCHITECTURE.md` + cross-doc parity audit; earlier `972cb3b4-1062-4d78-9f90-9a869126edb1`, `35433bbf-5fc8-4693-ad0a-abc3e268e3b6`, `4037bb44-5e0b-4ad1-924c-f0e9743735be`, `9b9f81b2-6864-465e-b93d-83291cefe10c`, `a3be40e1-97a6-4a51-924e-fa2c5bf70285`, `24362ee6-5c32-4af5-a9f3-63be8223dffb`, and `43b5039b-944a-4a69-9200-a610b02d2014`)_

- Verified 100% factual accuracy across `withAbortSignals()`, `PuppeteerDriver`, `McpProcessRunner`, `tests/pack.spec.ts` (`57` files), `Dockerfile`, `docs/{CLI,MCP,SECURITY,ANALYTICS,ARCHITECTURE}.md`, `README.md`, `skills/svg-to-video/SKILL.md`, and `CONTRIBUTING.md`. Applied all 3 pre-existing minor accuracy fixes (`--keep-frames` dynamic `padWidth` padding and `postProcess` vs `buildFfmpegArgs` loop flags in `docs/ARCHITECTURE.md`; `ConversionTracker` options in `CONTRIBUTING.md`) plus all 3 `docs/ARCHITECTURE.md` polish suggestions (`MCP_MAX_BUFFER_BYTES`/`track()`/`7s` `shutdown()`, `FFMPEG_EXECUTABLE_PATH`, `ctx.clearRect` + downstream compositing).
- **Verdict**: **🟢 Approved** (`8fa76010-5f39-4379-bfe1-e0078fb9628c` findings resolved).

## 📝 Change Log

- _2026-12-27: Initial spec created for PR 2 of #324 (`Part of #324`)._
- _2026-12-27: Revised spec after Subagent Spec Review (`c298eb49-9098-4201-bee6-a767c3d90145`)._
- _2026-12-27: Implemented PR 2 and completed initial PR, Security, and Documentation reviews._
- _2026-12-27: Simplified PR 2 per owner feedback on PR #358: dropped MCP child env allowlist and custom POSIX process-group wrapper in favor of Puppeteer 25 built-in timeouts/signals and Node `execFile` (`killSignal: 'SIGTERM'` + `AbortSignal`), documenting out-of-scope rationale on Issue #324 (`#issuecomment-8121401471`)._
- _2026-12-27: Retargeted sandbox handling (Option A) per owner review: removed container/root auto-detection heuristics from `src/utils/browserSandbox.ts` and `src/utils/browserSandbox.test.ts`, set `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` explicitly in `Dockerfile`, updated docs and Issue #324 (`#issuecomment-8121962170`), and re-verified via PR (`fc9670a1-04be-45aa-80bd-c485a26ab1bc`), Security (`f185fb34-4c54-4202-9530-6b2d655501c5`), and Documentation (`24362ee6-5c32-4af5-a9f3-63be8223dffb`) reviews._
- _2026-12-27: Extracted `McpProcessRunner` into `src/utils/mcpProcessRunner.ts` + unit tests in `src/utils/mcpProcessRunner.test.ts` per PR #358 review (`#5066697117`, aligning with Issue #187), updated `tests/pack.spec.ts` (`56` files), resolved concurrent `shutdownPromise` and `settled` findings, and re-verified via PR (`0f8ddbd1-4424-46e7-95e6-532fcea3648a`), Security (`a0c4aa6f-ffb3-498b-a972-29b6f1c36a62`), and Documentation (`a3be40e1-97a6-4a51-924e-fa2c5bf70285`) reviews._
- _2026-12-27: Added `### 📐 Interface & Optionality Discipline` to `CONTRIBUTING.md`, required `{ timeoutMs, abortGraceMs }` in `McpProcessRunnerOptions` (dropping `maxBufferBytes` knob), replaced `browserSandbox.*` + inline CLI launch/signal plumbing with `CliRenderDriver` (`src/utils/cliRenderDriver.ts` + `src/utils/cliRenderDriver.test.ts`), synced docs/tail-end abort guards, and re-verified via PR (`a527f7ef-bb58-4c2a-b92e-e62ae63691b1`), Security (`a13dc4d1-6ea9-4678-bf85-1b7c6c6e340a`), and Documentation (`9b9f81b2-6864-465e-b93d-83291cefe10c`) reviews._
- _2026-12-27: Moved `installSignalHandlers()` into `McpProcessRunner` (`process.on` duplicate-signal guard + `runMcp()` cleanup), extracted shared `tests/helpers/cli.ts` and isolated `tests/cli-lifecycle.spec.ts` (`-167` net lines from `tests/cli.spec.ts`, opening follow-up Issue #359 for broader `cli.spec.ts` decomposition), synced `CONTRIBUTING.md` / `docs/ARCHITECTURE.md` / `package.json`, and re-verified via PR (`d13d3407-95b1-4dd9-8729-35847adc981f`), Security (`7c796c9d-d77c-4732-aa44-f08642424c2f`), and Documentation (`4037bb44-5e0b-4ad1-924c-f0e9743735be`) reviews._
- _2026-12-27: Replaced `CliRenderDriver` (`src/utils/cliRenderDriver.*`) with strictly scoped `PuppeteerDriver` (`src/utils/puppeteerDriver.*`), moved CLI signal handling into `withAbortSignals()` passing one shared `AbortSignal` into both `PuppeteerDriver` and FFmpeg `spawn(..., { signal, killSignal: 'SIGKILL' })`, synced docs and `tests/pack.spec.ts`, and re-verified all checks._
- _2026-12-27: Extracted `withAbortSignals()` OS helper into `src/utils/processSignals.ts` + `src/utils/processSignals.test.ts` per final PR #358 review comment, updated `tests/pack.spec.ts` (`56` ➔ `57`) and docs, re-verified all suites and PR (`1348e28d-fd4e-4258-a707-4bdb5d78353a`), Security (`6aee9058-7f02-43b9-8225-ac6ef364ec48`), and Documentation (`972cb3b4-1062-4d78-9f90-9a869126edb1`) reviews, and marked `🟡 To be reviewed`._
- _2026-12-27: Completed full architecture & documentation audit (`8fa76010-5f39-4379-bfe1-e0078fb9628c`) and resolved all recommendations and polish suggestions in `docs/ARCHITECTURE.md` and `CONTRIBUTING.md`._
- _2026-12-27: PR #358 approved; bumped version to `0.53.1` and archived spec to `specs/completed/324-sandbox-env-process-cleanup.md` (`🟢 Completed`)._
