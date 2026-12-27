# Spec: 324 - Browser Sandbox Gating, MCP Environment Allowlist, and Process Lifecycle Hardening

**GitHub Issue**: [Part of #324](https://github.com/GehDoc/svg-to-video/issues/324)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Gate Puppeteer's `--no-sandbox` / `--disable-setuid-sandbox` flags to containerized, root, restricted-userns, or explicit opt-in environments while keeping Chromium's OS sandbox enabled on desktop hosts, enforce a minimal environment allowlist for MCP-spawned CLI subprocesses, bound Puppeteer browser/page/frame/teardown operations with timeouts and `SIGKILL` fallbacks, and replace MCP's `execFile` invocation with process-group-aware `spawn` teardown so Chromium and FFmpeg processes are never orphaned.

## 🛠 Technical Strategy

- **Core Technologies**: Node.js `child_process` (`spawn`, POSIX process groups `-pid`, `taskkill` Windows fallback), Puppeteer (`LaunchOptions.timeout`, `LaunchOptions.protocolTimeout`, `page.setDefaultTimeout`, `browser.process()`), TypeScript (`src/utils/`, `src/index.ts`, `src/mcp.ts`).
- **Architecture**:
  - **Browser Sandbox Gating & Lifecycle Helpers (`src/utils/puppeteerLifecycle.ts`)**:
    - `isContainerEnvironment(...)` & `resolvePuppeteerSandboxArgs(...)`: Pure, dependency-injectable helper deciding whether `--no-sandbox` and `--disable-setuid-sandbox` are required:
      - Normal desktop hosts (non-root, non-container, user namespaces available, and no explicit `--no-sandbox` CLI flag or `PUPPETEER_ARGS` opt-in): launches Chromium **with** its OS sandbox enabled (neither `--no-sandbox` nor `--disable-setuid-sandbox`).
      - Automatically appends `['--no-sandbox', '--disable-setuid-sandbox']` (deduplicated) only when:
        1. Explicit `--no-sandbox` CLI flag is passed (Commander `.option('--no-sandbox', ...)` sets `options.sandbox = false`; CLI-only, never exposed via MCP), OR
        2. `PUPPETEER_ARGS` (parsed via `.trim().split(/\s+/)`) already includes `--no-sandbox` (also adding `--disable-setuid-sandbox` if omitted), OR
        3. Running as `root` (`process.getuid?.() === 0`), OR
        4. Container runtime detected (`env.container` non-empty, `env.KUBERNETES_SERVICE_HOST` non-empty, `/.dockerenv` or `/run/.containerenv` present, or `/proc/1/cgroup` / `/proc/self/cgroup` matching `docker|kubepods|containerd|lxc|podman|crio|buildkit`), OR
        5. Linux unprivileged user namespaces explicitly disabled (`/proc/sys/kernel/unprivileged_userns_clone === '0'` or `/proc/sys/user/max_user_namespaces === '0'`).
      - Container/CI compatibility: `.github/workflows/ci.yml` executes `test:cli` and `test:mcp` inside `docker compose run` without `PUPPETEER_ARGS="--no-sandbox"` in `docker-compose.yml`. Container detection automatically handles Docker/CI runs while preserving desktop sandboxing.
      - Fail-closed launch diagnostics: If `launchBrowser()` fails with a sandbox/userns/zygote/setuid error (case-insensitive pattern match) while sandbox was enabled, it does **not** silently retry with `--no-sandbox`; it preserves the failure and attaches an actionable hint pointing to `--no-sandbox` / `PUPPETEER_ARGS="--no-sandbox"`.
    - Bounded Puppeteer timeouts & safe teardown (`withTimeout`, `closeBrowserSafely`, `isProcessAlive`):
      - Constants: `PUPPETEER_PROTOCOL_TIMEOUT_MS = 30_000`, `PUPPETEER_LAUNCH_TIMEOUT_MS = 30_000`, `PUPPETEER_OP_TIMEOUT_MS = 30_000` (`newPage`, `setViewport`, `setupPage`, `page.setDefaultTimeout`), `PUPPETEER_FRAME_TIMEOUT_MS = 30_000` (`seekFrame`, `screenshot`), `BROWSER_CLOSE_TIMEOUT_MS = 5_000`, and `FFMPEG_CLOSE_TIMEOUT_MS = 5_000`.
      - `withTimeout(promise, timeoutMs, message)` validates `timeoutMs > 0 && Number.isFinite(timeoutMs)` and always clears its timer in `finally` to prevent dangling event-loop handles.
      - `launchBrowser()` passes both `timeout: PUPPETEER_LAUNCH_TIMEOUT_MS` and `protocolTimeout: PUPPETEER_PROTOCOL_TIMEOUT_MS` in `LaunchOptions` and wraps each launch call in a timeout/cancellation guard: the `channel: 'chrome'` fallback only runs when `!timedOut && !isCancelled`, and any `Browser` whose launch promise resolves after timeout or cancellation is closed immediately via `closeBrowserSafely`.
      - `loadSandboxedCliShell` (`src/inputs/requestInterception.ts`) passes explicit `timeout: options.timeoutMs ?? PUPPETEER_OP_TIMEOUT_MS` to `page.setContent(...)`.
      - `isProcessAlive(proc)` checks `proc.exitCode === null && proc.signalCode === null` (avoiding Node's `ChildProcess.killed` pitfall where `killed` becomes `true` as soon as a non-fatal signal like `SIGTERM` is sent).
      - `closeBrowserSafely(browser, BROWSER_CLOSE_TIMEOUT_MS)` races `browser.close().catch(() => {})` against a `5s` timer that sends `SIGKILL` to `browser.process()` (when `isProcessAlive(child)`), guarding `ESRCH` and clearing its timer. Used in both `renderAndEncodeFrames`'s `finally` block and `handleSignal` (`SIGINT` / `SIGTERM`), alongside an `isCancelled` guard after `launchBrowser()`, bounded `withTimeout` around `ffmpegExitPromise` on failure, and partial `outputFullPath` cleanup in `handleSignal` before `process.exit(130)`.
  - **MCP Child Environment Allowlist (`src/utils/mcpConfig.ts`, `src/mcp.ts`)**:
    - `buildMcpChildEnv(baseEnv, isHosted, platform)`: Replaces `{ ...process.env }` in `src/mcp.ts` with a strict allowlist:
      - Preserved runtime variables: `PATH`, `HOME`, `USER`, `LOGNAME`, `TMPDIR`, `TEMP`, `TMP`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TZ`, `NODE_ENV`, `CI`, `VITEST`, `PLAYWRIGHT_TEST`, `DO_NOT_TRACK`, `PUPPETEER_EXECUTABLE_PATH`, `PUPPETEER_ARGS`, `PUPPETEER_CACHE_DIR`, `PUPPETEER_SKIP_CHROMIUM_DOWNLOAD`, `PUPPETEER_BROWSER`, `PUPPETEER_TMP_DIR`, `CHROME_CONFIG_HOME`, `FFMPEG_PATH`, `FFMPEG_EXECUTABLE_PATH`, `DISPLAY`, `WAYLAND_DISPLAY`, `XAUTHORITY`, `DBUS_SESSION_BUS_ADDRESS`, `XDG_CONFIG_HOME`, `XDG_CONFIG_DIRS`, `XDG_CACHE_HOME`, `XDG_DATA_HOME`, `XDG_DATA_DIRS`, `XDG_RUNTIME_DIR`, `FONTCONFIG_PATH`, `FONTCONFIG_FILE`, `container`, `KUBERNETES_SERVICE_HOST`, plus Windows system variables (`SystemRoot`, `SystemDrive`, `COMSPEC`, `WINDIR`, `USERPROFILE`, `LOCALAPPDATA`, `APPDATA`, `HOMEDRIVE`, `HOMEPATH`, `PATHEXT`, `ProgramData`, `ProgramFiles`, `ProgramFiles(x86)`, `CommonProgramFiles`, `CommonProgramFiles(x86)`, `NUMBER_OF_PROCESSORS`, `PROCESSOR_ARCHITECTURE`).
      - **Full-allowlist Windows case-insensitivity**: When `platform === 'win32'`, matches **all** allowlisted variable names case-insensitively (`key.toLowerCase()` against the full allowlist set, handling `Path`/`Temp`/`Tmp` in plain JS env objects as well as `SystemRoot`/`ComSpec`, and deduplicating on lowercased key), while preserving exact-case matching on POSIX.
      - Always forces `SVG_TO_VIDEO_INTERFACE: 'mcp'`, sets `MCP_HOSTED: 'true'` when `isHosted` is `true`, and explicitly deletes/omits `MCP_HOSTED` when `!isHosted`. Strips all host secrets and injection vectors (`GITHUB_TOKEN`, API keys, cloud credentials, `NODE_OPTIONS`, `LD_PRELOAD`, `LD_LIBRARY_PATH`, `DYLD_*`).
  - **MCP Process-Group Isolation & Teardown (`src/utils/processGroup.ts`, `src/mcp.ts`)**:
    - Replace `execFileAsync` in `src/mcp.ts` with `spawnProcessGroup(command, args, options)` using `child_process.spawn`:
      - Uses `detached: true` on POSIX (`process.platform !== 'win32'`) so the CLI subprocess owns a dedicated process group (`PGID === child.pid`), and `detached: false` + `windowsHide: true` on Windows.
      - Uses `stdio: ['ignore', 'pipe', 'pipe']` so the child never reads or corrupts MCP's stdio JSON-RPC stream.
      - Buffers `stdout` and `stderr` as `Buffer[]` chunks enforcing exact byte-count `maxBuffer` (`10 MiB`), immediately stopping buffering and terminating the process group on overflow.
      - Enforces `MCP_RENDER_TIMEOUT_MS` (`180_000` ms) via `terminate(false)` (`SIGTERM` with `1.5s` grace so `handleSignal` can close detached Chromium before escalating via `killProcessGroup(child, 'SIGKILL')`):
        - Guards `typeof child.pid === 'number' && child.pid > 0` before signaling (never calling `process.kill(-0, ...)`!).
        - POSIX: `process.kill(-child.pid, signal)` guarding `ESRCH` with `child.kill(signal)` fallback.
        - Windows: `execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })` with `child.kill('SIGKILL')` fallback.
      - Adds a bounded post-`'exit'` pipe-close grace timer (`1_000 ms`) after `killProcessGroup` so escaped stdio descriptors cannot hang `'close'` forever, and destroys streams before settling.
      - Rejects on non-zero exit, signal, timeout, or `maxBuffer` overflow with an `Error` preserving `.stdout`, `.stderr`, `.code`, `.signal`, and `.killed` so `src/mcp.ts`'s existing JSON `--json` error extraction works seamlessly.
      - Tracks active child processes in `src/mcp.ts` (`activeRenderTerminators` `Map` and `activeRenderPromises` `Set`) and terminates all active process groups on parent `SIGINT` / `SIGTERM` and **`server.onclose`** (not overwriting `transport.onclose` after `server.connect(transport)`), awaiting bounded child exit so `tempWorkDir` cleanup in `finally` never races live processes.
- **Key Dependencies**: Existing (`puppeteer`, Node built-ins `child_process`, `fs`, `os`, `path`). No new dependencies.
- **Scope Boundary (PR 2 of 3 for #324)**:
  - **In Scope**:
    - `src/utils/puppeteerLifecycle.ts` + `src/utils/puppeteerLifecycle.test.ts`
    - `src/utils/processGroup.ts` + `src/utils/processGroup.test.ts`
    - `src/utils/mcpConfig.ts` (`buildMcpChildEnv`) + `src/utils/mcpConfig.test.ts`
    - `src/index.ts` (CLI-only `--no-sandbox`, whitespace `PUPPETEER_ARGS` split, `protocolTimeout` + bounded launch/page/frame timeouts, `closeBrowserSafely` in `finally` & `handleSignal`, `isCancelled` guard, partial output cleanup on signal)
    - `src/inputs/requestInterception.ts` (explicit `page.setContent` timeout)
    - `src/mcp.ts` (`buildMcpChildEnv`, `spawnProcessGroup`, `SIGINT` / `SIGTERM` / `server.onclose` process-group cleanup)
    - `tests/pack.spec.ts` (`REQUIRED_FILES` & file count `54` ➔ `56` for `dist/src/utils/puppeteerLifecycle.js` and `dist/src/utils/processGroup.js`)
    - `tests/cli.spec.ts` (concise minimal-frame tests or focused lifecycle spec per `CONTRIBUTING.md`) and `tests/mcp.spec.ts`
    - `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md`
  - **Out of Scope (Deferred to PR 3 of #324)**:
    - `MCP_MAX_CONCURRENCY` parsing/validation in `src/utils/mcpConfig.ts`, concurrency semaphore/queue in `src/mcp.ts`, and `mcp.json` / `docs/MCP.md` concurrency env vars.
    - Do **not** use `Closes #324` or `Fixes #324` on PR 2 (use `Part of #324`).
