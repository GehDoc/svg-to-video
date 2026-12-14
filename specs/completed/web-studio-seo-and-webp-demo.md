# Spec: Web Studio SEO Improvements, Storybook De-Indexing, and Animated WebP Demo

**GitHub Issue**: N/A
**Status**: 🟢 Completed

## 🎯 Objective

Improve Web Studio search engine discoverability and snippet accuracy by adding a canonical URL, unblocking Storybook in `robots.txt` so crawlers process its `noindex, nofollow` tags, adding raster application favicons and valid `WebSite`/`WebApplication` structured data, updating the web meta description to highlight CLI and MCP support, and migrating the automated README demo recording from GIF to animated WebP while preserving historical `demo.gif` compatibility.

## 🛠 Technical Strategy

- **Core Technologies**: Next.js 16 Metadata API (`output: 'export'`), JSON-LD (`schema.org` `@graph`), FFmpeg (`libwebp`), Playwright, Storybook 10.
- **Architecture**: Static GitHub Pages deployment (`https://gehdoc.github.io/svg-to-video/`) generated via `web/next.config.js` (`basePath: '/svg-to-video'`) and `.github/workflows/ci.yml`.
- **SEO & Indexing Fixes**:
  1. **Canonical URL (`web/src/app/layout.tsx`)**:
     - Configure `metadataBase: new URL(url)` and `alternates: { canonical: url }` (resolving to `https://gehdoc.github.io/svg-to-video/`) in `export const metadata: Metadata`.
     - Update `web/tests/smoke.spec.ts` to assert `<link rel="canonical" href="https://gehdoc.github.io/svg-to-video/" />` is present and `<meta name="robots">` remains absent on the homepage.
  2. **Storybook De-Indexing (`web/public/robots.txt`, `web/.storybook/*`, `web/tests/smoke.spec.ts`)**:
     - Remove `Disallow: /storybook/` and `Disallow: /storybook` from `web/public/robots.txt` so search engine crawlers can fetch `/storybook/index.html` and `/storybook/iframe.html` and read `<meta name="robots" content="noindex, nofollow" />` injected via `web/.storybook/manager-head.html` and `web/.storybook/preview-head.html`.
     - Keep `Allow: /` and `Sitemap: https://gehdoc.github.io/svg-to-video/sitemap.xml` in `web/public/robots.txt`.
     - Update `web/tests/smoke.spec.ts` to verify `robots.txt` does not disallow `/storybook` and retains `Allow: /` + `Sitemap`, while confirming both Storybook head templates declare `noindex, nofollow`.
  3. **Application Logo, Raster Favicons & `WebSite` Structured Data (`web/public/*`, `web/src/app/layout.tsx`)**:
     - Generate square raster PNG/ICO icons derived from `web/src/assets/logo.svg` with clean `#0f172a` rounded/square padding for light/dark tab & iOS contrast (`favicon-48x48.png`, `favicon-96x96.png`, `icon-192x192.png`, `apple-touch-icon.png`, `favicon.ico`) alongside existing `favicon.svg` (preserving `favicon.svg` referenced by `mcp.json` and `renderer.html`).
     - Update `web/public/assets/social-preview.svg` subtitle copy (replacing stale `"Professional animated SVG to MP4 converter"` with accurate SVG CSS/SMIL, Lottie, Web/CLI/MCP messaging) and rasterize `web/public/assets/social-preview.png` at `1280x640`; update `openGraph.images` dimensions in `web/src/app/layout.tsx` to `width: 1280, height: 640` and `imageUrl` to `${url}assets/social-preview.png`.
     - Because Next.js 16 `Metadata.icons` does **not** apply `metadataBase` or `next.config.js` `basePath`, prefix icon URLs explicitly with `const basePath = isProd ? '/svg-to-video' : '';` (`${basePath}/favicon.ico`, `${basePath}/favicon.svg`, `${basePath}/favicon-48x48.png`, `${basePath}/favicon-96x96.png`, `${basePath}/icon-192x192.png`, `${basePath}/apple-touch-icon.png`), and remove the duplicate manual `<link rel="icon" href="./favicon.svg" />` from `<head>`.
     - Upgrade JSON-LD in `web/src/app/layout.tsx` to a valid `@graph` containing:
       - `WebSite` (`@id: "${url}#website"`, `name: siteName`, `alternateName`, `url`, `inLanguage: 'en'`, `publisher: { '@type': 'Organization', name: siteName, url, logo: { '@type': 'ImageObject', url: "${url}icon-192x192.png", width: 192, height: 192 } }`).
       - `WebApplication` (`@id: "${url}#webapp"`, `isPartOf: { '@id': "${url}#website" }`, `image: "${url}icon-192x192.png"`, `screenshot: imageUrl`, `author: { '@type': 'Person', name: pkg.author, url: ... }`, `sameAs`, `offers`, `featureList`).
     - _Known Platform Constraint_: Google Search officially associates favicons and site names at the **hostname** level (`gehdoc.github.io`), so project subdirectories under `github.io` may still display the root GitHub Pages avatar/`GitHub` attribution unless hosted on a custom domain; however, adding 48×48+ PNG icons and valid `WebSite` JSON-LD provides all required signals where supported.
  4. **CLI & MCP Visibility in Search Snippets (`web/package.json`, `web/src/app/layout.tsx`, `CONTRIBUTING.md`)**:
     - Update `web/package.json` `"description"` (which drives `<meta name="description">`, `og:description`, `twitter:description`, and JSON-LD `description`) to explicitly mention Web Studio/in-browser, CLI, and MCP while keeping all 7 output formats (`WebM, MP4, MKV, MOV, WebP, aPNG & GIF`) and staying within `SeoFallback.test.tsx`'s `25..158` character bound (e.g., `"Convert CSS/SMIL SVGs & Lottie (.json, .lottie, .tgs) to WebM, MP4, MKV, MOV, WebP, aPNG & GIF with transparency in-browser, via CLI, or MCP."` — 143 chars).
     - Update `title` in `web/src/app/layout.tsx` to concisely highlight Web Studio, CLI & MCP alongside key formats (e.g., `'SVG to Video – SVG & Lottie Converter (Web Studio, CLI & MCP)'`).
     - Align `CONTRIBUTING.md` SEO Checklist item 2 so `web/package.json` intentionally summarizes the Web Studio plus CLI/MCP ecosystem availability.
