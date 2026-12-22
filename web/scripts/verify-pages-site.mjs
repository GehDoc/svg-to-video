import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const siteDir = path.resolve(process.argv[2] ?? 'web/pages-site');
const skipDemoCheck = process.argv.includes('--skip-demo');

const indexPath = path.join(siteDir, 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');
const dom = new JSDOM(html);
const doc = dom.window.document;

const canonical = doc.querySelector('link[rel="canonical"]');
assert.ok(canonical, 'Missing <link rel="canonical"> in index.html');
assert.equal(
  canonical.getAttribute('href'),
  'https://gehdoc.github.io/svg-to-video/'
);

assert.equal(
  doc.querySelectorAll('meta[name="robots"]').length,
  0,
  'Home page must not declare a robots meta tag'
);

const description = doc
  .querySelector('meta[name="description"]')
  ?.getAttribute('content');
assert.ok(description, 'Missing <meta name="description"> in index.html');
assert.match(description, /\bCLI\b/i, 'Meta description must mention CLI');
assert.match(description, /\bMCP\b/i, 'Meta description must mention MCP');

const iconLinks = [
  ...doc.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]'),
];
assert.ok(
  iconLinks.length >= 5,
  `Expected at least 5 icon links, found ${iconLinks.length}`
);
for (const link of iconLinks) {
  const href = link.getAttribute('href');
  assert.ok(href, 'Icon link missing href');
  assert.ok(
    href.startsWith('/svg-to-video/'),
    `Production icon href must start with /svg-to-video/, got: ${href}`
  );
  const relPath = href.slice('/svg-to-video/'.length);
  assert.ok(
    fs.existsSync(path.join(siteDir, relPath)),
    `Missing icon asset on pages-site: ${relPath}`
  );
}

const jsonLdScript = doc.querySelector('script[type="application/ld+json"]');
assert.ok(jsonLdScript?.textContent, 'Missing JSON-LD script in index.html');
const jsonLd = JSON.parse(jsonLdScript.textContent);
assert.ok(
  Array.isArray(jsonLd['@graph']) && jsonLd['@graph'].length === 2,
  'JSON-LD must contain @graph with WebSite and WebApplication'
);
const webSite = jsonLd['@graph'].find((node) => node['@type'] === 'WebSite');
const webApp = jsonLd['@graph'].find(
  (node) => node['@type'] === 'WebApplication'
);
assert.ok(webSite, 'JSON-LD @graph missing WebSite');
assert.ok(webApp, 'JSON-LD @graph missing WebApplication');
assert.equal(webSite.publisher?.['@type'], 'Organization');
assert.equal(webSite.publisher?.logo?.['@type'], 'ImageObject');
assert.ok(
  webSite.publisher?.logo?.url?.endsWith('/icon-192x192.png'),
  'WebSite publisher logo must point to icon-192x192.png'
);

const cspMeta = doc.querySelector('meta[http-equiv="Content-Security-Policy"]');
assert.ok(cspMeta, 'Missing Content-Security-Policy meta tag in index.html');
const cspContent = cspMeta.getAttribute('content') ?? '';
assert.doesNotMatch(
  cspContent,
  /wasm-unsafe-eval/i,
  'CSP must not allow wasm-unsafe-eval when no WebAssembly is used'
);
const cspDirectives = new Map();
for (const part of cspContent.split(';')) {
  const trimmed = part.trim();
  if (!trimmed) continue;
  const [rawName, ...rawValues] = trimmed.split(/\s+/);
  const name = rawName.toLowerCase();
  if (!cspDirectives.has(name)) {
    cspDirectives.set(
      name,
      rawValues.map((value) => value.toLowerCase())
    );
  }
}
assert.ok(
  cspDirectives.has('script-src'),
  'CSP must declare a script-src directive'
);
const scriptSrc = cspDirectives.get('script-src') ?? [];
assert.ok(
  !scriptSrc.includes('blob:'),
  `CSP script-src must not allow blob:, got: ${scriptSrc.join(' ')}`
);
assert.ok(
  !scriptSrc.includes("'unsafe-eval'"),
  `Production CSP script-src must not allow 'unsafe-eval', got: ${scriptSrc.join(' ')}`
);
assert.ok(
  cspDirectives.has('worker-src'),
  'CSP must declare a worker-src directive'
);
const workerSrc = cspDirectives.get('worker-src') ?? [];
assert.ok(
  workerSrc.includes('blob:'),
  `CSP worker-src must allow blob: for nested Mediabunny workers, got: ${workerSrc.join(' ')}`
);
assert.equal(
  fs.existsSync(path.join(siteDir, 'coi-serviceworker.js')),
  false,
  'Legacy coi-serviceworker.js must not be shipped on pages-site'
);
assert.equal(
  doc.querySelectorAll('script[src*="coi-serviceworker.js"]').length,
  0,
  'index.html must not reference coi-serviceworker.js'
);

const robots = fs.readFileSync(path.join(siteDir, 'robots.txt'), 'utf8');
assert.match(robots, /^Allow:\s*\/$/m);
assert.doesNotMatch(robots, /Disallow:\s*\/storybook/i);
assert.match(
  robots,
  /^Sitemap:\s*https:\/\/gehdoc\.github\.io\/svg-to-video\/sitemap\.xml$/m
);

for (const sbRel of ['storybook/index.html', 'storybook/iframe.html']) {
  const sbHtml = fs.readFileSync(path.join(siteDir, sbRel), 'utf8');
  const sbDoc = new JSDOM(sbHtml).window.document;
  const robotsMeta = sbDoc.querySelector('meta[name="robots"]');
  assert.ok(robotsMeta, `${sbRel} missing <meta name="robots">`);
  assert.match(
    robotsMeta.getAttribute('content') ?? '',
    /noindex\s*,\s*nofollow/i,
    `${sbRel} robots meta must be noindex, nofollow`
  );
}

if (!skipDemoCheck) {
  const webpPath = path.join(siteDir, 'assets/demo.webp');
  const webpBuf = fs.readFileSync(webpPath);
  assert.equal(webpBuf.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(webpBuf.subarray(8, 12).toString('ascii'), 'WEBP');
  assert.ok(
    webpBuf.includes(Buffer.from('ANIM')),
    'demo.webp must contain ANIM chunk'
  );
  assert.ok(
    webpBuf.length < 5 * 1024 * 1024,
    `demo.webp exceeds 5MB Camo limit: ${webpBuf.length}`
  );
  assert.ok(
    fs.existsSync(path.join(siteDir, 'assets/demo.gif')),
    'Legacy demo.gif must be preserved on pages-site'
  );
}

console.log(
  `Verified pages-site SEO & assets (${iconLinks.length} icon links, skipDemoCheck=${skipDemoCheck}).`
);