- **State Architecture & Source of Truth**:
  - `resolvePuppeteerSandboxArgs` is the single source of truth for Puppeteer sandbox flags in CLI/MCP rendering.
  - `buildMcpChildEnv` is the single source of truth for MCP-to-CLI environment propagation.
  - Timeout constants (`PUPPETEER_*_TIMEOUT_MS`, `BROWSER_CLOSE_TIMEOUT_MS`, `FFMPEG_CLOSE_TIMEOUT_MS`, `MCP_RENDER_TIMEOUT_MS`) are centralized constants with no scattered magic numbers.
- **UI, Interaction & Motion Budget**:
  - Not applicable — no Web Studio UI components or styles are modified.
- **Security & Trust Boundaries**:
  - **Chromium Sandbox Boundary**: Normal desktop hosts always launch Chromium with its OS sandbox enabled. `--no-sandbox` is never exposed to MCP tool callers and is activated only on explicit CLI/host opt-in (`--no-sandbox` or `PUPPETEER_ARGS`), root UID, container runtime detection, or Linux unprivileged userns disabled (`unprivileged_userns_clone === '0'` / `max_user_namespaces === '0'`).
  - **Environment Secret Isolation**: MCP child processes cannot read host secrets (`GITHUB_TOKEN`, API tokens, cloud credentials, `NODE_OPTIONS`, `LD_PRELOAD`, `LD_LIBRARY_PATH`, `DYLD_*`) from `process.env`; only allowlisted runtime keys plus forced `SVG_TO_VIDEO_INTERFACE='mcp'` and `MCP_HOSTED='true'` (when hosted, omitted otherwise) are passed.
  - **DoS & Orphan Process Containment**: Wedged Puppeteer CDP calls, hung renderers (including local `--allow-scripts` infinite loops), stuck `browser.close()` on `SIGINT`/`SIGTERM`, and timed-out MCP jobs terminate deterministically via bounded timeouts, `isProcessAlive` + `SIGKILL` fallback, and POSIX `-pid` (`pid > 0` guarded) / Windows `/T /F` process-group cleanup.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Security Reviewer (`c298eb49-9098-4201-bee6-a767c3d90145`)_

