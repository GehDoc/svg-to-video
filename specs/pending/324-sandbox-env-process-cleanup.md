# Spec: 324 - Browser Sandbox Gating and Standard Process Cleanup

**GitHub Issue**: [Part of #324](https://github.com/GehDoc/svg-to-video/issues/324)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Keep Chromium's OS sandbox enabled by default on all hosts (adding `--no-sandbox` / `--disable-setuid-sandbox` only when explicitly requested via `--no-sandbox` or `PUPPETEER_ARGS`, with the container boundary configured explicitly in `Dockerfile`), encapsulate CLI browser/FFmpeg/signal lifecycle in a dedicated `CliRenderDriver` layer (`src/utils/cliRenderDriver.ts`) using Puppeteer 25's built-in options plus a `5s` `SIGKILL` close fallback, and encapsulate MCP subprocess execution, task tracking, and `SIGTERM` ➔ `SIGKILL` graceful shutdown in `McpProcessRunner` (`src/utils/mcpProcessRunner.ts`).

## 🛠 Technical Strategy

- **Core Technologies**: Puppeteer 25 (`LaunchOptions.protocolTimeout`, `handleSIGINT/SIGTERM/SIGHUP: false`, `signal: AbortSignal`), Node.js `child_process.execFile` (`killSignal: 'SIGTERM'`, `AbortSignal`), TypeScript (`src/utils/cliRenderDriver.ts`, `src/utils/mcpProcessRunner.ts`, `src/index.ts`, `src/mcp.ts`), Docker (`Dockerfile`).
- **Architecture**:
  - **CLI Driver Layer & Sandbox Control (`src/utils/cliRenderDriver.ts`, `Dockerfile`)**:
    - `resolveSandboxArgs(explicitArgs, allowNoSandboxFlag)`:
      - Keeps Chromium's OS sandbox **enabled** by default (no runtime OS, UID, or container-cgroup probing in Node.js).
      - Prepends `['--no-sandbox', '--disable-setuid-sandbox']` (deduplicated) only when explicitly requested via CLI `--no-sandbox` (`options.sandbox === false`) or `PUPPETEER_ARGS`.
      - Official container images set `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` explicitly in `Dockerfile`.
    - `CliRenderDriver` (`{ browserArgs, protocolTimeoutMs, closeTimeoutMs, executablePath?, launchFn? }` — required timeouts & explicit optionality per `CONTRIBUTING.md`):
      - `launchBrowser()`: rejects if already aborted, launches Puppeteer with `protocolTimeout: 30_000`, `handleSIGINT/SIGTERM/SIGHUP: false`, `signal: controller.signal`, skipping `channel: 'chrome'` fallback if aborted or `TimeoutError` (and closing immediately if aborted mid-launch).
      - `attachFfmpeg(proc)` & `closeBrowser()`: tracks the active browser and FFmpeg handles (`closeBrowser()` races `browser.close()` against `5s` `SIGKILL` via `-child.pid` / `child.kill('SIGKILL')`).
      - `runWithSignals(onSignalCancel, work)`: attaches/detaches `SIGINT`/`SIGTERM`/`SIGHUP` around the run in `try/finally`. On signal, `abort()` calls `onSignalCancel()`, aborts launch `AbortSignal`, kills attached FFmpeg (`SIGKILL`), and triggers `closeBrowser()` so pending Puppeteer/FFmpeg awaits unwind cleanly through `renderAndEncodeFrames`'s single `catch/finally` partial-output & process cleanup path before `run()` flushes analytics and exits `130`.
  - **CLI Orchestration (`src/index.ts`)**:
    - Instantiates `CliRenderDriver` once per run and passes `driver` cleanly into `renderAndEncodeFrames()` (removing `launchBrowser()`, `activeBrowser`/`activeFfmpeg`/`onBrowserCreated`/`onFfmpegCreated`/`isCancelled`/`abortSignal` callback plumbing, and duplicated signal cleanup).
    - Checks `driver.aborted` after `launchBrowser()` and before each frame iteration.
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
- [x] **Subagent PR, Security & Documentation Reviews and Handover**
  - [x] Complete Subagent PR Review (`git diff main`)
  - [x] Complete Subagent Security Review (CLI/Core)
  - [x] Complete Technical Documentation Review
  - [x] Reply one-by-one to PR #358 review threads, push, and mark `🟡 To be reviewed`

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (`src/utils/cliRenderDriver.test.ts`, `src/utils/mcpProcessRunner.test.ts`, root, shared, and web suites)
- [x] Package & build verification: `rm -rf dist && npm run build` (`tests/pack.spec.ts` 56-file tarball verified on CI `npm-pack-check`)
- [x] CLI & MCP integration tests: `npm run test:cli` and `npm run test:mcp`
- [x] Fast checks: `npm run check:fast`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`d13d3407-95b1-4dd9-8729-35847adc981f`, re-reviewing after `installSignalHandlers` & CLI test cleanup; earlier `a527f7ef-bb58-4c2a-b92e-e62ae63691b1`, `0f8ddbd1-4424-46e7-95e6-532fcea3648a`, `fc9670a1-04be-45aa-80bd-c485a26ab1bc`, and `96007150-de81-47bb-b03d-61e13df29068`)_

