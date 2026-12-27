# Spec: 324 - Mutualize SVG/Lottie Security Core, Harden CLI SVG CSP, and Add Local Script Opt-In

**GitHub Issue**: [Part of #324](https://github.com/GehDoc/svg-to-video/issues/324)
**Status**: 🟢 Completed

## 🎯 Objective

Mutualize SVG sandboxing (CSP construction, inert DOM parsing/sanitization, and SVG data-URI pattern) and shared Lottie runtime helpers into `shared/` so Web Studio and CLI/MCP share one thoroughly tested security core, harden `SvgCLIStrategy` with strict CSP and shared request/navigation interception, and expose an explicit opt-in script execution switch (`--allow-scripts` in CLI and `allowScripts` in local MCP only, strictly hidden and rejected in `MCP_HOSTED` mode).

## 🛠 Technical Strategy

- **Core Technologies**: Shared TypeScript contracts (`shared/`), Puppeteer (`Page`, `setRequestInterception`, `setContent`, `evaluate`, `addStyleTag`), HTML5 Content Security Policy (`<meta http-equiv="Content-Security-Policy">`), Web Studio `SvgRenderer` (`blob:` sandboxed iframe), `lottie_light_canvas`, Web Animations API / SVG SMIL (`seekAnimations`).
- **Architecture**:
  - **Shared Security & Animation Helpers (`shared/`)**:
    - `shared/svgSecurity.ts` (zero Node-only imports): `SAFE_SVG_DATA_URI_RE`, `buildSvgSandboxCsp(options)`, and self-contained `mountSanitizedSvg(container, svgContent, allowScripts)` (zero module-level imports/closures so it serializes cleanly via `.toString()` into both `SvgEngine`'s `buildScriptBundle` under `'use strict';` and Puppeteer's `page.evaluate(...)`).
    - `shared/inputFormats/lottiePlayerUtils.ts` (using `.js` relative import specifiers and re-exported via `shared/inputFormats/index.ts`): `parseAndPrepareLottieAnimationData(source, options)`, `computeClampedLottieFrame(timeMs, frameRate, totalFrames)`, and `extractLottieRuntimeError(eventData)`.
  - **CLI Request Interception & Rendering Strategies (`src/inputs/`)**:
    - `src/inputs/requestInterception.ts`: `attachStrictPageRequestFilter(page, { allowSvgDataUri })` registering `page.on('request', ...)` before `setRequestInterception(true)` with `markShellLoaded()` post-load navigation abort (`request.isNavigationRequest?.()`) and `request.resourceType?.()` enforcement.
    - `src/inputs/SvgCLIStrategy.ts` & `src/inputs/LottieCLIStrategy.ts`: both consume `attachStrictPageRequestFilter` and `buildSvgSandboxCsp` (`SvgCLIStrategy` also consumes `mountSanitizedSvg`, and `LottieCLIStrategy` consumes `lottiePlayerUtils` using a `WeakMap<Page, { fr: number; totalFrames: number }>` in Node for `computeClampedLottieFrame` and serialized `extractLottieRuntimeError` in `page.evaluate`).
  - **CLI & MCP Script Opt-In (`src/index.ts`, `src/utils/validateOptions.ts`, `src/inputs/types.ts`, `src/mcp.ts`)**:
    - `--allow-scripts` CLI flag (default `false`) and local-only `allowScripts` boolean MCP tool parameter (default `false`), propagating `MCP_HOSTED: 'true'` to spawned CLI subprocesses whenever `isHosted` is active (via env or `--hosted`).
  - **Web Studio Reuse (`web/src/components/SvgRenderer/*`, `web/src/components/LottieRenderer/LottieEngine.ts`, `web/src/inputs/LottieSamplePreview.tsx`)**:
    - `SvgEngine.ts` + `renderer.html` (`RENDERER_CSP_PLACEHOLDER`) + `renderer.ts` consume `buildSvgSandboxCsp({ scriptNonce: nonce, allowBlobImages: true })` and `mountSanitizedSvg(svgContainer, svgContent, false)` (passed without default parameters in `getRendererScript` to match `buildScriptInvocation` arity checks), upgrading Web Studio's `SvgRenderer` from direct `svgContainer.innerHTML` to inert detached parsing/sanitization without touching `SvgEngine`'s "Bake & Clean" pipeline.
    - `LottieEngine.ts` (calling `parseAndPrepareLottieAnimationData` synchronously before `enqueueOp(...)`) and `LottieSamplePreview.tsx` consume `parseAndPrepareLottieAnimationData`, `computeClampedLottieFrame`, and `extractLottieRuntimeError`.
- **Key Dependencies**: Existing (`puppeteer`, `lottie-web/build/player/lottie_light_canvas`, `#shared/*` / `@shared/*`). No new dependencies.
- **Scope Boundary (PR 1 of 3 for #324)**:
  - **In Scope**:
    - `shared/svgSecurity.ts` + `shared/svgSecurity.test.ts`
    - `shared/inputFormats/lottiePlayerUtils.ts` + `shared/inputFormats/lottiePlayerUtils.test.ts` + `shared/inputFormats/index.ts` re-exports
    - `src/inputs/requestInterception.ts` + `src/inputs/SvgCLIStrategy.ts` + `src/inputs/LottieCLIStrategy.ts` + `src/inputs/types.ts` + `src/inputs/registry.test.ts`
    - `src/index.ts`, `src/utils/validateOptions.ts`, `src/mcp.ts` (`--allow-scripts` CLI flag, local-only `allowScripts` MCP schema/handler with `isHosted` rejection, and `MCP_HOSTED` propagation when `--hosted` is active)
    - `web/src/components/SvgRenderer/renderer.html`, `SvgEngine.ts`, `renderer.ts`, `SvgEngine.test.ts`
    - `web/src/components/LottieRenderer/LottieEngine.ts`, `web/src/inputs/LottieSamplePreview.tsx`
    - Fixtures in `tests/fixtures/`, E2E tests in `tests/cli.spec.ts` and `tests/mcp.spec.ts`, and docs updates in `docs/CLI.md`, `docs/MCP.md`, and `docs/SECURITY.md`.
  - **Out of Scope (Deferred to PR 2 & PR 3 of #324)**:
    - PR 2: Gating `--no-sandbox` in `launchBrowser()` (`src/index.ts`), MCP minimal env allowlist (`src/mcp.ts`), Puppeteer operation/frame timeouts, `handleSignal` bounded `browser.close()` + `SIGKILL` fallback, and MCP process-group (`detached` + `-pid`) teardown (which also bounds CPU/GPU rendering DoS and infinite JS loops when `--allow-scripts` is explicitly enabled locally).
    - PR 3: Hosted MCP concurrency limit/semaphore (`MCP_MAX_CONCURRENCY`) in `src/mcp.ts` and `src/utils/mcpConfig.ts`.
    - Do **not** use `Closes #324` or `Fixes #324` on PR 1.
- **State Architecture & Source of Truth**:
  - `buildSvgSandboxCsp` (`shared/svgSecurity.ts`) is the single source of truth for sandboxed CSP directives across both Web Studio `SvgRenderer` and CLI `SvgCLIStrategy` / `LottieCLIStrategy`.
  - `mountSanitizedSvg` (`shared/svgSecurity.ts`) is the single source of truth for inert detached SVG DOM parsing and sanitization across Web Studio `SvgRenderer` (`allowScripts = false`) and CLI `SvgCLIStrategy` (`allowScripts = Boolean(options.allowScripts)`).
  - `parseAndPrepareLottieAnimationData` (`shared/inputFormats/lottiePlayerUtils.ts`) always returns a fresh unshared object (never returning `unpackDotLottie(...).parsed` directly, since `lottie-web` mutates `animationData` in place) and includes `w` and `h` for `LottieSamplePreview.tsx`.
  - `CLISetupOptions.allowScripts` defaults to `false`; `allowScripts` is omitted from `MCP_HOSTED` tool schemas and rejected at runtime in `src/mcp.ts`, `src/index.ts`, `validateOptions`, and `SvgCLIStrategy.ts` if `MCP_HOSTED` is active.
- **UI, Interaction & Motion Budget**:
  - Not applicable — no Web Studio UI layout, controls, or CSS styles are added or modified.
- **Security & Trust Boundaries**:
  - **Shared CSP Builder (`shared/svgSecurity.ts`)**:
    - Throws explicitly if `options?.allowScripts && options?.scriptNonce !== undefined` (prevents mixing relaxed script mode with a nonce CSP).
    - When `options?.scriptNonce !== undefined`, strictly validates `scriptNonce` against `/^[a-z0-9]+$/i` (rejecting empty strings and malformed nonces to prevent CSP injection).
    - Emits `default-src 'none'`, `style-src 'unsafe-inline'`, `img-src ${allowBlobImages ? 'blob: data:' : 'data:'}`, `font-src data:`, `connect-src 'none'`, `object-src 'none'`, `frame-src 'none'`, `child-src 'none'`, `worker-src 'none'`, `media-src 'none'`, `manifest-src 'none'`, `base-uri 'none'`, `form-action 'none'`, and `script-src`:
      - `'nonce-<nonce>'` when `scriptNonce` is set (Web Studio `SvgRenderer`)
      - `'unsafe-inline'` when `allowScripts: true` (local CLI/MCP opt-in or `LottieCLIStrategy`'s local `addScriptTag` loader)
      - `'none'` by default (`SvgCLIStrategy` with `allowScripts: false`).
  - **Shared Inert SVG Sanitizer & Mounter (`mountSanitizedSvg(container, svgContent, allowScripts)` in `shared/svgSecurity.ts`)**:
    - Fully self-contained (declares all tag lists, attribute sets, URI regexes, and helpers inside the function body so `.toString()` serialization under `'use strict';` never fails with `ReferenceError`).
    - Parses `svgContent` inside `document.implementation.createHTMLDocument('')` and locates `inertDoc.body.querySelector('svg')`. If no `<svg>` element exists, clears `container.replaceChildren()` and returns `false` (preserving `SvgEngine.test.ts` non-SVG `LOAD_SOURCE` -> `CAPTURE` error flow while `SvgCLIStrategy` checks `if (!mounted)` and throws `'Rendered SVG document does not contain a root <svg> element.'`).
    - Always strips `<link>`, `<meta>`, `<base>`, `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>`, `<portal>` (defeating `<meta http-equiv="refresh">` navigation attacks).
    - Iterates attributes via a snapshot (`Array.from(el.attributes)`) and removes via `el.removeAttributeNode(attr)`. Checks both `attr.name.toLowerCase()` and `attr.localName.toLowerCase()` (catching HTML5 `xlink:href` where `localName === 'href'`) against URI attributes (`href`, `src`, `action`, `formaction`, `poster`, `data`), removing values whose control/whitespace-stripped (`[\u0000-\u0020]+`) form matches `^(?:javascript:|vbscript:|data:(?:text\/html|application\/xhtml\+xml|text\/javascript|application\/javascript|application\/ecmascript))` (preserving `#fragment` and `data:image/` references).
    - Inspects SMIL `<set>`, `<animate>`, and `<animateColor>` elements: when `!allowScripts`, strips any targeting `attributeName` matching `/^on/i`; regardless of `allowScripts`, when `attributeName` (stripping any `xlink:` prefix) is a URI attribute, checks `to`, `from`, `by`, and `;`-split `values` against the dangerous URI regex and strips the SMIL element if matched.
    - When `allowScripts === false`, strips all `<script>` elements and all `on*` attributes (`/^on/i` on both `name` and `localName`).
    - When `allowScripts === true` (opt-in local CLI/MCP only), preserves inline `<script>` and `on*` handlers; after `document.importNode(svgEl, true)`, strips external script attributes (`src`, `href`, `xlink:href`) and `defer`/`async`, and re-creates each `<script>` via `document.createElementNS(scriptEl.namespaceURI || 'http://www.w3.org/2000/svg', 'script')` (copying safe attributes and `textContent`) so inline opt-in scripts execute cleanly upon mount (`container.replaceChildren(importedSvg)`), returning `true`. (Document in `docs/CLI.md` / `docs/SECURITY.md` that inline `<script>` blocks execute upon DOM mount whereas `DOMContentLoaded` / `window.onload` / `<svg onload>` lifecycle hooks do not fire after initial `setContent`.)
  - **Shared CLI Request Filter (`src/inputs/requestInterception.ts`)**:
    - Registers `page.on('request', ...)` **before** `await page.setRequestInterception(true)` and `await page.setContent(...)`, using `request.isNavigationRequest?.()` and `request.resourceType?.()` defensively.
    - Before `markShellLoaded()` is called: allows `about:blank` when `resourceType` is `'document'` (or undefined in unit mocks).
    - After `markShellLoaded()` is called: aborts **all** `request.isNavigationRequest?.()` requests (including `about:blank`).
    - For subresources: allows `SAFE_RASTER_DATA_URI_RE` (and `SAFE_SVG_DATA_URI_RE` when `allowSvgDataUri: true`) only for `resourceType === 'image'` (or undefined in mocks), and `SAFE_FONT_DATA_URI_RE` only for `resourceType === 'font'` (or undefined in mocks). Aborts all other URLs (`http:`, `https:`, `file:`, `ws:`, `wss:`, `blob:`, `ftp:`, etc.) with `'blockedbyclient'`.
  - **Local-Only `allowScripts` Boundary (`src/index.ts`, `src/mcp.ts`, `SvgCLIStrategy.ts`)**:
    - In `MCP_HOSTED` (`MCP_HOSTED=true` / `1` or `--hosted`), `allowScripts` is omitted from `ListToolsRequestSchema`, rejected with `trackSecurityRejection()` if provided (`params.allowScripts !== undefined`, including `false` or non-booleans) in `CallToolRequestSchema`, `src/mcp.ts` propagates `MCP_HOSTED: 'true'` into the spawned CLI subprocess environment whenever `isHosted` is active, and `src/index.ts` / `validateOptions` / `SvgCLIStrategy.setupPage()` reject `allowScripts` defensively if `MCP_HOSTED` is active.
    - Even when `allowScripts: true` locally, `connect-src 'none'`, `object-src 'none'`, `frame-src 'none'`, `worker-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `x-dns-prefetch-control: off`, and `attachStrictPageRequestFilter` remain enforced.
  - **Post-Styling Settle & CDP Seeking (`SvgCLIStrategy.ts`)**:
    - Applies `page.addStyleTag(...)` (`html, body` and `body > svg, :root > svg`) and `transparent`/`bgColor` styles before running a final `page.evaluate(async () => ...)` settle pass (`getBoundingClientRect()` layout flush, bounded `Promise.race` around `document.fonts?.ready`, bounded `decode()`/`load` settle for `<img>` and `<image>`, and a `requestAnimationFrame` + fallback timer). `page.evaluate(seekAnimations, timeMs)` runs via CDP `Runtime.callFunctionOn` and remains unaffected by `script-src 'none'`.

## 🕵️ Subagent Spec Review

_Reviewed by: Staff Full-Stack & Security Architect (`490b03c1-8150-4fdf-b368-0ffaac937ed4`)_

### 🎯 Architecture & Strategy Assessment

- **DRY & Full-Stack Symmetry**: Extracting `SAFE_SVG_DATA_URI_RE`, `buildSvgSandboxCsp`, and `mountSanitizedSvg` into `shared/svgSecurity.ts` aligns Web Studio's `blob:` sandboxed iframe with CLI `SvgCLIStrategy` and `LottieCLIStrategy` without altering `SvgEngine`'s "Bake & Clean" capture pipeline or `tsconfig.json` / `web/tsconfig.json` alias resolution. Extracting `parseAndPrepareLottieAnimationData`, `computeClampedLottieFrame`, and `extractLottieRuntimeError` into `shared/inputFormats/lottiePlayerUtils.ts` cleanly unifies `LottieEngine`, `LottieSamplePreview`, and `LottieCLIStrategy`.
- **Security & Trust Boundaries**: `buildSvgSandboxCsp` eliminates `'unsafe-inline'` scripts in Web Studio (`'nonce-<nonce>'`), defaults CLI `SvgCLIStrategy` to `script-src 'none'`, tightens `frame-src`/`child-src`/`worker-src`/`media-src`/`manifest-src` to `'none'`, and works cleanly with `LottieCLIStrategy`'s `addScriptTag` loader under `{ allowScripts: true, allowBlobImages: false }`. `attachStrictPageRequestFilter` + `markShellLoaded()` closes post-load navigation (`about:blank`) and binds `data:` URIs to `resourceType()`.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blockers`: None.
- `🟡 Recommendations` (all incorporated into the spec above):
  1. `mountSanitizedSvg` clears `container.replaceChildren()` and returns `boolean` (`false` when `<svg>` is absent) instead of throwing, preserving `SvgEngine.test.ts` non-SVG `LOAD_SOURCE` -> `CAPTURE` behavior while `SvgCLIStrategy` throws on `!mounted`.
  2. Keep `mountSanitizedSvg` strictly self-contained for `.toString()` serialization under `'use strict';`, declare `mountSanitizedSvg` without default parameters in `getRendererScript` to match `buildScriptInvocation` arity, update `invokeRendererScript` + `isolateFn(mountSanitizedSvg)` in `SvgEngine.test.ts`, and replace `renderer.html`'s CSP with `RENDERER_CSP_PLACEHOLDER` populated by `buildSvgSandboxCsp`.
  3. Strip SMIL `<set>`/`<animate>`/`<animateColor>` targeting `on*` (when `!allowScripts`) or dangerous URI values (`to`/`from`/`by`/`values`), check both `attr.name` and `attr.localName` (`xlink:href`) with C0/whitespace normalization over `Array.from(el.attributes)`, strip `src`/`href`/`xlink:href`/`defer`/`async` on re-created `<script>` tags when `allowScripts === true`, and document `DOMContentLoaded`/`onload` behavior.
  4. Throw in `buildSvgSandboxCsp` if both `allowScripts: true` and `scriptNonce !== undefined`, and validate `scriptNonce !== undefined` against `/^[a-z0-9]+$/i`.
  5. Propagate `MCP_HOSTED: 'true'` from `src/mcp.ts` to the spawned CLI subprocess whenever `isHosted` is active (including via `--hosted`), and reject `params.allowScripts !== undefined` with `trackSecurityRejection()` in hosted mode.
  6. Ensure `parseAndPrepareLottieAnimationData` always returns a fresh unshared object (called synchronously before `enqueueOp` in `LottieEngine.loadSource`), and use a `WeakMap<Page, ...>` + `computeClampedLottieFrame` in Node + serialized `extractLottieRuntimeError` in `LottieCLIStrategy`.
  7. Bound `SVGImageElement.decode()` and `document.fonts?.ready` with `Promise.race` timeouts in `SvgCLIStrategy`'s post-styling settle pass, guard `request.resourceType?.()` / `request.isNavigationRequest?.()` defensively, and test explicit `resourceType`/`isNavigationRequest` cases in `src/inputs/registry.test.ts`.
- `💡 Suggestions` (incorporated): Also block `data:text/javascript`, `data:application/javascript`, and `data:application/ecmascript` in `mountSanitizedSvg`, keep zero Node-only imports in `shared/svgSecurity.ts`, and use `.js` relative import specifiers in `shared/inputFormats/lottiePlayerUtils.ts`.

### 🚦 Verdict

- **🟡 Approved with Recommendations** (all 7 recommendations and suggestions incorporated into the spec above; awaiting human developer kickoff approval to transition `🟠 Pending` ➔ `🔵 In Progress`).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Shared Security & Lottie Core (`shared/`)**
  - [x] Create `shared/svgSecurity.ts` (`SAFE_SVG_DATA_URI_RE`, `buildSvgSandboxCsp`, self-contained `mountSanitizedSvg` returning `boolean`)
  - [x] Create `shared/svgSecurity.test.ts` covering CSP directives, nonce/allowScripts conflict & validation, inert sanitization (`allowScripts: false` vs `true`), DOCTYPE/meta-refresh/SMIL/URI stripping, and `false` return on missing `<svg>`
  - [x] Create `shared/inputFormats/lottiePlayerUtils.ts` (`parseAndPrepareLottieAnimationData` returning fresh unshared object, `computeClampedLottieFrame`, `extractLottieRuntimeError`), re-export from `shared/inputFormats/index.ts`, and test in `shared/inputFormats/lottiePlayerUtils.test.ts`
- [x] **Web Studio Reuse (`web/src/`)**
  - [x] Update `web/src/components/SvgRenderer/renderer.html` (`RENDERER_CSP_PLACEHOLDER`), `SvgEngine.ts`, `renderer.ts`, and `SvgEngine.test.ts` (`invokeRendererScript` + `isolateFn(mountSanitizedSvg)` + CSP assertions)
  - [x] Update `web/src/components/LottieRenderer/LottieEngine.ts` (sync parse before `enqueueOp`) and `web/src/inputs/LottieSamplePreview.tsx` to use `lottiePlayerUtils`
- [x] **CLI Strategies, Request Filter & `--allow-scripts` (`src/`)**
  - [x] Create `src/inputs/requestInterception.ts` (`attachStrictPageRequestFilter` with `markShellLoaded()` latch, `isNavigationRequest?.()`, and `resourceType?.()` checks)
  - [x] Update `src/inputs/types.ts`, `src/inputs/SvgCLIStrategy.ts`, and `src/inputs/LottieCLIStrategy.ts` to use the shared filter, `buildSvgSandboxCsp`, `mountSanitizedSvg`, and `lottiePlayerUtils` (`WeakMap<Page, ...>`)
  - [x] Add `--allow-scripts` option in `src/index.ts` & `src/utils/validateOptions.ts` (blocking if `MCP_HOSTED=true`/`1`)
  - [x] Add local-only `allowScripts` schema & handler in `src/mcp.ts` (hidden & rejected when `isHosted`, propagating `MCP_HOSTED: 'true'` when `--hosted` is active)
- [x] **Tests, Fixtures & Documentation**
  - [x] Update `src/inputs/registry.test.ts` (shared request filter with explicit `resourceType`/`isNavigationRequest` mocks, `SvgCLIStrategy` CSP + `allowScripts` false/true + `MCP_HOSTED` rejection, `LottieCLIStrategy` parity)
  - [x] Add SVG test fixtures in `tests/fixtures/` (infinite-JS-loop + meta-refresh + DOCTYPE, and a deterministic script-animated SVG for `--allow-scripts` opt-in verification)
  - [x] Add CLI E2E tests in `tests/cli.spec.ts` (default strict blocking vs `--allow-scripts` opt-in, CSS/SMIL & `data:` `@font-face` preservation) and MCP integration tests in `tests/mcp.spec.ts` (hosted schema omission & rejection vs local `allowScripts: true`)
  - [x] Update `docs/CLI.md`, `docs/MCP.md`, and `docs/SECURITY.md`
  - [x] Verify `npm run check:fast`, `npm run test:unit`, `npm run test:cli`, `npm run test:mcp`, `npm run test:web -w web`, `npm run build`, and `npm run build -w web`
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security reviews below (split **CLI/Core** and **Web Studio** auditors since both surfaces change) and resolve all `🔴`/`🟠` findings
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Unit tests: `npm run test:unit` (`shared/svgSecurity.test.ts`, `shared/inputFormats/lottiePlayerUtils.test.ts`, `src/inputs/registry.test.ts`, `web/src/components/SvgRenderer/SvgEngine.test.ts`, `LottieRenderer.test.tsx`)
- [x] CLI & MCP integration tests: `npm run test:cli` and `npm run test:mcp`
- [x] Web Studio verification: `npm run test:web -w web`
- [x] Fast checks & builds: `eslint src shared tests` + `npm run lint -w web`, `prettier --check`, `npm run type-check`, `npm run build`, and `npm run build -w web`

## 🕵️ Subagent PR Review

_Reviewed by: Staff Full-Stack Architect PR Reviewer (`7fc781b2-348f-450b-95a9-10c9a570b26f`)_

### 🎯 Scope & Diff Verification

- All changes match PR 1 scope (`Part of #324`): `shared/svgSecurity.ts`, `shared/inputFormats/lottiePlayerUtils.ts`, `src/inputs/requestInterception.ts`, `SvgCLIStrategy.ts`, `LottieCLIStrategy.ts`, `src/index.ts`, `src/utils/validateOptions.ts`, `src/utils/mcpConfig.ts`, `src/mcp.ts`, `web/src/components/SvgRenderer/*`, `LottieEngine.ts`, `LottieSamplePreview.tsx`, `tests/{fixtures,cli,mcp,pack}.spec.ts`, and `docs/{ARCHITECTURE,CLI,MCP,SECURITY}.md`. Out-of-scope PR 2 / PR 3 work remains untouched.
- Zero debug logs or stray edits; `tests/pack.spec.ts` `REQUIRED_FILES` and `54`-file count match compiled runtime artifacts (`dist/shared/svgSecurity.js`, `dist/shared/inputFormats/lottiePlayerUtils.js`, `dist/src/inputs/requestInterception.js`).

### 🛡️ Runtime Safety, Memory & Security

- `mountSanitizedSvg` and `extractLottieRuntimeError` are `.toString()` self-contained under `'use strict';` with zero `tsx` `__name` helpers; `getRendererScript` matches `buildScriptInvocation` 12-arg arity.
- `parseAndPrepareLottieAnimationData` returns fresh unshared objects for `lottie-web` mutation safety and enforces `maxPayloadBytes` across JSON and container formats; `LottieCLIStrategy` uses `WeakMap<Page, ...>`; `SvgEngine` preserves `blob:` URL revocation and `ImageBitmap.close()`.

### 📝 Documentation, Security & SEO Audit

- `docs/CLI.md`, `docs/MCP.md`, `docs/SECURITY.md`, and `docs/ARCHITECTURE.md` accurately reflect the shared security layer, local-only `allowScripts` boundary, and current Puppeteer/MCP timeout scope.

### 🔍 Findings

- Initial `🔴 Action Required` items (multi-line inline SVG fixtures in `shared/svgSecurity.test.ts` and premature Puppeteer-timeout claim in `docs/SECURITY.md`) and `🟡 Recommendations` (`validateOptions.test.ts` `allowScripts` tests, `@fixtures/svg-csp-hardening.svg?raw` in `SvgEngine.test.ts`, `docs/ARCHITECTURE.md` sync, and early `clearTimeout` in `SvgCLIStrategy.ts`) were all resolved and confirmed on re-review (`🟢 Ready for Human Review`, zero remaining findings).

### 🚦 Verdict

- **🟢 Ready for Human Review** (`7fc781b2-348f-450b-95a9-10c9a570b26f`)

## 🛡️ Subagent Security Review

_Reviewed by: External CLI and Core Security Auditor (`18839e9a-0fdc-470a-803e-a5e2ae709def`) + External Web Studio Security Auditor (`4919a337-fe08-452d-8e97-d90073e2582d`)_

### 🧭 Trust Boundary & Surface Assessment

- **CLI / MCP / Core (`18839e9a-0fdc-470a-803e-a5e2ae709def`)**: Verified `mountSanitizedSvg`, `buildSvgSandboxCsp`, `attachStrictPageRequestFilter` + `markShellLoaded()` post-load navigation blocking, SMIL/URI/DOCTYPE/meta-refresh isolation, WebRTC/`ws://`/`wss://`/DNS-prefetch protections, and `MCP_HOSTED` / `--hosted` schema omission, runtime rejection, and child env propagation (`allowScripts` cannot be smuggled in hosted mode).
- **Web Studio (`4919a337-fe08-452d-8e97-d90073e2582d`)**: Verified `<iframe sandbox="allow-scripts">` opaque-origin isolation, per-mount 128-bit `'nonce-...'` CSP via `buildSvgSandboxCsp` (`allowScripts: false`), inert `mountSanitizedSvg` adoption in `renderer.ts`, strict `postMessage` origin/source checks, and `lottie_light_canvas` + single-pass `parseAndPrepareLottieAnimationData` isolation.

### 🔍 Security Findings

- **CLI / MCP / Core**: `🔴 Critical / High`: None. `🟠 Medium`: None. `🟡 Low / Hardening` & `💡 Defense-in-Depth` addressed: added `typeof scriptNonce !== 'string'` guard in `buildSvgSandboxCsp`, `isMcpHostedEnv()` case/whitespace normalization in `src/utils/mcpConfig.ts`, explicit `typeof request.resourceType === 'function'` check in `requestInterception.ts`, and clarified Puppeteer/MCP timeout scope in `docs/SECURITY.md` (with `--no-sandbox` gating, MCP env allowlist, and per-frame Puppeteer timeouts tracked in PR 2 of `#324`; WebRTC UDP blocking under local `--allow-scripts` and `LottieCLIStrategy` nonce migration noted as optional future hardening).
- **Web Studio (Import, Previews, Player)**: `🔴 Critical / High`: None. `🟠 Medium`: None. `🟡 Low / Hardening` & `💡 Defense-in-Depth` addressed: added `<template>` stripping and `data:text/xml`, `data:application/xml`, `data:text/ecmascript`, `data:application/x-javascript` blocking in `mountSanitizedSvg`, failed closed in `SvgEngine.generateCspNonce()` when `crypto.getRandomValues` is unavailable, and enforced `maxPayloadBytes` for container formats in `parseAndPrepareLottieAnimationData`.

### 🚦 Security Verdict

- **CLI / MCP / Core**: **🟡 Approved with Hardening** (`18839e9a-0fdc-470a-803e-a5e2ae709def`, minor hardening applied)
- **Web Studio**: **🟢 Approved** (`4919a337-fe08-452d-8e97-d90073e2582d`, hardening applied)

## 📝 Change Log

- _2026-12-26: Initial spec created for PR 1 of #324 (`Part of #324`)._
- _2026-12-26: Revised spec to address Subagent Spec Review blocker & recommendations (inert `createHTMLDocument` parsing/sanitization, `<meta>`/`<base>`/frame stripping, post-load navigation latch, `resourceType()` checks, and post-styling font/image settle)._
- _2026-12-26: Expanded spec to mutualize SVG security (`shared/svgSecurity.ts`) and Lottie helpers (`shared/inputFormats/lottiePlayerUtils.ts`) across Web Studio and CLI/MCP, add shared CLI request interception (`src/inputs/requestInterception.ts`), and add opt-in `--allow-scripts` (CLI) / local-only `allowScripts` (MCP). Incorporated full-stack review recommendations (`490b03c1-8150-4fdf-b368-0ffaac937ed4`)._
- _2026-12-26: Implemented PR 1, verified unit/CLI/MCP/Web E2E suites, resolved all Subagent PR Review (`7fc781b2-348f-450b-95a9-10c9a570b26f`) and Security Review (`18839e9a-0fdc-470a-803e-a5e2ae709def`, `4919a337-fe08-452d-8e97-d90073e2582d`) findings, and transitioned to `🟡 To be reviewed`._
- _2026-12-27: Addressed PR #355 human review comments: mutualized `loadSandboxedCliShell` (`src/inputs/requestInterception.ts`) and `initLottieCanvasPlayer` / `waitForLottieAnimationLoaded` (`shared/inputFormats/lottiePlayerUtils.ts`), made `renderAndEncodeFrames` `allowScripts: boolean` required (`src/index.ts`), DRY'd `tests/cli.spec.ts` and `src/inputs/registry.test.ts`, split `SvgEngine.test.ts` into `SvgEngine.test.ts`, `renderer.test.ts`, and `scriptBuilder.test.ts`, and codified test-file size/1-to-1 module scope guidelines in `CONTRIBUTING.md` & `AGENTS.md`._
- _2026-12-27: PR #355 approved, version bumped to `0.53.0`, and spec archived to `specs/completed/` (`🟢 Completed`)._