### 🎯 Architecture & Strategy Assessment

- Overall decomposition (`src/utils/puppeteerLifecycle.ts`, `src/utils/processGroup.ts`, `src/utils/mcpConfig.ts`), fail-closed desktop sandbox policy (never silently retrying with `--no-sandbox`), `MCP_HOSTED` isolation, `tempWorkDir` cleanup ordering, and PR 2 vs PR 3 scoping (`Part of #324`) align cleanly with `AGENTS.md`, `CONTRIBUTING.md`, `docker-compose.yml`, `.github/workflows/ci.yml`, and `tests/pack.spec.ts`.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blockers` (both resolved in the revised strategy above):
  1. **Windows case-insensitive env matching across the entire allowlist**: Plain JS objects on `win32` can hold `Path`/`Temp`/`Tmp` as well as `SystemRoot`/`ComSpec`. `buildMcpChildEnv` now matches the **entire** allowlist case-insensitively on `win32` and explicitly deletes/omits `MCP_HOSTED` when `!isHosted`.
  2. **`launchBrowser()` timeout vs `channel: 'chrome'` fallback & `server.onclose` hook**: `launchBrowser()` now passes `timeout` + `protocolTimeout` in `LaunchOptions`, gates the `channel: 'chrome'` fallback on `!timedOut && !isCancelled`, and closes any late-resolving `Browser`; `src/mcp.ts` now hooks `server.onclose` instead of overwriting `transport.onclose` after `server.connect(transport)`.
- `🟡 Recommendations` (all incorporated above):
  1. Commander `.option('--no-sandbox', ...)` sets `options.sandbox = false` (not `options.noSandbox`), and `PUPPETEER_ARGS` is tokenized with `.trim().split(/\s+/)`.
  2. Replaced `!proc.killed` checks with `isProcessAlive(proc)` (`exitCode === null && signalCode === null`), added partial output cleanup in `handleSignal` before `process.exit(130)`, and kept both `protocolTimeout` and `withTimeout(...)` around `page.evaluate()` / `page.screenshot()`.
  3. Guarded `typeof child.pid === 'number' && child.pid > 0` before `process.kill(-child.pid, ...)`, preserved `execFileAsync` error shape (`.stdout`, `.stderr`, `.code`, `.signal`, `.killed`) with byte-accurate `maxBuffer`, and added a bounded `1_000 ms` post-`'exit'` pipe-close grace timer.
  4. Added `/proc/sys/user/max_user_namespaces === '0'` and `KUBERNETES_SERVICE_HOST` to container/userns detection, added `PUPPETEER_BROWSER`, `PUPPETEER_TMP_DIR`, `CHROME_CONFIG_HOME`, `XDG_CONFIG_DIRS`, and `XDG_DATA_DIRS` to the MCP env allowlist, and confirmed dynamic-linker/Node injection vars remain stripped.
  5. Expanded documentation pre-flight to include `docs/MCP.md` and `docs/ARCHITECTURE.md` alongside `docs/CLI.md` and `docs/SECURITY.md`.
  6. Specified exact `tests/pack.spec.ts` file count update (`54` ➔ `56`).
- `💡 Suggestions` (incorporated): Keep `tests/cli.spec.ts` concise (`--format apng` with minimal frames or focused lifecycle tests), match sandbox error patterns case-insensitively for the fail-closed hint, and guard `timeoutMs <= 0` / `!Number.isFinite(timeoutMs)` in `withTimeout`.

### 🚦 Verdict

- **🟢 Approved** (`c298eb49-9098-4201-bee6-a767c3d90145` re-verified all blockers and recommendations resolved in spec; ready for human kickoff approval).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Browser Sandbox Gating & Bounded Puppeteer Lifecycle (`src/utils/puppeteerLifecycle.ts`, `src/index.ts`, `src/inputs/requestInterception.ts`)**
  - [x] Implement `resolvePuppeteerSandboxArgs`, `isContainerEnvironment`, `isProcessAlive`, `withTimeout`, and `closeBrowserSafely` in `src/utils/puppeteerLifecycle.ts`
  - [x] Add unit tests in `src/utils/puppeteerLifecycle.test.ts` covering desktop sandbox retention, root/container/userns/flag/env gating, timer cleanup, late-launch cleanup, `isProcessAlive`, and wedged `browser.close()` `killProcessGroup(..., 'SIGKILL')` fallback
  - [x] Integrate into `src/index.ts` (CLI-only `--no-sandbox` mapped via `options.sandbox === false`, whitespace `PUPPETEER_ARGS` split, `handleSIGINT/SIGTERM/SIGHUP: false` + `AbortSignal`, `protocolTimeout` + `timeout`, bounded `launchBrowser`/`newPage`/`setViewport`/`setupPage`/`seekFrame`/`screenshot`, `closeBrowserSafely` in `finally` & `handleSignal`, `isCancelled` guard, partial output cleanup on signal, bounded FFmpeg exit wait) and `src/inputs/requestInterception.ts` (`page.setContent` timeout)
- [x] **MCP Environment Allowlist & Process-Group Teardown (`src/utils/mcpConfig.ts`, `src/utils/processGroup.ts`, `src/mcp.ts`)**
  - [x] Implement `buildMcpChildEnv` in `src/utils/mcpConfig.ts` (full-allowlist case-insensitive matching on `win32`, `MCP_HOSTED` omitted when `!isHosted`, stripping host secrets & `NODE_OPTIONS`/`LD_*`/`DYLD_*`) and test in `src/utils/mcpConfig.test.ts`
  - [x] Implement `spawnProcessGroup` and `killProcessGroup` in `src/utils/processGroup.ts` (integer `pid > 0` guard, POSIX `detached: true` + `SIGTERM` ➔ `SIGKILL` escalation on `-child.pid` + `ESRCH`, Windows `taskkill /T /F` with `5s` timeout, byte-accurate `maxBuffer`, post-`'exit'` pipe-close grace timer, `execFileAsync`-compatible error shape) and test in `src/utils/processGroup.test.ts`
  - [x] Replace `execFileAsync` and `{ ...process.env }` in `src/mcp.ts` with `spawnProcessGroup` and `buildMcpChildEnv`, and wire memoized parent `SIGINT` / `SIGTERM` / `server.onclose` cleanup
- [x] **Packaging, Tests & Documentation Pre-Flight**
  - [x] Update `tests/pack.spec.ts` `REQUIRED_FILES` and file count (`54` ➔ `56`) for `dist/src/utils/puppeteerLifecycle.js` and `dist/src/utils/processGroup.js`
  - [x] Add concise CLI & MCP E2E tests in `tests/cli.spec.ts` and `tests/mcp.spec.ts` (including `SIGTERM`/`SIGINT` cancellation cleanup, `--no-sandbox` flag parsing, and MCP secret-stripping verification)
  - [x] Update `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md` (verified `README.md`, `mcp.json`, SEO metadata require no drift)
  - [x] Run `npm run check:fast`, `npm run test:unit`, `npm run build`, `npm run test:cli`, and `npm run test:mcp` (4/5 `tests/pack.spec.ts` passed locally; isolated `--omit=dev` tarball install requires online npm cache/registry in CI `npm-pack-check`)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review (CLI/Core) below and resolve all `🔴`/`🟠` findings
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (`src/utils/puppeteerLifecycle.test.ts`, `src/utils/processGroup.test.ts`, `src/utils/mcpConfig.test.ts`, `src/inputs/registry.test.ts`, `src/utils/validateOptions.test.ts`, shared Vitest, web Vitest)
- [x] Package & build verification: `npm run build` and `npm run test:pack` (4/5 local pack checks passed for 56-file snapshot, dependency audit, and compiled CLI/MCP smoke; isolated `--omit=dev` install gated on CI `npm-pack-check` online registry)
- [x] CLI & MCP integration tests: `npm run test:cli` (45/45 passed) and `npm run test:mcp` (21/21 passed)
- [x] Fast checks: `npm run check:fast`

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`3e18ac4f-065a-4e25-ae1b-06a10a9a9298`)_

### 🎯 Scope & Diff Verification

- Strictly scoped to PR 2 of #324 (`Part of #324`): `src/utils/puppeteerLifecycle.ts` (+ `.test.ts`), `src/utils/processGroup.ts` (+ `.test.ts`), `src/utils/mcpConfig.ts` (+ `.test.ts`), `src/index.ts`, `src/inputs/requestInterception.ts`, `src/mcp.ts`, `tests/{pack,cli,mcp}.spec.ts`, and `docs/{CLI,MCP,ARCHITECTURE,SECURITY}.md`. Zero debug logs, stray diffs, or out-of-scope PR 3 concurrency changes (`MCP_MAX_CONCURRENCY`).

