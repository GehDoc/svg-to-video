# Spec: Package Manifest Sanitization, Override Audit & Runtime Asset Sourcing

**GitHub Issue**: _None (queued for dedicated branch & PR)_
**Status**: 🔵 In Progress

## 🎯 Objective

Audit and sanitize root [package.json](../../package.json) and [web/package.json](../../web/package.json) by challenging legacy pins and `overrides`, sourcing vendored runtime assets like `coi-serviceworker.js` directly from `node_modules`, removing verified-unused leftovers from prior migrations, and handling `npm audit` remediation in isolation.

## 🛠 Technical Strategy

- **Core Technologies**: npm Workspaces, Node.js, Vitest, Storybook, Next.js Static Export, Docker.
- **Scope & Developer Direction (Captured for Dedicated Review)**:
  1. **Challenge Existing `overrides` and Exact Pins (Remove "Poison" if No Longer Needed)**:
     - **Vitest pin & 7 `@vitest/*` overrides** (`vitest: "4.1.11"`, `@vitest/browser-playwright: "4.1.11"`, and `$vitest` overrides for `vitest`, `@vitest/spy`, `@vitest/expect`, `@vitest/utils`, `@vitest/mocker`, `@vitest/runner`, `@vitest/snapshot`): Test whether Storybook 10.6 + `@storybook/addon-vitest` + Vitest 4.1.x still require these overrides or if unpinning/removing the overrides works cleanly with `npm run type-check`, `npm run test:unit`, `npm run test:storybook:all -w web`, and `npm run test:visual -w web`.
     - **`@modelcontextprotocol/*` overrides & `supergateway`**: Critically evaluate `@modelcontextprotocol/sdk` (`$@modelcontextprotocol/sdk`), `@modelcontextprotocol/client` (`2.4.0`), and `@modelcontextprotocol/server` (`2.4.0`) overrides (originally introduced for `GHSA-jm63-cq47-j5jp` / `CVE-2026-104850` alongside `supergateway`), verify whether `supergateway` itself or upstream SDK updates eliminate the need for forced overrides, and avoid keeping stale override workarounds that poison `package.json`.
  2. **Source `coi-serviceworker.js` Directly from `node_modules` (Visible Dependency)**:
     - Keep `coi-serviceworker` as an explicit, visible dependency in `web/package.json` (evaluate `dependencies` vs. `devDependencies` for static-export consumption).
     - Replace the disconnected static copy in `web/public/coi-serviceworker.js` with an automated copy step (e.g., in `predev` / `prebuild` or a lightweight setup script) from `node_modules/coi-serviceworker/coi-serviceworker.js` into `web/public/coi-serviceworker.js` (and gitignore the generated copy or verify Storybook `web/.storybook/preview-head.html` & Next.js `web/src/app/layout.tsx` resolve it cleanly).
  3. **Verify & Clean Up Migration Leftovers & Prod/Dev Placement**:
     - **`vite-plugin-sitemap`**: Confirm `web/src/app/sitemap.ts` (`export const dynamic = 'force-static'`) is the sole generator of `web/out/sitemap.xml` during `next build`, and remove leftover `vite-plugin-sitemap` from `web/package.json`.
     - **`axe-playwright`**: Confirm removal is safe (replaced by `@storybook/addon-vitest` + `@storybook/addon-a11y` after `.storybook/test-runner.ts` was retired).
     - **`tsx` placement**: Evaluate moving `tsx` from root `dependencies` to `devDependencies` (compiled `dist/src/index.js` and `dist/src/mcp.js` run via `node`; Docker prunes devDeps), ensuring local/CI scripts and `src/mcp.ts` dev-mode continue to work.
     - **`ffprobe` & `@vitest/coverage-v8`**: Confirm `ffprobe` (`tests/helpers/e2e.ts` uses `ffprobe-static` directly) and `@vitest/coverage-v8` are unused or intentionally retained.
  4. **Deliberate `npm audit` Remediation**:
     - Audit transitive advisories (`cross-spawn`, `qs`, `eslint`, `typescript-eslint`, `minimatch`, `glob`, `vitest`) separately from feature PRs and apply clean version updates rather than blind `npm audit fix` overrides.
- **Security & Trust Boundaries**:
  - Any removal of `@modelcontextprotocol/*` overrides must be re-verified against `npm audit --omit=dev` (`GHSA-jm63-cq47-j5jp`, `CVE-2026-104850`) and `npm run test:mcp`.
  - Copying `coi-serviceworker.js` from `node_modules` ensures deterministic checksum/version traceability to `package-lock.json`.

## 🕵️ Subagent Spec Review

_Reviewed by: [Pending — to be executed on dedicated branch before kickoff]_

## ✅ Task List

- [ ] **Branch & Spec Review Setup**
  - [ ] Create dedicated branch (`chore/package-json-sanitization`) from `main`
  - [ ] Run independent Subagent Spec Review, open PR, and obtain kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Overrides & Pin Challenge**
  - [x] Test removing/unpinning `@vitest/*` overrides and `vitest` exact pin against Storybook + Vitest type-check & tests
  - [ ] Audit `@modelcontextprotocol/*` overrides and `supergateway` transitive dependency tree against `npm audit` and `npm run test:mcp`
- [ ] **`coi-serviceworker` Node-Module Asset Integration**
  - [ ] Wire `web/public/coi-serviceworker.js` copy from `node_modules/coi-serviceworker` in `web/package.json` (`predev`, `prebuild`, `prestorybook`, `prebuild-storybook`) and update `.gitignore` / `.prettierignore` if generated
- [ ] **Leftover Cleanup, Placement & Audit**
  - [ ] Verify and remove confirmed migration leftovers (`vite-plugin-sitemap`, `axe-playwright`, `ffprobe`, `@vitest/coverage-v8` as approved)
  - [ ] Evaluate `tsx` (`dependencies` ➔ `devDependencies`) and verify `npm pack` / Docker prod build
  - [ ] Apply targeted `npm audit` updates and refresh `package-lock.json`
- [ ] **Documentation, Subagent Reviews & Handover**
  - [ ] Update `CONTRIBUTING.md` (Dependency Management section if Vitest overrides change) and `docs/ARCHITECTURE.md` (COI service worker sourcing)
  - [ ] Run Subagent PR & Security reviews (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] `npm run check` (full lint, format, type-check, CLI, MCP, pack, unit, Web E2E, Storybook light/dark, and visual suites).
- [ ] `npm audit --omit=dev` and `npm audit` clean/documented check.
- [ ] Docker build & `mcp:sse` / CLI smoke test (`docker build` + `npm run test:pack`).

## 🕵️ Subagent PR Review

_Reviewed by: [Pending]_

## 🛡️ Subagent Security Review

_Reviewed by: [Pending]_

## 📝 Change Log

- 2026-12-09: Created standalone spec `specs/pending/package-json-sanitization.md` splitting `package.json` override audits, `coi-serviceworker` node_modules sourcing, unused package cleanup, and `npm audit` work out of Spec #283 per developer review.
