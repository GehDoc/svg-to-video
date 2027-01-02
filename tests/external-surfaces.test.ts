import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  type ExecFileSyncFn,
  type SyncRunOptions,
  patchPortfolioFiles,
  redactSecrets,
  syncDockerHub,
  syncGitHubPagesProfile,
  syncGitHubRepository,
  syncHuggingFaceSpace,
  validateExternalSurfaces,
} from '../scripts/externalSurfaces.js';

function makeBaseSyncOptions(
  overrides: Partial<SyncRunOptions> = {}
): SyncRunOptions {
  return {
    dryRun: false,
    strict: false,
    githubToken: 'ghp_test_github_token',
    dockerUsername: 'gehdoc',
    dockerPassword: 'docker_test_password',
    huggingFaceToken: 'hf_test_token',
    portfolioToken: 'ghp_test_portfolio_token',
    ...overrides,
  };
}

function makeTempRepoFixture(): string {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-surfaces-test-'));
  fs.cpSync(
    path.resolve(process.cwd(), 'package.json'),
    path.join(tmpRoot, 'package.json')
  );
  fs.cpSync(
    path.resolve(process.cwd(), 'mcp.json'),
    path.join(tmpRoot, 'mcp.json')
  );
  fs.mkdirSync(path.join(tmpRoot, 'docs/data'), { recursive: true });
  fs.cpSync(
    path.resolve(process.cwd(), 'docs/data/playgrounds.json'),
    path.join(tmpRoot, 'docs/data/playgrounds.json')
  );
  fs.cpSync(
    path.resolve(process.cwd(), 'docs/data/external-surfaces.json'),
    path.join(tmpRoot, 'docs/data/external-surfaces.json')
  );
  fs.cpSync(
    path.resolve(process.cwd(), 'docs/data/dockerhub-overview.md'),
    path.join(tmpRoot, 'docs/data/dockerhub-overview.md')
  );
  fs.cpSync(
    path.resolve(process.cwd(), 'docs/data/huggingface-readme.md'),
    path.join(tmpRoot, 'docs/data/huggingface-readme.md')
  );
  return tmpRoot;
}

function makeSamplePortfolioHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <title>GehDoc</title>
    <meta
      name="description"
      content="Old description."
    />
    <meta
      name="keywords"
      content="old, keywords"
    />
    <link rel="canonical" href="https://gehdoc.github.io/" />
    <meta property="og:description" content="Old og description." />
    <meta name="twitter:description" content="Old twitter description." />
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "WebSite",
            "@id": "https://gehdoc.github.io/#website"
          },
          {
            "@type": ["SoftwareApplication", "SoftwareSourceCode"],
            "@id": "https://gehdoc.github.io/svg-to-video/#software",
            "name": "SVG to Video",
            "description": "Old software description."
          }
        ]
      }
    </script>
  </head>
  <body>
    <main>
      <section class="project" aria-labelledby="featured-heading">
        <div>
          <p id="featured-heading">Featured Project</p>
          <p class="description">
            Old featured copy.
          </p>
        </div>
      </section>
    </main>
  </body>
</html>
`;
}

function makeSampleSitemap(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://gehdoc.github.io/svg-to-video/</loc>
    <lastmod>2026-12-07</lastmod>
  </url>
  <url>
    <loc>https://gehdoc.github.io/</loc>
    <lastmod>2026-12-14</lastmod>
  </url>
</urlset>
`;
}