### 🛡️ Runtime Safety, Memory & Security

- `resolvePuppeteerSandboxArgs` keeps Chromium's OS sandbox enabled on desktop hosts and gates `--no-sandbox` / `--disable-setuid-sandbox` to explicit opt-in (`--no-sandbox` CLI flag or `PUPPETEER_ARGS`), root, detected containers, or disabled Linux user namespaces, failing closed on desktop sandbox errors.
- `launchBrowser` disables Puppeteer's signal handlers (`handleSIGINT/SIGTERM/SIGHUP: false`), wires `AbortController` `signal`, bounds launch/protocol/page/frame/FFmpeg timeouts, cleans up late-resolving browsers, and uses `closeBrowserSafely` (`killProcessGroup(..., 'SIGKILL')`) in `finally` and `handleSignal`.
- `buildMcpChildEnv` enforces a minimal allowlist (case-insensitive across the full allowlist on `win32`) stripping host secrets and `NODE_OPTIONS`/`LD_*`/`DYLD_*`; `spawnProcessGroup` / `killProcessGroup` isolate CLI subprocesses and escalate `SIGTERM` ➔ `SIGKILL` cleanly across POSIX `-pid` and Windows `taskkill /T /F` (with `5s` timeout).

### 📝 Documentation, Security & SEO Audit

