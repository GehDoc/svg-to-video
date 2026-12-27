# Spec: 324 - Browser Sandbox Gating and Standard Process Cleanup

**GitHub Issue**: [Part of #324](https://github.com/GehDoc/svg-to-video/issues/324)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Keep Chromium's OS sandbox enabled by default on all hosts (adding `--no-sandbox` / `--disable-setuid-sandbox` only when explicitly requested via `--no-sandbox` or `PUPPETEER_ARGS`, with the container boundary configured explicitly in `Dockerfile`), bound Puppeteer CDP/signal/close lifecycles using Puppeteer 25's built-in options plus a minimal `SIGKILL` close fallback, and switch MCP's `execFile` timeout/shutdown signal from `SIGKILL` to `SIGTERM` + `AbortSignal` so the CLI cleans up Chromium, FFmpeg, and temp directories cleanly without OS-guessing heuristics, custom process-group machinery, or environment allowlists.

## 🛠 Technical Strategy

- **Core Technologies**: Puppeteer 25 (`LaunchOptions.protocolTimeout`, `handleSIGINT/SIGTERM/SIGHUP: false`, `signal: AbortSignal`), Node.js `child_process.execFile` (`killSignal: 'SIGTERM'`, `AbortSignal`), TypeScript (`src/utils/browserSandbox.ts`, `src/index.ts`, `src/mcp.ts`), Docker (`Dockerfile`).
- **Architecture**:
  - **Explicit Browser Sandbox Control & Close Fallback (`src/utils/browserSandbox.ts`, `Dockerfile`)**:
    - `resolveSandboxArgs(explicitArgs, allowNoSandboxFlag)`:
      - Keeps Chromium's OS sandbox **enabled** by default (no runtime OS, UID, or container-cgroup probing in Node.js).
      - Prepends `['--no-sandbox', '--disable-setuid-sandbox']` (deduplicated) only when:
        1. Explicit `--no-sandbox` CLI flag (`options.sandbox === false`, CLI-only, never exposed via MCP), OR
        2. `PUPPETEER_ARGS` (split on whitespace via `parsePuppeteerArgs`) includes `--no-sandbox` / `--no-sandbox=*`.
      - Official container images set `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` explicitly in `Dockerfile` so Docker runs work out of the box at the container configuration boundary without Node guessing runtime environments.
    - `closeBrowserWithFallback(browser, timeoutMs = 5_000)`: Races `Promise.resolve().then(() => browser.close()).catch(() => {})` against a `5s` timer that sends `SIGKILL` (via `-child.pid` on POSIX with `child.kill('SIGKILL')` fallback) when `exitCode === null && signalCode === null`, clearing the timer in `finally`.
  - **CLI Lifecycle & Signal Handling (`src/index.ts`)**:
    - Pass `protocolTimeout: 30_000`, `handleSIGINT: false`, `handleSIGTERM: false`, `handleSIGHUP: false`, and `signal: launchAbortController.signal` to `puppeteer.launch()` (relying on Puppeteer's built-in `30s` launch timeout and CDP `protocolTimeout` across `newPage`/`setViewport`/`setContent`/`evaluate`/`seekFrame`/`screenshot` without redundant per-call `withTimeout` wrappers), skipping `channel: 'chrome'` fallback when `abortSignal.aborted` or `TimeoutError` occurs.
    - Check `params.isCancelled()` immediately after `launchBrowser()` and before each frame iteration.
    - In `handleSignal` (`SIGINT`/`SIGTERM`/`SIGHUP`), abort `launchAbortController`, kill active FFmpeg (`exitCode === null && signalCode === null`), await `closeBrowserWithFallback(activeBrowser)` (bounded by `5s`) and `activeFfmpegExitPromise` (bounded by `5s`), unlink any partial `outputFullPath` if FFmpeg had started, flush analytics, and exit `130`.
    - In `renderAndEncodeFrames` `finally`, call `closeBrowserWithFallback(browser)`.
  - **MCP Subprocess Termination (`src/utils/mcpProcessRunner.ts`, `src/mcp.ts`)**:
    - Extract `McpProcessRunner` into `src/utils/mcpProcessRunner.ts` (`timeoutMs = 180_000`, `abortGraceMs = 6_000`) wrapping Node `execFile(..., { timeout, killSignal: 'SIGTERM' })`, `AbortSignal` (`SIGTERM` ➔ `SIGKILL` grace fallback, guarded against synchronous callback listener retention via `settled`), `track()` active task registration, `abort()`, and `shutdown(onAfterAbort)` (sharing a single in-flight `shutdownPromise` across concurrent callers and clearing its fallback timer in `finally`).
    - Wire `processRunner.aborted` early rejection, `processRunner.track(...)`, and `processRunner.run(...)` in `src/mcp.ts` (`render_svg_to_video`), `server.onclose = () => processRunner.abort()`, and re-entrancy-guarded `SIGINT`/`SIGTERM` ➔ `processRunner.shutdown(flushAnalytics)` before exit.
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
- [x] **Subagent PR, Security & Documentation Reviews and Handover**
  - [x] Complete Subagent PR Review (`git diff main`)
  - [x] Complete Subagent Security Review (CLI/Core)
  - [x] Complete Technical Documentation Review
  - [x] Reply one-by-one to PR #358 review threads, push, and mark `🟡 To be reviewed`

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (`src/utils/browserSandbox.test.ts`, `src/utils/mcpProcessRunner.test.ts`, root, shared, and web suites)
- [x] Package & build verification: `rm -rf dist && npm run build` (`tests/pack.spec.ts` 56-file tarball verified on CI `npm-pack-check`)
- [x] CLI & MCP integration tests: `npm run test:cli` and `npm run test:mcp`
- [x] Fast checks: `npm run check:fast`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`0f8ddbd1-4424-46e7-95e6-532fcea3648a`, re-reviewing after `McpProcessRunner` extraction; earlier `fc9670a1-04be-45aa-80bd-c485a26ab1bc` and `96007150-de81-47bb-b03d-61e13df29068`)_

### 🎯 Scope & Diff Verification

- Confirmed `McpProcessRunner` extraction (`src/utils/mcpProcessRunner.ts`, `src/utils/mcpProcessRunner.test.ts`, `src/mcp.ts`, `tests/pack.spec.ts` `56` files, `docs/SECURITY.md`, `docs/ARCHITECTURE.md`) aligns cleanly with Issue #324 and Issue #187 with zero leftover `shutdownController`/`activeRenderTasks`/`runCliExecFile` references.

### 🔍 Findings & Verdict

- Applied `🟡 Recommendation` fixes: shared `shutdownPromise` across concurrent `shutdown()` callers, `signalHandled` guard in `src/mcp.ts`, `settled` guard around `signal.addEventListener('abort', ...)` in `run()`, concurrent `secondResolvedEarly` assertion in `src/utils/mcpProcessRunner.test.ts`, and spec alignment.
- **Verdict**: **🟢 Ready for Human Review** (`0f8ddbd1-4424-46e7-95e6-532fcea3648a`).

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`a0c4aa6f-ffb3-498b-a972-29b6f1c36a62`, re-reviewing after `McpProcessRunner` extraction; earlier `f185fb34-4c54-4202-9530-6b2d655501c5` and `5328a13c-7d11-4c44-90ce-71a24c825cd0`)_

