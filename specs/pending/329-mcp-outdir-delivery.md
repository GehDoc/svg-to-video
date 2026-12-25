# Spec: 329 - MCP Local outDir Path-Only Delivery

**GitHub Issue**: [Closes #329](https://github.com/GehDoc/svg-to-video/issues/329)
**Status**: 🟠 Pending

## 🎯 Objective

Eliminate redundant Base64 file reading, buffer allocation, and JSON-RPC payload bloat when `render_svg_to_video` is invoked locally with an explicit `outDir`, returning path-only JSON metadata (`outputFile`) while preserving isolated CLI subprocess execution, ephemeral/hosted in-band Base64 delivery, and the existing `50 MiB` hosted binary response limit unchanged.

## 🛠 Technical Strategy

- **Core Technologies**: Model Context Protocol (`@modelcontextprotocol/sdk`), Node.js `child_process.execFile` (isolated async CLI subprocess), `StdioServerTransport` / `supergateway` SSE transport, Node.js `fs` (`statSync`, `readFileSync`, `mkdtempSync`, `rmSync`).
- **Architecture**: MCP Server (`src/mcp.ts`), MCP Integration Test Suite (`tests/mcp.spec.ts`), Documentation & Skill (`README.md`, `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`).
- **Key Dependencies**: Existing (`@modelcontextprotocol/sdk`, `tsx`). No new dependencies.
- **Scope Boundary (Plan 4 of 4 for #329)**:
  - **In Scope**:
    - Path-only JSON metadata delivery in `src/mcp.ts` when `outDir` is provided in local mode (skipping `fs.readFileSync`, `.toString('base64')`, and `image` / `resource` content blocks while retaining `outputFile` and all rendered metadata fields).
    - Upfront validation of `outDir` in local mode (rejecting empty/whitespace strings, NUL bytes, and existing non-directory paths before temp-dir creation or CLI subprocess spawning) and explicit `fs.existsSync` / `isFile()` guard on `generatedFilePath`.
    - Conditional `render_svg_to_video` tool description (`isHosted` vs local) and updated `outDir` parameter description in `src/mcp.ts`.
    - Updated and expanded integration assertions in `tests/mcp.spec.ts` covering local `outDir` path-only delivery (`inputFilePath` and `inputContent`), invalid `outDir` rejection, ephemeral `outDir`-omitted Base64 delivery (for both video `resource` and fast-format `image` MIME types), and `MCP_HOSTED=true` Base64 delivery.
    - Synchronized documentation updates (`README.md`, `docs/ARCHITECTURE.md`, `docs/MCP.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`), preserving `README.md` `<!-- seo:mcp:start/end -->` AST structure for `web/scripts/generate-seo-data.ts`.
  - **Explicitly Out of Scope / No-Go**:
    - **Warm MCP Browser Pooling (`McpBrowserPool` / `browser.createBrowserContext()`)**: Explicitly evaluated as a product no-go in [#329](https://github.com/GehDoc/svg-to-video/issues/329#issuecomment-7939938265) because sharing a long-lived Chromium process across hosted requests would force MCP-only SVG sanitization (`<script>`, `<foreignObject>`, `data:image/svg+xml`). Isolated per-render CLI subprocess execution (`execFileAsync` + `MCP_RENDER_TIMEOUT_MS` + `SIGKILL`) must be preserved unchanged.
    - **Ephemeral & Hosted Base64 Delivery and `50 MiB` Cap**: When `outDir` is omitted (ephemeral local mode) or `MCP_HOSTED=true` / `--hosted` (hosted mode), in-band Base64 delivery (`image` / `resource` blocks, omitting `outputFile`) and `MAX_HOSTED_MEDIA_RESPONSE_BYTES` (`50 * 1024 * 1024`) remain completely unchanged (no new/local Base64 response cap).
    - **Plans 1–3**: WebCodecs colorimetry/CSP (`#347`), Web Studio quality presets, and CLI `LottieCLIStrategy` direct `<canvas>` capture are handled in separate PRs.
- **State Architecture & Source of Truth**:
  - `isHosted` (`MCP_HOSTED === 'true' || MCP_HOSTED === '1' || process.argv.includes('--hosted')`) remains the single boolean controlling hosted sandboxing (omitting `inputFilePath`, `svgFilePath`, and `outDir` from tool schemas and rejecting local filesystem arguments).
  - `explicitOutDir` is checked upfront in `render_svg_to_video` after the `isHosted` rejection check: rejected with an explicit validation error if provided as an empty/whitespace-only string (`explicitOutDir.trim().length === 0`), containing NUL bytes (`explicitOutDir.includes('\0')`), or pointing to an existing non-directory filesystem entry (`fs.existsSync(explicitOutDir) && !fs.statSync(explicitOutDir).isDirectory()`); otherwise single-source narrowed via `const isExplicitOutDir = explicitOutDir !== undefined`, routing CLI output to `explicitOutDir` and skipping Base64 delivery.
- **UI, Interaction & Motion Budget**:
  - Not applicable — no Web Studio UI components, layout, or CSS styles are added or modified.
- **Security & Trust Boundaries**:
  - **Isolated Subprocess Execution**: `render_svg_to_video` continues spawning `src/index.ts` / `dist/src/index.js` via `execFileAsync` (argument array, zero shell interpolation) with `timeout: MCP_RENDER_TIMEOUT_MS` (`180_000` ms), `killSignal: 'SIGKILL'`, and `maxBuffer: 10 * 1024 * 1024`, validating CLI stdout JSON with `isLoggerJsonOutput(parsed)`.
  - **Hosted Sandboxing (`MCP_HOSTED=true` / `--hosted`)**: Remains unchanged — local paths (`inputFilePath`, `svgFilePath`, `outDir`) are excluded from schemas and rejected at runtime via `trackSecurityRejection()`; inline `inputContent` is bounded by `MAX_HOSTED_PAYLOAD_BYTES` (`10 MiB`); rendered output size is checked via `fs.statSync` against `MAX_HOSTED_MEDIA_RESPONSE_BYTES` (`50 MiB`) prior to `fs.readFileSync()` and Base64 encoding.
  - **Local `outDir` Memory & File Integrity**: When `isExplicitOutDir` is `true` (reachable only when `!isHosted`), `src/mcp.ts` skips `fs.readFileSync()` and `.toString('base64')` entirely (avoiding large in-memory buffer copies and JSON-RPC Base64 bloat), verifies `fs.existsSync(generatedFilePath)` and `fs.statSync(generatedFilePath).isFile()`, and returns a single `text` block containing JSON metadata (`success`, `outputFile`, `duration`, `fps`, `format`, `totalFrames`, `resolution`, `transparent`).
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
     - Verify `if (!fs.existsSync(generatedFilePath))` and `const outputStats = fs.statSync(generatedFilePath); if (!outputStats.isFile())` before branching, returning an explicit `isError: true` response consistently in both local and hosted modes if missing or not a regular file.
     - Build `responseTextObject`:
       - When `isExplicitOutDir` is `true`: keep `outputFile` on `responseTextObject`, return `{ content: [{ type: 'text', text: JSON.stringify(responseTextObject, null, 2) }] }` directly, and **do not** call `fs.readFileSync`, Base64 encoding, or push any `image` / `resource` block.
       - When `isExplicitOutDir` is `false` (ephemeral local mode or `isHosted === true`): preserve the exact existing hosted `50 MiB` (`MAX_HOSTED_MEDIA_RESPONSE_BYTES`) check (`if (isHosted && outputStats.size > MAX_HOSTED_MEDIA_RESPONSE_BYTES)`), read `generatedFilePath` into Base64, `delete responseTextObject['outputFile']`, and push the `image` or `resource` (`urn:svg-to-video:media`) block.
3. **Integration Tests (`tests/mcp.spec.ts`)**:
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
4. **Documentation & Skill Sync**:
   - `docs/MCP.md`: Update Step 3 (`Receive Generated Media`) and the `outDir` table description to document local `outDir` path-only delivery (`outputFile` without Base64) vs `outDir`-omitted / hosted in-band Base64 delivery.
   - `docs/ARCHITECTURE.md`: Update `Model Context Protocol (MCP) & Agent Skill Architecture` to document local `outDir` Base64 omission, ephemeral/hosted in-band Base64 delivery, and isolated per-render CLI subprocess execution (explicitly noting no warm browser pool).
   - `docs/SECURITY.md`: Update MCP safeguard notes (`Temporary Asset & MCP Execution Safeguards`) to clarify local `outDir` skips Base64 memory buffering while ephemeral/hosted mode preserves the `50 MiB` (`MAX_HOSTED_MEDIA_RESPONSE_BYTES`) pre-read cap and `180s` `SIGKILL` subprocess timeout.
   - `skills/svg-to-video/SKILL.md`: Document local `outDir` usage for path-only JSON metadata (`outputFile`) without Base64 bloat vs omitting `outDir` / hosted mode for in-band Base64 delivery.
   - `README.md`: Audit `## 🤖 AI Agent & MCP Integration`, keeping `<!-- seo:mcp:start/end -->` AST layout (`descriptionHtml` before first list/code fence, `json` snippet, `blockquote` prompt) intact for `web/scripts/generate-seo-data.ts` (placing any delivery note outside the marker if needed, and confirming `npm run check:fast` passes).

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems Engineer (`0d21683b-b49d-49a2-990a-eae7ed6569da`)_

### 🎯 Architecture & Strategy Assessment

- **Isolated Subprocess Boundary Preserved**: Strictly scoped to Issue #329 Plan 4 ONLY; excludes warm MCP browser pooling (`McpBrowserPool` / `createBrowserContext()`) and preserves per-render `execFileAsync` CLI execution with `MCP_RENDER_TIMEOUT_MS` (`180_000` ms), `killSignal: 'SIGKILL'`, `maxBuffer: 10 * 1024 * 1024`, and `isLoggerJsonOutput(parsed)` validation.
- **Delivery Mode Symmetry & Trust Ordering**: Branches cleanly on `isExplicitOutDir` (reachable only when `!isHosted`), returning path-only JSON metadata without Base64 reads/allocations when `outDir` is supplied locally while leaving ephemeral (`outDir` omitted) and hosted (`MCP_HOSTED=true`) in-band Base64 delivery plus the `50 MiB` (`MAX_HOSTED_MEDIA_RESPONSE_BYTES`) cap untouched. Ordering local `outDir` validation _after_ the `isHosted` rejection check preserves `trackSecurityRejection()` telemetry.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blocker`: None.
- `🟡 Recommendation` (Incorporated): Guard `fs.existsSync(generatedFilePath)` and `outputStats.isFile()` before reading/returning so missing or non-regular output paths produce an explicit `isError: true` response consistently in both local and hosted modes.
- `🟡 Recommendation` (Incorporated): Consolidate duplicate `params.outDir` / `explicitOutDir` checks via single-source narrowing (`const isExplicitOutDir = explicitOutDir !== undefined`), and reject NUL bytes and existing non-directory `outDir` paths upfront before `tempWorkDir` or CLI spawn.
- `🟡 Recommendation` (Incorporated): Make `render_svg_to_video.description` delivery text conditional on `isHosted` so hosted clients are not instructed about `outDir`.
- `🟡 Recommendation` (Incorporated): Expand `tests/mcp.spec.ts` per `CONTRIBUTING.md` frame-budget standards (`apng` at `fps: 10, duration: 0.2` for ephemeral `image` Base64 coverage, `inputContent` + isolated `outDir` test, `path.dirname` / `size > 0` checks, empty/whitespace/non-directory `outDir` rejections, and `MCP_HOSTED=true` `content.length === 2` / `outputFile === undefined` assertions).
- `🟡 Recommendation` (Incorporated): Preserve `README.md` `<!-- seo:mcp:start/end -->` AST layout for `web/scripts/generate-seo-data.ts` and verify via `npm run check:fast`.
- `💡 Suggestion` (Incorporated): Use isolated per-test subdirectories for new `outDir` tests and include the `Post-Release External Surfaces Sync` checklist block in the spec.

### 🚦 Verdict

- `🟡 Approved with Recommendations` — All recommendations and relevant suggestions have been incorporated into the spec above.

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core MCP Delivery Logic (`src/mcp.ts`)**
  - [ ] Make `render_svg_to_video` delivery description conditional on `isHosted` and update `outDir` description in `ListToolsRequestSchema`
  - [ ] Reject empty/whitespace, NUL-byte, and existing non-directory `outDir` strings upfront (after `isHosted` check, before temp-dir/subprocess setup) and consolidate `isExplicitOutDir` narrowing
  - [ ] Guard `fs.existsSync(generatedFilePath)` and `outputStats.isFile()`, then skip `fs.readFileSync`, Base64 encoding, and `image`/`resource` blocks when `isExplicitOutDir` is `true` while preserving `outputFile` and all rendered metadata fields
  - [ ] Preserve isolated per-render `execFileAsync` CLI subprocess execution, ephemeral `outDir`-omitted Base64 delivery, and `MCP_HOSTED=true` `50 MiB` (`MAX_HOSTED_MEDIA_RESPONSE_BYTES`) cap unchanged
- [ ] **Integration Tests (`tests/mcp.spec.ts`)**
  - [ ] Update explicit `outDir` tests to assert `content.length === 1`, `path.dirname`, `size > 0`, and valid `data.outputFile` on disk
  - [ ] Add `inputContent` + isolated `outDir` local test verifying path-only delivery and `tempWorkDir` isolation
  - [ ] Verify ephemeral `outDir`-omitted Base64 delivery for both video (`resource`) and fast-format image (`apng` -> `image`) with `outputFile === undefined`
  - [ ] Verify empty/whitespace/non-directory `outDir` validation errors and `MCP_HOSTED=true` `content.length === 2` / `outputFile === undefined` / `video/mp4` invariants
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update `docs/MCP.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `skills/svg-to-video/SKILL.md`, and audit `README.md`
  - [ ] Confirm `docs/ANALYTICS.md`, `web/src/app/layout.tsx`, `web/src/components/SeoFallback.tsx`, `package.json`, `web/package.json`, and `mcp.json` require no changes for Plan 4
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] Verify isolated subprocess architecture (no warm browser pooling), zero stray diffs, and test fixture compliance
  - [ ] Run all verification checks cleanly (`check:fast`, `test:unit`, `test:mcp`, `test:pack`)
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Complete independent adversarial security review below (CLI/MCP surface) and resolve any `🔴`/`🟠` findings
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Sync GitHub Repository Description, About URL & Topics (propose 1-for-1 topic swaps if at 20-topic cap)
  - [ ] Draft updated Docker Hub Short Description (`<= 100` chars) & Overview Markdown
  - [ ] Audit/sync HuggingFace Space README & Python app (`GehDoc/svg-to-video-mcp`)

## 🧪 Verification Plan

- [ ] Fast Checks: `npm run check:fast`
- [ ] Unit Tests: `npm run test:unit`
- [ ] MCP Integration Tests: `time npm run test:mcp`
- [ ] Package Snapshot & Runtime Deps Check: `npm run test:pack`

## 🕵️ Subagent PR Review

_Reviewed by: [Pending PR Review]_

### 🎯 Scope & Diff Verification

- [Pending]

### 🛡️ Runtime Safety, Memory & Security

- [Pending]

### 📝 Documentation, Security & SEO Audit

- [Pending]

### 🔍 Findings

- [Pending]

### 🚦 Verdict

- [Pending]

## 🛡️ Subagent Security Review

_Reviewed by: [Pending Security Review]_

### 🧭 Trust Boundary & Surface Assessment

- [Pending]

### 🔍 Security Findings

- **CLI / MCP / Core**: [Pending]

### 🚦 Security Verdict

- [Pending]

## 📝 Change Log

- _2026-12-25: Initial spec drafted for Issue #329 Plan 4 (MCP local `outDir` path-only delivery)._