- `docs/CLI.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md` accurately reflect all runtime, signal, sandbox, and env-allowlist guarantees; `tests/pack.spec.ts` updates `REQUIRED_FILES` and `56`-file count.

### 🔍 Findings

- Initial `🟡 Recommendations` (`TimeoutError` matching in `launchBrowser` fallback guard, `READY\n` synchronization in `processGroup.test.ts`, memoized `cleanupActiveResources` in `src/mcp.ts`, `'getuid' in deps`, and `stdin.destroy()` on FFmpeg failure) were all resolved and re-verified.

### 🚦 Verdict

- **🟢 Ready for Human Review** (`3e18ac4f-065a-4e25-ae1b-06a10a9a9298`)

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & Core Security Auditor (`0da96f75-2cb6-4c6f-b867-c48766e80105`)_

### 🧭 Trust Boundary & Surface Assessment

- Audited Chromium sandbox gating (`resolvePuppeteerSandboxArgs`, fail-closed launch diagnostics, unexposed MCP sandbox flags), MCP child env allowlist (`buildMcpChildEnv`, POSIX vs `win32` case-insensitivity, secret/`NODE_OPTIONS`/`LD_*`/`DYLD_*` stripping, `MCP_HOSTED` enforcement), and CLI/MCP process-group teardown & signal cleanup (`spawnProcessGroup`, `killProcessGroup`, `closeBrowserSafely`, `handleSignal`, `docs/SECURITY.md`).

