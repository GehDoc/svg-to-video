# Spec: 324 - Harden SVG CLI Rendering CSP and Request Interception

**GitHub Issue**: [Part of #324](https://github.com/GehDoc/svg-to-video/issues/324)
**Status**: 🟠 Pending

## 🎯 Objective

Inject a strict `<meta http-equiv="Content-Security-Policy">` (disabling script execution, external network/WebSocket connections, objects, frames, workers, and DNS prefetching) into `SvgCLIStrategy`, parse and sanitize untrusted SVGs in an inert detached document before mounting, and fix request interception registration ordering and navigation/resource-type checks so untrusted SVGs rendered by the CLI/MCP cannot execute JavaScript, navigate the page, or stall in infinite JS loops while preserving CSS/WAAPI and SMIL animation seeking.

## 🛠 Technical Strategy

- **Core Technologies**: Puppeteer (`Page`, `setRequestInterception`, `setContent`, `evaluate`, `addStyleTag`), HTML5 Content Security Policy (`<meta http-equiv="Content-Security-Policy">`), Web Animations API / SVG SMIL (`seekAnimations` in `shared/animation-engine.ts`).
- **Architecture**: CLI SVG Rendering Strategy (`src/inputs/SvgCLIStrategy.ts`), Node unit tests (`src/inputs/registry.test.ts`), CLI E2E integration tests (`tests/cli.spec.ts`), shared test fixtures (`tests/fixtures/`), Security documentation (`docs/SECURITY.md`).
- **Key Dependencies**: Existing (`puppeteer`, `#shared/animation-engine.js`, `#shared/inputFormats/index.js`). No new dependencies.
- **Scope Boundary (PR 1 of 3 for #324)**:
  - **In Scope**:
    - `SvgCLIStrategy.setupPage()` CSP HTML5 host shell (`script-src 'none'`, `connect-src 'none'`, `object-src 'none'`, `frame-src 'none'`, `child-src 'none'`, `worker-src 'none'`, `media-src 'none'`, `manifest-src 'none'`, `img-src data:`, `font-src data:`, `style-src 'unsafe-inline'`, `base-uri 'none'`, `form-action 'none'`), `<meta http-equiv="x-dns-prefetch-control" content="off" />`, and `<meta name="referrer" content="no-referrer" />`.
    - Registering `page.on('request', ...)` **before** `await page.setRequestInterception(true)` (matching `LottieCLIStrategy.ts`), latching `initialShellLoaded` after `setContent`, aborting any post-load `isNavigationRequest()` (including `about:blank`), and enforcing `request.resourceType()` matching on allowed `data:` URIs.
    - Parsing `source.data` in an inert detached HTML document (`document.implementation.createHTMLDocument('')`), locating and sanitizing the root `<svg>` element **before** mounting only that `<svg>` node via `document.body.replaceChildren(document.importNode(svgEl, true))`, applying `addStyleTag` (`body > svg, :root > svg`) and `transparent`/`bgColor` styling, and then running a final settle pass (style flush, `document.fonts?.ready`, `<img>` / `<image>` decode/load settle, and `requestAnimationFrame` with fallback timer).
    - Unit tests (`src/inputs/registry.test.ts`) and CLI integration tests (`tests/cli.spec.ts` + new infinite-JS-loop / meta-refresh / DOCTYPE fixtures in `tests/fixtures/`).
    - `docs/SECURITY.md` update documenting `SvgCLIStrategy`'s strict CSP, inert DOM mounting, navigation latching, and script/network isolation boundaries.
  - **Out of Scope (Deferred to PR 2 & PR 3 of #324)**:
    - PR 2: Gating `--no-sandbox` in `launchBrowser()` (`src/index.ts`), MCP minimal env allowlist (`src/mcp.ts`), Puppeteer operation/frame timeouts, `handleSignal` bounded `browser.close()` + `SIGKILL` fallback, and MCP process-group (`detached` + `-pid`) teardown (which also bounds non-JS CPU/GPU rendering DoS such as heavy filter chains).
    - PR 3: Hosted MCP concurrency limit/semaphore (`MCP_MAX_CONCURRENCY`) in `src/mcp.ts` and `src/utils/mcpConfig.ts`.
    - Do **not** use `Closes #324` or `Fixes #324` on PR 1.
- **State Architecture & Source of Truth**:
  - `SvgCLIStrategy` remains stateless across calls; CSP policy (`SVG_CLI_CSP`) and dangerous tag/attribute allow/deny lists are defined as module-level immutable constants in `src/inputs/SvgCLIStrategy.ts`, and `initialShellLoaded` is scoped strictly to each `setupPage()` invocation.
- **UI, Interaction & Motion Budget**:
  - Not applicable — CLI rendering strategy only; no Web Studio UI components or CSS files are modified.
- **Security & Trust Boundaries**:
  - **Untrusted SVG Isolation in Headless Chromium (`src/inputs/SvgCLIStrategy.ts`)**:
    1. **Handler-Before-Interception Ordering, Navigation Latch & `resourceType()` Pinning**: Attach `page.on('request', ...)` before `await page.setRequestInterception(true)` and before `await page.setContent(...)`. During initial shell load (`!initialShellLoaded`), allow `about:blank` (`document` resource type or unset in unit mocks). Once `setContent` completes (`initialShellLoaded = true`), abort **all** subsequent `isNavigationRequest()` requests (including `about:blank`, defeating `<meta http-equiv="refresh">` or script-free navigation). For non-navigation subresources, allow only `SAFE_RASTER_DATA_URI_RE` and `SAFE_SVG_DATA_URI_RE` when `resourceType` is `'image'` (or undefined in unit mocks), and `SAFE_FONT_DATA_URI_RE` when `resourceType` is `'font'` (or undefined in unit mocks); abort all other URLs (`http:`, `https:`, `file:`, `ws:`, `wss:`, `blob:`, `ftp:`, etc.) with `'blockedbyclient'`.
    2. **Strict CSP Host Document**: `page.setContent()` loads a minimal HTML5 shell whose `<head>` sets `<meta http-equiv="Content-Security-Policy" content="...">` with `default-src 'none'; script-src 'none'; connect-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; media-src 'none'; manifest-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none';`, `<meta http-equiv="x-dns-prefetch-control" content="off" />`, and `<meta name="referrer" content="no-referrer" />` **before** any untrusted SVG markup is parsed. Because `script-src 'none'` disables JS execution completely in the page, untrusted SVGs cannot invoke `RTCPeerConnection` (WebRTC), `WebSocket` (`ws://`/`wss://`), or infinite JS loops (`while(true){}`), while `x-dns-prefetch-control: off` + `<link>` stripping prevent DNS prefetching.
    3. **Inert Detached Parsing & Defense-in-Depth Sanitization**: Never interpolate `source.data` into the `setContent` HTML template or assign `document.body.innerHTML` directly on the live document. Instead, pass `source.data` as an argument to `page.evaluate(...)`, parse it inside an inert detached HTML document (`document.implementation.createHTMLDocument('')`), locate the `<svg>` root (`inertDoc.body.querySelector('svg')`), remove `<script>`, `<link>`, `<meta>`, `<base>`, `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>`, `<portal>`, inline `on*` attributes (including HTML and SMIL `onbegin`/`onend`/`onrepeat`), and dangerous URI schemes (`javascript:`, `vbscript:`, `data:text/html`) on `href`, `xlink:href`, `src`, `action`, and `formaction` attributes (preserving `#fragment` and `data:image/` references), and then mount **only** the sanitized `<svg>` node via `document.body.replaceChildren(document.importNode(svgEl, true))`. This prevents `<meta http-equiv="refresh">` scheduling, eliminates HTML5 `<!DOCTYPE svg [ ... ]>` `]>` text-node leaks, and guarantees `body > svg` is the sole child even when an SVG omits `xmlns`.
    4. **Post-Styling Resource Settle & CDP Seeking Compatibility**: Apply `page.addStyleTag(...)` (`html, body` and `body > svg, :root > svg`) and `transparent`/`bgColor` styles first, then run a final `page.evaluate(async () => ...)` settle pass (layout flush via `getBoundingClientRect()`, `await document.fonts?.ready`, `<img>` / `<image>` decode/load settle, and a `requestAnimationFrame` + short fallback timer). Because `script-src 'none'` governs page-origin scripts rather than CDP `Runtime.callFunctionOn`, `page.evaluate(seekAnimations, timeMs)` continues to scrub WAAPI (`document.getAnimations()`) and SVG SMIL (`svg.pauseAnimations()` / `svg.setCurrentTime()`) deterministically.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Security Reviewer (`3a6ea0ac-8105-4013-8e97-099460ab69b6`)_

### 🎯 Architecture & Strategy Assessment

- **CDP `seekAnimations` compatibility under `script-src 'none'`**: Verified against `shared/animation-engine.ts` (`document.getAnimations()`, `svg.pauseAnimations()`, `svg.setCurrentTime()`). CDP `Runtime.callFunctionOn` bypasses page-level `script-src 'none'`.
- **Handler registration order & HTML5 SVG compatibility**: Attaching `page.on('request', ...)` before `setRequestInterception(true)` and `setContent()` matches `LottieCLIStrategy.ts`, and HTML5 foreign-content parsing preserves compatibility with SVGs omitting `xmlns="http://www.w3.org/2000/svg"`.
- **Phased #324 boundary & fixture compliance**: Cleanly isolated from PR 2 (`--no-sandbox`, timeouts, process-group teardown) and PR 3 (`MCP_MAX_CONCURRENCY`), using `tests/fixtures/` per `CONTRIBUTING.md`.

### 🔍 Identified Blindspots & Recommendations

- `🔴 Blocker` (Resolved in Spec): Initial draft assigned `document.body.innerHTML = svgContent` directly on the live document and only stripped `<script>`, `<link>`, and `on*`. This left `<meta http-equiv="refresh" content="0;url=about:blank">` (unblocked by CSP) and HTML5 `<!DOCTYPE svg [ ... ]>` `]>` text-node leaks exposed. **Resolution**: Switched to inert `document.implementation.createHTMLDocument('')` parsing + importing only the sanitized `<svg>` node via `document.body.replaceChildren(document.importNode(svgEl, true))`, expanded stripping to `<meta>`, `<base>`, `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>`, `<portal>`, and dangerous `href`/`xlink:href`/`src`/`action`/`formaction` URIs, and added an `initialShellLoaded` latch in `page.on('request', ...)` to abort all post-load `isNavigationRequest()` calls (including `about:blank`).
- `🟡 Recommendation` (Incorporated): Moved `document.fonts?.ready`, `<img>` / `<image>` decode/load settle, and `requestAnimationFrame` yield to run _after_ `page.addStyleTag(...)` and `bgColor`/`transparent` styling so CDP-intercepted `data:` font/image loads and layout settle before frame 1.
- `🟡 Recommendation` (Incorporated): Tightened `page.on('request', ...)` to check `request.resourceType()` (`image` for raster/SVG data URIs, `font` for font data URIs, `document` only during initial shell load) and clarified in `docs/SECURITY.md` that `script-src 'none'` is what prevents `RTCPeerConnection` (WebRTC) and `WebSocket` creation while `x-dns-prefetch-control: off` + `<link>` stripping address DNS prefetching.
- `🟡 Recommendation` (Incorporated): Aligned new `tests/cli.spec.ts` cases with the fast-format budget (`-d 0.2`, `--format mp4` or `--format apng`, minimal frames, `runCli()`, `getIsolatedPaths()`) and preserved `page.addStyleTag(...)` sizing behavior.
- `💡 Suggestion` (Incorporated): Added coverage for `<?xml ...?><!DOCTYPE svg [ ... ]>`, `<foreignObject><meta http-equiv="refresh" ...>`, and noted non-JS rendering DoS coverage by PR 2 in `docs/SECURITY.md`.

### 🚦 Verdict

- **🟢 Approved** (re-confirmed by `3a6ea0ac-8105-4013-8e97-099460ab69b6` after Blocker resolution). Minor implementation reminder: guard `request.isNavigationRequest?.()` and `request.resourceType?.()` defensively, and validate `document.body.querySelector('svg')` before `addStyleTag`.

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Hardening (`src/inputs/SvgCLIStrategy.ts`)**
  - [ ] Define `SVG_CLI_CSP`, dangerous element/attribute constants, and minimal CSP-protected HTML5 shell (`setContent` before SVG insertion)
  - [ ] Register `page.on('request', ...)` before `await page.setRequestInterception(true)` with `initialShellLoaded` navigation latch and `resourceType()` enforcement
  - [ ] Parse `source.data` in an inert `createHTMLDocument('')`, sanitize `<svg>` (`<script>`, `<link>`, `<meta>`, `<base>`, `<iframe>`, `<frame>`, `<frameset>`, `<object>`, `<embed>`, `<portal>`, `on*`, dangerous URI schemes), and mount solely the `<svg>` element via `replaceChildren(importNode(...))`
  - [ ] Preserve `addStyleTag` viewport/root-SVG sizing and `transparent` / `bgColor` styling, followed by post-styling `document.fonts?.ready`, `<img>`/`<image>` settle, and `requestAnimationFrame` yield
- [ ] **Tests & Fixtures**
  - [ ] Update and expand `src/inputs/registry.test.ts` to verify interception ordering, `initialShellLoaded` navigation abort, `resourceType()` checks, CSP `<meta>` directives, inert SVG sanitization/mounting, and `addStyleTag` invariants
  - [ ] Add an infinite-JS-loop / meta-refresh / DOCTYPE SVG test fixture(s) in `tests/fixtures/` (per Test Fixtures & Inline Payload Standard)
  - [ ] Add CLI E2E tests in `tests/cli.spec.ts` (using `-d 0.2`, fast format, minimal frames, `runCli()`, `getIsolatedPaths()`) verifying: (a) infinite-JS-loop, meta-refresh, DOCTYPE DTD, and `story-malicious-xss.svg` SVGs render cleanly without script execution, navigation, or hanging, and (b) CSS/SMIL animations (`smil-css-resilience.svg`) and `data:` `@font-face` (`font-face-preserve.svg`) continue rendering accurately under strict CSP
- [ ] **Documentation, Security & Pre-Flight**
  - [ ] Update `docs/SECURITY.md` with `SvgCLIStrategy` CSP, inert DOM mounting, navigation latch, `resourceType()` interception, and accurate WebRTC/WS/DNS-prefetch/non-JS-DoS boundaries
  - [ ] Verify `npm run check:fast`, `npm run test:unit`, and `npm run test:cli` pass cleanly
- [ ] **Subagent PR & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`)
  - [ ] Complete independent adversarial security review (CLI/Core) below and resolve any `🔴`/`🟠` findings
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Unit tests: `npm run test:unit` (covers `src/inputs/registry.test.ts` assertions on `SvgCLIStrategy`)
- [ ] CLI E2E integration tests: `npm run test:cli` (real headless Chromium verification that `script-src 'none'` blocks `<script>while(true){}</script>`, `story-malicious-xss.svg`, `<meta http-equiv="refresh">`, and `<!DOCTYPE svg [...]>` quirks while `seekAnimations` CSS/SMIL seeking and `data:` `@font-face` continue working)
- [ ] Fast checks & build: `npm run check:fast` and `npm run build`

## 🕵️ Subagent PR Review

_Pending implementation._

## 🛡️ Subagent Security Review

_Pending implementation._

## 📝 Change Log

- _2026-12-26: Initial spec created for PR 1 of #324 (`Part of #324`)._
- _2026-12-26: Revised spec to address Subagent Spec Review blocker & recommendations (inert `createHTMLDocument` parsing/sanitization, `<meta>`/`<base>`/frame stripping, post-load navigation latch, `resourceType()` checks, and post-styling font/image settle)._