### 🎯 Scope & Diff Verification

- Confirmed `McpProcessRunner.installSignalHandlers()`, `runMcp()` simplification, `tests/helpers/cli.ts`, isolated `tests/cli-lifecycle.spec.ts`, and `tests/cli.spec.ts` shrink (`-167` net lines; broader decomposition tracked in Issue #359) match spec and `CONTRIBUTING.md`.

### 🔍 Findings & Verdict

- Applied `🟡 Recommendation` / `💡 Suggestion` polish: trimmed unused `env`/`fps` optional knobs in `tests/helpers/cli.ts`, removed redundant `fs.existsSync` assertion in `tests/cli-lifecycle.spec.ts`, and strengthened `installSignalHandlers` unit test (`exitFn` promise + `SIGTERM` + un-fired `detach()` check).
- **Verdict**: **🟢 Ready for Human Review** (`d13d3407-95b1-4dd9-8729-35847adc981f`).

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`7c796c9d-d77c-4732-aa44-f08642424c2f`, re-reviewing after `installSignalHandlers` & CLI lifecycle test isolation; earlier `a13dc4d1-6ea9-4678-bf85-1b7c6c6e340a`, `a0c4aa6f-ffb3-498b-a972-29b6f1c36a62`, `f185fb34-4c54-4202-9530-6b2d655501c5`, and `5328a13c-7d11-4c44-90ce-71a24c825cd0`)_

### 🧭 Trust Boundary & Surface Assessment

- Verified `McpProcessRunner.installSignalHandlers()`, `CliRenderDriver`, explicit `Dockerfile` `ENV PUPPETEER_ARGS`, unexposed MCP `--no-sandbox` boundary, `tests/cli-lifecycle.spec.ts` `mkdtempSync` isolation, and `docs/SECURITY.md` parity. Hardened `installSignalHandlers()` with `process.on(...)` + `detach()` so duplicate identical signals during the shutdown window do not bypass cleanup.

### 🚦 Security Verdict

- **🟢 Approved** (`7c796c9d-d77c-4732-aa44-f08642424c2f`; `🔴 Critical / High`: None, `🟠 Medium`: None).

## 📚 Subagent Documentation Review

_Reviewed by: Senior Technical Documentation & Developer Experience Specialist (`4037bb44-5e0b-4ad1-924c-f0e9743735be`, re-reviewing after `installSignalHandlers` & `CONTRIBUTING.md`; earlier `9b9f81b2-6864-465e-b93d-83291cefe10c`, `a3be40e1-97a6-4a51-924e-fa2c5bf70285`, `24362ee6-5c32-4af5-a9f3-63be8223dffb`, and `43b5039b-944a-4a69-9200-a610b02d2014`)_

