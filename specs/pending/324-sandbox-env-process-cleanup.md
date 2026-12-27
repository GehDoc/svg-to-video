# Spec: 324 - Browser Sandbox Gating and Standard Process Cleanup

**GitHub Issue**: [Part of #324](https://github.com/GehDoc/svg-to-video/issues/324)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Keep Chromium's OS sandbox enabled by default on desktop hosts (gating `--no-sandbox` / `--disable-setuid-sandbox` to container/root/explicit opt-in environments), bound Puppeteer CDP/signal/close lifecycles using Puppeteer 25's built-in options plus a minimal `SIGKILL` close fallback, and switch MCP's `execFile` timeout/shutdown signal from `SIGKILL` to `SIGTERM` + `AbortSignal` so the CLI cleans up Chromium, FFmpeg, and temp directories cleanly without custom process-group or environment-allowlist machinery.

## 🛠 Technical Strategy

- **Core Technologies**: Puppeteer 25 (`LaunchOptions.protocolTimeout`, `handleSIGINT/SIGTERM/SIGHUP: false`, `signal: AbortSignal`), Node.js `child_process.execFile` (`killSignal: 'SIGTERM'`, `AbortSignal`), TypeScript (`src/utils/browserSandbox.ts`, `src/index.ts`, `src/mcp.ts`).
- **Architecture**:
  - **Browser Sandbox Gating & Close Fallback (`src/utils/browserSandbox.ts`)**:
    - `resolveSandboxArgs(explicitArgs, allowNoSandboxFlag, deps)`:
      - Desktop hosts (non-root, non-container, no explicit `--no-sandbox` CLI flag or `PUPPETEER_ARGS` opt-in): launches Chromium **with** its OS sandbox enabled.
      - Prepends `['--no-sandbox', '--disable-setuid-sandbox']` (deduplicated) only when:
        1. Explicit `--no-sandbox` CLI flag (`options.sandbox === false`, CLI-only, never exposed via MCP), OR
        2. `PUPPETEER_ARGS` (split on whitespace) includes `--no-sandbox` / `--no-sandbox=*`, OR
        3. Running as `root` (`process.getuid?.() === 0` on POSIX), OR
        4. Container runtime detected (`/.dockerenv`, `/run/.containerenv`, or Linux `/proc/1/cgroup` matching `docker|kubepods|containerd|lxc|podman|crio|buildkit`).
    - `closeBrowserWithFallback(browser, timeoutMs = 5_000)`: Races `Promise.resolve().then(() => browser.close()).catch(() => {})` against a `5s` timer that sends `SIGKILL` (via `-child.pid` on POSIX with `child.kill('SIGKILL')` fallback) when `exitCode === null && signalCode === null`, clearing the timer in `finally`.
  - **CLI Lifecycle & Signal Handling (`src/index.ts`)**:
    - Pass `protocolTimeout: 30_000`, `handleSIGINT: false`, `handleSIGTERM: false`, `handleSIGHUP: false`, and `signal: launchAbortController.signal` to `puppeteer.launch()` (relying on Puppeteer's built-in `30s` launch timeout and CDP `protocolTimeout` across `newPage`/`setViewport`/`setContent`/`evaluate`/`seekFrame`/`screenshot` without redundant per-call `withTimeout` wrappers), skipping `channel: 'chrome'` fallback when `abortSignal.aborted` or `TimeoutError` occurs.
    - Check `params.isCancelled()` immediately after `launchBrowser()` and before each frame iteration.
    - In `handleSignal` (`SIGINT`/`SIGTERM`/`SIGHUP`), abort `launchAbortController`, kill active FFmpeg (`exitCode === null && signalCode === null`), await `closeBrowserWithFallback(activeBrowser)` (bounded by `5s`) and `activeFfmpegExitPromise` (bounded by `5s`), unlink any partial `outputFullPath` if FFmpeg had started, flush analytics, and exit `130`.
    - In `renderAndEncodeFrames` `finally`, call `closeBrowserWithFallback(browser)`.
  - **MCP Subprocess Termination (`src/mcp.ts`)**:
    - Replace `execFileAsync` (`killSignal: 'SIGKILL'`) with `runCliExecFile()` wrapping Node `execFile(..., { timeout: MCP_RENDER_TIMEOUT_MS, killSignal: 'SIGTERM' })` plus an `AbortSignal` (`shutdownController`) listener that sends `SIGTERM` with a `6_000 ms` `SIGKILL` grace fallback and settles only inside the `execFile` callback after child exit and stdio close (preventing `tempWorkDir` cleanup races).
    - Track `activeRenderTasks` and wire `server.onclose`, `SIGINT`, and `SIGTERM` (`isShuttingDown` guarded) to abort `shutdownController` and await `Promise.allSettled([...activeRenderTasks, flushAnalytics()])` (bounded by `7_000 ms`) before exiting.
- **Explicitly Out of Scope (Rationalized on Issue #324)**:
  - **MCP Child Environment Allowlist**: Preserves `{ ...process.env, SVG_TO_VIDEO_INTERFACE: 'mcp', ...(isHosted ? { MCP_HOSTED: 'true' } : {}) }`. Locally both processes share the same OS user trust boundary, and maintaining a cross-OS/GUI allowlist risks breaking Linux (KDE/GNOME/Wayland/X11), macOS, and Windows setups.
  - **Custom POSIX `-pid` / `SIGKILL` Process-Group Wrapper**: Unnecessary because `src/index.ts` runs an async Node event loop and handles `SIGTERM` directly (`execFile` with `killSignal: 'SIGTERM'` + `AbortSignal` suffices).
  - **PR 3 (`MCP_MAX_CONCURRENCY`)**: Deferred to PR 3 (`Closes #324`).
- **Key Dependencies**: Existing (`puppeteer`, Node built-ins `child_process`, `fs`, `path`). No new dependencies.
- **UI, Interaction & Motion Budget**: Not applicable — no Web Studio UI components or styles are modified.
- **Security & Trust Boundaries**:
  - Desktop hosts keep Chromium's OS sandbox enabled by default; `--no-sandbox` is never exposed in MCP tool schemas.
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
- [x] **Subagent PR, Security & Documentation Reviews and Handover**
  - [x] Complete Subagent PR Review (`git diff main`)
  - [x] Complete Subagent Security Review (CLI/Core)
  - [x] Complete Technical Documentation Review
  - [x] Reply one-by-one to all PR #358 review threads, push, and mark `🟡 To be reviewed`

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (`src/utils/browserSandbox.test.ts`, root, shared, and web suites)
- [x] Package & build verification: `rm -rf dist && npm run build` (`tests/pack.spec.ts` 55-file tarball verified on CI `npm-pack-check`)
- [x] CLI & MCP integration tests: `npm run test:cli` and `npm run test:mcp`
- [x] Fast checks: `npm run check:fast`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`96007150-de81-47bb-b03d-61e13df29068`)_

### 🎯 Scope & Diff Verification

- Confirmed simplified diff aligns cleanly with Issue #324 scope comment: `processGroup.*` and `puppeteerLifecycle.*` removed, `requestInterception.ts` / `mcpConfig.*` / `tests/mcp.spec.ts` match `main`, `browserSandbox.ts` and `browserSandbox.test.ts` remain concise without OS-testing bloat, and `tests/pack.spec.ts` matches `55` files.

### 🔍 Findings & Verdict

- Initial `🟡 Recommendations` (`isCancelled` post-`launchBrowser` check and spec `1s`/`5s` FFmpeg wait alignment) and `💡 Suggestions` (`Promise.resolve().then(...)` in `closeBrowserWithFallback` and `isShuttingDown` guard in `src/mcp.ts`) were all applied.
- **Verdict**: **🟢 Ready for Human Review** (`96007150-de81-47bb-b03d-61e13df29068`).

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`5328a13c-7d11-4c44-90ce-71a24c825cd0`)_

### 🧭 Trust Boundary & Surface Assessment

- Verified `resolveSandboxArgs` desktop OS sandbox retention and unexposed MCP `--no-sandbox` boundary, `protocolTimeout: 30_000`, `handleSIGINT/SIGTERM/SIGHUP: false` + `AbortController` launch cancellation, `SIGHUP` handler, `closeBrowserWithFallback` (`-pid` POSIX `SIGKILL` fallback), and `runCliExecFile` (`SIGTERM` + `6s` `SIGKILL` grace + `activeRenderTasks` wait before `tempWorkDir` deletion / exit).

### 🚦 Security Verdict

- **🟢 Approved** (`5328a13c-7d11-4c44-90ce-71a24c825cd0`, initial `🟠 Medium` `AbortSignal`/`onSignal` teardown race and `🟡 Low` items resolved and re-verified).

## 📚 Subagent Documentation Review

_Reviewed by: Senior Technical Documentation & Developer Experience Specialist (`43b5039b-944a-4a69-9200-a610b02d2014`)_

- Verified 100% accuracy and Prettier compliance across `README.md`, `skills/svg-to-video/SKILL.md`, `docs/ANALYTICS.md`, `docs/ARCHITECTURE.md`, `docs/CLI.md`, `docs/MCP.md`, and `docs/SECURITY.md` with zero stale references to removed modules. Recommendations (`appends` ➔ `adds` in `docs/CLI.md`, `closed with the browser` in `docs/SECURITY.md`, and spec `5s` alignment) applied and re-verified.
- **Verdict**: **🟢 Approved** (`43b5039b-944a-4a69-9200-a610b02d2014`).

## 📝 Change Log

- _2026-12-27: Initial spec created for PR 2 of #324 (`Part of #324`)._
- _2026-12-27: Revised spec after Subagent Spec Review (`c298eb49-9098-4201-bee6-a767c3d90145`)._
- _2026-12-27: Implemented PR 2 and completed initial PR, Security, and Documentation reviews._
- _2026-12-27: Simplified PR 2 per owner feedback on PR #358: dropped MCP child env allowlist and custom POSIX process-group wrapper in favor of Puppeteer 25 built-in timeouts/signals and Node `execFile` (`killSignal: 'SIGTERM'` + `AbortSignal`), documenting out-of-scope rationale on Issue #324. Re-verified via PR (`96007150-de81-47bb-b03d-61e13df29068`), Security (`5328a13c-7d11-4c44-90ce-71a24c825cd0`), and Documentation (`43b5039b-944a-4a69-9200-a610b02d2014`) reviews and transitioned to `🟡 To be reviewed`._
