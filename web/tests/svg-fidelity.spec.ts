import { test, expect, type Page, type TestInfo } from '@playwright/test';
import {
  ensureOutputDir,
  extractFrame,
  getFrameCount,
  getPixelRGBA,
  SUCCESS_TIMEOUT,
} from '../../tests/helpers/e2e.js';
import { getTestOutputPath, gotoIsolated } from './helpers/web-e2e.js';

ensureOutputDir();

/**
 * Generates a minimal, self-contained TrueType font (736 base64 chars) whose
 * glyph 'A' (U+0041) is a solid full-em square (0..1000 x 0..1000).
 * Fallback sans-serif 'A' leaves top corners and baseline-left empty, making
 * pixel assertions 100% deterministic across OSes and CI runners.
 */
function buildSolidBlockTtfBase64(): string {
  const u16 = (v: number) => {
    const b = Buffer.alloc(2);
    b.writeUInt16BE(v);
    return b;
  };
  const i16 = (v: number) => {
    const b = Buffer.alloc(2);
    b.writeInt16BE(v);
    return b;
  };
  const u32 = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(v >>> 0);
    return b;
  };
  const pad4 = (buf: Buffer) =>
    buf.length % 4 === 0
      ? buf
      : Buffer.concat([buf, Buffer.alloc(4 - (buf.length % 4))]);
  const checksum = (buf: Buffer) => {
    const p = pad4(buf);
    let sum = 0;
    for (let i = 0; i < p.length; i += 4) sum = (sum + p.readUInt32BE(i)) >>> 0;
    return sum;
  };

  const glyf1 = pad4(
    Buffer.concat([
      i16(1),
      i16(0),
      i16(0),
      i16(1000),
      i16(1000),
      u16(3),
      u16(0),
      Buffer.from([0x01, 0x01, 0x01, 0x01]),
      i16(0),
      i16(1000),
      i16(0),
      i16(-1000),
      i16(0),
      i16(0),
      i16(1000),
      i16(0),
    ])
  );
  const loca = Buffer.concat([u16(0), u16(0), u16(glyf1.length / 2)]);
  const hmtx = Buffer.concat([u16(500), i16(0), u16(1000), i16(0)]);
  const hhea = Buffer.concat([
    u32(0x00010000),
    i16(1000),
    i16(0),
    i16(0),
    u16(1000),
    i16(0),
    i16(0),
    i16(1000),
    i16(1),
    i16(0),
    i16(0),
    Buffer.alloc(8),
    i16(0),
    u16(2),
  ]);
  const maxp = Buffer.concat([
    u32(0x00010000),
    u16(2),
    u16(4),
    u16(1),
    u16(0),
    u16(0),
    u16(1),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
  ]);
  const head = Buffer.concat([
    u32(0x00010000),
    u32(0x00010000),
    u32(0),
    u32(0x5f0f3cf5),
    u16(0x000b),
    u16(1000),
    Buffer.alloc(16),
    i16(0),
    i16(0),
    i16(1000),
    i16(1000),
    u16(0),
    u16(8),
    i16(2),
    i16(0),
    i16(0),
  ]);
  const cmapSub = Buffer.concat([
    u16(4),
    u16(32),
    u16(0),
    u16(4),
    u16(4),
    u16(1),
    u16(0),
    u16(0x41),
    u16(0xffff),
    u16(0),
    u16(0x41),
    u16(0xffff),
    i16(-0x40),
    i16(1),
    u16(0),
    u16(0),
  ]);
  const cmap = Buffer.concat([
    u16(0),
    u16(1),
    u16(3),
    u16(1),
    u32(12),
    cmapSub,
  ]);
  const familyStr = Buffer.from('SolidBlock', 'utf16le').swap16();
  const name = Buffer.concat([
    u16(0),
    u16(1),
    u16(18),
    u16(3),
    u16(1),
    u16(0x0409),
    u16(1),
    u16(familyStr.length),
    u16(0),
    familyStr,
  ]);
  const post = Buffer.concat([
    u32(0x00030000),
    u32(0),
    i16(0),
    i16(0),
    u32(0),
    Buffer.alloc(16),
  ]);
  const os2 = Buffer.alloc(86);
  os2.writeUInt16BE(1, 0);
  os2.writeInt16BE(1000, 2);
  os2.writeUInt16BE(400, 4);
  os2.writeUInt16BE(5, 6);
  os2.writeUInt16BE(0x0040, 62);
  os2.writeUInt16BE(0x41, 64);
  os2.writeUInt16BE(0x41, 66);
  os2.writeInt16BE(1000, 68);
  os2.writeInt16BE(0, 70);
  os2.writeInt16BE(0, 72);
  os2.writeUInt16BE(1000, 74);
  os2.writeUInt16BE(0, 76);

  const tables: Array<[string, Buffer]> = [
    ['OS/2', os2],
    ['cmap', cmap],
    ['glyf', glyf1],
    ['head', head],
    ['hhea', hhea],
    ['hmtx', hmtx],
    ['loca', loca],
    ['maxp', maxp],
    ['name', name],
    ['post', post],
  ];
  const header = Buffer.concat([
    u32(0x00010000),
    u16(tables.length),
    u16(128),
    u16(3),
    u16(tables.length * 16 - 128),
  ]);
  let offset = 12 + tables.length * 16;
  const dir: Buffer[] = [];
  const bodies: Buffer[] = [];
  for (const [tag, buf] of tables) {
    const padded = pad4(buf);
    dir.push(
      Buffer.concat([
        Buffer.from(tag, 'ascii'),
        u32(checksum(buf)),
        u32(offset),
        u32(buf.length),
      ])
    );
    bodies.push(padded);
    offset += padded.length;
  }
  const font = Buffer.concat([header, ...dir, ...bodies]);
  const adj = (0xb1b0afba - checksum(font)) >>> 0;
  const headOff = tables.findIndex(([tag]) => tag === 'head');
  const headDataOffset = dir[headOff].readUInt32BE(8);
  font.writeUInt32BE(adj, headDataOffset + 8);
  return font.toString('base64');
}