- **Animated WebP Demo Migration (`.github/workflows/ci.yml`, `README.md`, `CONTRIBUTING.md`)**:
  - Update `.github/workflows/ci.yml` (`build-pages` job) to encode `web/demo-assets/demo.webp` via FFmpeg `-c:v libwebp -lossless 0 -compression_level 6 -q:v 65 -loop 0 -preset default -an -fps_mode vfr -vf "fps=12,scale=800:-1:flags=lanczos,mpdecimate"`, deploy it to `web/pages-site/assets/demo.webp`, and upload it in `demo-assets`.
  - Keep generating and deploying `demo.gif` alongside `demo.webp` in `build-pages` so historical npm package READMEs (`<= 0.49.1`) and existing external links referencing `assets/demo.gif` continue resolving without 404s.
  - Update `README.md` top demo `<img>` `src` from `assets/demo.gif` to `assets/demo.webp` (GitHub README & Camo proxy natively render animated WebP served with `image/webp` without resizing query params).
  - Update `CONTRIBUTING.md` references to the automated demo from GIF to WebP (`lines 229, 301`).
- **CI Production Artifact Verification (`.github/workflows/ci.yml`)**:
  - Add a deterministic post-assembly verification step in `build-pages` inspecting `web/pages-site/`:
    - Verify `web/pages-site/index.html` includes `<link rel="canonical" href="https://gehdoc.github.io/svg-to-video/"`, `<meta name="description"` mentioning CLI & MCP, zero `<meta name="robots"`, valid JSON-LD `@graph` (`WebSite` + `WebApplication`), and that every icon `<link rel="icon">` / `<link rel="apple-touch-icon">` `href` maps cleanly to an existing file under `web/pages-site/`.
    - Verify `web/pages-site/robots.txt` has `Allow: /`, `Sitemap: https://gehdoc.github.io/svg-to-video/sitemap.xml`, and no `Disallow: /storybook`.
    - Verify `web/pages-site/storybook/index.html` and `web/pages-site/storybook/iframe.html` contain `<meta name="robots" content="noindex, nofollow" />`.
    - Verify `web/pages-site/assets/demo.webp` exists, has a valid `RIFF....WEBP` + `ANIM` header, and stays under GitHub Camo's size limit (`< 5 MB`).

