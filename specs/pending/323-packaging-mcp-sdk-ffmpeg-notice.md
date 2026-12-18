# Spec: 323 - Runtime MCP SDK Dependency & Docker FFmpeg GPLv3 Licensing Notice

**GitHub Issue**: [#323](https://github.com/GehDoc/svg-to-video/issues/323)
**Status**: 🟡 To be reviewed

## 🎯 Objective

Ensure `@gehdoc/svg-to-video` declares `@modelcontextprotocol/sdk` as a direct runtime dependency for clean `--omit=dev` CLI/MCP installs (with hermetic tarball verification) and provides explicit third-party GPLv3 licensing notices and source-offer documentation for bundled static FFmpeg binaries in the Docker image and npm package.

## 🛠 Technical Strategy

- **Core Technologies**: npm Packaging (`package.json`, `package-lock.json`), Node.js ESM (`dist/src/mcp.js`), TypeScript AST (`ts.createSourceFile` in `tests/pack.spec.ts`), Node test runner, Docker (`Dockerfile`), GitHub Actions CI (`.github/workflows/ci.yml`).
- **Architecture**: CLI / MCP packaging & Docker distribution compliance.
- **Key Findings & Design Decisions**:
  1. **Direct Runtime MCP SDK Dependency (`package.json` & `package-lock.json`)**:
     - `src/mcp.ts` imports `@modelcontextprotocol/sdk/server/index.js`, `@modelcontextprotocol/sdk/server/stdio.js`, and `@modelcontextprotocol/sdk/types.js` at runtime, and `package.json` exposes `"svg-to-video-mcp": "dist/src/mcp.js"` under `"bin"`.
     - Currently `@modelcontextprotocol/sdk` (`^1.31.1`) sits in `devDependencies` (only working accidentally in flat `node_modules` because `supergateway` in `dependencies` transitively depends on it). Moving `@modelcontextprotocol/sdk` (`^1.31.1`) from `devDependencies` to `dependencies` and regenerating `package-lock.json` via `npm install` guarantees clean standalone/non-hoisted/global installs and isolates runtime resolution from `supergateway` upgrades.
     - Audit confirms no other `src/` or `shared/` runtime imports live in `devDependencies` (`tsx` remains in `dependencies` to preserve existing `mcp` / `mcp:sse` behavior).
  2. **Hermetic `--omit=dev` Tarball & Docker Verification (`tests/pack.spec.ts` & `.github/workflows/ci.yml`)**:
     - Extend `tests/pack.spec.ts` to:
       a. **AST-Based Runtime Import Audit**: Parse all compiled JS files under `dist/src/` and `dist/shared/` using TypeScript's AST parser (`ts.createSourceFile`, already in `devDependencies`) to extract string-literal specifiers from `ImportDeclaration`, `ExportDeclaration`, dynamic `import()`, `require()`, and `require.resolve()` calls. Validate internal `#shared/*` imports against `package.json` `imports` / `dist/shared/`, ignore Node builtins (`specifier.startsWith('node:')` or `module.builtinModules`), normalize package names (handling scoped `@scope/pkg/...` and deep subpaths like `lottie-web/build/player/lottie_light_canvas.min.js`), and assert every external runtime dependency is declared in `package.json` `dependencies` or `optionalDependencies` (and `@modelcontextprotocol/sdk` is in `dependencies`, absent from `devDependencies`).
       b. **Isolated `--omit=dev` Tarball Install & JSON-RPC Smoke Test**:
       - Create an ephemeral temp root (`fs.mkdtempSync`), purged unconditionally in `finally`, with separate `packDir` and `installDir`.
       - Write `{ "name": "pack-smoke-test", "private": true }` to `installDir/package.json` so npm never walks up to parent `node_modules`.
       - Run `npm pack --ignore-scripts --pack-destination <packDir>` (since `npm run test:pack` builds `dist/` beforehand) and locate the `.tgz` by reading `packDir`.
       - Install the `.tgz` into `installDir` via `npm install --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline <tgzPath>` (note: requires either network access or a warm `~/.npm` cache; surface clear diagnostics if offline without cache).
       - Assert `node_modules/.bin/svg-to-video` and `node_modules/.bin/svg-to-video-mcp` (`.cmd` on `win32`) were linked.
       - Execute installed `dist/src/index.js --version` via `process.execPath` and execute installed `dist/src/mcp.js` via `process.execPath` sending newline-delimited JSON-RPC `initialize` + `tools/list` messages over stdio to verify `@modelcontextprotocol/sdk` starts cleanly without `ERR_MODULE_NOT_FOUND` and registers `render_svg_to_video` and `inspect_svg_animation`.
         c. Update `REQUIRED_FILES` and expected tarball file count (`48` ➔ `49`) for `THIRD_PARTY_NOTICES.md`.
     - Extend `.github/workflows/ci.yml` (`docker-integration-tests`) to close the `docker-compose.yml` `.:/app/data:Z` host-`node_modules` blindspot:
       - Run `docker run --rm -i svg-to-video:latest mcp:stdio < /dev/null` (and direct `node /app/dist/src/mcp.js` outside `/app/data`) to verify the pruned `/app/node_modules` starts MCP cleanly without host mounts.
       - Verify `/app/THIRD_PARTY_NOTICES.md` and `/app/THIRD_PARTY_GPL-3.0.txt` exist and are readable as the `node` user inside the image.
  3. **Third-Party GPLv3 FFmpeg Licensing Notice (`THIRD_PARTY_NOTICES.md`, `Dockerfile`, `package.json`, `README.md`)**:
     - **Why Keep GPLv3 FFmpeg vs. LGPL-only Build**: `src/formats/generators/Mp4FormatGenerator.ts`, `MkvFormatGenerator.ts`, and `MovFormatGenerator.ts` explicitly invoke `-c:v libx264` for H.264 output. Because `x264` (`libx264`) is GPL-licensed, LGPL-only FFmpeg builds exclude `libx264` and would break MP4/MKV/MOV exports. Therefore, we retain `mwader/static-ffmpeg:7.1` in `Dockerfile` and `ffmpeg-static` (`optionalDependencies`) in `package.json` while adding clear third-party licensing compliance notices.
     - Add `THIRD_PARTY_NOTICES.md` at the repository root (keeping `LICENSE` untouched as MIT so GitHub license detection remains MIT) documenting:
       - That `@gehdoc/svg-to-video` itself remains MIT-licensed ([LICENSE](./LICENSE)).
       - `mwader/static-ffmpeg:7.1` (`/usr/local/bin/ffmpeg` and `/usr/local/bin/ffprobe` in Docker): licensed under **GPLv3** (`--enable-gpl --enable-version3`, including `libx264`). Includes upstream source/build links (`https://github.com/wader/static-ffmpeg` and `https://ffmpeg.org/download.html`), an explicit **GPLv3 Section 6(b) 3-year written offer** for Corresponding Source via the repository (`https://github.com/GehDoc/svg-to-video`), commands to inspect exact embedded versions/configuration (`ffmpeg -version`, `ffmpeg -buildconf`), and pointer to `/app/THIRD_PARTY_GPL-3.0.txt` / `/usr/share/common-licenses/GPL-3` (and `https://www.gnu.org/licenses/gpl-3.0.txt`).
       - `ffmpeg-static` (`^5.3.0`, npm `optionalDependencies`): `GPL-3.0-or-later` (`https://github.com/eugeneware/ffmpeg-static`), downloading `b6.1.1` static FFmpeg binaries (`johnvansickle.com`, `gyan.dev`, `evermeet.cx`, `osxexperts.net`, `sudo-nautilus`) unless skipped via `FFMPEG_SKIP_DOWNLOAD=true`.
       - Debian base image packages (`node:24-trixie-slim`, `chromium`, `fontconfig`, Noto/Liberation/FreeFont/IPA/WenQuanYi fonts) governed by their respective licenses in `/usr/share/doc/*/copyright`.
     - Update `Dockerfile`:
       - Add OCI license label: `LABEL org.opencontainers.image.licenses="MIT AND GPL-3.0-or-later"`.
       - Copy `THIRD_PARTY_NOTICES.md` alongside `README.md` and `LICENSE` into `/app/`, and copy `/usr/share/common-licenses/GPL-3` to `/app/THIRD_PARTY_GPL-3.0.txt` so the Docker image is self-contained with the full GPLv3 license text.
     - Add `"THIRD_PARTY_NOTICES.md"` to `package.json` `"files"` so npm package consumers also receive the notice.
     - Update `README.md` (`## 📜 License`), `docs/ARCHITECTURE.md` (`package.json` `"files"` list), and `CONTRIBUTING.md` (tarball contents list) to stay synchronized.
- **Security & Trust Boundaries**:
  - `tests/pack.spec.ts` must use `execFileSync` / `spawnSync` with argument arrays (zero interpolated strings), create ephemeral temp directories via `fs.mkdtempSync`, and purge them unconditionally in `finally`.
  - Use `--ignore-scripts` during `npm pack` and isolated `npm install --omit=dev` so postinstall binary downloads (`puppeteer`, `ffmpeg-static`) do not execute during packaging tests.

## 🕵️ Subagent Spec Review

_Reviewed by: Principal DevEx & Packaging Engineer (`64881523-90e5-43f4-b025-61b73ceba621`)_

### 🎯 Architecture & Strategy Assessment

- **Root Cause & Dependency Audit**: Confirmed `@modelcontextprotocol/sdk` (`/server/index.js`, `/server/stdio.js`, `/types.js` in `src/mcp.ts`) is the only non-test `src/` / `shared/` runtime import in `devDependencies`. Currently `package-lock.json` marks `@modelcontextprotocol/sdk@1.32.2` as non-dev solely because `supergateway@4.4.0` transitively depends on it; moving it to `dependencies` prevents future `supergateway` upgrades from breaking `svg-to-video-mcp` and fixes clean non-hoisted installs.
- **Docker CI Blindspot Explained**: `docker-compose.yml` mounts `.:/app/data:Z` and CI runs `docker compose run -w /app/data --entrypoint "npm" svg-to-video run test:mcp`, so `tests/mcp.spec.ts` resolved host `node_modules` (containing `devDependencies`) instead of the container's pruned `/app/node_modules`.
- **Licensing Strategy**: Retaining `mwader/static-ffmpeg:7.1` (GPLv3, `libx264`) and `ffmpeg-static` (`GPL-3.0-or-later`) while adding `THIRD_PARTY_NOTICES.md` is sound because MP4, opaque MKV, and opaque MOV generators explicitly require `-c:v libx264`.

### 🔍 Identified Blindspots & Recommendations

- **🔴 Blockers**: None.
- **🟡 Recommendations**:
  1. **AST-Based Import Scanner (`tests/pack.spec.ts`)**: Use TypeScript's `ts.createSourceFile` over `dist/src/**/*.js` and `dist/shared/**/*.js` rather than regexes to handle `#shared/*` subpath imports (`pkg.imports`), `node:*` and bare builtins (`module.builtinModules`), scoped/deep specifiers (`@modelcontextprotocol/sdk/...`, `lottie-web/build/player/...`), `require()` / `require.resolve()`, and HTML template/comment literals. _(Addressed in Technical Strategy & Task List.)_
  2. **Isolated `--omit=dev` Tarball Install & JSON-RPC Smoke Test**: Use dedicated `packDir` + `installDir` with `{ "name": "pack-smoke-test", "private": true }`, `npm pack --ignore-scripts --pack-destination`, `npm install --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline`, assert `.bin` links (`svg-to-video` and `svg-to-video-mcp`), and verify `mcp.js` handles JSON-RPC `initialize` + `tools/list`. Document cold-cache offline limitations clearly. _(Addressed in Technical Strategy & Task List.)_
  3. **Self-Contained GPLv3 Text & Section 6(b) Offer**: Explicitly copy `/usr/share/common-licenses/GPL-3` to `/app/THIRD_PARTY_GPL-3.0.txt` in `Dockerfile`, keep root free of a second `LICENSE*` file, include an explicit GPLv3 Section 6(b) 3-year written offer + `ffmpeg -version` / `ffmpeg -buildconf` inspection commands and `FFMPEG_SKIP_DOWNLOAD=true` notes in `THIRD_PARTY_NOTICES.md`. _(Addressed in Technical Strategy & Task List.)_
  4. **Docker CI `mcp:stdio` & Notice Checks**: Test `docker run --rm -i svg-to-video:latest mcp:stdio < /dev/null` and verify `/app/THIRD_PARTY_NOTICES.md` and `/app/THIRD_PARTY_GPL-3.0.txt` readability as `node` user in `.github/workflows/ci.yml`. _(Addressed in Technical Strategy & Task List.)_
  5. **Docs Package File List Sync**: Update `docs/ARCHITECTURE.md` (currently quotes `"files": ["dist/", "skills/", "README.md", "LICENSE"]`) and `CONTRIBUTING.md` (`dist/, skills/, README.md, LICENSE, package.json`) once `THIRD_PARTY_NOTICES.md` is added to `"files"`. _(Addressed in Task List.)_
- **💡 Suggestions**:
  - Use a Purpose-Driven PR title (`fix(packaging): declare MCP SDK runtime dependency and document FFmpeg GPLv3 notices`).
  - Keep `tsx` untouched in `dependencies` to avoid expanding scope beyond Issue #323.
  - Add `org.opencontainers.image.licenses="MIT AND GPL-3.0-or-later"` in `Dockerfile`.

### 🚦 Verdict

- **🟡 Approved with Recommendations** — All recommendations have been incorporated into the Technical Strategy and Task List above prior to developer kickoff.

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **Runtime MCP Dependency Fix**
  - [x] Move `@modelcontextprotocol/sdk` (`^1.31.1`) from `devDependencies` to `dependencies` in `package.json`
  - [x] Refresh `package-lock.json` via `npm install` (verify clean lockfile diff)
- [x] **Third-Party GPLv3 Licensing Notices**
  - [x] Create `THIRD_PARTY_NOTICES.md` covering `mwader/static-ffmpeg:7.1` (GPLv3, `libx264`, source URLs, `ffmpeg -version`/`-buildconf` inspection, GPLv3 Section 6(b) 3-year written offer), `ffmpeg-static` (`GPL-3.0-or-later`, `b6.1.1`, `FFMPEG_SKIP_DOWNLOAD=true`), and Debian image packages
  - [x] Update `Dockerfile` to add `org.opencontainers.image.licenses="MIT AND GPL-3.0-or-later"`, copy `THIRD_PARTY_NOTICES.md` into `/app/`, and copy `/usr/share/common-licenses/GPL-3` to `/app/THIRD_PARTY_GPL-3.0.txt`
  - [x] Include `"THIRD_PARTY_NOTICES.md"` in `package.json` `"files"`
  - [x] Update `README.md` (`## 📜 License`) to document MIT project license vs. third-party GPLv3 FFmpeg binaries and link `THIRD_PARTY_NOTICES.md`
- [x] **Hermetic Verification (`tests/pack.spec.ts` & CI)**
  - [x] Update `tests/pack.spec.ts` `REQUIRED_FILES` and file count (`49`) for `THIRD_PARTY_NOTICES.md`
  - [x] Add AST-based runtime import audit (`ts.createSourceFile` over `dist/src/` and `dist/shared/`) in `tests/pack.spec.ts` verifying all external runtime imports are in `dependencies` / `optionalDependencies` and `#shared/*` resolves cleanly
  - [x] Add hermetic isolated temp-dir `npm pack` + `npm install --omit=dev --ignore-scripts --no-audit --no-fund --prefer-offline` test in `tests/pack.spec.ts` asserting `.bin` links (`svg-to-video`, `svg-to-video-mcp`) and verifying `dist/src/index.js --version` and `dist/src/mcp.js` JSON-RPC `initialize` + `tools/list` startup with `finally` cleanup
  - [x] Add direct pruned-container `mcp:stdio` and `/app/THIRD_PARTY_NOTICES.md` + `/app/THIRD_PARTY_GPL-3.0.txt` verification steps in `.github/workflows/ci.yml` (`docker-integration-tests`)
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Update `docs/ARCHITECTURE.md` and `CONTRIBUTING.md` package file lists to include `THIRD_PARTY_NOTICES.md`
  - [x] Audit `docs/SECURITY.md`, `docs/CLI.md`, `docs/MCP.md` for consistency
  - [x] Verify `mcp.json` still passes `npm run test:mcp`
- [x] **Subagent PR & Security Reviews and Review Handover**
  - [x] Complete independent subagent PR review below (`git diff main`)
  - [x] Complete independent adversarial security review if needed / confirm no runtime surface regressions
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] `npm run test:pack` (passes tarball payload check, AST runtime import audit, and isolated `--omit=dev` tarball install + `svg-to-video-mcp` JSON-RPC startup smoke test)
- [x] `npm run test:mcp` and `npm run test:unit`
- [x] `npm run check:fast` (`lint`, `format`, `type-check`)
- [x] Docker verification (`docker build` + `docker run --rm -i svg-to-video:latest mcp:stdio < /dev/null` if Docker is available locally, and full CI `docker-integration-tests` on GitHub PR)