### 🧭 Trust Boundary & Surface Assessment

- Verified `resolveSandboxArgs` desktop OS sandbox retention, removal of runtime OS/container probing, unexposed MCP `--no-sandbox` boundary, explicit `Dockerfile` `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` under non-root `USER node`, pre-spawn `aborted` guards in `src/mcp.ts` and `McpProcessRunner.run()`, `SIGTERM` ➔ `6s` `SIGKILL` grace fallback, callback-only settlement inside `execFile`, shared `shutdownPromise` draining `activeTasks` and `flushAnalytics()`, and `docs/SECURITY.md` claim alignment.

### 🚦 Security Verdict

- **🟢 Approved** (`a0c4aa6f-ffb3-498b-a972-29b6f1c36a62`; `🔴 Critical / High`: None, `🟠 Medium`: None; dual-signal `shutdownPromise` race and `settled` guard verified fixed).

## 📚 Subagent Documentation Review

_Reviewed by: Senior Technical Documentation & Developer Experience Specialist (`a3be40e1-97a6-4a51-924e-fa2c5bf70285`, re-reviewing after `McpProcessRunner` extraction; earlier `24362ee6-5c32-4af5-a9f3-63be8223dffb` and `43b5039b-944a-4a69-9200-a610b02d2014`)_

- Verified 100% factual alignment across `README.md`, `skills/svg-to-video/SKILL.md`, `docs/ANALYTICS.md`, `docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`, `Dockerfile`, and `specs/pending/324-sandbox-env-process-cleanup.md` (including `docs/SECURITY.md:13` and `docs/ARCHITECTURE.md:314` `McpProcessRunner` references and spec updates).
- **Verdict**: **🟢 Approved** (`a3be40e1-97a6-4a51-924e-fa2c5bf70285`).

## 📝 Change Log

- _2026-12-27: Initial spec created for PR 2 of #324 (`Part of #324`)._
- _2026-12-27: Revised spec after Subagent Spec Review (`c298eb49-9098-4201-bee6-a767c3d90145`)._
- _2026-12-27: Implemented PR 2 and completed initial PR, Security, and Documentation reviews._
- _2026-12-27: Simplified PR 2 per owner feedback on PR #358: dropped MCP child env allowlist and custom POSIX process-group wrapper in favor of Puppeteer 25 built-in timeouts/signals and Node `execFile` (`killSignal: 'SIGTERM'` + `AbortSignal`), documenting out-of-scope rationale on Issue #324 (`#issuecomment-8121401471`)._
- _2026-12-27: Retargeted sandbox handling (Option A) per owner review: removed container/root auto-detection heuristics from `src/utils/browserSandbox.ts` and `src/utils/browserSandbox.test.ts`, set `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` explicitly in `Dockerfile`, updated docs and Issue #324 (`#issuecomment-8121962170`), and re-verified via PR (`fc9670a1-04be-45aa-80bd-c485a26ab1bc`), Security (`f185fb34-4c54-4202-9530-6b2d655501c5`), and Documentation (`24362ee6-5c32-4af5-a9f3-63be8223dffb`) reviews._
- _2026-12-27: Extracted `McpProcessRunner` into `src/utils/mcpProcessRunner.ts` + unit tests in `src/utils/mcpProcessRunner.test.ts` per PR #358 review (`#5066697117`, aligning with Issue #187), updated `tests/pack.spec.ts` (`56` files), resolved concurrent `shutdownPromise` and `settled` findings, re-verified all tests and PR (`0f8ddbd1-4424-46e7-95e6-532fcea3648a`), Security (`a0c4aa6f-ffb3-498b-a972-29b6f1c36a62`), and Documentation (`a3be40e1-97a6-4a51-924e-fa2c5bf70285`) reviews, and marked `🟡 To be reviewed`._