- **Security & Trust Boundaries**:
  - CSP in `web/src/app/layout.tsx` remains unchanged (`img-src 'self' data: blob:`); all new raster icons and `social-preview.png` are static local assets under `web/public/`.
  - JSON-LD payload uses trusted compile-time metadata from `package.json` and `ECOSYSTEM_LINKS` serialized via `JSON.stringify`.

## 🕵️ Subagent Spec Review

_Reviewed by: Principal DevEx & SEO Spec Reviewer (`db360c86-ee48-4a85-a322-fe79dc5cf068`)_

### 🎯 Architecture & Strategy Assessment

- **Canonical & URL Consistency**: `web/package.json` (`homepage`), `web/src/app/sitemap.ts`, and `web/src/app/layout.tsx` all align on `https://gehdoc.github.io/svg-to-video/` (with trailing slash). Next.js 16.4.6 preserves the trailing slash and `/svg-to-video/` path when `metadataBase: new URL(url)` and `alternates: { canonical: url }` are set.
- **Storybook De-Indexing**: Removing `Disallow: /storybook/` and `Disallow: /storybook` from `web/public/robots.txt` enables crawlers to fetch Storybook pages and obey `<meta name="robots" content="noindex, nofollow" />` in `web/.storybook/manager-head.html` and `preview-head.html`.
- **Search Snippet Coverage**: `SeoFallback.tsx` and `HeroStrip.tsx` already mention CLI and MCP; updating `web/package.json` `description` (while respecting `SeoFallback.test.tsx`'s `25..158` char bound) fixes the snippet gap.
- **Hostname Constraint**: Correctly documents Google's hostname-level favicon/site-name behavior on `gehdoc.github.io`.

### 🔍 Identified Blindspots & Recommendations

- 🔴 **Blocker — Next.js 16 `Metadata.icons` ignores `metadataBase` and `basePath`**: `resolveIcons` emits `href` verbatim without prefixing `basePath`, risking 404s in production (`web/out/index.html`) while passing `next dev` Playwright tests. **Resolved in spec**: Prefix all `Metadata.icons` URLs explicitly with `const basePath = isProd ? '/svg-to-video' : '';`, retain `favicon.svg`, and add a post-build `build-pages` CI check verifying every icon `href` resolves in `web/pages-site/`.
- 🔴 **Blocker — Invalid schema.org type on `WebSite.publisher`**: `WebSite.publisher` expects `Organization` or `Person`, not `ImageObject`. **Resolved in spec**: Model `WebSite.publisher` as `{ '@type': 'Organization', name: siteName, url, logo: { '@type': 'ImageObject', url: ..., width: 192, height: 192 } }` and link `WebApplication` via `@id` / `isPartOf`.
- 🟡 **Recommendation — CI/Production artifact verification**: Added post-build check in `.github/workflows/ci.yml` (`build-pages`) verifying `web/pages-site/index.html`, `robots.txt`, `storybook/index.html`, `storybook/iframe.html`, and animated `demo.webp` (`RIFF....WEBP` + `ANIM`, `< 5 MB`).
- 🟡 **Recommendation — Update `social-preview.svg` copy and OG dimensions**: Update stale subtitle text in `social-preview.svg`, rasterize `social-preview.png` at `1280x640`, and align `openGraph.images` dimensions (`1280x640`).
- 🟡 **Recommendation — Preserve `assets/demo.gif` compatibility**: Keep generating `demo.gif` alongside `demo.webp` in `build-pages` so older npm READMEs (`<= 0.49.1`) do not break.
- 🟡 **Recommendation — Preserve `MKV` in `web/package.json` description & align `CONTRIBUTING.md`**: Keep all 7 output formats under 158 chars (`143` chars), and update `CONTRIBUTING.md` demo & metadata checklist references.
- 🟡 **Recommendation — FFmpeg 7.1 flags**: Use `-c:v libwebp` and drop deprecated `-vsync 0`.
- 🟡 **Recommendation — Icon contrast & iOS `apple-touch-icon.png` background**: Render raster icons with `#0f172a` rounded/square padding for crisp light/dark and iOS display.
- 💡 **Suggestion — Storybook JSON endpoints & `renderer.html`**: Confirmed `renderer.html` sandboxed iframe keeps `favicon.svg?v=2` unchanged and `noindex` on Storybook entrypoints covers crawlable HTML.

### 🚦 Verdict

- 🟢 Approved (initial 🔴 Needs Revision findings resolved and re-verified by `db360c86-ee48-4a85-a322-fe79dc5cf068`).

## ✅ Task List

- [x] **Subagent Spec Review & Kickoff Preparation**
  - [x] Complete initial independent subagent spec review and address all blockers/recommendations
  - [x] Confirm re-review verdict (`🟢 Approved`)
  - [x] Obtain developer kickoff approval (`🟠 Pending` ➔ `🔵 In Progress`)
- [x] **SEO Metadata, Canonical, Icons & Robots**
  - [x] Generate and commit raster icons (`favicon-48x48.png`, `favicon-96x96.png`, `icon-192x192.png`, `apple-touch-icon.png`, `favicon.ico`) with `#0f172a` background padding
  - [x] Update `web/public/assets/social-preview.svg` subtitle copy and rasterize `web/public/assets/social-preview.png` (`1280x640`)
  - [x] Add `metadataBase`, `alternates.canonical`, `basePath`-aware `icons`, updated `title`/`imageUrl` (`1280x640`), and `@graph` (`WebSite` + `Organization` `logo` + `WebApplication`) in `web/src/app/layout.tsx`
  - [x] Remove `Disallow: /storybook/` and `Disallow: /storybook` from `web/public/robots.txt` while keeping `noindex, nofollow` in `web/.storybook/manager-head.html` and `web/.storybook/preview-head.html`
  - [x] Update `web/package.json` `description` to mention browser/Web Studio, CLI, and MCP with all 7 formats within `25..158` chars
- [x] **Animated WebP Demo Migration & CI Verification**
  - [x] Update `.github/workflows/ci.yml` `build-pages` job to encode `web/demo-assets/demo.webp` via FFmpeg `-c:v libwebp` (keeping `demo.gif` for backwards compatibility + `demo.webm`), deploy to `web/pages-site/assets/`, and upload in `demo-assets`
  - [x] Add deterministic post-assembly verification step in `build-pages` asserting `web/pages-site/index.html`, `robots.txt`, `storybook/*.html`, and `assets/demo.webp` (`RIFF/WEBP/ANIM`, `< 5 MB`)
  - [x] Update `README.md` demo image URL to `https://gehdoc.github.io/svg-to-video/assets/demo.webp`
  - [x] Update `CONTRIBUTING.md` demo references (`demo.gif` ➔ `demo.webp`), checklist item 2, and SEO social-preview sync rule (`AGENTS.md` & `CONTRIBUTING.md`)
- [x] **Tests & Verification**
  - [x] Update `web/tests/smoke.spec.ts` assertions for canonical URL, `robots.txt` Storybook crawlability, raster icon links, and Storybook `noindex` meta tags
  - [x] Verify Next.js production export (`npm run build -w web`) outputs expected `<link rel="canonical">`, `/svg-to-video/` icon links, `<meta name="description">`, and JSON-LD `@graph`
  - [x] Verify Storybook build (`npm run build-storybook -w web`) outputs `<meta name="robots" content="noindex, nofollow" />` in `index.html` and `iframe.html`
  - [x] Verify `ffmpeg -c:v libwebp` animated WebP conversion locally on a sample WebM recording
- [x] **Documentation, Security & SEO Pre-Flight**
  - [x] Audit `README.md`, `CONTRIBUTING.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `web/public/llms.txt`, `web/src/components/SeoFallback.tsx`, `mcp.json`, and root `package.json`
- [x] **Subagent PR Review and Handover (`🟡 To be reviewed`)**
  - [x] Complete independent subagent PR review on `git diff main`
  - [x] Handover for GitHub review (`🔵 In Progress` ➔ `🟡 To be reviewed`)

## 🧪 Verification Plan

- [x] Fast checks: `npm run check:fast` (lint, format, type-check)
- [x] Unit tests: `npm run test:unit` (including `SeoFallback.test.tsx` length bounds)
- [x] Web E2E / Smoke tests: `npm run test:web -w web`
- [x] Production static build inspection: Build `npm run build -w web` & `npm run build-storybook -w web` and run the same post-assembly assertions on `web/out/` and `web/storybook-static/`
- [x] FFmpeg WebP smoke check: Run the exact FFmpeg `-c:v libwebp` command on a short WebM video and verify `RIFF/WEBP/ANIM` header and file size

## 🕵️ Subagent PR Review

_Reviewed by: Principal DevEx & Web SEO PR Reviewer (`a52962ab-9804-46f7-825a-db4c5962593f`)_

### 🎯 Scope & Diff Verification

- All modified and added files match the approved spec (`specs/pending/web-studio-seo-and-webp-demo.md`), with zero debug logs or stray Next.js artifacts (`web/AGENTS.md`, `web/next-env.d.ts` clean).
- Confirmed Prettier formatting (`npx prettier --check .`) and ESLint (`--max-warnings=0` on root, `web`, and `web/scripts/verify-pages-site.mjs`) pass.
- Verified Next.js 16 `Metadata.icons` explicit `basePath` prefixing (`/svg-to-video` in prod, `''` in dev), `alternates.canonical` trailing slash, and raster icon/social-preview PNGs (`1280x640`, `#0f172a` badge padding).

### 🛡️ Runtime Safety, Memory & Security

- CSP in `web/src/app/layout.tsx` is untouched; JSON-LD serializes only compile-time package metadata via `JSON.stringify`.
- Zero CSS/SCSS inline styles or `!important` overrides introduced.
- `web/scripts/verify-pages-site.mjs` is read-only and `.github/workflows/ci.yml` uses explicit FFmpeg argument flags.

### 📝 Documentation, Security & SEO Audit

- Verified `canonical`, `Metadata.icons`, `openGraph.images` (`1280x640`), valid schema.org `@graph` (`WebSite` + `Organization` `logo` + `WebApplication`), and `web/package.json` description (`143` chars covering all 7 formats, browser, CLI, and MCP).
- Verified `web/public/robots.txt` allows Storybook crawling so crawlers read `<meta name="robots" content="noindex, nofollow" />` in `manager-head.html` and `preview-head.html`.
- Verified `README.md` (`assets/demo.webp`), `CONTRIBUTING.md`, `docs/`, `mcp.json`, `llms.txt`, and `demo.gif` backwards compatibility in CI.

### 🔍 Findings

- 🔴 Action Required: None.
- 🟡 Recommendation: None.
- 💡 Suggestions (non-blocking): Parent spec checkbox housekeeping (applied), optional multi-size `favicon.ico` `sizes` attribute, optional `og:image` check in `verify-pages-site.mjs`, and pre-existing unused `docs/assets/social-preview.svg`.

### 🚦 Verdict

- 🟢 Ready for Human Review

## 🛡️ Subagent Security Review

_Not applicable — Independent PR Reviewer (`a52962ab-9804-46f7-825a-db4c5962593f`) confirmed no untrusted input parsers, archives/decompression, file uploads, previews/renderers, CSP directives, CLI/MCP subprocesses, or sandboxing boundaries were modified._

## 📝 Change Log

- 2026-12-14: Initial spec created by Antigravity assistant.
- 2026-12-14: Addressed Subagent Spec Review blockers (`Metadata.icons` `basePath` prefixing, valid `Organization` schema for `WebSite.publisher`) and recommendations (post-build `pages-site` verification, `social-preview` alignment, `demo.gif` backwards compatibility, `MKV` + `CONTRIBUTING.md` alignment, FFmpeg 7.1 flags, icon background padding).
- 2026-12-14: Implemented SEO metadata, canonical URL, raster favicons, Storybook `robots.txt` unblocking, animated WebP demo CI migration, and `verify-pages-site.mjs`; verified with `check:fast`, `test:unit`, `test:web`, production static builds, and Subagent PR Review (`🟢 Ready for Human Review`). Status moved to `🟡 To be reviewed`.
- 2026-12-14: Tuned CI `demo.webp` encoding to `-q:v 65 -fps_mode vfr -vf "fps=12,scale=800:-1:flags=lanczos,mpdecimate"` after CI caught a 5,605,404-byte overshoot (> 5 MB Camo limit); local benchmark on the recorded demo measured 2,943,738 bytes (~2.81 MB vs 4.8 MB GIF) with exact 28.08s VFR timing preserved.
- 2026-12-14: Added `social-preview.svg` / `social-preview.png` (`1280x640`) sync mandate to `AGENTS.md` and `CONTRIBUTING.md` whenever project description, formats, or primary surfaces change.
- 2026-12-14: PR #316 approved by developer; bumped version to `0.49.2` and archived spec to `specs/completed/web-studio-seo-and-webp-demo.md`.