- Applied recommendations updating `CONTRIBUTING.md:250,271` (`tests/cli-lifecycle.spec.ts` & `tests/helpers/cli.ts`), `docs/ARCHITECTURE.md:314` (`installSignalHandlers`), and spec checkboxes/review records; verified `npx prettier --check .` passes.
- **Verdict**: **🟢 Approved** (`4037bb44-5e0b-4ad1-924c-f0e9743735be`).

## 📝 Change Log

- _2026-12-27: Initial spec created for PR 2 of #324 (`Part of #324`)._
- _2026-12-27: Revised spec after Subagent Spec Review (`c298eb49-9098-4201-bee6-a767c3d90145`)._
- _2026-12-27: Implemented PR 2 and completed initial PR, Security, and Documentation reviews._
- _2026-12-27: Simplified PR 2 per owner feedback on PR #358: dropped MCP child env allowlist and custom POSIX process-group wrapper in favor of Puppeteer 25 built-in timeouts/signals and Node `execFile` (`killSignal: 'SIGTERM'` + `AbortSignal`), documenting out-of-scope rationale on Issue #324 (`#issuecomment-8121401471`)._
- _2026-12-27: Retargeted sandbox handling (Option A) per owner review: removed container/root auto-detection heuristics from `src/utils/browserSandbox.ts` and `src/utils/browserSandbox.test.ts`, set `ENV PUPPETEER_ARGS="--no-sandbox --disable-setuid-sandbox"` explicitly in `Dockerfile`, updated docs and Issue #324 (`#issuecomment-8121962170`), and re-verified via PR (`fc9670a1-04be-45aa-80bd-c485a26ab1bc`), Security (`f185fb34-4c54-4202-9530-6b2d655501c5`), and Documentation (`24362ee6-5c32-4af5-a9f3-63be8223dffb`) reviews._
- _2026-12-27: Extracted `McpProcessRunner` into `src/utils/mcpProcessRunner.ts` + unit tests in `src/utils/mcpProcessRunner.test.ts` per PR #358 review (`#5066697117`, aligning with Issue #187), updated `tests/pack.spec.ts` (`56` files), resolved concurrent `shutdownPromise` and `settled` findings, and re-verified via PR (`0f8ddbd1-4424-46e7-95e6-532fcea3648a`), Security (`a0c4aa6f-ffb3-498b-a972-29b6f1c36a62`), and Documentation (`a3be40e1-97a6-4a51-924e-fa2c5bf70285`) reviews._
- _2026-12-27: Added `### 📐 Interface & Optionality Discipline` to `CONTRIBUTING.md`, required `{ timeoutMs, abortGraceMs }` in `McpProcessRunnerOptions` (dropping `maxBufferBytes` knob), replaced `browserSandbox.*` + inline CLI launch/signal plumbing with `CliRenderDriver` (`src/utils/cliRenderDriver.ts` + `src/utils/cliRenderDriver.test.ts`), synced docs/tail-end abort guards, and re-verified via PR (`a527f7ef-bb58-4c2a-b92e-e62ae63691b1`), Security (`a13dc4d1-6ea9-4678-bf85-1b7c6c6e340a`), and Documentation (`9b9f81b2-6864-465e-b93d-83291cefe10c`) reviews._
- _2026-12-27: Moved `installSignalHandlers()` into `McpProcessRunner` (`process.on` duplicate-signal guard + `runMcp()` cleanup), extracted shared `tests/helpers/cli.ts` and isolated `tests/cli-lifecycle.spec.ts` (`-167` net lines from `tests/cli.spec.ts`, opening follow-up Issue #359 for broader `cli.spec.ts` decomposition), synced `CONTRIBUTING.md` / `docs/ARCHITECTURE.md` / `package.json`, re-verified all checks and PR (`d13d3407-95b1-4dd9-8729-35847adc981f`), Security (`7c796c9d-d77c-4732-aa44-f08642424c2f`), and Documentation (`4037bb44-5e0b-4ad1-924c-f0e9743735be`) reviews, and marked `🟡 To be reviewed`._
