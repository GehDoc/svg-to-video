import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(SCRIPT_DIR, '..');
const OUT_DIR = path.join(WEB_DIR, 'out');
const STORYBOOK_DIR = path.join(WEB_DIR, 'storybook-static');
const BASE_PATH = '/svg-to-video';
const require = createRequire(import.meta.url);

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
};

function parseArgs(argv) {
  let e2e = false;
  let port = 3000;
  const passthrough = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      passthrough.push(...argv.slice(i + 1));
      break;
    }
    if (arg === '--e2e') {
      e2e = true;
    } else if (arg === '--port') {
      const value = argv[++i];
      if (!value || !/^\d+$/.test(value)) {
        throw new Error(`Invalid port number: ${value ?? '(missing)'}`);
      }
      const parsed = Number.parseInt(value, 10);
      if (parsed < 1 || parsed > 65535) {
        throw new Error(`Port out of range (1-65535): ${value}`);
      }
      port = parsed;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/serve-static-export.mjs [--e2e] [--port <number>] [-- <playwright args>]'
      );
      process.exit(0);
    } else {
      passthrough.push(arg);
    }
  }

  return { e2e, port, passthrough };
}

function normalizeForComparison(filePath) {
  return process.platform === 'win32' ? filePath.toLowerCase() : filePath;
}

function isWithinRoot(candidatePath, rootPath) {
  const normCandidate = normalizeForComparison(candidatePath);
  const normRoot = normalizeForComparison(rootPath);
  return (
    normCandidate === normRoot ||
    normCandidate.startsWith(`${normRoot}${path.sep}`)
  );
}

function resolveFileUnderRoot(subPath, candidateRoot, realRoot) {
  if (!subPath.startsWith('/')) return null;

  const candidate = path.resolve(candidateRoot, `.${subPath}`);
  if (!isWithinRoot(candidate, candidateRoot)) return null;

  try {
    let target = candidate;
    const candidateStat = fs.statSync(candidate);
    if (candidateStat.isDirectory()) {
      target = path.join(candidate, 'index.html');
    }

    const targetStat = fs.statSync(target);
    if (!targetStat.isFile()) return null;

    const realTarget = fs.realpathSync.native(target);
    if (!isWithinRoot(realTarget, realRoot)) return null;

    return { filePath: realTarget, size: targetStat.size };
  } catch {
    return null;
  }
}

function parseRequestPathname(rawUrl) {
  try {
    return decodeURIComponent((rawUrl || '/').split('?')[0]);
  } catch {
    return null;
  }
}

function resolveStaticFile(
  pathname,
  { allowRootAlias, mountedOutDir, realOutDir, realStorybookDir }
) {
  if (!pathname || !pathname.startsWith('/')) return null;

  let subPath = null;
  if (pathname === BASE_PATH || pathname.startsWith(`${BASE_PATH}/`)) {
    subPath = pathname.slice(BASE_PATH.length) || '/';
  } else if (allowRootAlias) {
    subPath = pathname;
  } else {
    return null;
  }

  if (
    realStorybookDir &&
    (subPath === '/storybook' || subPath.startsWith('/storybook/'))
  ) {
    const sbRel = subPath.slice('/storybook'.length) || '/';
    return resolveFileUnderRoot(sbRel, realStorybookDir, realStorybookDir);
  }

  return resolveFileUnderRoot(subPath, mountedOutDir, realOutDir);
}

function resolvePlaywrightCliPath() {
  return require.resolve('@playwright/test/cli', {
    paths: [WEB_DIR, path.resolve(WEB_DIR, '..')],
  });
}

async function run() {
  const { e2e, port, passthrough } = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(OUT_DIR) || !fs.statSync(OUT_DIR).isDirectory()) {
    console.error(
      `Missing static export directory: ${OUT_DIR}\nRun "npm run build -w web" first.`
    );
    process.exit(1);
  }

  const realOutDir = fs.realpathSync.native(OUT_DIR);
  const realStorybookDir = fs.existsSync(STORYBOOK_DIR)
    ? fs.realpathSync.native(STORYBOOK_DIR)
    : null;

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'svg-to-video-pages-'));
  let server = null;
  let activeChild = null;
  let cleanedUp = false;

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (activeChild && !activeChild.killed) {
      try {
        activeChild.kill('SIGTERM');
      } catch {
        // ignore child signal errors during teardown
      }
    }
    if (server) {
      try {
        server.close();
        server.closeAllConnections?.();
      } catch {
        // ignore close errors during teardown
      }
    }
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // ignore temp dir cleanup errors
    }
  };

  try {
    const mountedOutDir = path.join(tmpRoot, 'svg-to-video');
    fs.symlinkSync(realOutDir, mountedOutDir, 'junction');

    server = http.createServer((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, {
          Allow: 'GET, HEAD',
          'Content-Type': 'text/plain; charset=utf-8',
        });
        res.end('Method Not Allowed');
        return;
      }

      const pathname = parseRequestPathname(req.url);
      if (!e2e && pathname === '/') {
        res.writeHead(302, { Location: `${BASE_PATH}/` });
        res.end();
        return;
      }

      const resolved = resolveStaticFile(pathname, {
        allowRootAlias: e2e,
        mountedOutDir,
        realOutDir,
        realStorybookDir,
      });

      if (!resolved) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(resolved.filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Length': String(resolved.size),
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(resolved.filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Internal Server Error');
      });
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.pipe(res);
    });

    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });

    if (!e2e) {
      console.log(
        `Serving static export at http://127.0.0.1:${port}${BASE_PATH}/`
      );
      if (realStorybookDir) {
        console.log(
          `Serving Storybook at     http://127.0.0.1:${port}${BASE_PATH}/storybook/`
        );
      }
      console.log(`Temporary mount: ${tmpRoot} (auto-removed on exit)`);
      console.log('Press Ctrl+C to stop.');

      await new Promise((resolve) => {
        const onSignal = () => {
          process.off('SIGINT', onSignal);
          process.off('SIGTERM', onSignal);
          resolve();
        };
        process.on('SIGINT', onSignal);
        process.on('SIGTERM', onSignal);
      });
      return;
    }

    const staticUrl = `http://127.0.0.1:${port}`;
    const probe = await fetch(`${staticUrl}/`);
    const coop = probe.headers.get('cross-origin-opener-policy');
    const coep = probe.headers.get('cross-origin-embedder-policy');
    if (probe.status !== 200 || coop !== null || coep !== null) {
      throw new Error(
        `Unexpected static server headers/status (status=${probe.status}, COOP=${coop}, COEP=${coep})`
      );
    }

    const playwrightCli = resolvePlaywrightCliPath();
    const exitCode = await new Promise((resolve, reject) => {
      const onSignal = (signal) => {
        cleanup();
        process.exit(signal === 'SIGINT' ? 130 : 143);
      };
      process.on('SIGINT', onSignal);
      process.on('SIGTERM', onSignal);

      activeChild = spawn(
        process.execPath,
        [playwrightCli, 'test', '--reporter=list', ...passthrough],
        {
          cwd: WEB_DIR,
          stdio: 'inherit',
          env: {
            ...process.env,
            PLAYWRIGHT_STATIC_URL: staticUrl,
          },
        }
      );

      activeChild.on('error', (err) => {
        process.off('SIGINT', onSignal);
        process.off('SIGTERM', onSignal);
        reject(err);
      });
      activeChild.on('close', (code) => {
        process.off('SIGINT', onSignal);
        process.off('SIGTERM', onSignal);
        activeChild = null;
        resolve(code ?? 1);
      });
    });
    process.exitCode = exitCode;
  } finally {
    cleanup();
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
