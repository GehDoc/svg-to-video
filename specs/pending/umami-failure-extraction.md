# Spec: Umami Failure Investigation Extractor

**Status**: 🟠 Pending

## 🎯 Objective

Automate extracting `conversion-failed` events from Umami Cloud over a configurable period (e.g., last 1 or `N` days), enriched with each user session's environment properties (`browser`, `os`, `device`, `screen`, `language`, `country`) and same-day session context (`file-load`, `conversion-start`, and related lifecycle events), via a maintainer CLI script (`npm run report:failures`) and an optional GitHub Actions workflow.

## 🛠 Technical Strategy

- **Core Technologies**: Node.js >= 22 (`fetch`, `node:util` `parseArgs`, `node:fs`, `node:path`), TypeScript (`tsx`), `node:test`, GitHub Actions
- **Architecture**: Maintainer reporting script in `scripts/` + `UMAMI_WEBSITE_ID` reuse from `shared/analytics-schema.ts` + GitHub Actions workflow
- **Key Dependencies**: None (zero new npm packages; uses built-in Node.js `fetch`)
- **Scope Budget & Non-Goals**:
  - Target files:
    - `scripts/umamiFailuresCore.ts` (pure API client, config/CLI validation, rate-limit-aware retries, `eventId`/`sessionId`/`(sessionId, utcDay)` caching, `event-data` normalization, runtime type guards, Markdown & JSON report builders)
    - `scripts/umamiFailuresCore.test.ts` (1-to-1 unit tests using `node:test` with injected mock `fetch` & clock/sleep seams)
    - `scripts/report-umami-failures.ts` (CLI entry point parsing `--days`, `--from`, `--to`, `--format`, `--out`, `--website-id`, `--api-url`, `--max-events`)
    - `package.json` (add `"report:failures": "tsx scripts/report-umami-failures.ts"` and include `scripts/**/*.test.ts` in `"test:unit"`)
    - `.github/workflows/umami-failure-report.yml` (`workflow_dispatch` + opt-in daily `schedule`, `permissions: contents: read`, `timeout-minutes: 15`, writing `$GITHUB_STEP_SUMMARY` and uploading bounded-retention Markdown/JSON artifacts)
    - `docs/ANALYTICS.md` (document maintainer failure extraction usage, `UMAMI_API_KEY` setup, rate-limit defaults, and cookie-less session scope caveats)
  - Explicit non-goals:
    - No changes to `shared/analytics-schema.ts` event schemas (`file-load`, `conversion-start`, `conversion-failed` remain unchanged; only `UMAMI_WEBSITE_ID` is imported).
    - No new npm dependencies (`@umami/api-client` not needed; native `fetch` keeps `package.json` and `THIRD_PARTY_NOTICES.md` untouched).
    - No Web Studio UI, CLI/MCP conversion code, or SEO changes.
- **Interface & Optionality Discipline**:
  - `ExtractorConfig` inside `umamiFailuresCore.ts` has all required fields (CLI defaults resolved once in `parseCliArgs` / `report-umami-failures.ts`):
    - `apiKey`, `apiUrl` (default `https://api.umami.is/v1`), `websiteId` (default `UMAMI_WEBSITE_ID`), `startAtMs`, `endAtMs`, `maxEvents` (default `50`, max `200`), `maxPages` (`50`), `maxRequests` (`600`).
  - Non-optional report & entry contracts with empty collections defaulting to `[]`:
    - `FailureReport`: `{ generatedAt: string; window: { startAt: string; endAt: string }; websiteId: string; summary: FailureReportSummary; failures: FailureReportEntry[]; hydrationWarnings: string[] }`
    - `FailureReportEntry`: `{ eventId: string; sessionId: string; createdAt: string; urlPath: string; properties: Record<string, UmamiPropertyValue>; session: SessionMetadata | null; sameDayEvents: SessionTimelineEvent[]; warnings: string[] }`
  - `?:` optionality is reserved strictly for CLI arg parsing and unit-test injection seams (`fetchFn?: typeof fetch`, `nowMs?: () => number`, `sleepFn?: (ms: number) => Promise<void>`).
- **CLI & Output Contract**:
  - Time window flags: `--days <1..90>` (default `1`) OR both `--from <ISO>` and `--to <ISO>` (`from < to`, span `<= 90d`). `--days` combined with `--from`/`--to` fails fast with a validation error.
  - `--format <markdown|json|both>` (default `markdown`; `both` requires `--out <prefix-or-file>` and writes `<base>.md` + `<base>.json`, while `markdown` or `json` writes to `--out <path>` or `stdout` when `--out` is omitted).