async function renderSvgToPngFrames(
  page: Page,
  testInfo: TestInfo,
  name: string,
  svg: string,
  opts: {
    captureMethod: 'optimal' | 'high-fidelity';
    duration?: string;
    fps?: string;
    expectWarningSubstring?: string;
  }
): Promise<{ startFrame: string; midFrame: string }> {
  await gotoIsolated(page);

  const loadingPanel = page.locator('.seo-fallback');
  await expect(loadingPanel).toBeVisible({ timeout: SUCCESS_TIMEOUT });
  await expect(loadingPanel).toBeHidden({ timeout: SUCCESS_TIMEOUT });

  await page.setInputFiles('input[type="file"]', {
    name: `${name}.svg`,
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(svg, 'utf-8'),
  });

  if (opts.expectWarningSubstring) {
    const notice = page.locator('.source-warnings');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(opts.expectWarningSubstring);
  }

  await page.selectOption('#format', 'gif');
  await page.uncheck('#transparent');
  await page.selectOption('#capture-method', opts.captureMethod);
  await page.fill('#duration', opts.duration ?? '1');
  await page.fill('#fps', opts.fps ?? '10');

  const exportButton = page.getByRole('button', { name: /Export gif/i });
  await expect(exportButton).toBeEnabled();
  await exportButton.click();

  const successCard = page.locator('.success-card');
  await expect(successCard).toBeVisible({ timeout: SUCCESS_TIMEOUT });

  const downloadPromise = page.waitForEvent('download');
  await successCard
    .getByRole('button', { name: 'Download', exact: true })
    .click();
  const download = await downloadPromise;

  const outputPath = getTestOutputPath(testInfo, `${name}.gif`);
  await download.saveAs(outputPath);

  expect(getFrameCount(outputPath)).toBe(10);

  const startFrame = getTestOutputPath(testInfo, `${name}-start.png`);
  const midFrame = getTestOutputPath(testInfo, `${name}-mid.png`);
  extractFrame(outputPath, startFrame, 0);
  extractFrame(outputPath, midFrame, 0.5);
  return { startFrame, midFrame };
}

