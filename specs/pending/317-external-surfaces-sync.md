# Spec: 317 - Automated External Surfaces & Portfolio Metadata Sync

**GitHub Issue**: [#317](https://github.com/GehDoc/svg-to-video/issues/317)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Establish a validated single source of truth for external surface metadata—GitHub repository settings (`GehDoc/svg-to-video`), Docker Hub overview (`gehdoc/svg-to-video`), HuggingFace Space (`GehDoc/svg-to-video-mcp`), and the personal portfolio (`GehDoc/gehdoc.github.io` / `https://gehdoc.github.io/`)—and automate offline validation in CI plus post-release / main-branch synchronization in GitHub Actions.

## 🛠 Technical Strategy

- **Core Technologies**: Node.js (`fetch` REST APIs, `node:fs`, `node:child_process` `execFileSync`), TypeScript (`tsx`), `prettier`, GitHub Actions (`.github/workflows/ci.yml`, `.github/workflows/release.yml`).
- **Architecture**: Canonical manifests under `docs/data/` validated 100% offline against existing repository single sources of truth (`package.json`, `shared/formatCapabilities.ts`, `mcp.json`, `docs/data/playgrounds.json`, `docs/ANALYTICS.md`, `THIRD_PARTY_NOTICES.md`), consumed by a pure library module (`scripts/externalSurfaces.ts`) and CLI runner (`scripts/sync-external-surfaces.ts`). `scripts/` stays strictly outside `src/` and `shared/` (matching `tsconfig.build.json`) so `tests/pack.spec.ts` (`59`-file tarball snapshot and `--omit=dev` AST checks) remains unaffected.
- **Key Dependencies**: Zero new npm or Docker dependencies added.
- **Single-Source-of-Truth Boundaries & Validation Contract**:
  - **Existing SSoTs (referenced, never duplicated)**:
    - `package.json`: `name`, `version` (`mcp.json`'s `0.0.0-0` placeholder is never treated as the release version), `homepage`, `repository.url`, `engines.node`.
    - `shared/formatCapabilities.ts`: `FORMAT_CAPABILITIES` labels (`MP4`, `WebM`, `GIF`, `aPNG`, `WebP`, `MKV`, `MOV`).
    - `mcp.json`: hosted/concurrency environment variables (`MCP_HOSTED`, `MCP_HOSTED_MAX_RESPONSE_BYTES`, `MCP_MAX_CONCURRENCY`, `MCP_MAX_QUEUE_SIZE`, `MCP_QUEUE_TIMEOUT_MS`).
    - `docs/data/playgrounds.json`: canonical HuggingFace Space URL.
    - `docs/ANALYTICS.md`: canonical UTM query parameters (`utm_source=github_repo_about`, `utm_source=dockerhub&utm_medium=readme`, `utm_source=huggingface&utm_medium=space`).
  - **Canonical External Surface Files (`docs/data/`) & Hard Offline Invariants** (enforced by `npm run validate:surfaces`, wired into `npm run check:fast`):
    1. `docs/data/external-surfaces.json`:
       - `github`: `repository` (`"GehDoc/svg-to-video"`), `description` (`1..350` chars, front-loaded with `Web`, `CLI`, `MCP`, includes all `FORMAT_CAPABILITIES` labels), `homepage` (must equal `${pkg.homepage}?utm_source=github_repo_about`), `topics` (`1..20` unique slugs matching `/^[a-z0-9][a-z0-9-]{0,49}$/`).
       - `dockerHub`: `repository` (`"gehdoc/svg-to-video"`), `shortDescription` (`1..100` chars, includes all `FORMAT_CAPABILITIES` labels), `overviewPath` (`"docs/data/dockerhub-overview.md"`).
       - `huggingFace`: `spaceId` (`"GehDoc/svg-to-video-mcp"`), `readmePath` (`"docs/data/huggingface-readme.md"`).
       - `githubPagesProfile`: `repository` (`"GehDoc/gehdoc.github.io"`), `branch` (`"master"`), `projectUrl` (equals `pkg.homepage`), `metaDescription` (`1..160` chars, person-first + SVG to Video), `ogDescription` (`1..200` chars), `twitterDescription` (`1..200` chars), `keywords` (non-empty), `softwareDescription` (`1..300` chars, includes all `FORMAT_CAPABILITIES` labels), `featuredDescriptionHtml` (visible stripped text `1..270` chars to preserve `1280x800` desktop zero-vertical-scroll layout in `gehdoc.github.io`, includes all `FORMAT_CAPABILITIES` labels).
    2. `docs/data/dockerhub-overview.md`: `<= 25000` bytes, includes `utm_source=dockerhub&utm_medium=readme`, links to `LICENSE` and `THIRD_PARTY_NOTICES.md` (with GPLv3 notice), includes all `FORMAT_CAPABILITIES` labels, and documents `MCP_HOSTED` / concurrency env vars matching `mcp.json`.
    3. `docs/data/huggingface-readme.md`: valid YAML frontmatter (`---` delimited, Prettier-safe) with `short_description` (`1..60` chars), `license: mit`, `sdk: gradio`, `app_file: app.py`, includes `utm_source=huggingface&utm_medium=space`, includes all `FORMAT_CAPABILITIES` labels, and documents concurrency/queue defaults matching `mcp.json`.
- **Interface & Optionality Discipline**:
  - Runtime type guards and adapter interfaces in `scripts/externalSurfaces.ts` strictly follow `CONTRIBUTING.md#interface--optionality-discipline`: required bounds/config parameters, empty collections return `[]`, zero redundant `??`/`?.` consumer fallbacks on internal invariants, and `?:` reserved strictly for dependency-injection test seams (`fetchFn?: typeof fetch`, `execFileSyncFn?: ...`).
- **Surface Sync Mechanics & Idempotency**:
  - **GitHub (`github`)**: Uses `REPO_SETTINGS_TOKEN` (Fine-Grained PAT scoped to `GehDoc/svg-to-video` with `Administration: Read and write`). Reads `GET /repos/GehDoc/svg-to-video` and `GET /repos/GehDoc/svg-to-video/topics`; applies `PATCH /repos/GehDoc/svg-to-video` (`description`, `homepage`) and/or `PUT /repos/GehDoc/svg-to-video/topics` (`names`) only when drifted.
  - **Docker Hub (`dockerhub`)**: Uses `DOCKER_USERNAME` and `DOCKER_PASSWORD` (PAT with `Read & Write` repo scope). Reads `GET https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/` first; if `description` or `full_description` drifted, logs in via `POST https://hub.docker.com/v2/users/login/` and sends `PATCH https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/` (with trailing `/` to avoid `301` auth/method stripping).
  - **HuggingFace Space (`huggingface`)**: Uses `HF_TOKEN` (`Write` access to `GehDoc/svg-to-video-mcp`). Fetches live `README.md` (`raw/main/README.md`) and commits `docs/data/huggingface-readme.md` via `POST https://huggingface.co/api/spaces/GehDoc/svg-to-video-mcp/commit/main` (`application/x-ndjson`) only if drifted. Also performs a read-only check on live `node_setup.py` (`DEFAULT_NODE_VERSION`) and `app.py` (`NPM_PACKAGE`) against `package.json`, emitting `::warning::` (or failing in `--strict`) if Python wrapper code drifted.
  - **Personal GitHub Page (`gh-profile`)**: Uses `PORTFOLIO_SYNC_TOKEN` (Fine-Grained PAT scoped to `GehDoc/gehdoc.github.io` with `Contents: Read and write` and `Pull requests: Read and write`). Clones `https://github.com/GehDoc/gehdoc.github.io.git` into an ephemeral `fs.mkdtempSync` directory (purged in `finally`), configures local git bot identity, resets branch `chore/sync-svg-to-video` cleanly from `origin/master` (`git checkout -B`), and applies deterministic, fail-fast surgical updates (no full-document `jsdom` re-serialization):
    - Updates `content` attributes on `<meta name="description">`, `<meta name="keywords">`, `<meta property="og:description">`, and `<meta name="twitter:description">` (with proper HTML entity escaping).
    - Parses only the `<script type="application/ld+json">` JSON payload, updates `description` on the node with `"@id": "https://gehdoc.github.io/svg-to-video/#software"`, and serializes cleanly.
    - Updates only the inner HTML of `<p class="description">` inside `<section class="project" aria-labelledby="featured-heading">` (failing fast if missing or ambiguous).
    - Updates `<lastmod>` (`YYYY-MM-DD`) inside `<url>` for `<loc>https://gehdoc.github.io/svg-to-video/</loc>` in `sitemap.xml` **only when `index.html` changed**.
    - Formats modified `index.html` / `sitemap.xml` using `svg-to-video`'s local `prettier`, validates JSON-LD `@graph` `@id` integrity and `googleccacb5bf30ac42a1.html` preservation locally (no external `npm ci` inside temp clone; `gehdoc.github.io` PR CI runs `npm run check` + `npm run test:e2e`), skips push if working tree is clean or matches `origin/chore/sync-svg-to-video`, pushes with `--force-with-lease`, and creates or updates the single open PR against `master` (`GET .../pulls?head=GehDoc:chore/sync-svg-to-video&state=open` -> `PATCH` or `POST`).
- **Workflow Triggers, Permissions & Failure Semantics**:
  - **`.github/workflows/ci.yml`**: `lint-and-type-check` runs `npm run check:fast` (which includes offline `npm run validate:surfaces`). Add a separate non-blocking job `sync-github-metadata` (`if: github.event_name == 'push' && github.ref == 'refs/heads/main'`, `needs: [lint-and-type-check]`, explicit job-level `permissions: contents: read`, does not block `deploy-pages`) running `--surface github`.
  - **`.github/workflows/release.yml`**: Add `sync-external-surfaces` job (`needs: [publish-npm, publish-docker, verify-docker-arm64, publish-mcp]`, explicit job-level `permissions: contents: read`, dropping `id-token: write`). Asserts `${GITHUB_REF#refs/tags/v}` equals `package.json` `version`, then runs `--surface all`.
  - **Default vs `--strict` mode**: By default (used in CI & `release.yml`), unconfigured tokens/credentials emit `::notice::` and return `skipped-missing-token` (so forks and partially configured repos never fail); HTTP `401`/`403` PAT-scope errors emit `::warning::` with required scope remediation so post-publish metadata sync does not fail an already-published release. Passing `--strict` fails non-zero on missing credentials or permission errors. `--dry-run` prints a structured per-surface status summary (`in-sync` / `would-update` / `skipped-missing-token`) without mutating any remote surface.
- **Scope Budget & Non-Goals**:
  - **Target files**: `docs/data/external-surfaces.json`, `docs/data/dockerhub-overview.md`, `docs/data/huggingface-readme.md`, `scripts/externalSurfaces.ts`, `scripts/sync-external-surfaces.ts`, `tests/external-surfaces.test.ts`, `package.json`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, `docs/ARCHITECTURE.md`.
  - **Non-Goals**: Direct commits to `GehDoc/gehdoc.github.io` or `GehDoc/svg-to-video-mcp` during this PR; Glama.ai API automation (Glama indexes from GitHub and has no public write API); modifying `web/scripts/generate-seo-data.ts` or Web Studio UI (`web/src/`).
- **Security & Trust Boundaries**:
  - **In-Memory Askpass (Zero Token on Disk)**: `GIT_ASKPASS` helper script contains no secret literal—it reads `SVG_TO_VIDEO_GIT_TOKEN` from an ephemeral child-only environment variable, paired with `GIT_TERMINAL_PROMPT=0`, `GIT_CONFIG_NOSYSTEM=1`, and `-c credential.helper=`. All captured stdout/stderr/errors pass through token redaction.
  - **Subprocess & Temp Dir Hygiene**: `execFileSync` with argument arrays only (zero `execSync` shell concatenation); `fs.mkdtempSync` purged in `finally`.
  - **Runtime Type Guards**: All local JSON files and remote REST JSON responses are validated via explicit type guards before access.

## 🕵️ Subagent Spec Review

_Reviewed by: Principal DevEx & Security Engineer (`cd93be5d-b7fc-490d-b305-7af4a2845876`)_

### 🎯 Architecture & Strategy Assessment

- Evaluated alignment with Issue #317, `AGENTS.md` Directive 8, `CONTRIBUTING.md` SDD/SEO/Optionality rules, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, and `tests/pack.spec.ts` isolation.

### 🔍 Identified Blindspots, Findings & YAGNI Triage

- `🔴 Blocker` **Workflow permissions, fork/PR gating & offline `check:fast` wiring**: Added explicit `permissions: contents: read` overrides on both new CI/release jobs, `if: github.event_name == 'push' && github.ref == 'refs/heads/main'` gating in `ci.yml` (non-blocking for `deploy-pages`), required PAT scopes, explicit non-strict vs `--strict` failure semantics, and mandatory offline `npm run validate:surfaces` inside `check:fast`. — **Adopted**.
- `🔴 Blocker` **Dead `npm run check` branch & missing `gehdoc.github.io` patching/PR-idempotency contract**: Removed dead `when dependencies are installed` external `npm` execution in temp clone; specified surgical meta/JSON-LD/`<p class="description">`/sitemap patching formatted via local `prettier`, `git checkout -B`, tree-diff skip, and `PATCH`-or-`POST` PR idempotency. — **Adopted**.
- `🔴 Blocker` **HuggingFace Space runtime-version drift vs YAGNI**: Removed speculative `expectedNodeVersion` / `expectedNpmPackage` manifest fields; kept `spaceId` + `readmePath` plus lightweight read-only drift check against live `node_setup.py` / `app.py` vs `package.json`. — **Adopted**.
- `🔴 Blocker` **Single-Source-of-Truth boundaries & offline invariants**: Explicitly separated derived SSoT fields (`package.json`, `FORMAT_CAPABILITIES`, `mcp.json`, `playgrounds.json`, `ANALYTICS.md`) from owned manifest fields and specified every length/format/UTM/notice bound. — **Adopted**.
- `🟡 Recommendation` **Harden `GIT_ASKPASS` (no token literal on disk) & redact secrets**: Adopted env-var-backed `GIT_ASKPASS` (`SVG_TO_VIDEO_GIT_TOKEN`), `GIT_TERMINAL_PROMPT=0`, `GIT_CONFIG_NOSYSTEM=1`, `-c credential.helper=`, and output redaction. — **Adopted**.
- `🟡 Recommendation` **Docker Hub trailing `/` & `GET`-before-`PATCH` idempotency**: Adopted. — **Adopted**.
- `🟡 Recommendation` **Align test runner (`node:test`) & `tests/pack.spec.ts` isolation**: Adopted (`tests/external-surfaces.test.ts` using `node:test` + `node:assert/strict`, `scripts/` isolated from `src/`/`shared/`). — **Adopted**.
- `🟡 Recommendation` **Release tag vs `package.json` version guard & Prettier frontmatter check**: Adopted. — **Adopted**.
- `🟡 Recommendation` **`CONTRIBUTING.md` Optionality Discipline & `Automated Pipeline Execution` doc sync**: Adopted. — **Adopted**.
- `💡 Suggestion` **Fetch live Docker Hub / HuggingFace baselines before authoring & add `--dry-run` summary**: Live baselines fetched during discovery and `--dry-run` per-surface summary adopted as directly supporting verification. — **Adopted**.

### 🚦 Verdict

- 🔴 Needs Revision (initial draft) ➔ All 4 `🔴 Blockers` and all applicable `🟡`/`💡` items addressed in revised specification above; ready for kickoff review.

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Canonical External Surfaces Manifests**
  - [x] Create `docs/data/external-surfaces.json` with GitHub repo, Docker Hub, HuggingFace Space, and `gehdoc.github.io` canonical metadata
  - [x] Create `docs/data/dockerhub-overview.md` preserving live structure, badges, UTMs, `--hosted` security notes, and GPLv3 notices
  - [x] Create `docs/data/huggingface-readme.md` preserving live Space YAML frontmatter, UTMs, local vs `--hosted` docs, and env var limits
- [x] **Validation & Sync Engine**
  - [x] Implement `scripts/externalSurfaces.ts` (manifest loader, cross-contract validator, `gehdoc.github.io` surgical HTML/JSON-LD/sitemap patcher, and API/Git sync adapters)
  - [x] Implement `scripts/sync-external-surfaces.ts` CLI (`--validate`, `--surface`, `--dry-run`, `--strict`)
  - [x] Add `validate:surfaces` script in `package.json` and wire into `check:fast`
  - [x] Write unit tests in `tests/external-surfaces.test.ts` (`node:test` + `node:assert/strict`) covering validation bounds, drift detection, idempotent API syncs, missing-token skips, secret redaction, and portfolio patching
- [x] **CI & Release Workflow Automation**
  - [x] Update `.github/workflows/ci.yml` (`check:fast` offline validation + `sync-github-metadata` job on `main` pushes with `permissions: contents: read`)
  - [x] Update `.github/workflows/release.yml` (`sync-external-surfaces` job with `permissions: contents: read` and tag/version guard)
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `AGENTS.md` Directive 8, `CONTRIBUTING.md` (`Automated Pipeline Execution` Step 7 + `SEO & Metadata Audit Checklist` Steps 8–11), and `specs/template.md`
  - [x] Update `docs/ARCHITECTURE.md` SEO/metadata section and audit `docs/SECURITY.md` & `docs/ANALYTICS.md`
  - [x] Verify Prettier formatting preserves `docs/data/huggingface-readme.md` YAML frontmatter
- [x] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [x] Interface & optionality discipline verified (required invariants, `[]` returns, no redundant `??`/`?.`)
  - [x] Scope & YAGNI proportionality verified
  - [x] Verification tests passing cleanly (`npm run check:fast`, `npm run test:unit`, `mcp.json` manifest contract, `generate-seo-data.test.ts`)
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review (`git diff main`)
  - [x] Complete independent adversarial security review (CI/token/askpass/API/git PR trust boundaries)
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release Verification (after tag `vX.Y.Z`)**
  - [ ] Verify automated sync execution on GitHub repo, Docker Hub, HuggingFace Space, and `GehDoc/gehdoc.github.io` PR

## 🧪 Verification Plan

- [x] Offline validation: `npm run validate:surfaces` and `npm run check:fast`
- [x] Unit tests: `npm run test:unit` (including `tests/external-surfaces.test.ts` 14/14 passing with mocked `fetch`, `execFileSync`, real Prettier formatting, and temp-dir portfolio fixtures)
- [x] Package & MCP integrity: `tests/pack.spec.ts` checks 1–4 (`59` files, imports, CLI/MCP smoke), `mcp.json` Manifest Contract check (`tests/mcp.spec.ts`), and `web/scripts/generate-seo-data.test.ts` (`8/8`); note `tests/pack.spec.ts` test 5 (`npm install --omit=dev` tarball install) and Puppeteer Chromium tests in `test:mcp` require live npm registry / non-sandboxed Chromium environment (`CI` verifies full `npm-pack` and `docker-integration-tests`)
- [x] Dry-run check against live public metadata (`npx tsx scripts/sync-external-surfaces.ts --surface all --dry-run`)

## 🕵️ Subagent PR Review

_Reviewed by: Principal DevEx Engineer (`531d9c7f-57c1-4211-9c56-81fb754ec2d7`)_

### 🎯 Scope & Diff Verification

- Strictly matches `Scope Budget & Non-Goals`; `src/`, `shared/`, and `web/` runtime code are untouched (`tests/pack.spec.ts` `59`-file snapshot preserved). Zero debug logs or stray diffs.
- `scripts/externalSurfaces.ts` and `scripts/sync-external-surfaces.ts` adhere to `Interface & Optionality Discipline` (`?:` restricted to DI test seams; `warnings` returns `[]`; zero redundant consumer fallbacks).

### 🛡️ Runtime Safety, Memory & Security

- `GIT_ASKPASS` reads `SVG_TO_VIDEO_GIT_TOKEN` from child env (no token literal on disk), `execFileSync` array invocations only, `mkdtempSync` purged in `finally`, and job-level `permissions: contents: read` enforced in both workflows.

### 📝 Documentation, Security & SEO Audit

- `AGENTS.md`, `CONTRIBUTING.md`, `specs/template.md`, `docs/ARCHITECTURE.md`, and `docs/SECURITY.md` accurately document the four external surfaces, required PAT scopes, and manual fallback paths.

### 🔍 Findings & YAGNI Triage

- `🔴 Action Required` **Prettier fails on `sitemap.xml` without `@prettier/plugin-xml`**: Fixed `syncGitHubPagesProfile` to pass only `['index.html']` to `formatFilesFn` (since `updateSitemapLastmod` replaces only the 10-char ISO date), and removed the `formatFilesFn` stub in `tests/external-surfaces.test.ts` so real Prettier formatting on `index.html` is exercised. — **Adopted**.
- `🟡 Recommendation` **`String.prototype.replace` `$`-pattern expansion hazard**: Switched all four HTML/JSON-LD/XML `.replace()` calls to literal replacer callbacks (`() => ...`). — **Adopted**.
- `🟡 Recommendation` **Update spec task checkboxes before handover**: Ticked all verified `[x]` items prior to `🟡 To be reviewed`. — **Adopted**.
- `💡 Suggestion` **Update `CONTRIBUTING.md` `check:fast` table description**: Updated to `(lint, format, type-check, validate:surfaces)`. — **Adopted**.

### 🚦 Verdict

- 🔴 Action Required (initial pass) ➔ All `🔴`, `🟡`, and `💡` findings resolved and verified; `🟢 Ready for Human Review`.

## 🛡️ Subagent Security Review

_Reviewed by: External Adversarial Security Auditor (`f4cb8395-d0dc-43f8-a961-aadc39d2899f`)_

### 🧭 Trust Boundary & Surface Assessment

- Audited `scripts/externalSurfaces.ts`, `scripts/sync-external-surfaces.ts`, `tests/external-surfaces.test.ts`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `docs/data/*`, and `docs/SECURITY.md` across token isolation, subprocess execution, workflow permissions, REST API calls, and `gehdoc.github.io` PR/HTML/JSON-LD patching.

### 🔍 Security Findings & YAGNI Triage

- `🔴 Critical / High`: None.
- `🟠 Medium` **Cross-surface secret leakage into `prettier` and `git` child environments**: Added `buildSanitizedChildEnv()` stripping `REPO_SETTINGS_TOKEN`, `DOCKER_USERNAME`, `DOCKER_PASSWORD`, `HF_TOKEN`, `PORTFOLIO_SYNC_TOKEN`, and `SVG_TO_VIDEO_GIT_TOKEN` from `defaultFormatPortfolioFiles()` and `runGit()`, injecting `GIT_ASKPASS` + `SVG_TO_VIDEO_GIT_TOKEN` strictly in `runAuthedGit()` (verified in `tests/external-surfaces.test.ts`). — **Adopted**.
- `🟡 Low / Hardening` **`String.prototype.replace` `$`-pattern expansion & JSON-LD `<` escape**: Switched `.replace()` calls to callback functions and escaped `<` as `\u003c` in `updatePortfolioSoftwareJsonLd()` (verified by unit test). — **Adopted**.
- `🟡 Low / Hardening` **Sanitize retained `execFileSync` error fields (`stderr`/`stdout`/`output`)**: Added `throwRedactedGitError()` to scrub secret strings from `message`, `stderr`, `stdout`, and `output` in-place while preserving ESLint `preserve-caught-error` compliance. — **Adopted**.
- `💡 Defense-in-Depth` **Explicit `&base=${profile.branch}` filter on portfolio PR lookup**: Added `&base=${encodeURIComponent(profile.branch)}` to `GET /pulls`. — **Adopted**.
- `💡 Defense-in-Depth` **Extra validation on `docs/data/external-surfaces.json` paths/HTML**: `docs/data/external-surfaces.json` is repository-trusted config checked by `npm run validate:surfaces` and `gehdoc.github.io`'s own `html-validate` + Playwright CI. — **Skipped (YAGNI)**.

### 🚦 Security Verdict

- 🔴 Action Required (initial pass) ➔ All `🟠 Medium` and `🟡 Low / Hardening` findings resolved and verified; `🟢 Approved`.

## 📝 Change Log

- _2027-01-02: Initial spec drafted and revised following Subagent Spec Review (`cd93be5d-b7fc-490d-b305-7af4a2845876`) for Issue #317 and extended external surfaces sync._
- _2027-01-02: Implemented canonical `docs/data/` external-surface manifests, validation/sync engine (`scripts/externalSurfaces.ts`, `scripts/sync-external-surfaces.ts`), unit tests (`tests/external-surfaces.test.ts`), CI/release workflows, and documentation updates; resolved all Subagent PR Review (`531d9c7f-57c1-4211-9c56-81fb754ec2d7`) and Adversarial Security Review (`f4cb8395-d0dc-43f8-a961-aadc39d2899f`) findings._