describe('validateExternalSurfaces', () => {
  it('validates real repository manifests against package.json, formatCapabilities, mcp.json, and playgrounds.json', () => {
    const validated = validateExternalSurfaces(process.cwd());
    assert.equal(validated.pkgName, '@gehdoc/svg-to-video');
    assert.equal(validated.manifest.github.repository, 'GehDoc/svg-to-video');
    assert.ok(validated.manifest.github.topics.length <= 20);
    assert.ok(validated.manifest.dockerHub.shortDescription.length <= 100);
    assert.ok(
      validated.manifest.githubPagesProfile.metaDescription.length <= 160
    );
  });

  it('rejects >20 GitHub topics, oversized Docker Hub shortDescription, and missing UTM parameters', () => {
    const tmpRoot = makeTempRepoFixture();
    try {
      const manifestPath = path.join(
        tmpRoot,
        'docs/data/external-surfaces.json'
      );
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

      const tooManyTopics = {
        ...manifest,
        github: {
          ...manifest.github,
          topics: Array.from({ length: 21 }, (_, idx) => `topic-${idx}`),
        },
      };
      fs.writeFileSync(manifestPath, JSON.stringify(tooManyTopics, null, 2));
      assert.throws(() => validateExternalSurfaces(tmpRoot), /1\.\.20 topics/);

      const badDockerDesc = {
        ...manifest,
        dockerHub: {
          ...manifest.dockerHub,
          shortDescription: `${'a'.repeat(101)} MP4 WebM GIF aPNG WebP MKV MOV`,
        },
      };
      fs.writeFileSync(manifestPath, JSON.stringify(badDockerDesc, null, 2));
      assert.throws(
        () => validateExternalSurfaces(tmpRoot),
        /shortDescription exceeds 100 chars/
      );

      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      const overviewPath = path.join(
        tmpRoot,
        'docs/data/dockerhub-overview.md'
      );
      fs.writeFileSync(
        overviewPath,
        fs
          .readFileSync(overviewPath, 'utf-8')
          .replace('utm_source=dockerhub&utm_medium=readme', 'utm_source=other')
      );
      assert.throws(
        () => validateExternalSurfaces(tmpRoot),
        /utm_source=dockerhub&utm_medium=readme/
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('rejects oversized portfolio metaDescription and HuggingFace frontmatter short_description', () => {
    const tmpRoot = makeTempRepoFixture();
    try {
      const manifestPath = path.join(
        tmpRoot,
        'docs/data/external-surfaces.json'
      );
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));

      const badMeta = {
        ...manifest,
        githubPagesProfile: {
          ...manifest.githubPagesProfile,
          metaDescription: `GehDoc SVG to Video ${'x'.repeat(150)}`,
        },
      };
      fs.writeFileSync(manifestPath, JSON.stringify(badMeta, null, 2));
      assert.throws(
        () => validateExternalSurfaces(tmpRoot),
        /metaDescription exceeds 160 chars/
      );

      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
      const hfPath = path.join(tmpRoot, 'docs/data/huggingface-readme.md');
      fs.writeFileSync(
        hfPath,
        fs
          .readFileSync(hfPath, 'utf-8')
          .replace(
            /short_description:.*/,
            `short_description: ${'y'.repeat(61)}`
          )
      );
      assert.throws(
        () => validateExternalSurfaces(tmpRoot),
        /short_description must be 1\.\.60 chars/
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('syncGitHubRepository', () => {
  const { manifest } = validateExternalSurfaces(process.cwd());

  it('skips cleanly when token is missing in non-strict mode and throws in strict mode', async () => {
    const skipped = await syncGitHubRepository(
      manifest.github,
      makeBaseSyncOptions({ githubToken: '' })
    );
    assert.equal(skipped.status, 'skipped-missing-token');

    await assert.rejects(
      syncGitHubRepository(
        manifest.github,
        makeBaseSyncOptions({ githubToken: '', strict: true })
      ),
      /REPO_SETTINGS_TOKEN is required/
    );
  });

  it('returns in-sync when remote metadata and topics match regardless of topic order', async () => {
    const calls: string[] = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/topics')) {
        return new Response(
          JSON.stringify({ names: [...manifest.github.topics].reverse() }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          description: manifest.github.description,
          homepage: manifest.github.homepage,
        }),
        { status: 200 }
      );
    };

    const result = await syncGitHubRepository(
      manifest.github,
      makeBaseSyncOptions(),
      { fetchFn }
    );
    assert.equal(result.status, 'in-sync');
    assert.equal(calls.length, 2);
  });

  it('updates drifted description and topics via PATCH and PUT', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url });
      if (method === 'GET' && url.endsWith('/topics')) {
        return new Response(JSON.stringify({ names: ['svg'] }), {
          status: 200,
        });
      }
      if (method === 'GET') {
        return new Response(
          JSON.stringify({
            description: 'Old',
            homepage: 'https://example.com',
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 200 });
    };

    const result = await syncGitHubRepository(
      manifest.github,
      makeBaseSyncOptions(),
      { fetchFn }
    );
    assert.equal(result.status, 'updated');
    assert.deepEqual(
      calls.map((c) => c.method),
      ['GET', 'GET', 'PATCH', 'PUT']
    );
  });
});

describe('syncDockerHub', () => {
  const { manifest, dockerHubOverview } = validateExternalSurfaces(
    process.cwd()
  );

  it('authenticates and PATCHes repository URL with trailing slash on drift, and handles 403 gracefully', async () => {
    const requests: Array<{ method: string; url: string }> = [];
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      requests.push({ method, url });
      if (method === 'GET') {
        return new Response(
          JSON.stringify({ description: 'Old', full_description: 'Old' }),
          { status: 200 }
        );
      }
      if (url.endsWith('/users/login/')) {
        return new Response(JSON.stringify({ token: 'jwt_secret_123' }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 200 });
    };

    const updated = await syncDockerHub(
      manifest.dockerHub,
      dockerHubOverview,
      makeBaseSyncOptions(),
      { fetchFn }
    );
    assert.equal(updated.status, 'updated');
    assert.equal(
      requests[2].url,
      'https://hub.docker.com/v2/repositories/gehdoc/svg-to-video/'
    );

    const forbiddenFetch: typeof fetch = async (input, init) => {
      const method = init?.method ?? 'GET';
      if (method === 'GET') {
        return new Response(
          JSON.stringify({ description: 'Old', full_description: 'Old' }),
          { status: 200 }
        );
      }
      if (String(input).endsWith('/users/login/')) {
        return new Response(JSON.stringify({ token: 'jwt_secret_123' }), {
          status: 200,
        });
      }
      return new Response('Forbidden', { status: 403 });
    };
    const permSkipped = await syncDockerHub(
      manifest.dockerHub,
      dockerHubOverview,
      makeBaseSyncOptions(),
      { fetchFn: forbiddenFetch }
    );
    assert.equal(permSkipped.status, 'skipped-permission');
  });
});

describe('syncHuggingFaceSpace', () => {
  const { manifest, huggingFaceReadme, pkgName, pkgVersion, pkgEnginesNode } =
    validateExternalSurfaces(process.cwd());

  it('commits drifted README.md via NDJSON endpoint and warns on Python wrapper version drift', async () => {
    let postedContentType = '';
    let postedBody = '';
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/raw/main/README.md')) {
        return new Response('# Old README', { status: 200 });
      }
      if (url.endsWith('/raw/main/node_setup.py')) {
        return new Response('DEFAULT_NODE_VERSION = "v20.0.0"', {
          status: 200,
        });
      }
      if (url.endsWith('/raw/main/app.py')) {
        return new Response(`NPM_PACKAGE = "${pkgName}"`, { status: 200 });
      }
      if (url.endsWith('/commit/main')) {
        postedContentType =
          (init?.headers as Record<string, string>)['Content-Type'] ?? '';
        postedBody = String(init?.body ?? '');
        return new Response('{}', { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const result = await syncHuggingFaceSpace(
      manifest.huggingFace,
      huggingFaceReadme,
      { name: pkgName, version: pkgVersion, enginesNode: pkgEnginesNode },
      makeBaseSyncOptions(),
      { fetchFn }
    );
    assert.equal(result.status, 'updated');
    assert.equal(postedContentType, 'application/x-ndjson');
    assert.ok(postedBody.includes('"path":"README.md"'));
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /DEFAULT_NODE_VERSION=v20\.0\.0/);
  });
});

describe('patchPortfolioFiles & syncGitHubPagesProfile', () => {
  const { manifest, pkgVersion } = validateExternalSurfaces(process.cwd());
  const profile = manifest.githubPagesProfile;

  it('patches index.html targets and updates sitemap.xml lastmod only when HTML changes', () => {
    const html = makeSamplePortfolioHtml();
    const sitemap = makeSampleSitemap();

    const first = patchPortfolioFiles(html, sitemap, profile, '2027-01-02');
    assert.equal(first.changed, true);
    assert.ok(
      first.indexHtml.includes(
        'Personal site of GehDoc, Software Engineer. Featuring SVG to Video—convert animated SVGs and Lottie (.json, .lottie, .tgs) to WebM, MP4, WebP, aPNG &amp; GIF.'
      )
    );
    assert.ok(first.indexHtml.includes(profile.softwareDescription));
    assert.ok(
      first.sitemapXml.includes(
        '<loc>https://gehdoc.github.io/svg-to-video/</loc>\n    <lastmod>2027-01-02</lastmod>'
      )
    );
    // Other sitemap entry must remain untouched
    assert.ok(
      first.sitemapXml.includes(
        '<loc>https://gehdoc.github.io/</loc>\n    <lastmod>2026-12-14</lastmod>'
      )
    );

    const second = patchPortfolioFiles(
      first.indexHtml,
      first.sitemapXml,
      profile,
      '2027-01-09'
    );
    assert.equal(second.changed, false);
    assert.ok(second.sitemapXml.includes('<lastmod>2027-01-02</lastmod>'));
  });

  it('fails fast when required index.html elements are missing', () => {
    assert.throws(
      () =>
        patchPortfolioFiles(
          '<html><head><title>x</title></head></html>',
          makeSampleSitemap(),
          profile,
          '2027-01-02'
        ),
      /Expected exactly 1 <meta name="description">/
    );
  });

  it('uses env-backed GIT_ASKPASS without token literals on disk and opens/updates PR idempotently', async () => {
    let askpassContent = '';
    const gitCalls: Array<{
      args: readonly string[];
      env: NodeJS.ProcessEnv | undefined;
    }> = [];
    const execFileSyncFn: ExecFileSyncFn = (_file, args, options) => {
      gitCalls.push({ args, env: options.env });
      if (args.includes('clone')) {
        const targetDir = args[args.length - 1];
        fs.mkdirSync(targetDir, { recursive: true });
        fs.writeFileSync(
          path.join(targetDir, 'index.html'),
          makeSamplePortfolioHtml(),
          'utf-8'
        );
        fs.writeFileSync(
          path.join(targetDir, 'sitemap.xml'),
          makeSampleSitemap(),
          'utf-8'
        );
        if (options.env?.GIT_ASKPASS) {
          askpassContent = fs.readFileSync(options.env.GIT_ASKPASS, 'utf-8');
        }
        return '';
      }
      if (args.includes('--porcelain')) {
        return ' M index.html\n M sitemap.xml\n';
      }
      if (args.includes('rev-parse')) {
        throw new Error('no remote branch');
      }
      return '';
    };

    let prCreateCalled = false;
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('/pulls?')) {
        return new Response('[]', { status: 200 });
      }
      if (method === 'POST' && url.endsWith('/pulls')) {
        prCreateCalled = true;
        return new Response(JSON.stringify({ number: 42 }), { status: 201 });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const result = await syncGitHubPagesProfile(
      profile,
      pkgVersion,
      makeBaseSyncOptions(),
      {
        fetchFn,
        execFileSyncFn,
        nowIsoDateFn: () => '2027-01-02',
      }
    );

    assert.equal(result.status, 'pr-opened');
    assert.equal(prCreateCalled, true);
    assert.ok(!askpassContent.includes('ghp_test_portfolio_token'));
    assert.ok(askpassContent.includes('SVG_TO_VIDEO_GIT_TOKEN'));
    assert.ok(
      gitCalls.some(
        (call) =>
          call.args.includes('clone') &&
          call.env?.GIT_TERMINAL_PROMPT === '0' &&
          call.args.includes('credential.helper=')
      )
    );
    const localConfigCall = gitCalls.find((call) =>
      call.args.includes('config')
    );
    assert.equal(localConfigCall?.env?.SVG_TO_VIDEO_GIT_TOKEN, undefined);
    assert.equal(localConfigCall?.env?.DOCKER_PASSWORD, undefined);
  });

  it('treats $ replacement tokens literally in patchPortfolioFiles and escapes < in JSON-LD', () => {
    const html = makeSamplePortfolioHtml();
    const sitemap = makeSampleSitemap();
    const specialProfile = {
      ...profile,
      metaDescription: 'GehDoc SVG to Video $& $1 $$ test',
      softwareDescription: 'Software $& </script> test',
    };
    const patched = patchPortfolioFiles(
      html,
      sitemap,
      specialProfile,
      '2027-01-02'
    );
    assert.ok(
      patched.indexHtml.includes(
        'content="GehDoc SVG to Video $&amp; $1 $$ test"'
      )
    );
    assert.ok(patched.indexHtml.includes('Software $& \\u003c/script> test'));
  });

  it('skips git push and PATCHes existing open PR when remote sync branch matches', async () => {
    const pushedArgs: string[][] = [];
    const execFileSyncFn: ExecFileSyncFn = (_file, args) => {
      if (args.includes('clone')) {
        const targetDir = args[args.length - 1];
        fs.mkdirSync(targetDir, { recursive: true });
        fs.writeFileSync(
          path.join(targetDir, 'index.html'),
          makeSamplePortfolioHtml(),
          'utf-8'
        );
        fs.writeFileSync(
          path.join(targetDir, 'sitemap.xml'),
          makeSampleSitemap(),
          'utf-8'
        );
        return '';
      }
      if (args.includes('--porcelain')) {
        return ' M index.html\n M sitemap.xml\n';
      }
      if (args.includes('push')) {
        pushedArgs.push([...args]);
      }
      return '';
    };

    let patchedPrNumber = 0;
    const fetchFn: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && url.includes('/pulls?')) {
        return new Response(JSON.stringify([{ number: 77 }]), { status: 200 });
      }
      if (method === 'PATCH' && url.endsWith('/pulls/77')) {
        patchedPrNumber = 77;
        return new Response(JSON.stringify({ number: 77 }), { status: 200 });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const result = await syncGitHubPagesProfile(
      profile,
      pkgVersion,
      makeBaseSyncOptions(),
      {
        fetchFn,
        execFileSyncFn,
        formatFilesFn: () => {},
        nowIsoDateFn: () => '2027-01-02',
      }
    );

    assert.equal(result.status, 'pr-updated');
    assert.equal(patchedPrNumber, 77);
    assert.equal(pushedArgs.length, 0);
  });

  it('redacts secret strings from error text', () => {
    const redacted = redactSecrets(
      'git push failed with token ghp_secret_value_1234',
      ['ghp_secret_value_1234']
    );
    assert.equal(redacted, 'git push failed with token ***');
  });
});