test.describe('SVG Bake & Clean Fidelity (Issue #327)', () => {
  test('optimal mode captures individual CSS transforms, transform-box, vector-effect, paint-order, and markers', async ({
    page,
  }, testInfo) => {
    const svg = `
      <svg width="200" height="120" viewBox="0 0 200 120" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="dot" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="10" markerHeight="10">
            <circle cx="5" cy="5" r="5" fill="#0000ff" />
          </marker>
        </defs>
        <style>
          @keyframes slide-ind {
            from { translate: 0px 0px; scale: 1; }
            to { translate: 100px 0px; scale: 1.5; }
          }
          @keyframes spin-fill {
            from { rotate: 0deg; }
            to { rotate: 180deg; }
          }
          #mover {
            transform-box: fill-box;
            transform-origin: center;
            animation: slide-ind 1s linear forwards;
          }
          #spinner {
            transform-box: fill-box;
            transform-origin: center;
            animation: spin-fill 1s linear forwards;
          }
          #marker-line {
            marker-end: url(#dot);
          }
          #paint-box {
            paint-order: stroke fill;
          }
          #non-scale {
            vector-effect: non-scaling-stroke;
          }
        </style>
        <rect width="200" height="120" fill="#000000" />
        <rect id="mover" x="10" y="10" width="30" height="30" fill="#ff0000" />
        <!-- With transform-box: fill-box + center origin, rotating 90deg around (130, 80) keeps horizontal bar vertical through (130, 80) -->
        <rect id="spinner" x="110" y="75" width="40" height="10" fill="#00ff00" />
        <line id="marker-line" x1="20" y1="80" x2="70" y2="80" stroke="#ffffff" stroke-width="2" />
        <!-- With paint-order: stroke fill, red fill covers inner stroke half at (25, 100) -->
        <rect id="paint-box" x="15" y="92" width="20" height="16" fill="#ff0000" stroke="#00ff00" stroke-width="10" />
        <!-- With vector-effect: non-scaling-stroke, 10x-scaled stroke stays 2px tall at y=100 (y=95 stays black) -->
        <g transform="translate(175, 100) scale(10, 10)">
          <line id="non-scale" x1="-2" y1="0" x2="2" y2="0" stroke="#00ffff" stroke-width="2" />
        </g>
      </svg>
    `.trim();

    const { startFrame, midFrame } = await renderSvgToPngFrames(
      page,
      testInfo,
      'optimal-props',
      svg,
      { captureMethod: 'optimal' }
    );

    // Individual translate moves red box from x=25 to x~75 at t=0.5s
    expect(getPixelRGBA(startFrame, 25, 25).r).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 75, 25).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 25, 25).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 75, 25).r).toBeGreaterThan(200);

    // transform-box: fill-box rotates bar around its own center (130, 80) so (130, 66) turns green at t=0.5s (90deg)
    expect(getPixelRGBA(startFrame, 130, 66).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 130, 66).g).toBeGreaterThan(200);

    // marker-end renders blue circle at line endpoint (70, 80)
    expect(getPixelRGBA(startFrame, 70, 74).b).toBeGreaterThan(200);

    // paint-order: stroke fill keeps red fill visible inside thick green stroke at (25, 100)
    const paintPx = getPixelRGBA(startFrame, 25, 100);
    expect(paintPx.r).toBeGreaterThan(200);
    expect(paintPx.g).toBeLessThan(50);

    // vector-effect: non-scaling-stroke keeps 10x-scaled line 2px thin at y=100 instead of 20px thick
    expect(getPixelRGBA(startFrame, 175, 100).b).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 175, 95).b).toBeLessThan(50);
  });

  test('preserves sanitized @font-face base64 fonts across Bake & Clean frames', async ({
    page,
  }, testInfo) => {
    const fontB64 = buildSolidBlockTtfBase64();
    const svg = `
      <svg width="220" height="120" viewBox="0 0 220 120" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <style>
            @font-face {
              font-family: "SolidBlock";
              src: url("https://evil.invalid/blocked.woff2"), url("data:font/ttf;base64,${fontB64}") format("truetype");
            }
          </style>
        </defs>
        <rect width="220" height="120" fill="#000000" />
        <text x="10" y="100" font-family="SolidBlock, sans-serif" font-size="80" fill="#00ff00">
          A
          <animate attributeName="x" from="10" to="110" dur="1s" fill="freeze" />
        </text>
      </svg>
    `.trim();

    const { startFrame, midFrame } = await renderSvgToPngFrames(
      page,
      testInfo,
      'font-face-preserve',
      svg,
      { captureMethod: 'optimal' }
    );

    // SolidBlock 'A' at t=0 fills (10..90, 20..100) -> top-left (15, 25) & top-right (85, 25) are solid green
    expect(getPixelRGBA(startFrame, 15, 25).g).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 85, 25).g).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 135, 25).g).toBeLessThan(50);

    // At t=0.5s, x=60 fills (60..140, 20..100) -> (15, 25) is black, (135, 25) is solid green
    expect(getPixelRGBA(midFrame, 15, 25).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 135, 25).g).toBeGreaterThan(200);
  });

  test('snapshots non-CSS SMIL animVal attributes & animateMotion, and shows non-blocking warning for unsupported SMIL', async ({
    page,
  }, testInfo) => {
    const svg = `
      <svg width="240" height="220" viewBox="0 0 240 220" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="0" gradientTransform="rotate(0 0.5 0.5)">
            <stop offset="0" stop-color="#ff0000">
              <animate attributeName="offset" from="0" to="0.9" dur="1s" fill="freeze" />
            </stop>
            <stop offset="1" stop-color="#0000ff" />
            <animateTransform attributeName="gradientTransform" type="rotate" from="0 0.5 0.5" to="180 0.5 0.5" dur="1s" fill="freeze" />
          </linearGradient>
          <filter id="blur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="0">
              <animate attributeName="stdDeviation" from="0" to="10" dur="1s" fill="freeze" />
            </feGaussianBlur>
          </filter>
          <path id="tp" d="M 10 205 L 230 205" />
        </defs>
        <rect width="240" height="220" fill="#000000" />

        <!-- 1. polygon points -->
        <polygon points="10,10 30,10 30,35 10,35" fill="#ff0000">
          <animate attributeName="points" from="10,10 30,10 30,35 10,35" to="10,10 150,10 150,35 10,35" dur="1s" fill="freeze" />
        </polygon>

        <!-- 2. path d -->
        <path d="M 10 55 L 30 55" stroke="#00ff00" stroke-width="14">
          <animate attributeName="d" from="M 10 55 L 30 55" to="M 10 55 L 150 55" dur="1s" fill="freeze" />
        </path>

        <!-- 3. linearGradient stop offset + gradientTransform -->
        <rect x="10" y="75" width="120" height="25" fill="url(#g)" />

        <!-- 4. feGaussianBlur stdDeviation -->
        <rect x="160" y="15" width="30" height="30" fill="#ffff00" filter="url(#blur)" />

        <!-- 5. animateMotion inside translated <g> -->
        <g transform="translate(10, 125)">
          <circle r="12" fill="#00ffff" style="transform-origin: center;">
            <animateMotion path="M 10 0 L 170 0" dur="1s" fill="freeze" />
          </circle>
        </g>

        <!-- 6. textPath startOffset -->
        <text font-size="22" font-weight="bold" fill="#ff00ff" font-family="sans-serif">
          <textPath href="#tp" startOffset="0%">
            ████
            <animate attributeName="startOffset" from="0%" to="70%" dur="1s" fill="freeze" />
          </textPath>
        </text>

        <!-- 7. Unsupported SMIL triggers non-blocking warning -->
        <rect x="0" y="0" width="1" height="1" opacity="0">
          <animateColor attributeName="fill" from="red" to="blue" dur="1s" />
        </rect>
      </svg>
    `.trim();

    const { startFrame, midFrame } = await renderSvgToPngFrames(
      page,
      testInfo,
      'smil-animval',
      svg,
      {
        captureMethod: 'optimal',
        expectWarningSubstring: 'animateColor',
      }
    );

    // 1. polygon points expands past x=75 by t=0.5s
    expect(getPixelRGBA(startFrame, 75, 22).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 75, 22).r).toBeGreaterThan(200);

    // 2. path d extends past x=75 by t=0.5s
    expect(getPixelRGBA(startFrame, 75, 55).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 75, 55).g).toBeGreaterThan(200);

    // 3. gradientTransform (90deg) + stop offset shift rotates/pushes red stop across (70, 96)
    const gStartLeft = getPixelRGBA(startFrame, 20, 88);
    const gMidLeft = getPixelRGBA(midFrame, 20, 88);
    expect(gStartLeft.r).toBeGreaterThan(180);
    expect(gMidLeft.r).toBeGreaterThan(180);
    const gStartBottom = getPixelRGBA(startFrame, 70, 96);
    const gMidBottom = getPixelRGBA(midFrame, 70, 96);
    expect(Math.abs(gMidBottom.r - gStartBottom.r)).toBeGreaterThan(40);

    // 4. feGaussianBlur stdDeviation spills yellow outside crisp box edge at (154, 30)
    expect(getPixelRGBA(startFrame, 154, 30).r).toBeLessThan(20);
    expect(getPixelRGBA(midFrame, 154, 30).r).toBeGreaterThan(20);

    // 5. animateMotion inside translated <g> moves cyan dot from (20, 125) to (100, 125)
    expect(getPixelRGBA(startFrame, 20, 125).g).toBeGreaterThan(200);
    expect(getPixelRGBA(startFrame, 100, 125).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 20, 125).g).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 100, 125).g).toBeGreaterThan(200);

    // 6. textPath startOffset shifts magenta block rightward
    expect(getPixelRGBA(startFrame, 25, 198).r).toBeGreaterThan(150);
    expect(getPixelRGBA(midFrame, 25, 198).r).toBeLessThan(50);
    expect(getPixelRGBA(midFrame, 110, 198).r).toBeGreaterThan(150);
  });

  test('snapshots SMIL viewBox animation across frames', async ({
    page,
  }, testInfo) => {
    const svg = `
      <svg width="200" height="100" viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">
        <animate attributeName="viewBox" from="0 0 200 100" to="0 0 100 50" dur="1s" fill="freeze" />
        <rect width="200" height="100" fill="#000000" />
        <rect x="0" y="0" width="50" height="50" fill="#00ff00" />
      </svg>
    `.trim();

    const { startFrame, midFrame } = await renderSvgToPngFrames(
      page,
      testInfo,
      'smil-viewbox',
      svg,
      { captureMethod: 'optimal' }
    );

    // At t=0 viewBox is 0 0 200 100 -> green rect covers x=0..50, so (60, 25) is black
    expect(getPixelRGBA(startFrame, 60, 25).g).toBeLessThan(50);
    // At t=0.5s viewBox is 0 0 150 75 -> green rect scales to x=0..66.7, so (60, 25) is green
    expect(getPixelRGBA(midFrame, 60, 25).g).toBeGreaterThan(200);
  });
});
