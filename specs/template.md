<!-- Small fixes, CI/test tweaks, and doc updates skip this template (see CONTRIBUTING.md#external-contributor-fast-path). For SDD features, external contributors only fill Objective, Technical Strategy, Task List, and Verification Plan; maintainers/project agents handle Subagent Reviews and Post-Release External Surfaces Sync. -->

# Spec: [ID] - [Feature Name]

**GitHub Issue**: [#IssueNumber](https://github.com/GehDoc/svg-to-video/issues/IssueNumber)
**Status**: 🟠 Pending / 🔵 In Progress / 🟡 To be reviewed / 🟢 Completed / 🔴 Blocked

## 🎯 Objective

_One-sentence summary of the user value and technical goal._

## 🛠 Technical Strategy

- **Core Technologies**: (e.g., Mediabunny, WebCodecs, Web Workers, Puppeteer)
- **Architecture**: (e.g., Serverless Web Studio, CLI, MCP, Shared Contracts)
- **Key Dependencies**: (e.g., mediabunny, vite)
- **Scope Budget & Non-Goals**:
  - Target surfaces and expected files to modify.
  - Explicit non-goals (out-of-scope refactors, unreachable edge cases already bounded by `MAX_DURATION_SECONDS`/`MAX_CANVAS_DIMENSION`/`MAX_CANVAS_PIXELS`/`MAX_TOTAL_FRAMES` or upstream validators, and internal/test-only helpers intentionally left lightweight).
- **State Architecture & Source of Truth** (if applicable):
  - Declare the single source of truth (e.g., immutable `DEFAULT_*` constant, reducer / dedicated hook ownership).
  - Atomic reset contract: Centralized reset handler/action; no loose duplicate setters or inline default literals.
- **UI, Interaction & Motion Budget** (if applicable):
  - Layout stability: Persistent disabled states over conditional unmounting to prevent layout shifts (CLS).
  - Motion constraints: Strict ban on unprompted `translateY` or `scale` hover bumping; limit animations to subtle opacity/color transitions.
  - CSS hygiene: Zero `!important`; use semantic design tokens from `web/src/index.scss` (e.g., `var(--panel)`, `var(--text)`, `var(--primary)`) instead of hardcoded hex values.
- **Security & Trust Boundaries** (if applicable):
  - Declare untrusted input bounds (pre-read `statSync`/`file.size`, pre-parse `JSON.parse` caps, decompression limits, dimension/pixel/frame caps).
  - Specify DOM/CSS/script/SSRF isolation (main-origin vs sandboxed `<iframe sandbox="allow-scripts">` / Dedicated Worker, CSP directives, subprocess timeouts & request interception).

## 🕵️ Subagent Spec Review

_Reviewed by: [Selected Persona (`conversationId`)]_

### 🎯 Architecture & Strategy Assessment

- [Assessment of approach, modularity, shared contract symmetry, and alignment with project mandates]

### 🔍 Identified Blindspots, Findings & YAGNI Triage

- [Categorized items (`🔴 Blocker` / `🟡 Recommendation` / `💡 Suggestion`) with explicit triage disposition: `Adopted` vs `Skipped (YAGNI)` + brief rationale]

### 🚦 Verdict

- [🟢 Approved / 🟡 Approved with Recommendations / 🔴 Needs Revision]

## ✅ Task List

- [ ] **Subagent Spec Review & Kickoff Preparation**
  - [ ] Complete independent subagent spec review above
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Infrastructure & Setup**
  - [ ] [Task 1]
- [ ] **Core Logic & State Management**
  - [ ] Define single source of truth and immutable defaults (`DEFAULT_*`)
  - [ ] Implement atomic reset and unified state transitions
  - [ ] [Task 2]
- [ ] **UI & Styling Integration**
  - [ ] Layout stability (persistent elements, avoid conditional shifts)
  - [ ] Adhere to motion budget (no hover bounce or jump effects)
  - [ ] CSS hygiene (semantic CSS variables, zero `!important`)
  - [ ] [Task 3]
- [ ] **Documentation, Security & SEO Pre-Flight**
  - [ ] Update README.md (top-level capabilities under "🌟 Why SVG to Video?" & CLI/Web quickstarts) & docs/ARCHITECTURE.md (if architecture/formats changed)
  - [ ] Audit docs/SECURITY.md (subprocess calls, temp file cleanup, sanitization)
  - [ ] Audit docs/ANALYTICS.md (if telemetry events, methods, or payloads changed)
  - [ ] Update SEO keywords & JSON-LD in `web/src/app/layout.tsx`
  - [ ] Update static fallback description in `web/src/components/SeoFallback.tsx`
  - [ ] Update package.json keywords
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] State atomicity verified (single source of truth, atomic reset, no loose duplicate setters)
  - [ ] Interface & optionality discipline verified (every new `?:` field is a genuine public default or test seam; no redundant `??`/`?.`/`= DEFAULT` fallbacks on internal invariants; empty arrays return `[]`; cross-surface formulas shared in `shared/`)
  - [ ] Scope & YAGNI proportionality verified (no unreachable defensive branches, no redundant internal/test-helper validators, concise test mocks)
  - [ ] CSS hygiene verified (zero `!important`, semantic variables from `index.scss`)
  - [ ] UI stability & motion verified (no layout shifting, no unprompted hover transforms)
  - [ ] Verification tests passing cleanly
- [ ] **Subagent PR, UI/UX & Security Reviews and Review Handover**
  - [ ] Complete independent subagent PR review below (`git diff main`; resolve `🔴`, evaluate `🟡` via YAGNI, skip `💡` unless strictly required)
  - [ ] Complete independent subagent UI/UX review below (only if adding/modifying frontend components or user-facing content; inspect desktop/mobile rendered screenshots alongside TSX/SCSS/content diff; resolve `🔴`, evaluate `🟡` via YAGNI, skip `💡` unless strictly required)
  - [ ] Complete independent adversarial security review(s) below (split CLI/Core and Web Studio auditors if crossing untrusted-input, archive/decompression, file-upload, preview/sample, renderer/sandbox, CSP/header, CLI resource-limit, subprocess, or IPC boundaries — excluding pure internal output muxers or test-only inspection helpers unless they cross a trust boundary; resolve `🔴`/`🟠`, evaluate `🟡` via YAGNI, skip `💡` unless strictly required)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)
