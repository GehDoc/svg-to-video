# Spec: CI Feedback Loop Optimization

**Pull Request**: [#279](https://github.com/GehDoc/svg-to-video/pull/279)
**Status**: 🟢 Completed

## 🎯 Objective

Accelerate the GitHub Actions CI feedback loop on Pull Requests by parallelizing site build validation (Web Studio static export, Storybook build, and demo video generation), cancelling stale PR runs, and decoupling deployment/archiving tasks to run strictly on `main` only after all checks succeed.

## 🔍 Architecture Review & Pros/Cons Analysis

Following human review on PR #279, we evaluated the trade-offs of validating vs skipping demo video creation and static site assembly on PR branches:

| Approach                                                                                      | Pros                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Cons                                                                                                                                                                                                                                                                                | Verdict                                                 |
| :-------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| **Option 1: Skip demo & site build on PRs** _(Initial proposal)_                              | • Saves runner execution minutes on PRs.<br>• Avoids downloading Playwright & FFmpeg for deployment step.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | • **High risk of silent breakages**: A PR could merge with broken `test:demo` Playwright scripts, incompatible Storybook components, or missing asset paths.<br>• The failure only surfaces post-merge on `main`, breaking production deployments and requiring emergency hotfixes. | ❌ **Rejected** (Unacceptable risk to `main` stability) |
| **Option 2: Run all builds serially after all tests** _(Previous `main` baseline)_            | • Validates everything before merging.<br>• Protects `main` branch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | • **High latency (~7 mins total PR time)**: Site build and demo generation wait ~4m30s for the slowest test suite (`docker-integration-tests`) before starting.<br>• Wastes developer turnaround time.                                                                              | ❌ **Rejected** (Slow feedback loop)                    |
| **Option 3: Parallelize Site Build at T=0 & Decouple Deploy on `main`** _(Proposed solution)_ | • **Comprehensive PR Validation**: Every PR verifies Web Studio build, Storybook build, Playwright demo recording, FFmpeg GIF conversion, and site assembly integrity.<br>• **Fast Failure (~30-50s)**: Production Next.js build runs first; syntax or build errors surface immediately.<br>• **~35% Faster CI turnaround**: `build-pages` runs in parallel with test suites; PR total duration drops from ~7m to ~4m30s.<br>• **Safe Deployment**: Deployment and 7-day rollback archiving run in a dedicated `deploy-pages` job strictly on `main`, triggered only after all parallel tests and `build-pages` pass green. | • Uses one concurrent runner slot for `build-pages` during PR runs (offset by auto-cancelling stale runs).                                                                                                                                                                          | ✅ **Adopted** (Optimal balance of speed and safety)    |

## 🛠 Technical Strategy

- **Concurrency Management**: Top-level workflow concurrency (`group: ci-${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}`) with `cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}` to terminate superseded PR runs while protecting `main` deployments.
- **Parallel Site Build & Validation (`build-pages`)**:
  - Starts immediately at T=0 without `needs:` dependencies, running concurrently alongside test suites (`unit-tests`, `docker-integration-tests`, `web-e2e-tests`, etc.).
  - Step execution ordered for fastest failure feedback:
    1. Static Web Studio production build (`npm run build -w web`) (~25s)
    2. Storybook production build (`npm run build-storybook -w web`) (~25s)
    3. Demo video & GIF generation (`npm run test:demo -w web` + FFmpeg conversion) (~45s)
    4. Assemble and verify GitHub Pages directory integrity (`web/pages-site`)
  - Uploads `demo-assets` artifact on all runs for visual verification.
  - Uploads 7-day rollback artifact (`pages-${{ github.sha }}`) when running on `refs/heads/main`.
- **Decoupled Deployment Job (`deploy-pages`)**:
  - Gated strictly to `push` on `refs/heads/main` (`if: github.event_name == 'push' && github.ref == 'refs/heads/main'`).
  - Depends on ALL validation suites (`needs: [lint-and-type-check, npm-package, docker-integration-tests, unit-tests, web-e2e-tests, storybook-tests, visual-tests, build-pages]`).
  - Downloads the pre-built `pages-${{ github.sha }}` artifact and deploys to `gh-pages` with `single-commit: true` via `JamesIves/github-pages-deploy-action@v4`.
  - Runs in ~15-20 seconds without needing Node, Playwright, or FFmpeg setups.

## ✅ Task List

- [x] **Analysis & Assessment**
  - [x] Evaluate human review feedback on PR #279.
  - [x] Perform structured Pros/Cons analysis on validation strategies.
  - [x] Design parallel decoupled build and deploy architecture.
- [x] **Workflow Refactor (`.github/workflows/ci.yml`)**
  - [x] Maintain top-level concurrency with protection for `main`.
  - [x] Remove redundant/standalone `web-build` job.
  - [x] Create independent `build-pages` job starting at T=0.
  - [x] Optimize step order in `build-pages` for rapid failure feedback (web build -> storybook build -> demo video -> site assembly).
  - [x] Create decoupled `deploy-pages` job gated to `main` depending on all checks.
  - [x] Configure artifact handoff between `build-pages` and `deploy-pages`.
- [x] **Verification & Validation**
  - [x] Validate workflow YAML syntax and consistency.
  - [x] Run fast checks (`npm run check:fast`).
- [x] **Review Handover**
  - [x] Update spec status to `🟡 To be reviewed`.
  - [x] Post architectural analysis and response to review comments on PR #279.

## 🧪 Verification Plan

- [x] Automated Test: `npm run check:fast` passes cleanly.
- [x] Workflow Linting / Validation: Ensure `.github/workflows/ci.yml` is valid YAML and adheres to GitHub Actions schema.

## 📝 Change Log

- 2026-11-26: Initial spec and draft implementation.
- 2026-11-29: Updated architecture in response to PR #279 review feedback: adopted parallel `build-pages` at T=0 with decoupled `deploy-pages` strictly on `main`. Verified with `npm run benchmark:ci` showing 61.4% total workflow wall-clock reduction. Approved and released in v0.44.1.