## 🕵️ Subagent PR Review

_Reviewed by: Principal DevEx & Packaging Engineer (`62bf9294-7f18-429b-a4e0-b3f4bd58a824`)_

### 🎯 Scope & Diff Verification

- Verified `package.json`, `package-lock.json`, `THIRD_PARTY_NOTICES.md`, `Dockerfile`, `.github/workflows/ci.yml`, `tests/pack.spec.ts`, `docs/ARCHITECTURE.md`, `CONTRIBUTING.md`, and `README.md` match the approved spec with zero stray edits or lockfile churn (initial accidental `README.md` Sponsor badge removal was caught and restored, and re-verified clean).

### 🛡️ Runtime Safety, Memory & Security

- `tests/pack.spec.ts` invokes `execFileSync` / `spawnSync` with argument arrays (`runNpm` prefers `process.execPath` + `process.env.npm_execpath` to avoid `shell: true`), enforces `--ignore-scripts` on `npm pack` and `npm install --omit=dev`, sets `DO_NOT_TRACK: '1'` on the smoke-test MCP process, and unconditionally cleans up `fs.mkdtempSync` and `await client.close()` in `finally` blocks.
- `Dockerfile` retains `USER node`, adds `org.opencontainers.image.licenses="MIT AND GPL-3.0-or-later"`, and writes world-readable `/app/THIRD_PARTY_NOTICES.md` and `/app/THIRD_PARTY_GPL-3.0.txt`.

