# Contributing Guide

Welcome! This repository uses **Spec-Driven Development (SDD)** to maintain a clear roadmap and assist human developers and AI agents in understanding project state.

---

## 🧭 Project Navigation

<a id="project-navigation"></a>

Key project documentation and resources:

- **[README.md](./README.md)**: User instructions, installation options, CLI quick start, and Web Studio overview.
- **[AGENTS.md](./AGENTS.md)**: AI Agent protocols, Spec-Driven Development instructions, branching mandates, and checklist discipline.
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)**: Technical architecture deep-dive, WebCodecs engine details, and the "Bake & Clean" frame rendering algorithm.
- **[docs/SECURITY.md](./docs/SECURITY.md)**: Security and sandboxing standards, subprocess rules, temp file handling, and type guard validation.
- **[docs/CLI.md](./docs/CLI.md)**: Detailed CLI options, arguments, input formats, and batch automation examples.
- **[docs/MCP.md](./docs/MCP.md)**: Model Context Protocol setup, LLM configuration, JSON-RPC tool schemas, and HuggingFace Space interactive demo.
- **[docs/ANALYTICS.md](./docs/ANALYTICS.md)**: Umami Telemetry event tracking schema and domain helpers.
- **[specs/pending/](./specs/pending/)**: Active feature specifications and roadmap task lists.
- **[specs/completed/](./specs/completed/)**: Historical record of completed features and architectural decisions.

---

## 🔒 Coding & Security Standards

<a id="coding--security-standards"></a>
<a id="security--sandboxing-standards"></a>
<a id="-security--sandboxing-standards"></a>

### 🎨 Style Guidelines

- **No Inline Styles**: Inline styles (`style={{ ... }}`) are prohibited in production components to maintain design consistency and maintainability. Always use CSS modules (`*.module.scss` or `*.scss`). Inline styles are only permitted in Storybook decorators for layout previewing.
- **SASS Breakpoints & Theme Variables**: Use pre-defined design tokens in `web/src/styles/` for colors, typography, and responsive media queries.

### 🧩 Component Architecture & Single Responsibility

- **Single-Concern Components**: Keep React components focused on a single, clear responsibility. Do not embed reusable interactive mechanics (such as carousels, modals, dropdowns, buttons, or format previews) directly inside container or page-level views (`LandingView`, `Studio`, `SeoContent`).
- **Dedicated Component Bundles**: Extract each standalone UI component into its own directory or module (`web/src/components/<ComponentName>/`) with its dedicated stylesheet (`<ComponentName>.scss`), unit tests (`<ComponentName>.test.tsx`), and Storybook stories (`<ComponentName>.stories.tsx`).

<a id="interface--optionality-discipline"></a>

### 📐 Interface & Optionality Discipline

Carefully decide what should be required versus optional in constructors, helpers, and configuration interfaces:

- **Keep Contract Bounds & Invariants Required**: Make SLAs, timeouts, safety limits, geometry/compositing invariants, and core dependencies non-optional parameters when callers must own them, rather than hiding assumptions behind `?:` and silent default fallbacks (`?? DEFAULT_...`).
- **Never Use `?:` to Avoid Updating Internal Call Sites (Nor Redundant Consumer Fallbacks)**: When extending an internal interface, helper, or component prop, **update all internal callers and tests explicitly** rather than adding `?:` + `??` defaults to keep existing call sites untouched. Likewise, do not add `??`, `?.`, or `= DEFAULT` fallbacks at consumers for fields that are already required by the contract (including non-optional array returns).
- **Return Empty Collections (`[]`), Never `items?: T[]`**: Collection/array fields on return objects must be non-optional and default to `[]` when empty so callers do not need defensive `?.` chaining.
- **Avoid Speculative Config Bags**: Do not expose internal constants or unused tuning knobs as optional `options?: { ... }` properties on production helpers when only one value is ever needed; keep fixed limits as internal constants until a real caller needs to vary them (test-data factories such as `web/src/test/fixtures.ts` may still accept `Partial<T>` overrides for concise per-test variations).
- **Reserve Optionality for Genuine Defaults & Test Seams**: Use `?:` only when omitting the value is a valid, deliberate runtime default in the public API, or for narrow dependency-injection hooks needed by unit tests (such as `execFileFn?: ExecFileFn`).

<a id="scope-proportionality-dry--yagni"></a>

### ✂️ Scope Proportionality, DRY & YAGNI

- **Respect Existing Invariants Before Adding Defenses**: Before adding overflow-splitting loops, duplicate bounds checks, or fallback code paths, check whether existing system caps (`MAX_DURATION_SECONDS`, `MAX_CANVAS_DIMENSION`, `MAX_TOTAL_FRAMES`, upstream validators) already make the branch unreachable. Do not write speculative code for impossible states.
- **Separate Trust Boundaries from Internal Helpers**: Apply strict untrusted-input parsing and adversarial validation at ingress boundaries (user uploads, CLI/MCP arguments, archives, external SVGs/Lottie). Do not turn internal output muxers or test-inspection helpers into full untrusted-input validators when they only inspect trusted/self-produced buffers.
- **Share Cross-Surface Math in `shared/`**: Whenever CLI/MCP and Web Studio share a formula or invariant (for example `shared/dimensionUtils.ts` or `shared/formatCapabilities.ts` covering dimensions, frame timestamps, hold poses, and format capabilities), extract one pure helper in `shared/` rather than duplicating calculations in `src/` and `web/src/`.
- **Keep Tests Proportional & Concise**: Prefer small shared fixture helpers over large multi-class synthetic mock harnesses or bloated negative-case permutations on internal helpers.

### 🛡️ Security & Sandboxing Standards

To preserve architectural safety across pull requests, all contributions must adhere strictly to the security rules in **[docs/SECURITY.md](./docs/SECURITY.md)**:

1. **Subprocess Invocations**: Always use `execFileSync` with argument arrays. Never concatenate user input or file parameters into shell command strings.
   ```typescript
   // ✅ Good: Safe array invocation
   execFileSync('ffmpeg', ['-i', inputPath, outputPath]);

   // ❌ Bad: Shell string concatenation (command injection risk)
   execSync(`ffmpeg -i ${inputPath} ${outputPath}`);
   ```
2. **Subprocess Data Validation**: Always validate machine outputs (e.g. `--json` CLI flags) using explicit runtime type guards before dereferencing properties.
   ```typescript
   if (!isLoggerJsonOutput(parsedData)) {
     throw new Error('Invalid subprocess JSON schema output');
   }
   ```
3. **Temp Directory Cleanup**: Ephemeral temp directories must be created using `fs.mkdtempSync` and purged inside a `finally` block to prevent leftover artifacts.
   ```typescript
   const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svg-to-video-'));
   try {
     // Operations...
   } finally {
     fs.rmSync(tmpDir, { recursive: true, force: true });
   }
   ```
4. **Browser & Context Lifecycles**: Ensure Puppeteer browser instances and page contexts are explicitly closed (`PuppeteerDriver.close()` / `browser.close()` with bounded `SIGKILL` fallback) across all success, error, and early-exit execution paths.

### 🧪 Test Fixtures & Inline Payload Standard

<a id="test-fixtures--inline-payload-standard"></a>

To keep test suites maintainable, avoid duplicate markup, and ensure realistic input coverage across Node, browser, and Storybook runners, all contributors (human and AI) must follow this standard:

- **Store Multi-Line & File-Based Inputs Under `tests/fixtures/`**:
  - Migrate any **multi-line (`>= 3` formatted lines)** SVG or standalone Lottie (`.json`, `.lottie`, `.tgs`) payload, any Storybook story (`*.stories.tsx`) visual/nontrivial SVG or Lottie input, and any static input file used in CLI, MCP, or Playwright E2E tests (including inert XSS/SSRF security-boundary fixtures) into `tests/fixtures/` instead of embedding them inline or writing temporary files with `fs.writeFileSync`.
  - Format new `.json` fixtures with Prettier so `npm run check:fast` passes.
