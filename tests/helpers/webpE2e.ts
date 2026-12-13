import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { parseWebpInfo } from '../../shared/webpMuxer.js';

interface AnmfFrameBox {
  buffer: Buffer;
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  canvasW: number;
  canvasH: number;
}

export function isWebpFile(filePath: string): boolean {
  return filePath.toLowerCase().endsWith('.webp');
}

/**
 * Extract probe-compatible metadata from an animated or static WebP file.
 * Bundled `ffprobe-static` cannot parse `ANIM`/`ANMF` chunks in animated WebP containers,
 * so dimensions, alpha, loop count, and XMP tags are inspected directly via RIFF chunks.
 */
export function getWebpProbeMetadata(filePath: string): Record<string, string> {
  const info = parseWebpInfo(fs.readFileSync(filePath));
  const data: Record<string, string> = {
    width: String(info.width),
    height: String(info.height),
    pix_fmt: info.hasAlpha ? 'yuva420p' : 'yuv420p',
  };
  if (info.loopCount !== undefined) {
    data['loop'] = String(info.loopCount);
  }
  if (info.xmpTitle !== undefined) {
    data['TAG:title'] = info.xmpTitle;
  }
  if (info.xmpComment !== undefined) {
    data['TAG:comment'] = info.xmpComment;
  }
  return data;
}

export function getWebpFrameCount(filePath: string): number {
  return parseWebpInfo(fs.readFileSync(filePath)).frameCount;
}

export function hasWebpAlphaStream(filePath: string): boolean {
  return parseWebpInfo(fs.readFileSync(filePath)).hasAlpha;
}

/**
 * Unwrap the first `ANMF` frame from an animated WebP container into a standalone static WebP.
 * Bundled `ffmpeg-static`'s `webp` decoder fails on animated containers containing `ANIM`/`ANMF`
 * chunks, whereas it can decode single-frame (`VP8X` + `ICCP` + `ALPH`/`VP8`/`VP8L`) images.
 */
function buildStaticWebpFromFirstAnmf(webpBytes: Buffer): AnmfFrameBox | null {
  if (webpBytes.length < 12) return null;
  const info = parseWebpInfo(webpBytes);
  let offset = 12;
  let iccpChunk: Buffer | null = null;
  let firstFramePayload: Buffer | null = null;
  let frameX = 0;
  let frameY = 0;
  let frameW = info.width;
  let frameH = info.height;

  while (offset + 8 <= webpBytes.length) {
    const fourcc = webpBytes.toString('ascii', offset, offset + 4);
    const size = webpBytes.readUInt32LE(offset + 4);
    const padded = 8 + size + (size & 1);
    if (offset + padded > webpBytes.length) break;
    if (fourcc === 'ICCP' && !iccpChunk) {
      iccpChunk = webpBytes.subarray(offset, offset + padded);
    } else if (fourcc === 'ANMF' && size > 16 && !firstFramePayload) {
      const anmf = webpBytes.subarray(offset + 8, offset + 8 + size);
      frameX = (anmf[0] | (anmf[1] << 8) | (anmf[2] << 16)) * 2;
      frameY = (anmf[3] | (anmf[4] << 8) | (anmf[5] << 16)) * 2;
      frameW = (anmf[6] | (anmf[7] << 8) | (anmf[8] << 16)) + 1;
      frameH = (anmf[9] | (anmf[10] << 8) | (anmf[11] << 16)) + 1;
      firstFramePayload = webpBytes.subarray(offset + 24, offset + 8 + size);
    }
    offset += padded;
  }

  if (!firstFramePayload) return null;

  const vp8xPayload = Buffer.alloc(10);
  vp8xPayload[0] = (info.hasAlpha ? 0x10 : 0) | (iccpChunk ? 0x20 : 0);
  vp8xPayload[4] = (frameW - 1) & 0xff;
  vp8xPayload[5] = ((frameW - 1) >> 8) & 0xff;
  vp8xPayload[6] = ((frameW - 1) >> 16) & 0xff;
  vp8xPayload[7] = (frameH - 1) & 0xff;
  vp8xPayload[8] = ((frameH - 1) >> 8) & 0xff;
  vp8xPayload[9] = ((frameH - 1) >> 16) & 0xff;

  const vp8xChunk = Buffer.alloc(18);
  vp8xChunk.write('VP8X', 0, 'ascii');
  vp8xChunk.writeUInt32LE(10, 4);
  vp8xPayload.copy(vp8xChunk, 8);

  const chunks: Uint8Array[] = [vp8xChunk];
  if (iccpChunk) chunks.push(iccpChunk);
  chunks.push(firstFramePayload);
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'ascii');

  return {
    buffer: Buffer.concat([header, body]),
    frameX,
    frameY,
    frameW,
    frameH,
    canvasW: info.width,
    canvasH: info.height,
  };
}

/**
 * Composite a decoded `ANMF` sub-rectangle onto the full canvas dimensions.
 * Needed because `libwebp_anim` trims transparent margins and stores frame offsets in `ANMF`.
 */
function compositeSubRectPng(
  rawSubFramePath: string,
  box: AnmfFrameBox,
  outputPath: string
): void {
  const subPng = PNG.sync.read(fs.readFileSync(rawSubFramePath));
  const fullPng = new PNG({
    width: box.canvasW,
    height: box.canvasH,
    fill: true,
  });
  fullPng.data.fill(0);

  for (let y = 0; y < subPng.height; y++) {
    const dstY = box.frameY + y;
    if (dstY < 0 || dstY >= box.canvasH) continue;
    for (let x = 0; x < subPng.width; x++) {
      const dstX = box.frameX + x;
      if (dstX < 0 || dstX >= box.canvasW) continue;
      const srcIdx = (y * subPng.width + x) << 2;
      const dstIdx = (dstY * box.canvasW + dstX) << 2;
      fullPng.data[dstIdx] = subPng.data[srcIdx];
      fullPng.data[dstIdx + 1] = subPng.data[srcIdx + 1];
      fullPng.data[dstIdx + 2] = subPng.data[srcIdx + 2];
      fullPng.data[dstIdx + 3] = subPng.data[srcIdx + 3];
    }
  }

  fs.writeFileSync(outputPath, PNG.sync.write(fullPng));
}

/**
 * Extract frame 0 from an animated or static WebP file into a full-canvas RGBA PNG.
 */
export function extractWebpFirstFrame(
  webpPath: string,
  outputFramePath: string,
  decodeStaticFrame: (staticImagePath: string, outPngPath: string) => void
): boolean {
  const anmfBox = buildStaticWebpFromFirstAnmf(fs.readFileSync(webpPath));
  if (!anmfBox) {
    // Already a single-frame static WebP without ANMF; FFmpeg can decode directly
    decodeStaticFrame(webpPath, outputFramePath);
    return true;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webp-frame-'));
  try {
    const staticWebpPath = path.join(tmpDir, 'frame0.webp');
    const rawSubFramePath = path.join(tmpDir, 'raw-frame0.png');
    fs.writeFileSync(staticWebpPath, anmfBox.buffer);
    decodeStaticFrame(staticWebpPath, rawSubFramePath);
    compositeSubRectPng(rawSubFramePath, anmfBox, outputFramePath);
    return true;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