- [ ] **Post-Release External Surfaces Sync (after tag `vX.Y.Z`)**
  - [ ] Verify `docs/data/external-surfaces.json`, `docs/data/dockerhub-overview.md`, and `docs/data/huggingface-readme.md` pass `npm run validate:surfaces`
  - [ ] Confirm GitHub Repository Description, About URL & `<= 20` Topics synced (`sync-github-metadata` / `sync-external-surfaces`)
  - [ ] Confirm Docker Hub Short Description (`<= 100` chars) & Overview synced (or apply manual fallback diff if PAT lacks write scope)
  - [ ] Confirm HuggingFace Space `README.md` synced & check `node_setup.py` / `app.py` for any needed Python wrapper updates (`GehDoc/svg-to-video-mcp`)
  - [ ] Review & merge automated `chore/sync-svg-to-video` PR on `GehDoc/gehdoc.github.io` (when opened)

## 🧪 Verification Plan

_How will we prove this works?_

- [ ] Automated Test: `npm test` or `npm run test:[name]`
- [ ] Visual & Interaction Inspection: [Describe UI/state checks, layout stability under stress]
- [ ] Build & Lint: `npm run check:fast` and `npm run build`

## 🕵️ Subagent PR Review

_Reviewed by: [Selected Persona (`conversationId`)]_

### 🎯 Scope & Diff Verification

- [Assessment of `git diff main`, verifying `Scope Budget & Non-Goals`, `?:` optionality, `[]` returns, `shared/` math extraction, and absence of unreachable branches, test bloat, debug logs, or stray diffs]

### 🛡️ Runtime Safety, Memory & Security

- [Verify resource cleanup (`ImageBitmap.close()`, Workers, Puppeteer, temp dirs), `execFileSync` / type guards, state atomicity, CSS hygiene, and hermetic tests]

### 📝 Documentation, Security & SEO Audit

- [Verify affected docs, architecture diagrams, security rules, and SEO metadata are synchronized]

### 🔍 Findings & YAGNI Triage

- [Categorized items (`🔴 Action Required` / `🟡 Recommendation` / `💡 Suggestion`) with triage disposition (`Adopted` vs `Skipped (YAGNI)`) + rationale]

### 🚦 Verdict

- [🟢 Ready for Human Review / 🔴 Action Required]

## 🎨 Subagent UI/UX Review

<!-- Conditional: complete only when adding or modifying frontend components, layouts, styles, or user-facing Web Studio content; otherwise mark N/A or omit. -->

_Reviewed by: Senior Frontend UI/UX & Accessibility Designer-Engineer (`conversationId`) — or N/A_

### 🖼️ Visual, Responsive & Accessibility Assessment

- [Evaluate rendered desktop/mobile screenshots (light/dark) and TSX/SCSS diff: box-model & alignment parity, sticky/scroll ergonomics, DOM/tab order, `:focus-visible` clearance, contrast, overflow/wrapping, and motion pacing]

### 🔍 UI/UX Findings & YAGNI Triage

- [Categorized items (`🔴 Action Required` / `🟡 Recommendation` / `💡 Suggestion`) with triage disposition (`Adopted` vs `Skipped (YAGNI)`) + rationale]

### 🚦 UI/UX Verdict

- [🟢 Approved / 🟡 Approved with Recommendations / 🔴 Action Required / N/A]

## 🛡️ Subagent Security Review

_Reviewed by: [External Security Auditor Persona(s) (`conversationId`)]_

### 🧭 Trust Boundary & Surface Assessment

- [Evaluate CLI/MCP/Core and/or Web Studio ingest bounds, preview/sample/player isolation, CSP, subprocess timeouts, and `docs/SECURITY.md` claim verification]

### 🔍 Security Findings & YAGNI Triage

- **CLI / MCP / Core**: [🔴 Critical / High | 🟠 Medium | 🟡 Low / Hardening | 💡 Defense-in-Depth — include `Adopted` vs `Skipped (YAGNI)` disposition]
- **Web Studio (Import, Previews, Player)**: [🔴 Critical / High | 🟠 Medium | 🟡 Low / Hardening | 💡 Defense-in-Depth — include `Adopted` vs `Skipped (YAGNI)` disposition]

### 🚦 Security Verdict

- [🟢 Approved / 🟡 Approved with Hardening / 🔴 Action Required]

## 📝 Change Log

- _YYYY-MM-DD: Initial spec created by [Name/Agent]._