- **Loading Conventions by Test Runtime**:
  - **Node unit tests & CLI/MCP/Playwright E2E (`shared/`, `src/`, `tests/`, `web/tests/`)**: Always use the shared CWD-independent fixture helpers in `tests/helpers/fixtures.ts` (`getFixturePath()`, `readTextFixture()`, `readJsonFixture()`)—also re-exported alongside `getTestPaths()` from `tests/helpers/e2e.ts`. Never duplicate `FIXTURES_DIR` constants, local `read*Fixture()` helpers, `fs.readFileSync` path computations, or `process.cwd()` lookups in individual test files.
  - **Web Studio unit, visual & Storybook tests (`web/src/**/*.test.*`, `*.spec.*`, `*.stories.*`)**: Import text fixtures via Vite `?raw` imports using the `@fixtures/*` alias (e.g., `import sampleSvg from '@fixtures/smil-basic.svg?raw'`). Never use `node:fs`/`node:path` in `web/src/**` tests, and never import `@fixtures/*` or `tests/fixtures/**` in production runtime files (blocked by `no-restricted-imports`/`no-restricted-syntax` in ESLint, `config.resolve.alias['@fixtures'] = false` in `web/next.config.js`, and excluded from npm tarballs).
- **JavaScript / TypeScript Object Fixture Factories & DRY Test Helpers**:
  - Use typed factory builders (`make<Type>(overrides?: Partial<T>)`) in `web/src/test/fixtures.ts` (for shared Web Studio domain objects such as `makeEncoderOptions()`, `makeDiscoveredFormat()`, `makeRenderSettings()`, `makeSvgSource()`, and `makeTestFile()`) instead of repeating multi-field object literals across unit or component tests.
  - Extract local `render<Component>()` / `upload<Component>File()` / mock-page / request-dispatch / CLI-render helpers whenever multiple tests in a suite share setup, subprocess invocation, or DOM event boilerplate, and synthesize capability-driven formats via `makeDiscoveredFormat()` when testing format-agnostic UI behavior rather than hardcoding real format IDs.
  - Keep `web/src/test/fixtures.ts` strictly restricted to test and Storybook files (enforced by `no-restricted-imports` / `no-restricted-syntax` in `web/eslint.config.js`).
- **Test File Size, 1-to-1 Module Scope & Decomposition**:
  - Co-locate unit tests 1-to-1 with the module under test (e.g., `renderer.test.ts` for `renderer.ts`, `scriptBuilder.test.ts` for `scriptBuilder.ts`) rather than piling unrelated module tests into an orchestrator's test file.
  - Keep individual test files concise (target `<= ~800` lines); exceeding `~1,000` lines is an architectural signal to audit for missing DRY helpers/fixture builders, redundant test cases, or a source module handling too many concerns that should be split.
- **Permitted Inline Exceptions**:
  1. **Minimal 1-line stubs** (`<= 120` chars, single line, e.g., `'<svg/>'`, `'<svg width="10" height="10"/>'`, `'{"w":100,"h":100}'`, `'{bad json'`).
  2. **Single-line parser/dimension/attribute micro-probes** (`<= 200` chars, single line, mapping 1:1 to a unit test assertion).
  3. **Dynamically generated stress, fuzz, or anti-amplification payloads** (`repeat()`, programmatic loops, dynamic `zipSync` entry-limit builders).
  4. **Programmatic single-field negative/security mutations** constructed via spread (`{ ...base, ... }`) from a fixture-loaded base object.
  5. **Non-file inline DSL/snippet inputs** where no standalone input file format applies (e.g., raw CSS snippets, synthetic Markdown AST snippets, binary header byte arrays, or invalid non-SVG XML fragments).

---

## 🔄 Development Workflows

<a id="development-workflows"></a>

### 🚦 Type Safety & Commit Hooks

To prevent breaking changes, the project uses **Husky** and **lint-staged** to enforce type safety and formatting:

- **Pre-commit Hook**: The `.husky/pre-commit` hook automatically executes `npm run type-check` (checking root TypeScript and web workspace) alongside linting and formatting. Commits will fail if `tsc` detects any errors.
- **Manual Verification**: Run `npm run check:fast` to validate types, linting, and formatting locally before staging files.

### 🤖 Starting with an AI Agent (Maintainers & Collaborators)

To initiate a new feature or architectural change using an AI agent (such as Antigravity, Claude, or Cursor):

> _"Read AGENTS.md and start a plan for GitHub Issue #XX"_

