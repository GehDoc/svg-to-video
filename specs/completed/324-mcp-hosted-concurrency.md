# Spec: 324 - Hosted MCP Concurrency Limit & Queueing

**GitHub Issue**: [Closes #324](https://github.com/GehDoc/svg-to-video/issues/324) (PR 3 of 3)
**Status**: 🟢 Completed

## 🎯 Objective

Prevent unbounded Chromium and FFmpeg process spawning (`OOM` / `/dev/shm` exhaustion) under concurrent `render_svg_to_video` calls in hosted (and optionally local) MCP deployments by introducing fail-fast concurrency configuration (`MCP_MAX_CONCURRENCY`, `MCP_MAX_QUEUE_SIZE`, `MCP_QUEUE_TIMEOUT_MS`), a bounded FIFO `RenderSemaphore` with `AbortSignal` shutdown/cancellation and clean `isError: true` busy/timeout responses, `mcp.json` manifest parity, and updated `docs/MCP.md`, `docs/SECURITY.md`, and `docs/ARCHITECTURE.md` documentation.

## 🛠 Technical Strategy

- **Core Technologies**: TypeScript (`src/utils/mcpConfig.ts`, `src/utils/renderSemaphore.ts`, `src/utils/mcpProcessRunner.ts`, `src/mcp.ts`), Node.js `AbortSignal` (`AbortSignal.any`), MCP Registry Manifest (`mcp.json`).
- **Architecture**:
  - **Configuration Parsing & Startup Validation (`src/utils/mcpConfig.ts`)**:
    - Extract a shared internal `parseStrictIntegerEnv(...)` helper used across `resolveHostedMaxResponseBytes` and the new concurrency resolvers (eliminating duplicated parsing/validation logic):
      - `DEFAULT_HOSTED_MAX_CONCURRENCY = 2`
      - `DEFAULT_MCP_MAX_QUEUE_SIZE = 4`
      - `DEFAULT_MCP_QUEUE_TIMEOUT_MS = 30_000`
      - `MAX_MCP_QUEUE_TIMEOUT_MS = 2_147_483_647` (Node.js 32-bit signed `setTimeout` bound)
    - `resolveMcpMaxConcurrency(rawValue: string | undefined, isHosted: boolean): number | null`:
      - When `rawValue` is `undefined` or blank: returns `DEFAULT_HOSTED_MAX_CONCURRENCY` (`2`) when `isHosted` is `true`, and `null` (unlimited) when `isHosted` is `false`.
      - When `'0'`: disables the concurrency cap (`null`), matching `resolveHostedMaxResponseBytes('0')`.
      - When a positive safe integer (`>= 1`): enforces that limit regardless of `isHosted`.
      - Any other value (negative, float, hex, non-numeric, unsafe integer): throws at startup (`Invalid MCP_MAX_CONCURRENCY: ...`) so misconfigured servers fail fast.
    - `resolveMcpMaxQueueSize(rawValue?: string): number`:
      - When `rawValue` is `undefined` or blank: defaults to `DEFAULT_MCP_MAX_QUEUE_SIZE` (`4`).
      - Accepts any non-negative safe integer (`>= 0`, where `0` disables queueing for strict fail-fast busy errors); throws on any invalid value (`Invalid MCP_MAX_QUEUE_SIZE: ...`).
    - `resolveMcpQueueTimeoutMs(rawValue?: string): number`:
      - When `rawValue` is `undefined` or blank: defaults to `DEFAULT_MCP_QUEUE_TIMEOUT_MS` (`30_000`).
      - Requires a positive safe integer in `[1, MAX_MCP_QUEUE_TIMEOUT_MS]` (rejecting `'0'` and values `> 2_147_483_647` to avoid unbounded queue hangs or Node `setTimeout` overflow clamping to `1ms`); throws on any invalid value (`Invalid MCP_QUEUE_TIMEOUT_MS: ...`).
  - **Bounded FIFO Semaphore (`src/utils/renderSemaphore.ts`)**:
    - Define `RenderConcurrencyError` (with `reason: 'busy' | 'timeout'`) and `RenderSemaphore` taking required `{ maxConcurrency, maxQueueSize, queueTimeoutMs }` (validated in constructor: safe integers with `maxConcurrency >= 1`, `maxQueueSize >= 0`, `1 <= queueTimeoutMs <= 2_147_483_647`), plus read-only `activeCount` and `queuedCount` getters for deterministic observability and testing.
    - `run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T>`:
      - Internally acquires a one-shot `release` callback via `acquire(signal)`, then runs `try { return await fn(); } finally { release(); }` so even if `signal` aborts in the microtask window after slot handoff, the slot is guaranteed to be released cleanly.
      - Rejects immediately if `signal?.aborted` (`Execution aborted: MCP server is shutting down.` or request cancelled).
      - Acquires immediately when `activeCount < maxConcurrency`, queues FIFO when `waiters.length < maxQueueSize`, or rejects immediately with `RenderConcurrencyError('busy', ...)` when the queue is full.
      - Bounds each queued waiter with `setTimeout(..., queueTimeoutMs)` rejecting with `RenderConcurrencyError('timeout', ...)`, removing the waiter from the queue, and explicitly calling `signal?.removeEventListener('abort', onAbort)` so long-lived servers never leak `'abort'` listeners (`MaxListenersExceededWarning`).
      - Transfers active slot ownership directly on `release()` to the next non-settled, non-aborted waiter (calling `signal?.removeEventListener('abort', onAbort)` and `clearTimeout`), or decrements `activeCount`.
  - **MCP Server Integration (`src/utils/mcpProcessRunner.ts`, `src/mcp.ts`)**:
    - Expose `get signal(): AbortSignal` on `McpProcessRunner` so queued renders share the server's lifecycle abort signal.
    - Resolve `mcpMaxConcurrency`, `mcpMaxQueueSize`, and `mcpQueueTimeoutMs` at module/startup initialization in `src/mcp.ts` before connecting the transport.
    - Instantiate `renderSemaphore` when `mcpMaxConcurrency !== null`.
    - In `render_svg_to_video` (`async (request, extra) => ...`):
      - Run all pre-flight checks (`isHosted` path/script rejections, argument type guards, `explicitOutDir`, `validateOptions`, `validateTotalFrames`, `processRunner.aborted`, missing-input check, `inputFilePath`-over-`inputContent` precedence, inline byte limit, `detectInlineInputProvider`, `resolveDomParserForProvider`, `provider.validate`, and initial `inputFilePath` stat/size check) wrapped in `try/catch` **before** acquiring a semaphore slot and **before** creating `tempWorkDir`.
      - Combine `processRunner.signal` and `extra?.signal` (when present) via `AbortSignal.any([processRunner.signal, extra.signal])` so both server shutdown and MCP client cancellation (`notifications/cancelled`) drain queued waiters immediately.
      - Nest `renderSemaphore.run(executeRender, renderSignal)` (when configured) outside `processRunner.track(...)` via a shared execution helper, inside which `tempWorkDir` is created (if needed), `targetInputPath` is re-stat'd, the CLI subprocess runs via `processRunner.run(...)`, output is read/encoded, and `tempWorkDir` is purged in `finally` before releasing the semaphore slot.
      - Surface `RenderConcurrencyError` and abort errors cleanly as `{ isError: true, content: [{ type: 'text', text: err.message }] }` (without `"Execution failed: "` subprocess-crash wrapping) and without leaking temp directories or spawning Chromium/FFmpeg.
    - Keep `inspect_svg_animation` unqueued (in-process inspection already bounded by `MAX_HOSTED_PAYLOAD_BYTES` / `MAX_LOCAL_INPUT_BYTES`).
    - Extract focused `render_svg_to_video` helpers (`mcpTextError`, `prepareRenderInput`, `buildRenderCliArgs`, `buildRenderSuccessResponse`, `formatCliExecutionError`, `combineAbortSignals`) into `src/utils/mcpRenderHelpers.ts` (with unit tests in `src/utils/mcpRenderHelpers.test.ts`) so `src/mcp.ts` stays concise and focused on MCP server wiring rather than growing further.
  - **Manifest, Packaging & Documentation (`mcp.json`, `tests/pack.spec.ts`, `docs/MCP.md`, `docs/SECURITY.md`, `docs/ARCHITECTURE.md`)**:
    - Add `MCP_MAX_CONCURRENCY` (omitting `default` on `mcp.json` since `npm` stdio defaults to unlimited locally while `oci` `--hosted` defaults to `2`, matching `PUPPETEER_ARGS` while documenting both in `description`), `MCP_MAX_QUEUE_SIZE` (`default: "4"`), and `MCP_QUEUE_TIMEOUT_MS` (`default: "30000"`) to both `npm` and `oci` `environmentVariables` in `mcp.json`.
    - Update `tests/pack.spec.ts` (`REQUIRED_FILES` and exact package file count `57` ➔ `59` for `dist/src/utils/renderSemaphore.js` and `dist/src/utils/mcpRenderHelpers.js`).
    - Document concurrency limiting, queueing, busy/timeout behavior, and env vars in `docs/MCP.md`, `docs/SECURITY.md`, and `docs/ARCHITECTURE.md`.
- **Key Dependencies**: Existing (`@modelcontextprotocol/sdk`, Node.js built-ins). No new dependencies.
- **UI, Interaction & Motion Budget**: Not applicable — no Web Studio UI components or styles are modified.
- **Security & Trust Boundaries**:
  - Hosted servers (`MCP_HOSTED=true` / `--hosted`) default to `MCP_MAX_CONCURRENCY=2`, `MCP_MAX_QUEUE_SIZE=4`, and `MCP_QUEUE_TIMEOUT_MS=30000`, bounding peak concurrent Chromium + FFmpeg processes and protecting `/dev/shm` and RAM against concurrent request bursts.
  - Pre-flight input validation executes before queue/slot acquisition, and `tempWorkDir` creation occurs strictly after slot acquisition (purged in `finally`), preventing rejected, busy, or timed-out requests from allocating temporary disk files or spawning subprocesses.
  - `MCP_QUEUE_TIMEOUT_MS` forbids `'0'` and caps at `2_147_483_647` ms so hosted queues remain strictly time-bounded; `AbortSignal` immediately drains queued waiters on shutdown or client cancellation.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems Engineer and CLI/Core Security Reviewer (`49e56e83-ec78-4df5-add8-25f668e4554c`)_

### 🎯 Architecture & Strategy Assessment

- Config parity (`src/utils/mcpConfig.ts`), required-option `RenderSemaphore` (`src/utils/renderSemaphore.ts`), pre-slot validation vs post-acquire `tempWorkDir` creation (`src/mcp.ts`), unqueued `inspect_svg_animation`, `mcp.json` manifest sync, and `tests/pack.spec.ts` (`57` ➔ `58`) cleanly address unbounded Chromium/FFmpeg spawning under concurrent hosted MCP requests.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blockers`: None.
- `🟡 Recommendations` (all incorporated into the technical strategy above):
  1. Cap `MCP_QUEUE_TIMEOUT_MS` / `queueTimeoutMs` at Node.js's 32-bit `setTimeout` limit (`2_147_483_647` ms) to prevent silent 1 ms clamping (`TimeoutOverflowWarning`).
  2. Explicitly call `signal?.removeEventListener('abort', onAbort)` on dequeue and timeout cleanup to avoid `MaxListenersExceededWarning`, and wrap post-acquire execution in `try { ... } finally { release(); }` so microtask-adjacent aborts still release slots cleanly.
  3. Wrap moved pre-flight checks (`resolveDomParserForProvider`, `provider.validate`, `fs.statSync`) in `try/catch`, preserve missing-input and `inputFilePath`-over-`inputContent` precedence, nest `renderSemaphore.run` outside `processRunner.track`, and surface `RenderConcurrencyError` directly without `"Execution failed: "` prefixing.
  4. Type `resolveMcpMaxConcurrency(rawValue: string | undefined, isHosted: boolean)` to avoid `TS1016`.
  5. Omit `default` on `MCP_MAX_CONCURRENCY` in `mcp.json` (explaining `2` in hosted mode vs unlimited locally in `description`) and add `MCP_MAX_CONCURRENCY`, `MCP_MAX_QUEUE_SIZE`, and `MCP_QUEUE_TIMEOUT_MS` to `expectedEnvs` in `tests/mcp.spec.ts`.
  6. Use fast-format minimal renders (`lottie-dot.json`, `apng`, `fps: 10`, short duration) and isolated `TMPDIR` overrides in `tests/mcp.spec.ts` to deterministically assert zero leaked `svg2vid-mcp-*` directories.
- `💡 Suggestions` (incorporated):
  - Combine `processRunner.signal` with `extra?.signal` via `AbortSignal.any(...)` in `render_svg_to_video` for client-side cancellation drainage.
  - Expose read-only `activeCount` / `queuedCount` getters on `RenderSemaphore` for deterministic unit test assertions.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (all 6 recommendations and 2 suggestions incorporated into the spec above; awaiting human developer kickoff approval to transition `🟠 Pending` ➔ `🔵 In Progress`).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Configuration & Bounded Semaphore (`src/utils/`)**
  - [x] Refactor integer env parsing (`parseStrictIntegerEnv`) and add `resolveMcpMaxConcurrency`, `resolveMcpMaxQueueSize`, and `resolveMcpQueueTimeoutMs` (with `2_147_483_647` ms ceiling) in `src/utils/mcpConfig.ts`
  - [x] Add unit tests in `src/utils/mcpConfig.test.ts`
  - [x] Create `src/utils/renderSemaphore.ts` (`RenderSemaphore`, `RenderConcurrencyError`, `activeCount`/`queuedCount` getters, explicit `removeEventListener` cleanup) and unit tests in `src/utils/renderSemaphore.test.ts`
  - [x] Expose `signal` getter on `McpProcessRunner` in `src/utils/mcpProcessRunner.ts`
- [x] **MCP Server & Manifest Integration (`src/mcp.ts`, `mcp.json`)**
  - [x] Extract `render_svg_to_video` pre-flight, CLI arg builder, response/error formatting, and signal helpers into `src/utils/mcpRenderHelpers.ts` (with unit tests in `src/utils/mcpRenderHelpers.test.ts`) to keep `src/mcp.ts` concise
  - [x] Wire startup config validation, `try/catch` pre-slot validation, `AbortSignal.any([processRunner.signal, extra.signal])`, `RenderSemaphore`, and clean `isError: true` busy/timeout/abort responses in `src/mcp.ts`
  - [x] Add `MCP_MAX_CONCURRENCY`, `MCP_MAX_QUEUE_SIZE`, and `MCP_QUEUE_TIMEOUT_MS` to `mcp.json`
- [x] **Tests, Packaging & Documentation**
  - [x] Update `tests/pack.spec.ts` (`REQUIRED_FILES` and file count `57` ➔ `59` for `dist/src/utils/renderSemaphore.js` and `dist/src/utils/mcpRenderHelpers.js`)
  - [x] Add E2E concurrency, queue, busy-rejection, queue-timeout, isolated-`TMPDIR` leak check, fail-fast startup, and `mcp.json` parity tests in `tests/mcp-concurrency.spec.ts` & `tests/mcp.spec.ts` (with shared helpers in `tests/helpers/mcp.ts`)
  - [x] Update `docs/MCP.md`, `docs/SECURITY.md`, and `docs/ARCHITECTURE.md` (and verify `docs/ANALYTICS.md`, `README.md`, and `web/` SEO metadata require no changes)
  - [x] Verify `npm run check:fast`, `npm run test:unit`, `npm run test:pack` (4/5 local checks passing with 59 tarball files; isolated `--omit=dev` install hits offline cache miss on `supergateway@^4.5.0`, verified by CI `npm-pack-check`), and `npm run test:mcp` (26/26)
- [x] **Subagent PR, Security & Documentation Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review below (CLI/Core auditor) and resolve all `🔴`/`🟠` findings
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (`117/117` Node tests including `mcpConfig.test.ts`, `renderSemaphore.test.ts`, `mcpRenderHelpers.test.ts`, `mcpProcessRunner.test.ts`; `19/19` shared Vitest files; `46/46` web Vitest files / `250/250` tests)
- [x] Package verification: `rm -rf dist && npm run test:pack` (`4/5` local checks passing, `59` tarball files verified; isolated `--omit=dev` install hits local offline cache miss for `supergateway@^4.5.0`, deferred to CI `npm-pack-check`)
- [x] MCP E2E tests: `npm run test:mcp` (`26/26` passing across `tests/mcp.spec.ts` and `tests/mcp-concurrency.spec.ts`)
- [x] Fast checks: `npm run check:fast` (`eslint`, `prettier --check`, `tsc --noEmit` passing across root & `web`)

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`7b7ee5a8-2135-49af-b67c-880e614c32ca`)_

### 🎯 Scope & Diff Verification

- All changes across `src/utils/{mcpConfig,renderSemaphore,mcpProcessRunner,mcpRenderHelpers}.{ts,test.ts}`, `src/mcp.ts`, `mcp.json`, `package.json`, `tests/{helpers/mcp,mcp,mcp-concurrency,pack}.*`, and `docs/{MCP,SECURITY,ARCHITECTURE}.md` match `specs/pending/324-mcp-hosted-concurrency.md` (PR 3 of #324) with zero debug logs or stray edits; concern extraction reduced `src/mcp.ts` and `tests/mcp.spec.ts` size cleanly.

### 🛡️ Runtime Safety, Memory & Security

- Confirmed shared `parseStrictIntegerEnv()` startup validation, non-optional `RenderSemaphore` invariants, one-shot `release()` in `finally`, FIFO slot transfer without dropping `_activeCount`, explicit `clearTimeout` + `removeEventListener` cleanup, pre-slot `prepareRenderInput()`, and `tests/mcp-concurrency.spec.ts` `TMPDIR`-isolated assertions.

### 📝 Documentation, Security & SEO Audit

- Verified `mcp.json` (`npm` and `oci` `environmentVariables` + `tests/mcp.spec.ts` `expectedEnvs`), `tests/pack.spec.ts` (`59` files), `docs/MCP.md`, `docs/SECURITY.md`, and `docs/ARCHITECTURE.md` synchronization.

### 🔍 Findings

- `🔴 Action Required`: None.
- `🟡 Recommendation` (resolved): Replaced `fs.existsSync` + `fs.statSync` with `statIfExists` in `validateFilePathInput` (`src/utils/mcpRenderHelpers.ts`) and `explicitOutDir` (`src/mcp.ts`) to eliminate TOCTOU/double-syscall.
- `💡 Suggestions` (adopted): Forwarded per-request `extra?.signal` into `McpProcessRunner.run()` so client `notifications/cancelled` aborts active CLI subprocesses as well as queued waiters.

### 🚦 Verdict

- **🟢 Ready for Human Review** (`7b7ee5a8-2135-49af-b67c-880e614c32ca`)

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial CLI & Core Security Auditor (`e405d84a-1f0c-4e62-a44c-b70ab467b333`)_

### 🧭 Trust Boundary & Surface Assessment

- Verified pre-slot vs post-acquire trust boundary (no `tempWorkDir` allocation or subprocess spawning for rejected, busy, or timed-out requests), hosted defaults (`MCP_MAX_CONCURRENCY=2`, `MCP_MAX_QUEUE_SIZE=4`, `MCP_QUEUE_TIMEOUT_MS=30000`, `2_147_483_647` ms ceiling), double-release & listener-leak protections, unqueued `inspect_svg_animation` limits, and `docs/SECURITY.md` claim parity.

### 🔍 Security Findings

- **CLI / MCP / Core**:
  - `🔴 Critical / High`: None.
  - `🟠 Medium`: None.
  - `🟡 Low / Hardening`:
    1. _Microtask-adjacent cancellation & in-flight cancellation gap_ (**resolved**): Added `if (renderSignal.aborted)` check at the top of `executeRender()` before `fs.mkdtempSync`, forwarded `extra?.signal` into `McpProcessRunner.run()` (combined with `this.controller.signal`), added unit test in `src/utils/mcpProcessRunner.test.ts`, and added `notifications/cancelled` E2E test in `tests/mcp-concurrency.spec.ts`.
    2. _Pre-slot & unqueued JSDOM/JSON CPU parsing under flood_: Noted as future optimization (not a concurrency/memory bypass).
  - `💡 Defense-in-Depth`: Replaced `existsSync` + `statSync` on `explicitOutDir` with `statIfExists` and added `notifications/cancelled` E2E coverage (both **resolved**).

### 🚦 Security Verdict

- **🟡 Approved with Hardening** (`e405d84a-1f0c-4e62-a44c-b70ab467b333`; `🔴 Critical / High`: None, `🟠 Medium`: None; Finding 1 and E2E cancellation coverage resolved and verified)

## 📝 Change Log

- _2026-12-28: Initial spec created for PR 3 of #324 (`Closes #324`)._
- _2026-12-28: Incorporated Subagent Spec Review (`49e56e83-ec78-4df5-add8-25f668e4554c`) recommendations and suggestions (`32-bit setTimeout` cap, explicit `removeEventListener` cleanup, pre-flight `try/catch` & `AbortSignal.any`, `mcp.json` defaults, and `TMPDIR`-isolated E2E assertions)._
- _2026-12-28: Kickoff approved by developer; transitioned `🟠 Pending` ➔ `🔵 In Progress` and added `src/utils/mcpRenderHelpers.ts` concern extraction to keep `src/mcp.ts` concise._
- _2026-12-28: Implemented concurrency config, `RenderSemaphore`, `McpProcessRunner.signal`, `mcpRenderHelpers`, `src/mcp.ts`, `mcp.json`, tests, and docs; addressed PR (`7b7ee5a8-2135-49af-b67c-880e614c32ca`) and Security (`e405d84a-1f0c-4e62-a44c-b70ab467b333`) review hardening items, re-verified `check:fast`, `test:unit`, `build`, and `test:mcp` (`26/26`), and transitioned to `🟡 To be reviewed`._
- _2026-12-28: Addressed PR #366 review feedback (`test:cli` and `test:mcp` simplified to quoted `"tests/cli*.spec.ts"` and `"tests/mcp*.spec.ts"` globs in `package.json`; retained zero-dependency `RenderSemaphore` with rationale)._
- _2026-12-28: PR #366 approved; bumped version to `0.54.0` and archived spec to `specs/completed/324-mcp-hosted-concurrency.md` (`🟢 Completed`)._