- **API Data Flow & Correlation**:
  1. **Fetch `conversion-failed` events**: Paginate `GET {apiUrl}/websites/{websiteId}/events?startAt=...&endAt=...&query=conversion-failed&page=...&pageSize=100`, strictly filtering `eventName === 'conversion-failed'` up to `maxEvents` or `maxPages`.
  2. **Hydrate failure event properties**: Skip when `hasData === false || hasData === 0`; otherwise fetch `GET {apiUrl}/websites/{websiteId}/event-data/{eventId}` (cached by `eventId`). Normalize `event-data` rows using `dataType` (`1`=string, `2`=number, `3`=boolean, `4`=date; preserving `0` and boolean values) or flat key/value maps.
  3. **Fetch session properties (deduplicated per `sessionId`)**: Fetch `GET {apiUrl}/websites/{websiteId}/sessions/{sessionId}` once per unique `sessionId` to retrieve `browser`, `os`, `device`, `screen`, `language`, `country`, `firstAt`, `lastAt`.
  4. **Fetch same-day + lookback session events (deduplicated per `(sessionId, utcDay)`)**: Query `GET {apiUrl}/websites/{websiteId}/sessions/{sessionId}/activity?startAt={dayStartMs - 12h}&endAt={dayEndMs}` so conversions started shortly before UTC midnight (`00:00Z`) are still captured. Accept either `[...]` or `{ data: [...] }` responses, sort ascending by `createdAt`, retain lifecycle events (`file-load`, `conversion-start`, `conversion-success`, `conversion-cancel`, `conversion-failed`), and hydrate `event-data/{eventId}` (via shared `eventId` cache, skipping `hasData === false || hasData === 0`) for `file-load`, `conversion-start`, and `conversion-failed` (honoring inline `data` if present).
- **Security, Rate-Limiting & Trust Boundaries**:
  - **Authentication**: `UMAMI_API_KEY` is read strictly from `process.env.UMAMI_API_KEY`, sent via `x-umami-api-key` for `api.umami.is` or `Authorization: Bearer <key>` for self-hosted URLs, and never logged, included in errors, or written to outputs.
  - **SSRF & Path Guards**: Set `redirect: 'error'` on `fetch`. Validate `--api-url` (`https:` required, or `http://localhost` / `http://127.0.0.1` / `http://[::1]` for local tests; reject embedded credentials, query/hash, and private/link-local IPs on `https:`), `--website-id` (UUID regex), and reject null bytes in `--out` paths (`mkdirSync(..., { recursive: true })` for parent directory).
  - **Rate Limiting (`50 req / 15s` Umami Cloud limit)**: Use bounded concurrency (`2`), per-request `AbortSignal.timeout(10_000)`, up to `4` retries on `429`/`5xx` (honoring numeric `Retry-After` capped at `20_000ms` with jitter), and a hard `maxRequests` budget (`600`). Individual `/sessions` or `/event-data` errors append a sanitized warning to `entry.warnings` rather than aborting the batch.
  - **Untrusted Payload Sanitization**: Validate all JSON payloads via runtime type guards and allowlist emitted fields (never dump raw `urlQuery` or arbitrary unallowlisted fields). Strip control characters and escape `<`, `>`, `` ` ``, and `|` in untrusted strings rendered into Markdown reports (`$GITHUB_STEP_SUMMARY` & `.md` artifacts).
  - **GitHub Actions Least Privilege**: Declare `permissions: contents: read`, `timeout-minutes: 15`, `retention-days: 14`, pass `workflow_dispatch` inputs exclusively via `env:`, fail fast if `UMAMI_API_KEY` is missing on manual `workflow_dispatch`, and skip `schedule` runs unless `vars.UMAMI_FAILURE_REPORT_ENABLED == 'true'`.

## 🕵️ Subagent Spec Review

_Reviewed by: Senior Node.js & Systems / DevEx Engineer (`86ab480d-9cfb-49ca-a36b-87e88fbac706`)_

### 🎯 Architecture & Strategy Assessment

- Confirmed clean alignment with `scripts/` maintainer conventions, zero new dependencies, no `shared/analytics-schema.ts` churn, and strict `?:` / `[]` interface discipline.

### 🔍 Identified Blindspots, Findings & YAGNI Triage

- 🔴 **Blocker 1 — Umami REST API URL (`https://api.umami.is/v1` vs `UMAMI_HOST_URL`), `query=` parameter, and Cloud vs self-hosted auth headers**: `Adopted` — pinned default `apiUrl` to `https://api.umami.is/v1`, switched `/events` filter param to `query=conversion-failed` plus strict `maxPages` scan cap, and added host-aware `x-umami-api-key` (`api.umami.is`) vs `Authorization: Bearer` (self-hosted).
- 🔴 **Blocker 2 — Umami Cloud `50 req / 15s` rate limit vs N+1 hydration fan-out & workflow timeout**: `Adopted` — reduced concurrency to `2`, raised retry budget (`4` retries, `Retry-After <= 20_000ms`), lowered default `maxEvents` to `50` (max `200`), added `maxRequests` (`600`), skipped `hasData === false || hasData === 0`, scoped activity `event-data` hydration to `file-load`/`conversion-start`/`conversion-failed`, and added `timeout-minutes: 15`.
- 🔴 **Blocker 3 — Strict UTC calendar-day activity query dropping cross-midnight `file-load` / `conversion-start`**: `Adopted` — expanded session activity lookback window to `dayStartMs - 12h` through `dayEndMs`.
- 🔴 **Blocker 4 — `npm run test:unit` missing `scripts/**/*.test.ts`**: `Adopted` — added `scripts/**/*.test.ts` to root `package.json` `test:unit`.
- 🟡 **Recommendation 1 — `event-data` `dataType` normalization (`0`/booleans) & `activity` array/object sorting**: `Adopted`.
- 🟡 **Recommendation 2 — `redirect: 'error'`, private-IP/credential rejection on `--api-url`, `--out` rules, and HTML/Markdown escaping**: `Adopted`.
- 🟡 **Recommendation 3 — GitHub Actions `permissions: contents: read`, `env:` input binding, `retention-days: 14`, and missing-secret behavior**: `Adopted`.
- 🟡 **Recommendation 4 — Concrete `ExtractorConfig` / `FailureReportEntry` non-optional types and `--days` vs `--from`/`--to` mutual exclusion**: `Adopted`.
- 💡 **Suggestion 1 — Top-of-report hydration-status summary (matched failures, unique sessions, hydration warnings/skips)**: `Adopted` — lightweight summary line/section directly improves operator trust when partial hydration occurs.

