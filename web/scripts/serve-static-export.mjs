import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(SCRIPT_DIR, '..');
const OUT_DIR = path.join(WEB_DIR, 'out');
const PKG = JSON.parse(
  fs.readFileSync(path.join(WEB_DIR, 'package.json'), 'utf8')
);
const BASE_PATH = new URL(PKG.homepage).pathname.replace(/\/+$/, '');
const MOUNT_SEGMENT = BASE_PATH.replace(/^\/+/, '');
const PORT = '3000';

if (!fs.existsSync(OUT_DIR) || !fs.statSync(OUT_DIR).isDirectory()) {
  console.error(
    `Missing static export directory: ${OUT_DIR}\nRun "npm run build -w web" first.`
  );
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svg-to-video-pages-'));
let cleanedUp = false;
const cleanup = () => {
  if (cleanedUp) return;
  cleanedUp = true;
  fs.rmSync(tmpDir, { recursive: true, force: true });
};

try {
  const serveRoot = MOUNT_SEGMENT ? path.join(tmpDir, MOUNT_SEGMENT) : tmpDir;
  if (MOUNT_SEGMENT) {
    fs.mkdirSync(path.dirname(serveRoot), { recursive: true });
    fs.symlinkSync(OUT_DIR, serveRoot, 'junction');
  }
  const targetDir = MOUNT_SEGMENT ? tmpDir : OUT_DIR;
  console.log(`Serving static export at http://localhost:${PORT}${BASE_PATH}/`);
  console.log(`Temporary mount: ${tmpDir} (removed on exit)`);

  const child = spawn('npx', ['-y', 'serve', targetDir, '-l', PORT], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  const forwardSignal = (signal) => {
    if (!child.killed) child.kill(signal);
  };
  process.on('SIGINT', forwardSignal);
  process.on('SIGTERM', forwardSignal);

  const exitCode = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (signal === 'SIGINT') resolve(130);
      else if (signal === 'SIGTERM') resolve(143);
      else resolve(code ?? 0);
    });
  });

  process.off('SIGINT', forwardSignal);
  process.off('SIGTERM', forwardSignal);
  process.exitCode = exitCode;
} finally {
  cleanup();
}