### 📝 Documentation, Security & Licensing Audit

- `THIRD_PARTY_NOTICES.md` preserves MIT for `@gehdoc/svg-to-video`, documents `mwader/static-ffmpeg:7.1` (`GPLv3`, `libx264`, upstream links, `ffmpeg -version`/`-buildconf` inspection, and GPLv3 Section 6(b) 3-year written offer), `ffmpeg-static` (`GPL-3.0-or-later`, `FFMPEG_SKIP_DOWNLOAD=true`), and Debian Trixie packages. `docs/ARCHITECTURE.md` and `CONTRIBUTING.md` tarball file lists match `package.json` (`49` files).

### 🔍 Findings

- **🔴 Action Required**: None remaining (restored `README.md` Sponsor badge and re-verified).
- **🟡 Recommendation**: None.
- **💡 Suggestion**: Optional CI JSON-RPC `initialize` probe inside Docker (non-blocking).

### 🚦 Verdict

- **🟢 Ready for Human Review**

## 🛡️ Subagent Security Review

_Reviewed by: N/A — packaging, licensing notices, documentation, and test/CI changes only (no untrusted input parsers, archives, renderers, CSP, CLI resource limits, or MCP sandboxing modified; subprocess array invocation, `--ignore-scripts`, `fs.mkdtempSync` cleanup, and Docker `USER node` file permissions verified in PR Review `62bf9294-7f18-429b-a4e0-b3f4bd58a824`)._

## 📝 Change Log

- _2026-12-18: Initial spec created for GitHub Issue #323 and updated with Principal DevEx & Packaging Engineer subagent review (`64881523-90e5-43f4-b025-61b73ceba621`) recommendations._
- _2026-12-18: Implemented Issue #323 fixes, verified `npm run check:fast`, `npm run test:pack`, `npm run test:unit`, `npm run test:mcp`, and local Docker build/MCP/notice smoke tests, completed Subagent PR Review (`62bf9294-7f18-429b-a4e0-b3f4bd58a824`), and transitioned status to `🟡 To be reviewed`._