### 🔍 Security Findings

- **CLI / MCP / Core**: Initial audit surfaced 2 `🟠 Medium` findings (POSIX detached Chromium process-group orphan risk under immediate `SIGKILL` + `closeBrowserSafely` single-PID kill, and Puppeteer `handleSIGINT: true` aborting CLI `SIGINT` cleanup / mid-launch signals), 4 `🟡 Low / Hardening` items (`TimeoutError` fallback guard, `terminate()` post-exit pipe-grace arming, `Number.isInteger(child.pid)` guard, bounded `ffmpegExitPromise` on stdin error), and 2 `💡 Defense-in-Depth` items (`win32` `taskkill` timeout, `SIGINT` + `SIGTERM`➔`SIGKILL` tests). All findings were resolved (`SIGTERM` ➔ `SIGKILL` escalation, `killProcessGroup` in `closeBrowserSafely`, `handleSIGINT/SIGTERM/SIGHUP: false` + `AbortSignal`, `docs/SECURITY.md` alignment, and regression tests) and confirmed on re-review.

### 🚦 Security Verdict

- **🟢 Approved** (`0da96f75-2cb6-4c6f-b867-c48766e80105`, zero remaining findings)

## 📝 Change Log

- _2026-12-27: Initial spec created for PR 2 of #324 (`Part of #324`)._
- _2026-12-27: Revised spec to address Subagent Spec Review (`c298eb49-9098-4201-bee6-a767c3d90145`) blockers & recommendations (full-allowlist `win32` case-insensitivity, `launchBrowser()` timeout/fallback gating, `server.onclose` hook, `options.sandbox === false`, `isProcessAlive`, `pid > 0` guard, post-`'exit'` pipe-close bound, and doc/pack updates)._
- _2026-12-27: Implemented sandbox gating, Puppeteer timeouts/teardown, MCP env allowlist, and process-group cleanup; resolved all Subagent PR Review (`3e18ac4f-065a-4e25-ae1b-06a10a9a9298`) and Security Review (`0da96f75-2cb6-4c6f-b867-c48766e80105`) findings; verified fast checks, unit tests, CLI/MCP integration suites, and transitioned to `🟡 To be reviewed`._
- _2026-12-27: Addressed Documentation Review (`d59eeac5-678f-4b39-8d73-b274dba24f19`) findings across `docs/{CLI,ARCHITECTURE,MCP,SECURITY,ANALYTICS}.md`, `README.md`, `skills/svg-to-video/SKILL.md`, and spec wording._
