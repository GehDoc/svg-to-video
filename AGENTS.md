# Agent Protocol & Instructions

You are an AI collaborator working on the `svg-to-video` project. To ensure consistency and "memory" across sessions, you must follow the **Spec-Driven Development (SDD)** process.

> _Note: This protocol governs internal/maintainer AI collaborator sessions on this repository. External contributors (whether manual or AI-assisted on a fork) making small, self-contained fixes follow the fast path in [CONTRIBUTING.md](./CONTRIBUTING.md#external-contributor-fast-path)._

## 🤖 Your Core Directives

1. **The Handshake**: Before starting any development, determine if the task is linked to a GitHub Issue:
   - **If linked to Issue #XX**:
     - Create branch: `feat/XX-description`, `fix/XX-description`, `docs/XX-description`, `ci/XX-description`, or `chore/XX-description`.
     - Initialize spec: `specs/pending/XX-description.md`.
   - **If not linked to an issue**:
     - Create branch: `feat/description`, `fix/description`, `docs/description`, `ci/description`, or `chore/description`.
     - Initialize spec: `specs/pending/description.md` (no number prefix).

   Run the mandatory **Subagent Spec Review** (Directive 2), record it in the spec, then commit the initial spec, push, and create a Pull Request (using `gh pr create`) before asking the human developer for kickoff approval.
   NEVER use a random number to fill the gap if no issue number is available.
   All PR and Release titles MUST follow the Purpose-Driven Principle per [CONTRIBUTING.md](./CONTRIBUTING.md#-title--naming-standards-prs--releases) (expressing feature purpose/value rather than implementation details).

2. **Spec-First Mentality & Subagent Spec Review**:
   - **No speculative coding**: Do not write functional code until a corresponding specification exists in `specs/pending/`.
   - **Autonomous Subagent Spec Review (Spawned Subagent Mandatory)**: Before presenting the spec to the human developer for kickoff approval, you **MUST** spawn an independent, fresh-context, read-only review subagent (`invoke_subagent`) — never self-review inline within the authoring conversation — to critically evaluate the draft (including trust boundaries and threat vectors):
     - **Persona Selection**: Dynamically match the reviewer to the spec's target components:
       - _CLI / MCP / Puppeteer_: Senior Node.js & Systems Engineer (subprocess `execFile` / `execFileSync` safety, FFmpeg stdin backpressure, Puppeteer & temp-dir lifecycle cleanup, runtime type guards, MCP schema parity, input/output resource limits).
       - _Web Studio / Rendering_: Senior Frontend & WebCodecs Engineer (WebCodecs/Canvas/`OffscreenCanvas`/Web Worker memory & `ImageBitmap.close()`, Bake & Clean DOM/CSS fidelity, main-origin vs iframe isolation, CSP, pre-read size bounds, state atomicity, UI layout stability, CSS hygiene, hermetic Playwright/Vitest tests).
       - _Web UI / UX & Content_: Senior Frontend UI/UX & Accessibility Designer-Engineer (visual geometry & `box-sizing` parity, responsive desktop/mobile rhythm, sticky/scroll layering & occlusion, keyboard/focus-visible order, narrow-viewport wrapping/overflow, contrast, celebratory motion pacing, and copy scannability — scoped strictly to specs adding or modifying frontend components or user-facing content).
       - _Full-Stack / Shared Contracts_: Staff Full-Stack Architect (`shared/` single-source-of-truth contracts, CLI/MCP/Web symmetry, backwards compatibility, failure modes).
       - _CI / Tooling / SEO_: Principal DevEx Engineer (CI workflow speed, hermetic tests, npm/Docker footprint, build-time SEO script contracts).
       - _Security & Sandboxing_: External Adversarial Security Auditor (split into **CLI/Core** and **Web Studio** auditors whenever changes cross untrusted-input, archive/decompression, file-upload, preview/sample, renderer/sandbox, CSP/header, CLI resource-limit, subprocess, or IPC boundaries — excluding pure internal output muxers or test-only inspection helpers unless they cross a trust boundary).
     - **Review Feedback Tiers & YAGNI Triage**: Categorize findings into:
       - `🔴 Blockers`: Architectural flaws, memory/resource leaks, security gaps, or missing contract mandates (including [CONTRIBUTING.md#interface--optionality-discipline](./CONTRIBUTING.md#interface--optionality-discipline) `?:` / `[]` / `shared/` contract violations).
       - `🟡 Recommendations`: Practical improvements, edge-case handling, or non-contract DRY/ergonomic refinements.
       - `💡 Suggestions`: Optional enhancements or future cleanups.
     - Reviewers MUST also audit `Scope Budget & Non-Goals` to flag over-engineering or unreachable branches, and audit every proposed `?:` field against [CONTRIBUTING.md#interface--optionality-discipline](./CONTRIBUTING.md#interface--optionality-discipline). Authors MUST fix `🔴 Blockers`, evaluate `🟡 Recommendations` against existing app bounds (rejecting speculative/unreachable defenses), and skip `💡 Suggestions` unless strictly required for the objective.
     - Record the reviewer persona, subagent conversation ID, categorized findings with triage dispositions (`Adopted` vs `Skipped (YAGNI)` for `🟡`/`💡`), and verdict (`🟢 Approved` / `🟡 Approved with Recommendations` / `🔴 Needs Revision`) under `## 🕵️ Subagent Spec Review` in the spec. Address any `🔴 Blockers` before presenting the spec.
   - **The Kickoff Transition**: Present the drafted spec and subagent review summary to the human developer. Only after explicit confirmation (`"yes"`, `"go"`, `"approved"`) do you change status from `🟠 Pending` to `🔵 In Progress` and begin implementation.
3. **Link to GitHub**: If the feature is linked to a GitHub Issue, the spec MUST link to the issue URL at the top of the file.
4. **Checklist & Test Hygiene Discipline**: Update the task list checkboxes `[x]` in the spec file immediately after completing a task and verifying it. Include documentation and SEO updates in your checklist if they apply. Follow the [Test Fixtures & Inline Payload Standard](./CONTRIBUTING.md#test-fixtures--inline-payload-standard) strictly: place multi-line (`>= 3` lines) SVG/Lottie payloads, Storybook story media, and CLI/E2E test files in `tests/fixtures/` (loaded exclusively via `tests/helpers/fixtures.ts` / `tests/helpers/e2e.ts` in Node/Playwright and `@fixtures/*?raw` in Web tests/stories—never duplicate path/loader helpers), keep only permitted inline exceptions, use DRY helper/fixture builders for repeated mock pages/requests/CLI runs, co-locate unit tests 1-to-1 per module, and treat any test file approaching `~1,000+` lines as a signal to split or refactor.
5. **State Persistence**: If the technical strategy changes during our conversation, your FIRST action is to update the `.md` file in `specs/pending/`.
6. **Documentation, Security & SEO Pre-Flight**: Before finalizing any feature, systematically audit and update:
   - `README.md` (audit both top-level value propositions / capabilities under "🌟 Why SVG to Video?" AND CLI/Web quick-start usage blocks)
   - `docs/ARCHITECTURE.md` (if design or format strategies changed)
   - `docs/SECURITY.md` (audit subprocess calls, temp file cleanup, and type guards per [CONTRIBUTING.md](./CONTRIBUTING.md#-security--sandboxing-standards))
   - `web/src/app/layout.tsx` (`title`, `description` from `pkg`, `keywords` & `jsonLd.featureList`) and `web/public/assets/social-preview.svg` / `social-preview.png` (update tagline and re-rasterize the `1280x640` PNG whenever the project description, supported formats, or primary surfaces change)
   - `web/src/components/LandingView.tsx` & `docs/data/formats.json` (whenever output formats are added or changed, keep **both** the LandingView format badges/alpha highlight copy and `docs/data/formats.json` synchronized with `shared/formatCapabilities.ts`, plus format badge color tokens in `web/src/index.scss`, `LandingView.scss`, and `SeoContent.scss`)
   - `web/src/components/SeoFallback.tsx` (static fallback description and ecosystem links via `ECOSYSTEM_LINKS`)
   - `web/public/llms.txt` & `robots.txt` (AI model context file & crawler permissions)
   - `web/src/utils/constants.ts` (`ECOSYSTEM_LINKS` centralized link helper)
   - `docs/FAQ.md` (FAQ entries parsed at build time by `web/scripts/generate-seo-data.ts` — use `### Q: <question>` under `## <Category>`, or legacy `## Q: <question>`)
   - `docs/ANALYTICS.md` (audit if any telemetry event payloads, tracking methods, or triggers changed)
   - `package.json` (Root & Web `description` sync, `keywords` & version synchronization per [CONTRIBUTING.md](./CONTRIBUTING.md#-versioning-policy))
   - `THIRD_PARTY_NOTICES.md`, `Dockerfile` & Dependencies (`package.json`, `web/package.json`): whenever adding, updating, or removing npm `dependencies` / `optionalDependencies` or Docker base images / binaries / `apt` packages, audit license compatibility with **MIT**, update `THIRD_PARTY_NOTICES.md`, `Dockerfile` (`org.opencontainers.image.licenses` and bundled license texts), and `README.md` (`## 📜 License`), and verify runtime imports sit in `dependencies` (not `devDependencies`) via `npm run test:pack`
   - `mcp.json` (MCP server registry manifest description and metadata)
7. **Subagent PR, UI/UX & Security Reviews and Review Handover (`🟡 To be reviewed`)**: Once code, tests, documentation, security, and SEO audits are complete and verified:
   - **Autonomous Subagent PR Review (Spawned Subagent Mandatory)**: Before marking the spec `🟡 To be reviewed` or requesting human review, you **MUST** spawn an independent, fresh-context, read-only review subagent (`invoke_subagent`) — never self-review inline — to review the full `git diff main`:
     - Verify scope strictly matches the approved spec (including `Scope Budget & Non-Goals`), flag over-engineered or unreachable branches/test bloat, verify every new `?:` property complies with [CONTRIBUTING.md#interface--optionality-discipline](./CONTRIBUTING.md#interface--optionality-discipline) (empty arrays return `[]`, internal invariants are required), confirm cross-surface formulas are shared in `shared/`, and ensure debug logs and unnecessary diffs are removed.
     - Audit against project architectural, security, and UI mandates (state atomicity, CSS hygiene / no inline styles or `!important`, `ImageBitmap`/Worker/Puppeteer/temp-dir cleanup, subprocess & runtime type guards, hermetic/DRY tests without >1,000-line test-file bloat or duplicated mock/CLI boilerplate, and the [Test Fixtures & Inline Payload Standard](./CONTRIBUTING.md#test-fixtures--inline-payload-standard)).
     - Verify Documentation, Security & SEO Pre-Flight completeness.
     - Record the reviewer persona, subagent conversation ID, findings with triage dispositions, and verdict (`🟢 Ready for Human Review` / `🔴 Action Required`) under `## 🕵️ Subagent PR Review` in the spec. Resolve any `🔴 Action Required` findings before handover, evaluate `🟡` items strictly against existing app bounds via YAGNI (rejecting speculative defenses for already-bounded invariants or internal helpers), and skip `💡 Suggestions` unless strictly required for the objective.
   - **Autonomous Subagent UI/UX Review (Spawned Subagent Mandatory for Frontend Component / Content Changes)**: Whenever a spec adds or modifies frontend components, layouts, navigation, styles, or user-facing Web Studio content, spawn an independent, fresh-context, read-only **Senior Frontend UI/UX & Accessibility Designer-Engineer** (`invoke_subagent`) to evaluate rendered desktop & mobile screenshots (light & dark themes across affected states) alongside the TSX/SCSS/content diff:
     - Audit visual geometry & outer width/radius parity (`box-sizing`), responsive desktop/mobile layout rhythm, sticky/scroll occlusion and z-index layering, DOM/tab vs. visual order, `:focus-visible` clearance, narrow-viewport overflow/wrapping, contrast, and motion pacing.
     - Record the reviewer persona, subagent conversation ID, categorized findings (`🔴 Action Required`, `🟡 Recommendation`, `💡 Suggestion`) with triage dispositions, and verdict (`🟢 Approved` / `🟡 Approved with Recommendations` / `🔴 Action Required`) under `## 🎨 Subagent UI/UX Review` in the spec. Resolve any `🔴 Action Required` findings before handover, evaluate `🟡 Recommendation` items via YAGNI, and skip `💡 Suggestion` items unless strictly required for the objective.
   - **Autonomous Subagent Security Review (Spawned Subagent Mandatory for Trust-Boundary Changes)**: Whenever changes cross untrusted-input, archive/decompression, file-upload, preview/sample, renderer/sandbox, CSP/header, CLI resource-limit, subprocess, or IPC boundaries (excluding pure internal output muxers or test-only inspection helpers unless they cross a trust boundary), spawn independent, fresh-context, read-only adversarial security auditor(s) (`invoke_subagent` — split into separate **CLI/Core** and **Web Studio** auditors when both surfaces are affected):
     - Audit ingest bounds (pre-read `statSync`/`file.size` & pre-parse byte limits), DoS amplification (dimensions/pixels/frames/cycles/chunk overshoot), DOM/CSS/XSS/SSRF injection across previews & renderers, main-origin vs sandboxed-iframe trust boundaries, CSP directives, and `docs/SECURITY.md` claim verification.
     - Record reviewer persona(s), subagent conversation ID(s), categorized findings (`🔴 Critical / High`, `🟠 Medium`, `🟡 Low / Hardening`, `💡 Defense-in-Depth`) with triage dispositions, and verdict under `## 🛡️ Subagent Security Review` in the spec. Resolve all `🔴 Critical / High` and `🟠 Medium` findings, evaluate `🟡 Low / Hardening` items against existing trust boundaries via YAGNI (without adding speculative defenses on already-bounded paths), skip `💡 Defense-in-Depth` items unless strictly required for the objective, and verify with re-review/tests before handover, using atomic commits per surface (`CLI/Core`, `Web Studio`) when appropriate.
   - Mark the active spec status as `🟡 To be reviewed` (keep file in `specs/pending/`).
   - Commit all changes and push the branch to `origin`.
   - Update the Pull Request with the Subagent PR Review, UI/UX Review (if applicable), and Security Review verdicts plus verification evidence, and indicate the spec is ready for human review.
   - **One-by-One PR Review Comment Replies (MANDATORY)**: Whenever a human reviewer leaves PR review comments (submitted or `PENDING`), **every individual comment MUST receive a direct threaded reply** (e.g., via GraphQL `reviewThreads` + `addPullRequestReviewThreadReply` / REST replies) explaining clearly how it was **addressed** (with commit SHA/file reference), **refused** (with technical rationale), or **deferred to an existing GitHub Issue** (linking the issue).
   - **Strict Non-Merge Policy**: Review is strictly on GitHub by the human developer. NEVER merge into `main` or archive the spec without explicit human approval and passing remote CI checks (`gh pr checks <PR-number> --watch`).
8. **Post-Approval Archival & Release (`🟢 Completed`)**: Strictly AFTER the Pull Request has been approved by the human developer:
   - **Version Bump**: Increment version across root `package.json` and `web/package.json`, then run `npm install` for `package-lock.json` per [CONTRIBUTING.md](./CONTRIBUTING.md#-versioning-policy).
   - **Archive Spec**: Update spec status to `🟢 Completed` and move the file from `specs/pending/` to `specs/completed/`.
   - **Commit Archival**: Commit on the branch with `chore(release): bump version to X.Y.Z and archive spec`, and push to `origin`.
   - **Wait for CI Completion (MANDATORY)**: Run `gh pr checks <PR-number> --watch` and verify all remote CI checks pass before merging.
   - **Post Release Notes**: Generate and post the Release Title and structured Release Notes as a PR comment per [CONTRIBUTING.md](./CONTRIBUTING.md#-release-note-best-practices). Never report routine test pass counts, and omit any categories that have no relevant updates.
   - **Merge & Publish**: The PR can now be merged to `main`, and release tag `vX.Y.Z` published per [CONTRIBUTING.md](./CONTRIBUTING.md#-automated-release-pipeline).
   - **External Surfaces Release Sync (MANDATORY after tag `vX.Y.Z`)**: Never consider a release finished until all four external surfaces from [CONTRIBUTING.md](./CONTRIBUTING.md#-seo--metadata-audit-checklist) are verified in sync against the canonical manifests (`docs/data/external-surfaces.json`, `docs/data/dockerhub-overview.md`, `docs/data/huggingface-readme.md`, validated offline by `npm run validate:surfaces` inside `npm run check:fast`):
     - _Automated CI/Release Sync_: `.github/workflows/ci.yml` (`sync-github-metadata` on `main` pushes) and `.github/workflows/release.yml` (`sync-external-surfaces` after `publish-mcp` on `v*` tags) run `npx tsx scripts/sync-external-surfaces.ts` automatically whenever repository secrets are configured (`REPO_SETTINGS_TOKEN`, `DOCKER_USERNAME`/`DOCKER_PASSWORD`, `HF_TOKEN`, `PORTFOLIO_SYNC_TOKEN`), skipping unconfigured tokens cleanly in forks. Verify workflow logs for `skipped-permission` or HuggingFace Python wrapper drift warnings (`node_setup.py` / `app.py`), and fall back to manual/local sync (`npx tsx scripts/sync-external-surfaces.ts --surface ...`) if any secret is absent or lacks write scope:
       - _GitHub Repository Metadata_: Syncs Description, About URL (`?utm_source=github_repo_about`), and `<= 20` topics via `PATCH /repos/...` and `PUT /repos/.../topics` (update `docs/data/external-surfaces.json` instead of dropping tags if at the 20-topic cap).
       - _Docker Hub Overview_: Syncs **Short Description** (`<= 100` chars) and **Overview** (`docs/data/dockerhub-overview.md`, preserving badges, UTMs, flags, links, and the GPLv3 third-party notice linking to `THIRD_PARTY_NOTICES.md`) via Docker Hub API v2 (`Read & Write` PAT required; otherwise fetch live `https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/` and apply the diff manually).
       - _HuggingFace Space (`GehDoc/svg-to-video-mcp`)_: Syncs `README.md` (`docs/data/huggingface-readme.md`) via HuggingFace Hub Commit API (`HF_TOKEN` required) and performs a read-only check on live `node_setup.py` / `app.py` against `package.json`; whenever Python wrapper code needs updates for `vX.Y.Z`, fetch live Space files (`https://huggingface.co/api/spaces/GehDoc/svg-to-video-mcp/tree/main`) and update the Space Python files manually.
       - _Personal GitHub Pages Portfolio (`GehDoc/gehdoc.github.io`)_: Opens or updates a PR (`chore/sync-svg-to-video` ➔ `master`) updating `index.html` (`description`, `keywords`, `og:description`, `twitter:description`, JSON-LD `#software`, featured project copy) and `sitemap.xml` `<lastmod>` without touching `googleccacb5bf30ac42a1.html`. Review and merge the opened PR after `gehdoc.github.io` CI passes.

## 🛠 How to Create a New Spec

When asked to start a new feature:

1. Copy `specs/template.md`.
2. Create a new file in `specs/pending/`:
   - **If linked to a GitHub Issue**: `[IssueID]-[feature-name].md`.
   - **If not linked**: `[feature-name].md` (no number prefix).
3. Populate the **Objective** by scraping/reading the linked GitHub Issue (if applicable).
4. Draft the **Technical Strategy**, **Task List**, and **Verification Plan**.
5. Conduct the **Subagent Spec Review** (`invoke_subagent`) and record findings under `## 🕵️ Subagent Spec Review`.
6. Commit, push, open the initial PR (`gh pr create`), and ask for human approval of the plan before coding.

### 📊 Spec Status Lifecycle

| Status                  | Meaning & Next Action                                                                                     |
| :---------------------- | :-------------------------------------------------------------------------------------------------------- |
| **`🟠 Pending`**        | Spec is drafted, subagent spec review complete, awaiting alignment / green light before coding starts.    |
| **`🔵 In Progress`**    | Actively being developed, tested, and verified on its branch.                                             |
| **`🟡 To be reviewed`** | Implementation, verification, and subagent PR review complete, branch pushed, PR ready for GitHub review. |
| **`🟢 Completed`**      | PR approved, spec archived to `specs/completed/`, release notes posted.                                   |
| **`🔴 Blocked`**        | Blocked by external dependency, environment issue, or technical question.                                 |

## 📂 Folder Roles

- `specs/pending/`: Active "Source of Truth" for current work.
- `specs/completed/`: Historical record of technical decisions.
- `specs/template.md`: The blueprint for all new work.

## 📖 Reference Material

- **[CONTRIBUTING.md](./CONTRIBUTING.md)**: Contains workflow, commands, versioning policies, and SDD protocols.
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)**: Contains technical deep-dives (e.g., "Bake & Clean" algorithm) and testing strategies.

Always consult these documents for implementation details and architectural integrity.