Larger features and architectural changes follow the [Spec-Driven Development (SDD) Protocol](#spec-driven-development-protocol), while small, self-contained fixes can use the [External Contributors & Small-Change Fast Path](#external-contributor-fast-path).

### 📦 Dependency Management (Vitest & Storybook)

This project requires strict version alignment between **Storybook** and **Vitest** to avoid `Mock` type mismatches.

- **The Problem**: Storybook's `composeStories` often pulls in an internal version of `@vitest/spy` that can conflict with the project's direct Vitest dependency, causing `"Type 'Mock' is not assignable"` compiler errors.
- **The Solution**: We enforce unified package versions using root `package.json` `overrides`:
  ```json
  "overrides": {
    "vitest": "$vitest",
    "@vitest/spy": "$vitest",
    "@vitest/expect": "$vitest"
  }
  ```
- **Upgrades**: When updating Storybook or Vitest, ensure all `@vitest/*` override entries match. Run `rm -rf node_modules package-lock.json && npm install` to reset lockfile resolution.

### ⚖️ Third-Party Dependencies & License Compliance

Whenever adding, updating, or removing **npm packages** (`package.json`, `web/package.json`) or **Docker base images / binaries / `apt` packages** (`Dockerfile`):

- **Runtime vs. Dev Placement**: Ensure every package imported at runtime by `src/` or `shared/` is declared in `dependencies` or `optionalDependencies` (never `devDependencies`). Run `npm run test:pack` to verify clean `--omit=dev` tarball installs and AST import coverage.
- **License Compatibility & Notices**: Audit third-party licenses against the repository's **MIT** license (`LICENSE`). If a runtime/optional dependency or Docker layer introduces copyleft binaries or notice requirements, update [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md), [README.md](./README.md#license) (`## 📜 License`), and `Dockerfile` (`org.opencontainers.image.licenses` and bundled license files in `/app/`).

---

## 🛠 Commands & Testing Strategy

<a id="commands--testing-strategy"></a>

### 📜 CLI & Web Development Commands

#### Project-wide Orchestration (Run from Root)

| Command                     | Description                                                                     |
| :-------------------------- | :------------------------------------------------------------------------------ |
| `npm run check`             | Runs full verification suite (lint, format, type-check, unit & e2e tests).      |
| `npm run check:fast`        | Runs fast validation checks only (lint, format, type-check, validate:surfaces). |
| `npm run build`             | Compiles CLI TypeScript source into ES Modules in `dist/`.                      |
| `npm run fix`               | Auto-fixes linting and formatting issues across all packages.                   |
| `npm run lint`              | Lints CLI and Web Studio code.                                                  |
| `npm run lint:fix`          | Fixes linting errors across CLI and Web Studio.                                 |
| `npm run format`            | Checks formatting compliance using Prettier.                                    |
| `npm run format:fix`        | Formats files with Prettier.                                                    |
| `npm run test`              | Runs all unit, integration, visual regression, and package snapshot tests.      |
| `npm run cli`               | Runs CLI TypeScript source directly (`tsx src/index.ts`).                       |
| `npm run mcp`               | Runs MCP Stdio server TypeScript source directly (`tsx src/mcp.ts`).            |
| `npm run mcp:sse`           | Runs MCP SSE server via `supergateway` wrapper on port 8080.                    |
| `npm run start:cli`         | Runs compiled CLI production build (`node dist/src/index.js`).                  |
| `npm run start:mcp:sse`     | Runs compiled MCP SSE production server via `supergateway` on port 8080.        |
| `npm run start:mcp`         | Runs compiled MCP Stdio production server (`node dist/src/mcp.js`).             |
| `npm run test:cli`          | Runs CLI integration test suites (`tests/cli*.spec.ts`).                        |
| `npm run test:mcp`          | Runs MCP Server integration test suites (`tests/mcp*.spec.ts`).                 |
| `npm run test:pack`         | Validates npm tarball file snapshot (`npm pack --dry-run`).                     |
| `npm run test:unit`         | Runs unit tests with Vitest and Node test runner.                               |
| `npm run type-check`        | Performs TypeScript type checking across root CLI and Web workspace.            |
| `npm run validate:surfaces` | Validates external-surface metadata manifests offline (`docs/data/`).           |

#### Remote vs. Local CLI & MCP Execution

Contributors must distinguish between testing published remote artifacts and building/verifying local code changes:

##### 1. Remote / Published Execution (User Perspective)

```bash
# Test on-demand remote package execution via npx (npmjs registry)
npx -y -p @gehdoc/svg-to-video svg-to-video input.svg 60 ./out-dir

# Test published Docker Hub container execution
docker run --rm --user $(id -u):$(id -g) --shm-size=2gb -v $(pwd):/data:Z gehdoc/svg-to-video /data/input.svg 60 /data/out-dir --format webm
```

##### 2. Local Source & Compiled Execution (Contributor Perspective)

```bash
# 1. Build ES Modules and test local compiled CLI executable
npm run build
node dist/src/index.js tests/fixtures/demo-fixture.svg 60 ./out --format webm

# 2. Fast dev iteration directly from TypeScript source
npx tsx src/index.ts tests/fixtures/demo-fixture.svg 60 ./out --format webm

# 3. Test local compiled MCP server stdio interface
npm run build && node dist/src/mcp.js

# 4. Build and test local Docker image with default entrypoint
docker build -t gehdoc/svg-to-video:local .
docker run --rm --user $(id -u):$(id -g) --shm-size=2gb -v $(pwd):/data:Z gehdoc/svg-to-video:local /data/input.svg 60 /data/out --format gif

# 5. Staging tarball npx execution
npm pack
npx --package ./gehdoc-svg-to-video-X.Y.Z.tgz svg-to-video --version
```

#### Web Studio Development (Run inside `web/` directory)

Navigate to `web/` (`cd web`) to run studio commands:

| Command                      | Description                                                                                                      |
| :--------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                | Starts Web Studio Next.js development server on `http://localhost:3000`.                                         |
| `npm run build`              | Builds Web Studio static export into `web/out` (with base path `/svg-to-video` in production).                   |
| `npm run start`              | Serves Next.js server mode (unsupported with `output: 'export'`; use `serve:static` / `preview:static`).         |
| `npm run serve:static`       | Mounts existing `web/out` under `/svg-to-video/` in a temp dir and serves `http://localhost:3000/svg-to-video/`. |
| `npm run preview:static`     | Builds the production static export (`npm run build`) and serves it locally via `serve:static`.                  |
| `npm run storybook`          | Starts interactive Storybook component workbench.                                                                |
| `npm run build-storybook`    | Builds static Storybook site for GitHub Pages deployment.                                                        |
| `npm run test:demo`          | Records automated demo video using Playwright & Driver.js.                                                       |
| `npm run test:web`           | Runs Web Studio E2E Playwright test suite against local static/dev server.                                       |
| `npm run test:storybook`     | Runs Storybook component interaction tests via Vitest.                                                           |
| `npm run test:visual`        | Runs visual regression tests (pixel snapshot matching).                                                          |
| `npm run test:visual:update` | Updates baseline visual regression screenshot snapshots.                                                         |

> [!NOTE]
> **Base Path & Deployment Configuration**:
>
> - `npm run build -w web` creates a static production build in `web/out` with base path `/svg-to-video` (`next build` runs with `NODE_ENV=production`). To build and test that exact GitHub Pages export locally, run `npm run preview:static -w web` (or `npm run serve:static -w web` if `web/out` is already built), which symlinks `web/out` under `/svg-to-video/` in an ephemeral `os.tmpdir()` directory, runs `serve` on `http://localhost:3000/svg-to-video/`, and removes the temp mount on exit. For automated Playwright E2E tests against `next dev`, run `npm run test:web -w web`.
> - The `basePath` and `assetPrefix` are controlled by `isProd = process.env.NODE_ENV === 'production'` in `web/next.config.js`. The CI deployment workflow runs `next build` in production mode, which automatically sets the correct GitHub Pages sub-path.

### 🧪 Multi-Tiered Testing Strategy

We employ a comprehensive multi-tiered testing strategy (following our [Test Fixtures & Inline Payload Standard](#test-fixtures--inline-payload-standard), including shared JavaScript fixture factories in `web/src/test/fixtures.ts` for DRY domain objects and helpers):

1. **Unit Tests (`*.test.[ts|tsx]`)**: Test standalone utility functions, encoders, and isolated component state logic using Vitest & JSDOM.
   - **Command**: `npm run test:unit`
2. **Visual Regression Tests (`*.spec.[ts|tsx]`)**: Validate component-level rendering and pixel-perfect output against baseline images (`web/src/components/**/__screenshots__/`) in real headless Chromium.
   - **Command**: `npm run test:visual`
   - **Baseline Updates**: Run `npm run test:visual:update -w web` to refresh baseline snapshots after approved UI changes.
3. **CLI Integration Tests (`tests/cli*.spec.ts`)**: Test CLI options (`--format`, `--transparent`, `--duration`, `--fps`), file output creation, FFmpeg pipeline processing, Lottie/dotLottie/TGS inputs, CSP/SSRF guardrails, sandbox flags, and signal cleanup.
   - **Command**: `npm run test:cli`
4. **MCP Server Integration Tests (`tests/mcp*.spec.ts`)**: Validate Model Context Protocol JSON-RPC stdio transport, tool definitions (`render_svg_to_video`, `inspect_svg_animation`), and LLM invocation schemas.
   - **Command**: `npm run test:mcp`
5. **Web Studio E2E Tests (`web/tests/*.spec.ts`)**: End-to-end verification of browser workflows:
   - `rendering-transparency.spec.ts`: Validates alpha channel transparency across WebM, aPNG, and GIF exports.
   - `metadata-integrity.spec.ts`: Validates Title and Comment metadata injection into exported media.
   - **Command**: `npm run test:web -w web`
6. **Storybook Interaction & Accessibility Tests**: Test UI components in isolation across Light and Dark themes:
   ```bash
   # Terminal 1: Start Storybook
   npm run storybook -w web

   # Terminal 2: Run accessibility and interaction suite
   STORYBOOK_THEME=dark npm run test:storybook -w web
   ```

#### ⚡ CLI & MCP E2E Testing Standards

To keep `test:cli` and `test:mcp` fast, deterministic, and Docker-hermetic as new features land:

1. **No `npx` / `npm exec` in Tests or Internal Spawners**: Invoke `.ts` entrypoints via `process.execPath` and `createRequire(import.meta.url).resolve('tsx/cli')` (since `tsx` lives in `dependencies` and survives Docker `npm prune --omit=dev`). Share CLI runner and path helpers in `tests/helpers/cli.ts` (`runCli()`, `CLI_CONCURRENCY`), and route standard CLI calls in `tests/cli*.spec.ts` through `runCli()` so `NODE_ENV: 'test'` and concurrency bounds apply uniformly.
2. **Minimal Frame & Explicit Fast-Format Budget**: Tests that verify flags, dimensions, metadata, or cleanup—rather than WebM/VP9 encoding or long-duration playback—**must** pass an explicit fast format (e.g., `--format mp4` or `--format apng`) and minimal frame counts (`1–5` frames) instead of relying on the default format (`webm` / `libvpx-vp9`) or `24` fps × `1s`. Keep exhaustive invalid-option permutations in unit tests (`*.test.ts`) with only minimal smoke checks in E2E.
3. **Isolated Per-Test Output Directories & Local-Capped Concurrency**: Never write E2E outputs to shared root filenames in `out-dir-test`; assign a unique subdirectory (`path.join(outputDir, '<test-slug>')`) per test, use async `spawn` (never blocking `spawnSync`), and match Playwright's local resource cap (`1` worker when `!process.env.CI`, bounded parallel workers in `CI` within Docker `shm_size: 2gb`).
4. **Performance Verification Gate**: Whenever a PR changes default output formats/encoders or adds E2E tests, measure `time npm run test:cli && time npm run test:mcp` (and run `npm run benchmark:ci` on CI) in the Verification Plan.

### 🎥 Automated Demo Generation

The project features an automated demo recorder that captures the Web Studio UI in action:

- **Script**: `web/tests/demo.spec.ts` uses **Driver.js** to highlight UI elements and perform realistic SVG uploads, parameter tweaks, and video exports.
- **CI/CD Integration**: Automatically runs during GitHub Actions deployment (`.github/workflows/ci.yml`) to keep the top README demo WebP up to date.
- **Local Run**: `npm run test:demo -w web` generates `video.webm` in `web/test-results/`.

### ⚙️ Continuous Integration (CI)

GitHub Actions automatically executes verification pipelines (`.github/workflows/ci.yml`) on every Pull Request and merge to `main`:

- **Build Verification**: Builds Next.js static export (`npm run build -w web`) to verify asset resolution and base path stability (`/svg-to-video/`).
- **Fast Checks**: Validates linting, Prettier formatting, and TypeScript compilation via `npm run check:fast`.
- **E2E & Snapshot Tests**: Executes full CLI integration, MCP tests, visual regression checks, and package snapshot validation (`npm run test:pack`).

#### ⏱️ CI Performance Benchmarking & Duration Comparison

To measure and compare the duration of CI jobs and steps on any branch, PR, or commit against the baseline on `main` (using the GitHub CLI `gh`), run:

```bash
# Compare current git HEAD against average of last 2 runs on main
npm run benchmark:ci

# Compare a specific commit SHA
npm run benchmark:ci -- <commit-sha>

# Compare a specific branch or PR number
npm run benchmark:ci -- feat/my-branch
npm run benchmark:ci -- 256

# Customize base branch and number of comparison runs
npm run benchmark:ci -- <commit-sha> --base main --runs 3
```

The script queries the GitHub Actions API via `gh run view` and generates a structured Markdown comparison table showing total workflow wall-clock duration, per-job times, key step times (e.g. `Setup`, `Build and load Docker image`), and percentage deltas.

---

## 🐳 Docker & Hardening

<a id="docker--hardening"></a>

The application provides an official Docker image (`gehdoc/svg-to-video`) for zero-dependency local execution and headless CI environments.

### Local Docker Commands

```bash
# Build Docker image locally
docker build -t gehdoc/svg-to-video .

# Convert SVG to WebM video using Docker (add :Z to -v for SELinux / Fedora)
docker run --rm --user $(id -u):$(id -g) --shm-size=2gb -v $(pwd):/data:Z gehdoc/svg-to-video /data/input.svg 60 /data/output --format webm

# Convert SVG to transparent GIF using Docker
docker run --rm --user $(id -u):$(id -g) --shm-size=2gb -v $(pwd):/data:Z gehdoc/svg-to-video /data/input.svg 60 /data/output --format gif --transparent
```

### Security & Hardening Architecture

- **Non-Root Execution**: Container runs under the unprivileged `node` user (UID 1000).
- **SELinux & User Permissions**: On SELinux-enabled Linux distributions (Fedora, RHEL, CentOS), mount volumes with `:Z` (e.g. `-v $(pwd):/data:Z`) and pass `--user $(id -u):$(id -g)` to grant the container process access to local host files.
- **Renderer Sandboxing**: The Web Studio rendering engine isolates untrusted SVGs in an iframe using `sandbox="allow-scripts"` with a unique origin (`null`). Communication between parent and renderer uses strict `postMessage` origin checking.
- **Minimal Image Footprint**: Development tools (`specs/`, `AGENTS.md`, `CONTRIBUTING.md`) are excluded via `.dockerignore`.

### Third-Party Licensing & FFmpeg Updates

- **Multi-Stage Digest Pinning**: `Dockerfile` pins `mwader/static-ffmpeg` using a multi-stage `FROM mwader/static-ffmpeg:<tag>@sha256:<digest> AS ffmpeg` stage so `.github/dependabot.yml` (`package-ecosystem: docker`) can open PRs for both digest and version updates while preserving exact binary-to-source traceability. [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) points directly to `Dockerfile` as the single source of truth for the pinned tag and digest, and [.github/actions/setup/action.yml](./.github/actions/setup/action.yml) reads that same `FROM` reference so CI FFmpeg stays aligned with Docker builds without manual edits.
- **Fulfilling a GPLv3 §6(b) Corresponding Source Request for Release `vX.Y.Z`**:
  1. Inspect the pinned FFmpeg image in `Dockerfile` at tag `vX.Y.Z` (`git show vX.Y.Z:Dockerfile | grep static-ffmpeg`) and optionally confirm compile flags via `docker run --rm --entrypoint ffmpeg gehdoc/svg-to-video:X.Y.Z -version`.
  2. Clone `wader/static-ffmpeg` at the matching tag (`git clone --depth 1 --branch <tag> https://github.com/wader/static-ffmpeg.git ffmpeg-corresponding-source`) and create `ffmpeg-corresponding-source/sources/`.
  3. Inside `ffmpeg-corresponding-source/sources/`, download and SHA-256-verify each `*_URL` tarball (including `FFMPEG_URL` from `ffmpeg.org`), clone/check out each git-pinned dependency (`*_URL` + `*_COMMIT` / `*_VERSION`, e.g., `X264_URL` / `X264_VERSION` and `LIBGME_URL` / `LIBGME_COMMIT`) listed in `ffmpeg-corresponding-source/Dockerfile`—excluding optional disabled build-arg targets (`FDK_AAC` unless `--enable-libfdk-aac` appears in `ffmpeg -version`, and `LIBDVDCSS` unless `ENABLE_LIBDVDCSS` was enabled)—and gather the matching Alpine `aports`/upstream source archives for the statically linked `apk` packages (e.g., `fftw-static`, `vo-amrwbenc-static`, `openssl-libs-static`, etc.) pinned by `ALPINE_VERSION`.
  4. Archive the build recipe and sources (`tar -czf ffmpeg-<tag>-corresponding-source.tar.gz ffmpeg-corresponding-source/`) for delivery (consider retaining a backup copy per FFmpeg version to guard against upstream link rot across the 3-year window).

---

## 🌐 Web Studio Deployment & Telemetry

<a id="web-studio-deployment--telemetry"></a>

### 🚀 GitHub Pages Deployment

The Web Studio, Storybook Gallery, and demo assets deploy automatically when changes are pushed to `main`:

- **Web Studio**: [https://gehdoc.github.io/svg-to-video/](https://gehdoc.github.io/svg-to-video/)
- **Storybook Gallery**: [https://gehdoc.github.io/svg-to-video/storybook/](https://gehdoc.github.io/svg-to-video/storybook/)
- **Demo WebP**: [https://gehdoc.github.io/svg-to-video/assets/demo.webp](https://gehdoc.github.io/svg-to-video/assets/demo.webp)
- **Asset pathing**: Next.js uses an environment-aware `basePath: '/svg-to-video'` in `web/next.config.js`.

The workflow assembles these production outputs separately from Next.js build and development caches before publishing them to `gh-pages`.

#### Branch History and Rollback

Each successful deployment publishes `gh-pages` as a single, fresh commit (configured via `single-commit: true` in the deployment action). This prevents old build artifacts, intermediate assets, and Git history from accumulating indefinitely on the deployment branch. Keep source code changes and release tags strictly on `main`, never on `gh-pages`.

The workflow also uploads the assembled Pages site as an artifact named `pages-<commit-sha>`, retained for 7 days.

##### Roll Back

The CI workflow does not automatically redeploy past artifacts. To restore a previous deployment snapshot:

1. Open the GitHub Actions run for the commit you want to restore.
2. Download the `pages-<sha>` artifact.
3. Extract the artifact contents to a clean directory.
4. Deploy the extracted directory to `gh-pages` (e.g., via `git push --force origin HEAD:gh-pages` or through a manual workflow).

##### Refresh Stale Local References

Because each deployment replaces `gh-pages` with a single commit, local clones tracking `gh-pages` will see non-fast-forward updates. Refresh stale local references with:

```bash
git switch main
git fetch origin --prune
git branch -D gh-pages 2>/dev/null || true
git reflog expire --expire=now --all
git gc --prune=now
```

### 📊 Analytics (Umami Telemetry)

The Web Studio uses cookie-less [Umami Analytics](https://umami.is/) for privacy-friendly telemetry. See **[docs/ANALYTICS.md](./docs/ANALYTICS.md)** for full event definitions.

> [!IMPORTANT]
> **Tracking Mandate**: Any new primary call-to-action button, export trigger, or major navigation flow **must** include telemetry events using domain helpers.

- **Programmatic Tracking**:
  ```typescript
  // Generic tracking helper (web/src/utils/analytics.ts)
  import { trackEvent } from '../utils/analytics';
  trackEvent('my-custom-event', { property: 'value' });

  // Domain tracking helpers (web/src/utils/tracking/ & @shared/rendererTracking)
  import { trackFileLoad } from '../utils/tracking/fileTracking';
  import { ConversionTracker } from '@shared/rendererTracking';

  trackFileLoad(
    'drag-and-drop',
    { width: 800, height: 600, isDimensionsDetected: true },
    5,
    'svg'
  );
  const tracker = new ConversionTracker(
    {
      format: 'webm',
      inputFormat: 'svg',
      isTransparent: true,
      captureMethod: 'optimal',
      fps: 60,
      videoDurationSec: 5,
      resolutionPreset: '1080p',
      scale: 1,
      dimensions: { width: 1920, height: 1080, isDimensionsDetected: false },
    },
    trackEvent
  );
  tracker.start();
  tracker.success(300);
  ```
- **Telemetry Safeguards**: The tracker script is disabled on `localhost`, under automated webdrivers (`window.navigator.webdriver`), or on unapproved hostnames.

---

## 📋 Spec-Driven Development (SDD) Protocol

<a id="spec-driven-development-protocol"></a>
<a id="-spec-driven-development-protocol"></a>

### 🧭 Choosing Your Contribution Path (Fast Path vs. SDD)

<a id="external-contributor-fast-path"></a>

To keep small contributions frictionless while protecting architectural quality on larger work, pick the path that matches your change:

| Change Scope                                                                                                                                                                         | Required Process                                                | What You Do                                                                                                                  |
| :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| **Small Fixes & Hardening (Fast Path)**: Isolated bug fixes, CI/workflow checks, test additions, or docs/typo fixes that do **not** alter public contracts, formats, or dependencies | **Direct Fork PR** (no `specs/pending/` file needed)            | Open or reference an issue (optional for typos), branch from `main`, run `npm run check:fast`, and open a PR against `main`. |
| **Features, Architecture & Contract Changes**: New capabilities, input/output formats, CLI/MCP schema changes, UI redesigns, security/sandbox changes, or dependency updates         | **Spec-Driven Development (SDD)** (`specs/pending/` spec first) | Draft a spec from `specs/template.md` in `specs/pending/`, open an initial spec PR (or discuss in the issue) before coding.  |

> [!NOTE]
> **External Contributors vs. Maintainer / Project-Agent Steps**:
> You do **not** need internal AI subagent tooling (`Subagent Spec Review`, `Subagent PR Review`, `Subagent UI/UX Review`, `Subagent Security Review` / `Conversation ID`s) or publish access to contribute. External contributors only complete the engineering changes, relevant tests/`npm run check:fast`, and (for SDD features) the **Objective**, **Technical Strategy**, **Task List**, and **Verification Plan** sections of the spec. Maintainers and project agents handle subagent reviews, version bumps, `specs/completed/` archival, release notes, and external surface syncs (GitHub metadata, Docker Hub, HuggingFace Space, and `gehdoc.github.io`). When filling out `.github/pull_request_template.md`, mark `Spec File` (for fast-path PRs) and maintainer-only fields as `N/A`.

### 🔄 Full SDD Lifecycle (Significant Features & Internal Workflows)

All significant modifications, refactoring tasks, or new features follow this flow:

1. **Create Branch**: `feat/description`, `fix/description`, `docs/description`, `ci/description`, or `chore/description` (or `<type>/XX-description` if linked to GitHub issue `#XX`). External contributors work from a fork of `main`.
2. **Draft Spec**: Copy `specs/template.md` to `specs/pending/[name].md`. Detail the objective, technical strategy, task checkboxes, and verification plan (`🟠 Pending`). External contributors may leave the `Subagent * Review` placeholders empty.
3. **Subagent Spec Review & Spec PR**: Maintainers/project agents run an independent subagent review (`## 🕵️ Subagent Spec Review` — matching Node.js/CLI/MCP, Frontend/WebCodecs, Web UI/UX & Accessibility, Full-Stack/Shared Contracts, DevEx/CI, or split `CLI/Core` & `Web Studio` Security & Sandboxing) before kickoff, auditing `Scope Budget & Non-Goals` and `?:` optionality, categorizing findings (`🔴 Blockers`, `🟡 Recommendations`, `💡 Suggestions`), fixing `🔴 Blockers`, evaluating `🟡 Recommendations` via YAGNI against existing app bounds, and skipping `💡 Suggestions` unless strictly required for the objective (recording triage dispositions in the spec). Commit the initial spec, push, and open a Pull Request (via GitHub UI from a fork or `gh pr create`) for alignment.
4. **Kickoff**: Upon explicit alignment/confirmation ("yes", "go", "approved"), change status to `🔵 In Progress` and implement changes incrementally, ticking off `[x]` checkboxes in the spec as tasks are verified.
5. **Documentation, Security & SEO Audit**: Systematically audit and update all public surfaces per the [SEO & Metadata Audit Checklist](#-seo--metadata-audit-checklist).
6. **Subagent PR, UI/UX & Security Reviews and Handover (Maintainers / Project Agents)**: Before requesting human code review:
   - Spawn an independent, fresh-context, read-only PR review subagent on `git diff main` to audit scope alignment (including `Scope Budget & Non-Goals`, `?:` optionality, and `shared/` extraction), memory/resource lifecycles, CSS hygiene, debug logs, and test completeness (`## 🕵️ Subagent PR Review`), resolving `🔴 Action Required` items, evaluating `🟡` items via YAGNI, and skipping `💡` suggestions unless strictly required for the objective.
   - Whenever a spec adds or modifies frontend components, layouts, navigation, styles, or user-facing Web Studio content, spawn an independent, fresh-context, read-only **Senior Frontend UI/UX & Accessibility Designer-Engineer** subagent to inspect rendered desktop & mobile screenshots (light & dark themes) alongside the TSX/SCSS/content diff (`## 🎨 Subagent UI/UX Review`), resolving all `🔴 Action Required` findings before handover, evaluating `🟡` items via YAGNI, and skipping `💡` suggestions unless strictly required for the objective.
   - Whenever changes cross untrusted-input, archive/decompression, file-upload, preview/sample, renderer/sandbox, CSP/header, CLI resource-limit, subprocess, or IPC boundaries (excluding pure internal output muxers or test-only inspection helpers unless they cross a trust boundary), spawn independent, fresh-context, read-only adversarial security reviewer(s) — split by **CLI/Core** and **Web Studio** when both surfaces change — to audit trust boundaries, DoS/OOM caps, CSS/DOM/SSRF vectors, and `docs/SECURITY.md` claims (`## 🛡️ Subagent Security Review`), resolving all `🔴 Critical / High` and `🟠 Medium` findings, evaluating `🟡` items via YAGNI, and skipping `💡` items unless strictly required for the objective before handover.
   - Mark the spec status `🟡 To be reviewed` (keep the file in `specs/pending/`), commit, push the branch, and update the Pull Request description with verification evidence and the PR, UI/UX (if applicable), and Security review verdicts.
   - **PR Review Comment Replies**: Whenever a human reviewer leaves PR comments (check both submitted comments and GraphQL `reviewThreads` for `PENDING` reviews), **reply to every comment individually in its thread** explaining how it was **addressed** (commit SHA + file), **refused** (rationale), or **deferred to another existing GitHub Issue** (issue link).
7. **Post-Approval Archival & Release**: Once the Pull Request is approved on GitHub by the human developer:
   - Bump version across root `package.json` and `web/package.json`, then run `npm install` to synchronize `package-lock.json` per the [Versioning Policy](#-versioning-policy).
   - Update spec status to `🟢 Completed` and move the file from `specs/pending/[name].md` to `specs/completed/[name].md`.
   - Commit the archival and version bump step on the branch (`chore(release): bump version to X.Y.Z and archive spec`) and push to origin.
   - Wait for all remote CI checks to pass (`gh pr checks <PR-number> --watch`) before merging.
   - Compose and post the Release Title and Release Notes as a PR comment following the [Release Title & Note Guidelines](#-release-title--note-guidelines).
   - Merge the Pull Request to `main` (branch deletion is automatic on GitHub).
   - Tag `vX.Y.Z` is pushed to trigger the automated release pipeline, or published via `gh release create`.
   - **External Surfaces Release Sync**: Verify completion of steps 8–11 of the [SEO & Metadata Audit Checklist](#-seo--metadata-audit-checklist) immediately after releasing `vX.Y.Z` (automated via `.github/workflows/release.yml` when secrets are configured, with local `--dry-run` / manual fallback): verify GitHub repository description/URL/topics, Docker Hub Short Description & Overview, HuggingFace Space `README.md` (and any Python wrapper updates), and merge the automated PR opened on `GehDoc/gehdoc.github.io`.

---

## 🔀 Pull Request & Code Guidelines

<a id="pull-request--code-guidelines"></a>
<a id="-pull-request--code-guidelines"></a>
<a id="title--naming-standards-prs--releases"></a>
<a id="-title--naming-standards-prs--releases"></a>

### 🎯 Purpose-Driven Principle ("Why & What", not "How")

All Pull Request titles, git commit messages, and GitHub Release titles must follow the **Purpose-Driven Principle**:

- **Focus on Purpose**: Titles must express the high-level user value, feature capability, or core objective. Avoid internal implementation details or refactor steps ("archeology").
- ✅ **Good (Purpose-Driven)**: `feat(analytics): standardize Umami event tracking & conversion telemetry across Web Studio`
- ❌ **Bad (Implementation Detail)**: `feat(analytics): centralize tracking helper, versioning payload, and domain helpers`

### 🔀 Pull Request Title Format

Follow Conventional Commits: `<type>(<scope>): <purpose-driven title>`

| Type       | Description                                                         | Example                                                                 |
| :--------- | :------------------------------------------------------------------ | :---------------------------------------------------------------------- |
| `feat`     | New user-facing capability or format support.                       | `feat(cli): add animated GIF and aPNG export support`                   |
| `fix`      | Bug fix or correction of unexpected behavior.                       | `fix(renderer): resolve WebCodecs frame drops during high-FPS captures` |
| `docs`     | Documentation, SEO, or specification updates.                       | `docs(analytics): document Umami telemetry schema and domain helpers`   |
| `ci`       | GitHub Actions workflows, CI checks, or Pages pipeline hardening.   | `ci(pages): validate generated demo video outputs with ffprobe`         |
| `refactor` | Code structural changes without altering user-facing functionality. | `refactor(encoders): streamline WebM muxer initialization`              |
| `test`     | Adding or updating test suites and baseline visual snapshots.       | `test(e2e): add alpha channel transparency assertions`                  |
| `chore`    | Maintenance tasks, dependency updates, or build pipeline tweaks.    | `chore(deps): update Vitest and Storybook override dependencies`        |

### 💻 Opening Pull Requests & Review Replies

External contributors can fork the repository, push a branch (`<type>/...`), verify locally with `npm run check:fast`, and open a Pull Request via the GitHub Web UI (marking `Spec File`—if using the fast path—and `Subagent * Review` / `Proposed Release Notes` as `N/A` in `.github/pull_request_template.md`).

Maintainers and project agents create Pull Requests directly from the command line (aligned with `.github/pull_request_template.md`), and update the PR body with `gh pr edit` when handing over for review (`🟡 To be reviewed`):

```bash
gh pr create \
  --title "feat(cli): add animated GIF and aPNG export support" \
  --body "## 🎯 Objective & Spec Link
- **Spec File**: \`specs/pending/99-cli-gif-apng.md\`
- **GitHub Issue**: Fixes #99

Introduces high-fidelity aPNG and optimized GIF export capabilities to the CLI tool."
```

When responding to human review feedback on an open PR, query `reviewThreads` (which covers both submitted and `PENDING` review threads) and reply to **each comment individually** using `addPullRequestReviewThreadReply`, stating whether the point was **addressed**, **refused**, or **deferred to an existing issue**.

---

## 🚀 Release Management & Publishing

<a id="release-management--publishing"></a>
<a id="-release-management--publishing"></a>
<a id="versioning-policy"></a>
<a id="-versioning-policy"></a>

### 🏷 Versioning Policy

To maintain project synchronization, every release or version bump must update the version number in all required files:

1. **Root `package.json`**: The `version` field.
2. **Web `package.json`**: The `version` field (`web/package.json`).
3. **Root `package-lock.json`**: Synchronized by running `npm install`.

**Note:** The MCP Registry Manifest (`mcp.json`) uses placeholder versions (`0.0.0-0`) in source control. Real package versions and Docker tags are injected dynamically by GitHub Actions during the release pipeline, so you do not need to edit `mcp.json` manually during version bumps.

Use `npm version [patch|minor|major]` or update `package.json` and `web/package.json` manually, then run `npm install` to update `package-lock.json` before committing.

### ⏱️ When to Bump (SDD Lifecycle)

<a id="when-to-bump"></a>
<a id="-when-to-bump"></a>

In the Spec-Driven Development cycle, version bumping is performed in **Step 7: Post-Approval Archival & Release**, strictly **after** the human developer approves the Pull Request on GitHub. This avoids version collisions across parallel feature branches and bundles the version bump cleanly with the spec archival and release notes.

<a id="release-title--note-guidelines"></a>
<a id="-release-title--note-guidelines"></a>
<a id="release-note-best-practices"></a>
<a id="-release-note-best-practices"></a>

### 📝 Release Title & Note Guidelines

Releases strictly adhere to the **Purpose-Driven Principle** and **Result-Oriented Focus**:

- **Release Title Format**: `X.Y.Z - [Purpose-Driven Title]` (e.g., `0.22.0 - Standalone CLI Package & Automated Release Pipeline`). Do **NOT** prefix titles with `"Release "`.
- **Result-Oriented Focus**: Focus strictly on end-user value, new capabilities, and final system results. Do **NOT** list internal development commits, refactor steps, or routine test pass tallies (e.g., "10 tests passed", "100% test pass rate"—passing CI is an invariant baseline for merging, not a release feature).
- **Generation & PR Posting Workflow**: Release notes are drafted directly from the active spec's **Objective**, **Task List**, and **Change Log**. Upon human approval of the PR, post the finalized Release Title and Release Notes as a structured comment on the Pull Request (prefixed with `## 🚀 Release vX.Y.Z`). Release notes should **never** be committed as `.md` files in git—the PR comment serves as the canonical source text when publishing the GitHub Release (`gh release create vX.Y.Z`).
- **Release Note Structure**:
  - **Punchline**: A 2-3 sentence summary explaining the primary user value.
  - **Structured Categories** (omit any category if nothing notable or relevant applies):
    - **🚀 New Features**: New user-facing capabilities, CLI options, formats, or UI features.
    - **🛠 Improvements**: Performance, ergonomics, bug fixes, accessibility, or architectural enhancements.
    - **🧪 Testing & Quality** _(Optional)_: Only include major new testing frameworks, harness migrations, or notable test infrastructure additions. Never report routine test pass metrics. Omit entirely if no major test infrastructure changes occurred.
    - **📝 Documentation & SEO** _(Optional)_: Major new public guides, architectural specs, or SEO enhancements. Omit if no significant documentation was added.

> **Example Release Note:**
>
> **0.22.0 - Standalone CLI Package & Automated Release Pipeline**
>
> This release decouples the CLI tool into a lightweight standalone package and establishes an automated release pipeline for npm and Docker Hub.
>
> ### 🚀 New Features
>
> - Added dedicated `svg-to-video` CLI executable distribution on npm.
>
> ### 🛠 Improvements
>
> - Streamlined Puppeteer browser launch configuration for headless environments.

### 🧪 Local Release & Staging Verification

Before triggering a production release tag `vX.Y.Z`, verify the npm package and Docker image locally or in staging environments.

#### 1. npm Package Dry-Run & Local Tarball Staging

- **Package Snapshot Assertion**:

  ```bash
  npm run test:pack
  ```

  Validates that all required runtime files (`dist/`, `skills/`, `README.md`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `package.json`) are included and source/test directories are excluded.

- **Dry-Run Publishing Simulation**:

  ```bash
  npm publish --dry-run
  ```

  Simulates publishing to the official npm registry, outputting the complete package file list, tarball size, and manifest metadata without uploading anything.

- **Local Tarball Installation Testing**:

  ```bash
  # 1. Build TypeScript CLI source and package local tarball
  npm run build
  npm pack # Generates gehdoc-svg-to-video-X.Y.Z.tgz

  # 2. Test execution using npx in a temporary directory
  npx --package ./gehdoc-svg-to-video-X.Y.Z.tgz svg-to-video --help
  npx --package ./gehdoc-svg-to-video-X.Y.Z.tgz svg-to-video-mcp
  ```

- **Staging / Beta Tag Publication (Optional)**:
  To publish a staging release to npm under a non-`latest` dist-tag (such as `beta` or `next`):
  ```bash
  npm publish --tag beta
  ```

#### 2. Docker Local & Staging Verification

- **Local Image Build & Test**:

  ```bash
  # Build Docker image locally
  docker build -t gehdoc/svg-to-video:test .

  # Test container CLI conversion
  docker run --rm --user $(id -u):$(id -g) --shm-size=2gb -v $(pwd):/data:Z gehdoc/svg-to-video:test /data/input.svg 60 /data/output --format webm
  ```

- **Staging Tag & Push (Optional)**:
  To push a staging or candidate image tag to Docker Hub without updating the `latest` tag:
  ```bash
  docker tag gehdoc/svg-to-video:test gehdoc/svg-to-video:beta
  docker push gehdoc/svg-to-video:beta
  ```

<a id="automated-release-pipeline"></a>
<a id="-automated-release-pipeline"></a>

### ⚙️ Automated Release Pipeline

Releases are triggered by pushing a version tag `vX.Y.Z` on the `main` branch. Release notes should **never** be committed as `.md` files in git (see [Release Title & Note Guidelines](#-release-title--note-guidelines)).

#### Publishing Methods

- **GitHub CLI Method**:
  ```bash
  gh release create v0.22.0 \
    --title "0.22.0 - Standalone CLI Package & Automated Release Pipeline" \
    --notes "..."
  ```
- **GitHub Web UI Method**:
  Navigate to GitHub Repository → Releases → **Draft a new release**. Set tag to `vX.Y.Z`, set title to `X.Y.Z - [Purpose-Driven Title]`, paste notes, and publish.

#### Automated Pipeline Execution

Publishing the release tag `vX.Y.Z` automatically triggers `.github/workflows/release.yml`:

1. Verifies tag ancestry against `main` (`git merge-base --is-ancestor`).
2. Runs full validation and package snapshot assertions (`npm run check`).
3. Compiles JS ES Modules (`npm run build`).
4. Publishes package to official npm registry (`npm publish`).
5. Builds and pushes multi-arch Docker image to Docker Hub (`gehdoc/svg-to-video:latest` and `gehdoc/svg-to-video:X.Y.Z`).
6. Injects release version dynamically into `mcp.json` and publishes to the official MCP Registry (`publish-mcp` job).
7. Runs `sync-external-surfaces` (`scripts/sync-external-surfaces.ts --surface all`) to synchronize GitHub repository metadata, Docker Hub overview, HuggingFace Space `README.md`, and open/update the metadata sync PR on `GehDoc/gehdoc.github.io`.

---

## 🔍 Maintaining SEO & Metadata

<a id="maintaining-seo--metadata"></a>
<a id="-maintaining-seo--metadata"></a>

When adding new features or core capabilities, systematically update public-facing metadata for maximum discoverability:

<a id="seo--metadata-audit-checklist"></a>
<a id="-seo--metadata-audit-checklist"></a>

### 📋 SEO & Metadata Audit Checklist

1. **`web/src/app/layout.tsx`**, **`web/src/components/SeoFallback.tsx`**, & **`web/src/utils/constants.ts`**:
   - Centralize all public ecosystem URLs (GitHub, npm, Docker Hub, MCP docs, License) in `web/src/utils/constants.ts` (`ECOSYSTEM_LINKS`), consuming `pkg.repository.url` as the single source of truth.
   - Update `layout.tsx` metadata object using unified DRY constants (`title`, `description`) across standard metadata, Open Graph, and Twitter cards. Import `description` directly from `web/package.json` (`pkg.description`), and derive `url` from `package.json` (`pkg.homepage`).
   - Update structured **JSON-LD** data in `layout.tsx` (enrich `featureList`, `alternateName`, `browserRequirements`, DRY `sameAs` array, and DRY `author` URL derived from `package.json`).
   - Update `web/public/assets/social-preview.svg` and re-rasterize `web/public/assets/social-preview.png` (`1280x640`) whenever the project description, supported formats, or primary surfaces (Web Studio, CLI, MCP) change.
   - Update **`SeoFallback.tsx`** static fallback text and footer links (`ECOSYSTEM_LINKS`) for search engine indexing.
   - Maintain standard AI model context file `web/public/llms.txt` and verify `web/src/app/sitemap.ts` and `web/public/robots.txt` reflect dynamic site routes.
2. **`package.json` (Root & Web)**:
   - Maintain the product description strategy:
     - **Root `package.json`**: Broad ecosystem description referencing all core tools (Web Studio, CLI automation, and Model Context Protocol (MCP) server integration).
     - **Web Workspace `web/package.json`**: Concise, search-snippet-friendly description (25–158 characters) consumed directly by `web/src/app/layout.tsx`, highlighting Web Studio capabilities alongside CLI and MCP availability.
   - Add new relevant search tags to the `keywords` array in root `package.json`.
3. **`docs/FAQ.md`**:
   - Add or update FAQ entries here — **do not hardcode them in the script**. Each entry uses `### Q: <question>` under `## <Category>` (or legacy `## Q: <question>`; see [SEO Data Pipeline in ARCHITECTURE.md](./docs/ARCHITECTURE.md#-seo-data-pipeline)).
   - The script (`web/scripts/generate-seo-data.ts`) parses this file via `unified` + `remark-parse` + `remark-rehype` via `npm run generate:seo` (`predev`/`prebuild`/`pretype-check`/`pretest:*` hooks) into gitignored `web/src/generated/seoDocumentation.json`.
4. **`docs/ANALYTICS.md`**:
   - Audit and update telemetry documentation if any Umami event payloads, tracking methods, properties, or triggers changed.
   - Reference and update inbound traffic UTM guidelines whenever new distribution channels or link placements are introduced.
5. **`docs/data/*.json` & Home Page Format Lists** (`hero.json`, `formats.json`, `playgrounds.json`, `LandingView.tsx`):
   - Landing page `headline` and `tagline` live in `docs/data/hero.json` (intentionally not sourced from `package.json`).
   - Structured format comparisons (validated against `FORMAT_CAPABILITIES`) and playground badge metadata live in `docs/data/formats.json` and `docs/data/playgrounds.json`.
   - **Home Page Format List Sync Reminder**: Whenever output formats are added, removed, or renamed in `shared/formatCapabilities.ts`, always keep **both** `docs/data/formats.json` (the `#formats` comparison table) **and** `web/src/components/LandingView.tsx` (the "Supported Export Formats" pills & alpha capability summary) synchronized, along with matching format color tokens/badge classes in `web/src/index.scss`, `web/src/components/LandingView.scss`, and `web/src/components/SeoContent.scss`.
6. **`mcp.json` (MCP Registry Manifest)**:
   - Update `description` field when project capabilities or MCP tool features change. Ensure the description is strictly under 100 characters and focuses exclusively on describing the features of the MCP server (not the Web Studio or other elements provided by the package) so as not to exceed this limit.
   - Keep placeholder versions `0.0.0-0` intact in source control (`version`, npm `packages[].version`, and `:0.0.0-0` on the OCI identifier) — `tests/mcp.spec.ts` asserts them and `.github/workflows/release.yml` injects the real version dynamically on tag push.
   - Maintain `websiteUrl` (`https://gehdoc.github.io/svg-to-video/`), `icons` assets (`https://gehdoc.github.io/svg-to-video/favicon.svg`), and `repository.id` (`1178356431`).
   - Keep `packages[].environmentVariables` updated whenever new runtime flags or environment variables are introduced (`DO_NOT_TRACK`, `MCP_HOSTED`, `MCP_HOSTED_MAX_RESPONSE_BYTES`, `MCP_MAX_CONCURRENCY`, `MCP_MAX_QUEUE_SIZE`, `MCP_QUEUE_TIMEOUT_MS`, `PUPPETEER_EXECUTABLE_PATH`, `PUPPETEER_ARGS`, `FFMPEG_PATH`). If adding a CLI parameter or environment variable that affects MCP execution, contributors **must** update the corresponding package definitions in `mcp.json`.
   - Ensure `packages` identifiers, transport configurations (`stdio` for npm, `sse` for Docker), and runtime hints reflect published package distributions without adding extra registry metadata fields rejected by `tests/mcp.spec.ts`.
   - Verify changes using `npm run test:mcp`, which enforces automated contract assertions on `mcp.json` schema compliance.
7. **`README.md`**:
   - Audit both the top-level value propositions and feature lists under **"🌟 Why SVG to Video?"** (highlighting user-facing capabilities like rate-control, transparency, formats) and the CLI/web quick start usage blocks and code examples. Ensure links pointing to the Web Studio include UTM tracking parameters (`?utm_source=readme&utm_medium=docs`) per the [Inbound Traffic & UTM Tracking Guidelines in docs/ANALYTICS.md](./docs/ANALYTICS.md#inbound-traffic--utm-tracking-guidelines).
8. **GitHub Repository Metadata** _(automated on `main` & `vX.Y.Z` via `REPO_SETTINGS_TOKEN`)_:
   - Canonical values live in `docs/data/external-surfaces.json` (`github`), validated offline by `npm run validate:surfaces` (inside `npm run check:fast`).
   - `.github/workflows/ci.yml` (`sync-github-metadata` on `main` pushes) and `.github/workflows/release.yml` (`sync-external-surfaces`) sync **Description**, **Website/About** (`?utm_source=github_repo_about`), and **Topics** (`<= 20` cap) using `REPO_SETTINGS_TOKEN` (`Administration: Read and write` on `GehDoc/svg-to-video`), skipping cleanly in forks when unconfigured.
   - Manual fallback: `npx tsx scripts/sync-external-surfaces.ts --surface github` (or `gh repo edit`).
9. **Docker Hub Overview Metadata** _(automated on `vX.Y.Z` via `DOCKER_USERNAME` / `DOCKER_PASSWORD`, with manual fallback)_:
   - Canonical **Short Description** (`<= 100` chars) lives in `docs/data/external-surfaces.json` (`dockerHub.shortDescription`), and the **Overview** Markdown lives in `docs/data/dockerhub-overview.md` (preserving badges, `utm_source=dockerhub&utm_medium=readme`, flags, `--hosted` notes, and the GPLv3 notice linking to `THIRD_PARTY_NOTICES.md`).
   - `release.yml` authenticates via Docker Hub API v2 and `PATCH`es `https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/` when drifted (requires a `Read & Write` Docker Hub PAT; otherwise emits a warning for manual UI update on [hub.docker.com/r/gehdoc/svg-to-video](https://hub.docker.com/r/gehdoc/svg-to-video) after inspecting live `https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/`).
10. **HuggingFace Space README & App** _(README automated on `vX.Y.Z` via `HF_TOKEN`; Python wrapper audited)_:
    - Canonical Space `README.md` (YAML frontmatter + Markdown with `utm_source=huggingface&utm_medium=space`) lives in `docs/data/huggingface-readme.md`.
    - `release.yml` commits `README.md` via HuggingFace Hub API when drifted and inspects live `node_setup.py` / `app.py` against `package.json` (`engines.node`, `name`), warning if the Python wrapper drifted.
    - For any Python-layer changes on [`GehDoc/svg-to-video-mcp`](https://huggingface.co/GehDoc/svg-to-video-mcp) (`app.py`, `ui_builder.py`, `node_setup.py`), fetch live Space files (`https://huggingface.co/api/spaces/GehDoc/svg-to-video-mcp/tree/main`) first and update the Python wrapper manually.
11. **Personal GitHub Pages Portfolio (`GehDoc/gehdoc.github.io`)** _(PR automated on `vX.Y.Z` via `PORTFOLIO_SYNC_TOKEN`)_:
    - Canonical portfolio SEO descriptions (`meta`, `og:description`, `twitter:description`, `keywords`, JSON-LD `#software` `description`, and concise `featuredDescriptionHtml`) live in `docs/data/external-surfaces.json` (`githubPagesProfile`).
    - When drifted, `release.yml` clones `GehDoc/gehdoc.github.io` using `PORTFOLIO_SYNC_TOKEN` (`Contents: Read and write` + `Pull requests: Read and write` on `GehDoc/gehdoc.github.io`), patches `index.html` and `sitemap.xml` (`<lastmod>` updated only when `index.html` changed, preserving `googleccacb5bf30ac42a1.html`), formats with Prettier, and opens or updates a PR (`chore/sync-svg-to-video` ➔ `master`). Review and merge that PR once `gehdoc.github.io` CI passes.

---

### 📑 Markdown Source Contract for SEO Generation

<a id="markdown-source-contract-for-seo-generation"></a>
<a id="-markdown-source-contract-for-seo-generation"></a>

The Web Studio SEO automation section and documentation cards are extracted dynamically at build time into gitignored `web/src/generated/seoDocumentation.json` via `web/scripts/generate-seo-data.ts` (`unified` + `remark-parse` AST). To ensure robust parsing without broken extractions:

1. **Semantic HTML Comment Delimiters**:
   - Extracted sections in `README.md` are bounded by invisible HTML comments, decoupling prose/heading/emoji edits from AST extraction:
     - `<!-- seo:why:start -->` ... `<!-- seo:why:end -->` (feature matrix)
     - `<!-- seo:web-studio-quickstart:start -->` ... `<!-- seo:web-studio-quickstart:end -->` (quick start steps)
     - `<!-- seo:cli:start -->` ... `<!-- seo:cli:end -->` (CLI snippet & command tabs)
     - `<!-- seo:mcp:start -->` ... `<!-- seo:mcp:end -->` (MCP snippet & client prompt)
     - `<!-- seo:playgrounds:start -->` ... `<!-- seo:playgrounds:end -->` (interactive HuggingFace & Glama playground cards, matched by URL against `docs/data/playgrounds.json`)
   - In `docs/FAQ.md`, keep `### Q: <question>` under `## <Category>` (or legacy `## Q: <question>`).

2. **Bullet List Formatting Contracts**:
   - Extracted list items must use bold names/titles followed by a colon and description:
     ```markdown
     - **[Playground Name](https://...)**: Detailed playground description text.
     - **Feature Title**: Feature description with parameters.
     ```
   - Standard bullet markers (`-` or `*`) and flexible indentation are supported natively by the Markdown AST parser.

3. **Fail-Fast Validation & Clean Checkouts**:
   - `web/scripts/generate-seo-data.ts` enforces fail-fast assertions on missing/duplicate delimiters, drifted `docs/data/playgrounds.json` URLs, invalid `docs/data/formats.json` rows, and empty sections.
   - `predev`, `prebuild`, `pretype-check`, and `pretest:*` hooks regenerate `web/src/generated/seoDocumentation.json` automatically; run `npm run prebuild -w web` or `npx vitest run --dir web scripts/generate-seo-data.test.ts` after modifying `README.md`, `docs/FAQ.md`, or `docs/data/*.json`.

---

### 🎯 Analytics & UTM Tracking Guidelines

<a id="analytics--utm-tracking-guidelines"></a>
<a id="-analytics--utm-tracking-guidelines"></a>

When adding or updating links pointing to our web apps/demos (such as `svg-to-video`), always include consistent UTM query parameters so inbound traffic attribution remains accurate in Umami.

To maintain a Single Source of Truth and avoid documentation drift, refer directly to **[`docs/ANALYTICS.md`](./docs/ANALYTICS.md#inbound-traffic--utm-tracking-guidelines)** for the authoritative reference on:

- **Naming Conventions**: Format rules (`snake_case`, platform-agnostic `utm_source=readme`).
- **Standard Values Table**: Approved `utm_source` and optional `utm_medium` tokens by surface (GitHub Pages profile, repo about, sponsors, documentation).
- **Canonical Examples**: Full copy-pasteable URLs for each distribution channel.
