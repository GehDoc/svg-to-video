# Spec: 329 - MCP Local outDir Path-Only Delivery

**GitHub Issue**: [Closes #329](https://github.com/GehDoc/svg-to-video/issues/329)
**Status**: 🟢 Completed

## 🎯 Objective

Eliminate redundant Base64 file reading, buffer allocation, and JSON-RPC payload bloat when `render_svg_to_video` is invoked locally with an explicit `outDir` (returning path-only JSON metadata with `outputFile`), make the hosted inline response cap configurable via `MCP_HOSTED_MAX_RESPONSE_BYTES` (defaulting to `50 MiB`, `0` to disable), and preserve isolated CLI subprocess execution and ephemeral/hosted in-band Base64 delivery.

## 🛠 Technical Strategy

- **Core Technologies**: Model Context Protocol (`@modelcontextprotocol/sdk`), Node.js `child_process.execFile` (isolated async CLI subprocess), `StdioServerTransport` / `supergateway` SSE transport, Node.js `fs` (`statSync`, `readFileSync`, `mkdtempSync`, `rmSync`).
- **Architecture**: MCP Server (`src/mcp.ts`), MCP Config Helper (`src/utils/mcpConfig.ts` + `src/utils/mcpConfig.test.ts`), MCP Integration Test Suite (`tests/mcp.spec.ts`), MCP Registry Manifest (`mcp.json`), Documentation & Skill (`README.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`).
- **Key Dependencies**: Existing (`@modelcontextprotocol/sdk`, `tsx`). No new dependencies.
- **Scope Boundary (Plan 4 of 4 for #329)**:
  - **In Scope**:
    - Path-only JSON metadata delivery in `src/mcp.ts` when `outDir` is provided in local mode (skipping `fs.readFileSync`, `.toString('base64')`, and `image` / `resource` content blocks while retaining `outputFile` and all rendered metadata fields).
    - Upfront validation of `outDir` in local mode (rejecting empty/whitespace strings, NUL bytes, and existing non-directory paths before temp-dir creation or CLI subprocess spawning) and explicit `fs.existsSync` / `isFile()` guard on `generatedFilePath`.
    - Conditional `render_svg_to_video` tool description (`isHosted` vs local) and updated `outDir` parameter description in `src/mcp.ts`.
    - Configurable hosted binary response cap via `MCP_HOSTED_MAX_RESPONSE_BYTES` (`DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES = 50 * 1024 * 1024` when unset/empty, non-negative safe integer in bytes, `0` to disable the cap) implemented in a pure helper (`src/utils/mcpConfig.ts`) with unit tests (`src/utils/mcpConfig.test.ts`), wired into `src/mcp.ts`, tracked in `tests/pack.spec.ts` (`dist/src/utils/mcpConfig.js`, 51 shipped files), and declared in `mcp.json`.
    - Updated and expanded integration assertions in `tests/mcp.spec.ts` covering local `outDir` path-only delivery (`inputFilePath` and `inputContent`), invalid `outDir` rejection, ephemeral `outDir`-omitted Base64 delivery (for both video `resource` and fast-format `image` MIME types), `MCP_HOSTED=true` Base64 delivery, and `MCP_HOSTED_MAX_RESPONSE_BYTES` enforcement/override (`100` bytes rejection and `0` disable).
    - Synchronized documentation updates (`README.md`, `docs/ARCHITECTURE.md`, `docs/MCP.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`, `mcp.json`), preserving `README.md` `<!-- seo:mcp:start/end -->` AST structure for `web/scripts/generate-seo-data.ts`.
  - **Explicitly Out of Scope / No-Go**:
    - **Warm MCP Browser Pooling (`McpBrowserPool` / `browser.createBrowserContext()`)**: Explicitly evaluated as a product no-go in [#329](https://github.com/GehDoc/svg-to-video/issues/329#issuecomment-7939938265) because sharing a long-lived Chromium process across hosted requests would force MCP-only SVG sanitization (`<script>`, `<foreignObject>`, `data:image/svg+xml`). Isolated per-render CLI subprocess execution (`execFileAsync` + `MCP_RENDER_TIMEOUT_MS` + `SIGKILL`) must be preserved unchanged.
    - **Ephemeral & Hosted Base64 Delivery**: When `outDir` is omitted (ephemeral local mode) or `MCP_HOSTED=true` / `--hosted` (hosted mode), in-band Base64 delivery (`image` / `resource` blocks, omitting `outputFile`) remains the delivery mechanism, with no cap applied in local mode (`!isHosted`) and `MCP_HOSTED_MAX_RESPONSE_BYTES` defaulting to `50 MiB` (`52428800` bytes) in hosted mode.
    - **Plans 1–3**: WebCodecs colorimetry/CSP (`#347`), Web Studio quality presets, and CLI `LottieCLIStrategy` direct `<canvas>` capture are handled in separate PRs.
- **State Architecture & Source of Truth**:
  - `isHosted` (`MCP_HOSTED === 'true' || MCP_HOSTED === '1' || process.argv.includes('--hosted')`) remains the single boolean controlling hosted sandboxing (omitting `inputFilePath`, `svgFilePath`, and `outDir` from tool schemas and rejecting local filesystem arguments).
  - `DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES` (`50 * 1024 * 1024`) and `resolveHostedMaxResponseBytes()` live in `src/utils/mcpConfig.ts` as the single source of truth for the hosted binary response cap (`number | null`, where `null` means disabled via `'0'`), evaluated once at MCP server startup in `src/mcp.ts`.
  - `explicitOutDir` is checked upfront in `render_svg_to_video` after the `isHosted` rejection check: rejected with an explicit validation error if provided as an empty/whitespace-only string (`explicitOutDir.trim().length === 0`), containing NUL bytes (`explicitOutDir.includes('\0')`), or pointing to an existing non-directory filesystem entry (`fs.existsSync(explicitOutDir) && !fs.statSync(explicitOutDir).isDirectory()`); otherwise single-source narrowed via `const isExplicitOutDir = explicitOutDir !== undefined`, routing CLI output to `explicitOutDir` and skipping Base64 delivery.
- **UI, Interaction & Motion Budget**:
  - Not applicable — no Web Studio UI components, layout, or CSS styles are added or modified.
- **Security & Trust Boundaries**:
  - **Isolated Subprocess Execution**: `render_svg_to_video` continues spawning `src/index.ts` / `dist/src/index.js` via `execFileAsync` (argument array, zero shell interpolation) with `timeout: MCP_RENDER_TIMEOUT_MS` (`180_000` ms), `killSignal: 'SIGKILL'`, and `maxBuffer: 10 * 1024 * 1024`, validating CLI stdout JSON with `isLoggerJsonOutput(parsed)`.
  - **Hosted Sandboxing (`MCP_HOSTED=true` / `--hosted`)**: Remains intact — local paths (`inputFilePath`, `svgFilePath`, `outDir`) are excluded from schemas and rejected at runtime via `trackSecurityRejection()`; inline `inputContent` is bounded by `MAX_HOSTED_PAYLOAD_BYTES` (`10 MiB`); rendered output size is checked via `fs.statSync` against `hostedMaxResponseBytes` (`DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES = 50 MiB` unless overridden or disabled with `0` via `MCP_HOSTED_MAX_RESPONSE_BYTES`) prior to `fs.readFileSync()` and Base64 encoding. Invalid `MCP_HOSTED_MAX_RESPONSE_BYTES` values (non-integer, negative, unit suffixes like `50mb`, or unsafe integers) fail fast at server startup rather than silently disabling the cap.
  - **Local `outDir` Memory & File Integrity**: When `isExplicitOutDir` is `true` (reachable only when `!isHosted`), `src/mcp.ts` skips `fs.readFileSync()` and `.toString('base64')` entirely (avoiding large in-memory buffer copies and JSON-RPC Base64 bloat), verifies `statIfExists(generatedFilePath)` / `outputStats.isFile()`, and returns a single `text` block containing JSON metadata (`success`, `outputFile`, `duration`, `fps`, `format`, `totalFrames`, `resolution`, `transparent`).
  - **Ephemeral Temp Cleanup**: `tempWorkDir` (`fs.mkdtempSync(path.join(os.tmpdir(), 'svg2vid-mcp-'))`) continues to be removed unconditionally in `finally` (`fs.rmSync(tempWorkDir, { recursive: true, force: true })`).

### Implementation Details

1. **Tool Schema & Parameter Descriptions (`src/mcp.ts`)**:
   - Make the delivery wording in `render_svg_to_video.description` conditional on `isHosted`: in hosted mode (`isHosted === true`, where `outDir` and `inputFilePath` are omitted from `inputSchema`), advertise Base64 media delivery; in local mode, clarify that providing `outDir` writes the rendered file to disk and returns path-only JSON metadata with `outputFile` (omitting Base64), while omitting `outDir` delivers Base64 media in-band.
   - Update `outDir.description` (exposed only when `!isHosted`): `'Output directory to save the generated file locally (returns path-only JSON metadata with outputFile and omits Base64 media). Omit to render ephemerally and deliver Base64 media in-band.'`
2. **Response Delivery Branching & Validation (`src/mcp.ts`)**:
   - Validate `explicitOutDir` after the `isHosted` rejection check (and before `tempWorkDir` or CLI subprocess creation):
     - If `explicitOutDir !== undefined && (explicitOutDir.trim().length === 0 || explicitOutDir.includes('\0'))`, return `{ isError: true, content: [{ type: 'text', text: 'outDir must be a valid non-empty directory path when provided.' }] }`.
     - If `explicitOutDir !== undefined && fs.existsSync(explicitOutDir) && !fs.statSync(explicitOutDir).isDirectory()`, return `{ isError: true, content: [{ type: 'text', text: \`outDir must reference a directory, not an existing file: \${explicitOutDir}\` }] }`.
   - Use single-source narrowing: `const isExplicitOutDir = explicitOutDir !== undefined;` and `const renderOutDir = explicitOutDir ?? ...` (replacing the redundant `Boolean(params.outDir)` check).
   - Inside the `isLoggerJsonOutput(parsed)` success branch (`parsed.success === true && parsed.outputFile`):
     - Verify `const outputStats = statIfExists(generatedFilePath); if (!outputStats || !outputStats.isFile())` before branching, returning an explicit `isError: true` response consistently in both local and hosted modes (redacting the temp path in hosted mode) if missing or not a regular file.
     - Branch on `isExplicitOutDir`:
       - When `isExplicitOutDir` is `true`: return `{ content: [{ type: 'text', text: JSON.stringify(parsed, null, 2) }] }` directly (preserving `outputFile` on `parsed`), and **do not** call `fs.readFileSync`, Base64 encoding, or push any `image` / `resource` block.
       - When `isExplicitOutDir` is `false` (ephemeral local mode or `isHosted === true`): check `if (isHosted && hostedMaxResponseBytes !== null && outputStats.size > hostedMaxResponseBytes)` and return an actionable `isError: true` message (`Rendered output (${outputStats.size} bytes) exceeds maximum hosted inline response size (${hostedMaxResponseBytes} bytes). Reduce duration/resolution, use a more compact format such as webm/mp4, or set MCP_HOSTED_MAX_RESPONSE_BYTES (0 to disable).`), enforce `buffer.constants.MAX_STRING_LENGTH` pre-read bounds, read `generatedFilePath` into Base64, copy `parsed` to `responseTextObject` and `delete responseTextObject['outputFile']`, and push the `image` or `resource` (`urn:svg-to-video:media`) block.
3. **Configurable Hosted Binary Cap Helper (`src/utils/mcpConfig.ts` & `src/utils/mcpConfig.test.ts`)**:
   - Keep `src/utils/mcpConfig.ts` dependency-free (zero external imports) so `npm run test:pack` and `Dockerfile` `--omit=dev` builds stay unaffected.
   - Export `DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES = 50 * 1024 * 1024` and `resolveHostedMaxResponseBytes(rawValue?: string): number | null`:
     - If `rawValue === undefined || rawValue.trim() === ''`, return `DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES`.
     - Require `/^\d+$/` on `rawValue.trim()` and `Number.isSafeInteger(parsed)` (note: `Number.MAX_SAFE_INTEGER` check prevents precision loss; values `=== 0` return `null` to disable the application-level cap).
     - Otherwise throw an explicit `Error('Invalid MCP_HOSTED_MAX_RESPONSE_BYTES: expected a non-negative integer byte count (or 0 to disable).')` so server startup fails fast instead of silently ignoring typos.
   - Add unit tests in `src/utils/mcpConfig.test.ts` using `node:test` and `node:assert` (matching `npm run test:unit`'s `tsx --test src/**/*.test.ts` runner) covering default (`undefined`, `""`, `"   "`), `'0'` (`null`), positive custom byte counts (e.g., `'104857600'`), and invalid values (`'-1'`, `'50mb'`, `'12.5'`, `'Infinity'`, `'9007199254740992'`).
4. **Integration Tests (`tests/mcp.spec.ts`)**:
   - Update `should render SVG via render_svg_to_video tool with explicit outDir`:
     - Assert `result.content.length === 1` (path-only `text` JSON response; no Base64 `image`/`resource` block).
     - Assert `data.success === true`, `data.format === 'gif'`, `typeof data.outputFile === 'string'`, `path.dirname(path.resolve(data.outputFile)) === path.resolve(testOutDir)`, `fs.existsSync(data.outputFile)`, `fs.statSync(data.outputFile).size > 0`, `typeof data.duration === 'number'`, `typeof data.fps === 'number'`, `typeof data.totalFrames === 'number'`, `typeof data.resolution === 'string'`, and `typeof data.transparent === 'boolean'`.
   - Update `should render transparent animated WebP via render_svg_to_video and default to webm when format is omitted`:
     - For `webpRes` (uses `outDir`): assert `webpRes.content.length === 1` while continuing to verify `webpData.outputFile`, `hasAlphaStream()`, and `getProbeMetadata().loop === '1'` on the saved file.
     - For `defaultRes` (omits `outDir`): assert `defaultRes.content.length === 2`, `defaultData.format === 'webm'`, `defaultData.outputFile === undefined`, and `defaultRes.content[1].type === 'resource'`.
   - Update `quality/crf/bitrate`, `loop`, `custom resolution`, and `.lottie` `outDir` tests to assert `result.content.length === 1` alongside `fs.existsSync(data.outputFile)`.
   - Add an explicit `inputContent` + isolated `outDir` test in local mode verifying `result.content.length === 1`, `data.outputFile` resolves inside that isolated `outDir`, and `fs.statSync(data.outputFile).size > 0`.
   - Expand ephemeral coverage (omitting `outDir`) to verify **both** video (`webm` -> `resource` block, `content.length === 2`, `outputFile === undefined`) and fast-format image (`apng`, `fps: 10, duration: 0.2` per `CONTRIBUTING.md` frame-budget standards -> `image` block, `content.length === 2`, `outputFile === undefined`, non-empty decoded Base64 buffer) Base64 delivery remain intact.
   - Add invalid `outDir` validation error assertions (`outDir: ''`, `outDir: '   '`, and an existing regular file path) and assert `renderRes.content.length === 2`, `renderData.outputFile === undefined`, `renderRes.content[1].type === 'resource'`, and `resource.mimeType === 'video/mp4'` on the `MCP_HOSTED=true` `render_svg_to_video` test.
   - Add `MCP_HOSTED=true` integration tests for `MCP_HOSTED_MAX_RESPONSE_BYTES` (each spawning a dedicated `StdioClientTransport` + `Client` closed in `finally`, since `hostedMaxResponseBytes` is evaluated once at server startup):
     - With `MCP_HOSTED_MAX_RESPONSE_BYTES: '100'`, rendering a 1-frame `apng` (`fps: 10, duration: 0.1`, matching `CONTRIBUTING.md` frame-budget standards) fails with `isError: true` and mentions `MCP_HOSTED_MAX_RESPONSE_BYTES`.
     - With `MCP_HOSTED_MAX_RESPONSE_BYTES: '0'`, the same 1-frame `apng` render succeeds (`isError === undefined`) and returns Base64 `image` delivery.
     - Verify startup fail-fast: spawning `src/mcp.ts` with `MCP_HOSTED_MAX_RESPONSE_BYTES: 'invalid'` exits non-zero with `Invalid MCP_HOSTED_MAX_RESPONSE_BYTES` on `stderr`.
   - Assert `'MCP_HOSTED_MAX_RESPONSE_BYTES'` (`format === 'number'`, `default === '52428800'`, `isRequired === false`) on both `npm` and `oci` entries in the `mcp.json Manifest Contract Verification` suite.
5. **Documentation, Registry Manifest & Skill Sync**:
   - `mcp.json`: Add `MCP_HOSTED_MAX_RESPONSE_BYTES` (`format: "number"`, `default: "52428800"`, `isRequired: false`) to both `npm` and `oci` `environmentVariables` entries.
   - `docs/MCP.md`: Update Step 3 (`Receive Generated Media`), the `outDir` table description (local `outDir` path-only delivery vs `outDir`-omitted / hosted Base64 delivery), and the Environment Variables table (`MCP_HOSTED_MAX_RESPONSE_BYTES`, noting that `0` disables the app-level cap while Node.js `buffer.constants.MAX_STRING_LENGTH` and proxy/client memory limits still bound single-message Base64 payloads).
   - `docs/ARCHITECTURE.md`: Update `Model Context Protocol (MCP) & Agent Skill Architecture` to document local `outDir` Base64 omission, ephemeral/hosted in-band Base64 delivery, `MCP_HOSTED_MAX_RESPONSE_BYTES`, and isolated per-render CLI subprocess execution (explicitly noting no warm browser pool).
   - `docs/SECURITY.md`: Update MCP safeguard notes (`Temporary Asset & MCP Execution Safeguards`) to clarify local `outDir` skips Base64 memory buffering while hosted mode enforces `MCP_HOSTED_MAX_RESPONSE_BYTES` (default `50 MiB`, `0` to disable the app-level cap subject to Node.js `MAX_STRING_LENGTH` / container limits) and `180s` `SIGKILL` subprocess timeout.
   - `skills/svg-to-video/SKILL.md`: Document local `outDir` usage for path-only JSON metadata (`outputFile`) without Base64 bloat vs omitting `outDir` / hosted mode for in-band Base64 delivery.
   - `README.md`: Audit `## 🤖 AI Agent & MCP Integration`, keeping `<!-- seo:mcp:start/end -->` AST layout (`descriptionHtml` before first list/code fence, `json` snippet, `blockquote` prompt) intact for `web/scripts/generate-seo-data.ts` (placing any delivery note outside the marker if needed, and confirming `npm run check:fast` passes).

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems Engineer (`0d21683b-b49d-49a2-990a-eae7ed6569da` initial Plan 4 review; `234aea30-1ff0-4f07-b72d-0cd25772d63a` re-review after adding `MCP_HOSTED_MAX_RESPONSE_BYTES`)_

### 🎯 Architecture & Strategy Assessment

- **Isolated Subprocess Boundary Preserved**: Strictly scoped to Issue #329 Plan 4 ONLY; excludes warm MCP browser pooling (`McpBrowserPool` / `createBrowserContext()`) and preserves per-render `execFileAsync` CLI execution with `MCP_RENDER_TIMEOUT_MS` (`180_000` ms), `killSignal: 'SIGKILL'`, `maxBuffer: 10 * 1024 * 1024`, and `isLoggerJsonOutput(parsed)` validation.
- **Delivery Mode Symmetry, Configurability & Trust Ordering**: Branches cleanly on `isExplicitOutDir` (reachable only when `!isHosted`), returning path-only JSON metadata without Base64 reads/allocations when `outDir` is supplied locally while leaving ephemeral (`outDir` omitted) in-band Base64 delivery uncapped and hosted (`MCP_HOSTED=true`) in-band Base64 delivery bounded by `MCP_HOSTED_MAX_RESPONSE_BYTES` (default `50 MiB` / `52428800` bytes, `0` -> `null` to disable, fail-fast on invalid inputs). Ordering local `outDir` validation _after_ the `isHosted` rejection check preserves `trackSecurityRejection()` telemetry, and `mcp.json` (`format: "number"`, `default: "52428800"`) aligns with the MCP Registry `2025-12-11` schema.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blocker`: None.
- `🟡 Recommendation` (Incorporated): Guard `fs.existsSync(generatedFilePath)` and `outputStats.isFile()` before reading/returning so missing or non-regular output paths produce an explicit `isError: true` response consistently in both local and hosted modes.
- `🟡 Recommendation` (Incorporated): Consolidate duplicate `params.outDir` / `explicitOutDir` checks via single-source narrowing (`const isExplicitOutDir = explicitOutDir !== undefined`), and reject NUL bytes and existing non-directory `outDir` paths upfront before `tempWorkDir` or CLI spawn.
- `🟡 Recommendation` (Incorporated): Make `render_svg_to_video.description` delivery text conditional on `isHosted` so hosted clients are not instructed about `outDir`.
- `🟡 Recommendation` (Incorporated): Expand `tests/mcp.spec.ts` per `CONTRIBUTING.md` frame-budget standards (`apng` for ephemeral `image` Base64 coverage, `inputContent` + isolated `outDir` test, `path.dirname` / `size > 0` checks, empty/whitespace/non-directory `outDir` rejections, `MCP_HOSTED=true` `content.length === 2` / `outputFile === undefined` assertions, dedicated `StdioClientTransport` + `Client` processes closed in `finally` for `MCP_HOSTED_MAX_RESPONSE_BYTES: '100'` / `'0'`, and `mcp.json` assertions for `MCP_HOSTED_MAX_RESPONSE_BYTES`).
- `🟡 Recommendation` (Incorporated): Document the Node.js `buffer.constants.MAX_STRING_LENGTH` (~512 MiB string / ~384 MiB raw media) and proxy/container memory ceiling when `MCP_HOSTED_MAX_RESPONSE_BYTES=0`, use `node:test` + `node:assert` in dependency-free `src/utils/mcpConfig.test.ts`, and preserve `README.md` `<!-- seo:mcp:start/end -->` AST layout for `web/scripts/generate-seo-data.ts`.
- `💡 Suggestion` (Incorporated): Use isolated per-test subdirectories for new `outDir` tests, include a startup fail-fast smoke test for invalid `MCP_HOSTED_MAX_RESPONSE_BYTES`, and keep the `Post-Release External Surfaces Sync` checklist block in the spec.

### 🚦 Verdict

- `🟡 Approved with Recommendations` — All recommendations and relevant suggestions from both reviews (`0d21683b-b49d-49a2-990a-eae7ed6569da` and `234aea30-1ff0-4f07-b72d-0cd25772d63a`) have been incorporated into the spec above.

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Core MCP Delivery Logic & Config (`src/utils/mcpConfig.ts`, `src/mcp.ts`)**
  - [x] Implement `DEFAULT_HOSTED_MEDIA_RESPONSE_BYTES` and `resolveHostedMaxResponseBytes()` in `src/utils/mcpConfig.ts` with unit tests in `src/utils/mcpConfig.test.ts` (and update `tests/pack.spec.ts` for `dist/src/utils/mcpConfig.js`)
  - [x] Make `render_svg_to_video` delivery description conditional on `isHosted` and update `outDir` description in `ListToolsRequestSchema`
  - [x] Reject empty/whitespace, NUL-byte, and existing non-directory `outDir` strings upfront (after `isHosted` check, before temp-dir/subprocess setup) and consolidate `isExplicitOutDir` narrowing
  - [x] Guard output file existence (`statIfExists(generatedFilePath)` / `outputStats.isFile()`), enforce `buffer.constants.MAX_STRING_LENGTH` pre-read bounds, and skip `fs.readFileSync`, Base64 encoding, and `image`/`resource` blocks when `isExplicitOutDir` is `true` while preserving `outputFile` and all rendered metadata fields
  - [x] Preserve isolated per-render `execFileAsync` CLI subprocess execution, ephemeral `outDir`-omitted Base64 delivery, and enforce `MCP_HOSTED_MAX_RESPONSE_BYTES` (default `50 MiB`, `0` to disable) in hosted mode
- [x] **Integration Tests (`tests/mcp.spec.ts`)**
  - [x] Update explicit `outDir` tests to assert `content.length === 1`, `path.dirname`, `size > 0`, and valid `data.outputFile` on disk
  - [x] Add `inputContent` + isolated `outDir` local test verifying path-only delivery and `tempWorkDir` isolation
  - [x] Verify ephemeral `outDir`-omitted Base64 delivery for both video (`resource`) and fast-format image (`apng` -> `image`) with `outputFile === undefined`
  - [x] Verify empty/whitespace/NUL/non-directory `outDir` validation errors, `MCP_HOSTED=true` `content.length === 2` / `outputFile === undefined` / `video/mp4` invariants (plus hosted empty/whitespace `outDir` rejection and conditional description check), `MCP_HOSTED_MAX_RESPONSE_BYTES` (`100` rejection, `0` disable, and `'invalid'` startup fail-fast), and `mcp.json` env contract
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `mcp.json`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`, and audit `README.md`
  - [x] Confirm `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`, and `web/package.json` require no changes for Plan 4
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] Verify isolated subprocess architecture (no warm browser pooling), zero stray diffs, and test fixture compliance
  - [x] Run all verification checks cleanly (`eslint`, `prettier`, `type-check`, `test:unit`, `generate-seo-data.test.ts`, `build`, `test:mcp`; `test:pack` 4/5 locally due to offline `--prefer-offline` `supergateway@^4.5.0` cache miss, to be verified in CI)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review below (CLI/MCP surface) and resolve any `🔴`/`🟠` findings (plus all `🟡 Low / Hardening` and `💡` items incorporated and re-verified)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [x] Fast Checks: Scoped `eslint --max-warnings=0` on touched/new TS files, `npm run lint -w web`, `prettier`, `npm run type-check`, and `vitest run --dir web scripts/generate-seo-data.test.ts` (8/8) (`eslint .` skips cleanly in CI without sibling `.worktrees/`)
- [x] Unit Tests: `npm run test:unit` (including `src/utils/mcpConfig.test.ts`, `vitest run shared/`, and `npm run test:unit -w web` 240/240 after merging `origin/main` `v0.50.0`)
- [x] MCP Integration Tests: `time npm run test:mcp` (18/18 passed in `30.1s` after merging `origin/main` and DRY refactor `2d973d9`)
- [ ] Package Snapshot & Runtime Deps Check: `npm run test:pack` (4/5 passed locally — 51 shipped files, dependency check, CLI & MCP dist smoke checks; `--omit=dev` tarball install skipped offline due to local npm cache missing `supergateway@^4.5.0` — verify via CI `npm-package` job)

## 🕵️ Subagent PR Review

_Reviewed by: Senior Node.js & Systems Engineer (`bd72de26-e573-448d-989f-70078c5d3d81`)_

### 🎯 Scope & Diff Verification

- Strictly matches Plan 4 of `#329` (`src/mcp.ts`, `src/utils/mcpConfig.ts`, `src/utils/mcpConfig.test.ts`, `tests/mcp.spec.ts`, `tests/pack.spec.ts`, `mcp.json`, `README.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`, and `specs/pending/329-mcp-outdir-delivery.md`), with zero Plan 1–3 bleed, zero warm browser pooling, and zero debug logs or stray diffs.

### 🛡️ Runtime Safety, Memory & Security

- `src/utils/mcpConfig.ts` is dependency-free and enforces `/^\d+$/` + `Number.isSafeInteger()` with fail-fast startup validation in `src/mcp.ts`.
- `src/mcp.ts` preserves `execFileAsync` (`180s` `SIGKILL` timeout, `maxBuffer: 10 MiB`, `isLoggerJsonOutput`), unconditional `tempWorkDir` cleanup in `finally`, `isExplicitOutDir` Base64 omission, and `MCP_HOSTED` sandboxing.
- `tests/mcp.spec.ts` adheres to `CONTRIBUTING.md` frame-budget and fixture standards (`readTextFixture` / `getFixturePath`, zero multi-line inline payloads) and `tests/pack.spec.ts` tracks `dist/src/utils/mcpConfig.js` (`51` shipped files).

### 📝 Documentation, Security & SEO Audit

- `README.md` places the delivery note outside `<!-- seo:mcp:start/end -->` (verified by `web/scripts/generate-seo-data.test.ts` 8/8); `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`, and `mcp.json` are aligned.

### 🔍 Findings

- `🔴 Action Required`: None.
- `🟡 Recommendation`: None.
- `💡 Suggestion` (Incorporated): Added NUL-byte `outDir` rejection and conditional `renderTool.description` assertions to `tests/mcp.spec.ts`.

### 🚦 Verdict

- `🟢 Ready for Human Review`

## 🛡️ Subagent Security Review

_Reviewed by: External CLI & MCP Security Auditor (`8e6e3e79-a095-4480-b389-565a302205e8`)_

### 🧭 Trust Boundary & Surface Assessment

- **Local vs. Hosted Isolation (`src/mcp.ts`)**: `MCP_HOSTED=true` omits `inputFilePath`, `svgFilePath`, and `outDir` from tool schemas, rejects any request supplying them with `trackSecurityRejection()`, and keeps `isExplicitOutDir` unreachable in hosted mode. Local `outDir` rejects empty/whitespace strings, NUL bytes, and existing non-directory paths upfront before `tempWorkDir` or subprocess creation.
- **Configurable Cap & Payload Bounds (`src/utils/mcpConfig.ts`, `src/mcp.ts`)**: `resolveHostedMaxResponseBytes()` prevents silent cap disabling on invalid strings, while `statIfExists()` + `buffer.constants.MAX_STRING_LENGTH` pre-read bounds protect inline Base64 responses.
- **Subprocess, Cleanup & `docs/SECURITY.md` Parity**: `execFileAsync` argument arrays, `SIGKILL` timeout, `isLoggerJsonOutput`, `finally` `tempWorkDir` purge, and all claims/defaults in `docs/SECURITY.md` match the implementation.

### 🔍 Security Findings

- **CLI / MCP / Core**:
  - `🔴 Critical / High`: None.
  - `🟠 Medium`: None.
  - `🟡 Low / Hardening` (Incorporated): Added proactive pre-read `buffer.constants.MAX_STRING_LENGTH` guard, ordered `isHosted` path/dir rejection ahead of type validation so non-string probes still log `trackSecurityRejection()`, consolidated `statIfExists()` (`fs.statSync` inside `try/catch`) with hosted missing-file path redaction, and resolved `targetInputPath`/`renderOutDir` via `path.resolve()` before passing to `cliArgs`.
  - `💡 Defense-in-Depth` (Incorporated): Added `MCP_HOSTED=true` regression assertions for `outDir: ''` and `outDir: '   '` in `tests/mcp.spec.ts`.

### 🚦 Security Verdict

- `🟡 Approved with Hardening` (all `🟡 Low / Hardening` and `💡` items incorporated and re-verified).

## 📝 Change Log

- _2026-12-25: Initial spec drafted for Issue #329 Plan 4 (MCP local `outDir` path-only delivery)._
- _2026-12-25: Updated spec strategy to make the hosted binary response cap configurable via `MCP_HOSTED_MAX_RESPONSE_BYTES` (default `50 MiB`, `0` to disable)._
- _2026-12-25: Kickoff approved (`🟠 Pending` ➔ `🔵 In Progress`)._
- _2026-12-25: Implementation, hardening, documentation/manifest sync, verification, and subagent PR/security reviews completed (`🔵 In Progress` ➔ `🟡 To be reviewed`)._
- _2026-12-26: Addressed PR #354 review comment with DRY test helpers (`2d973d9`), merged `origin/main` (`v0.50.0`, `ed7ce78`), ran documentation audit (`e466f764-fa44-4255-b7d4-339148b45661`), and fixed `docs/CLI.md` `--format apng` extension inaccuracy plus `docs/MCP.md` / `src/mcp.ts` / spec wording._
- _2026-12-26: PR #354 approved by developer; bumped version to `0.51.0` and archived spec to `specs/completed/329-mcp-outdir-delivery.md`._