### 🚦 Verdict

- 🔴 **Needs Revision** ➔ **All 4 blockers, 4 recommendations, and the hydration-status summary suggestion incorporated into the Technical Strategy above.**

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete independent subagent spec review above and resolve all blockers
  - [ ] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [ ] **Core Extractor & Report Formatters**
  - [ ] Implement `scripts/umamiFailuresCore.ts` (argument/config validation, SSRF/path guards, rate-limit-aware Umami REST client, `eventId`/`sessionId`/`(sessionId, utcDay)` caching, `event-data` `dataType` normalization, runtime guards, and HTML/Markdown-safe formatters + JSON builder)
  - [ ] Add 1-to-1 unit tests in `scripts/umamiFailuresCore.test.ts` with mocked `fetch`
- [ ] **CLI Runner & npm Script**
  - [ ] Implement `scripts/report-umami-failures.ts` using `node:util` `parseArgs` (`--days`, `--from`, `--to`, `--format`, `--out`, `--website-id`, `--api-url`, `--max-events`)
  - [ ] Register `"report:failures"` and add `scripts/**/*.test.ts` to `"test:unit"` in `package.json`
- [ ] **GitHub Actions Automation & Documentation**
  - [ ] Add `.github/workflows/umami-failure-report.yml` (`workflow_dispatch` + opt-in `schedule`, `permissions: contents: read`, `timeout-minutes: 15`, `retention-days: 14`, writing `$GITHUB_STEP_SUMMARY` and uploading artifacts)
  - [ ] Update `docs/ANALYTICS.md` with maintainer failure extraction usage, `UMAMI_API_KEY` setup, rate-limit defaults, and cookie-less session scope caveats
- [ ] **Architecture & Maintainability Pre-Flight (`🟡 To be reviewed`)**
  - [ ] Interface/optionality discipline, runtime type guards, Markdown/HTML escaping, SSRF/path checks, and zero secret leakage verified
  - [ ] `npm run check:fast` and `tsx --test scripts/umamiFailuresCore.test.ts` (plus `npm run test:unit`) passing cleanly
- [ ] **Subagent PR Review and Handover**
  - [ ] Complete independent subagent PR review (`git diff main`)
  - [ ] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [ ] Unit tests: `tsx --test scripts/umamiFailuresCore.test.ts` (and `npm run test:unit`)
- [ ] Fast checks: `npm run check:fast` (`eslint`, `prettier`, `tsc`)
- [ ] CLI dry-run against local mock HTTP server verifying Markdown + JSON output files and `--days` / `--from` / `--to` flags

## 📝 Change Log

- _2026-12-30: Initial spec drafted for automated Umami `conversion-failed` extraction and same-day session context reporting._
- _2026-12-30: Resolved Subagent Spec Review (`86ab480d`) blockers and recommendations (Umami Cloud `api.umami.is/v1` + `query=` + auth headers, `50/15s` rate-limit pacing & selective hydration, 12h pre-midnight lookback, `test:unit` wiring, SSRF/Markdown sanitization, and workflow least privilege)._
