import path from 'path';
import { spawnSync, execFileSync } from 'child_process';
import fs from 'node:fs';
import os from 'node:os';
import { PNG } from 'pngjs';
import ffprobeStatic from 'ffprobe-static';
import { resolveFfmpegPath } from '../../src/utils/ffmpegResolver.js';
import { parseWebpInfo } from '../../shared/webpMuxer.js';

export const FIXTURE_DIR_RELATIVE = './tests/fixtures';
export const OUTPUT_DIR_RELATIVE = './out-dir-test';
export const SUCCESS_TIMEOUT = 30000;

export const ensureOutputDir = () => {
  if (!fs.existsSync(OUTPUT_DIR_RELATIVE)) {
    fs.mkdirSync(OUTPUT_DIR_RELATIVE, { recursive: true });
  }
};

export const getTestPaths = (fixtureName: string, extension = '.webm') => {
  return {
    inputFile: path.join(FIXTURE_DIR_RELATIVE, `${fixtureName}.svg`),
    outputFile: path.join(OUTPUT_DIR_RELATIVE, `${fixtureName}${extension}`),
  };
};

function buildStaticWebpFromFirstAnmf(webpBytes: Buffer): {
  buffer: Buffer;
  frameX: number;
  frameY: number;
  frameW: number;
  frameH: number;
  canvasW: number;
  canvasH: number;
} | null {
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

export const getProbeMetadata = (filePath: string): Record<string, string> => {
  if (filePath.toLowerCase().endsWith('.webp') && fs.existsSync(filePath)) {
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

  const output = execFileSync(
    ffprobeStatic.path,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,pix_fmt:format=duration:format_tags:stream_tags',
      '-of',
      'default=noprint_wrappers=1:nokey=0',
      filePath,
    ],
    { encoding: 'utf-8' }
  );

  const data: Record<string, string> = {};
  output.split('\n').forEach((line) => {
    const [key, value] = line.split('=');
    if (key && value !== undefined) data[key] = value;
  });

  if (
    (filePath.endsWith('.png') || filePath.endsWith('.apng')) &&
    fs.existsSync(filePath)
  ) {
    const buffer = fs.readFileSync(filePath);
    // Parse PNG tEXt chunks (signature is 8 bytes)
    let offset = 8;
    while (offset < buffer.length - 4) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.toString('ascii', offset + 4, offset + 8);
      if (type === 'tEXt') {
        const chunkData = buffer.subarray(offset + 8, offset + 8 + length);
        const nullIdx = chunkData.indexOf(0);
        if (nullIdx !== -1) {
          const keyword = chunkData.toString('ascii', 0, nullIdx);
          const text = chunkData.toString('utf-8', nullIdx + 1);
          data[`TAG:${keyword.toLowerCase()}`] = text;
        }
      }
      offset += 12 + length;
    }
  }

  if (filePath.endsWith('.gif') && fs.existsSync(filePath)) {
    const buffer = fs.readFileSync(filePath);
    // Look for Comment Extension: 0x21 0xFE
    for (let i = 0; i < buffer.length - 2; i++) {
      if (buffer[i] === 0x21 && buffer[i + 1] === 0xfe) {
        let offset = i + 2;
        let commentText = '';
        while (offset < buffer.length) {
          const blockSize = buffer[offset];
          if (blockSize === 0) break;
          commentText += buffer.toString(
            'utf-8',
            offset + 1,
            offset + 1 + blockSize
          );
          offset += 1 + blockSize;
        }
        if (commentText) {
          const sepIdx = commentText.indexOf(' - ');
          if (sepIdx !== -1) {
            data['TAG:title'] = commentText.substring(0, sepIdx);
            data['TAG:comment'] = commentText.substring(sepIdx + 3);
          } else {
            data['TAG:comment'] = commentText;
          }
        }
        break;
      }
    }
  }

  return data;
};

export const getFrameCount = (filePath: string): number => {
  if (filePath.toLowerCase().endsWith('.webp') && fs.existsSync(filePath)) {
    return parseWebpInfo(fs.readFileSync(filePath)).frameCount;
  }

  // Try nb_frames first (fast, from metadata)
  const output = execFileSync(
    ffprobeStatic.path,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=nb_frames',
      '-of',
      'default=nokey=1:noprint_wrappers=1',
      filePath,
    ],
    { encoding: 'utf-8' }
  ).trim();

  let count = parseInt(output, 10);

  // If nb_frames is missing (e.g. GIF, aPNG), count them manually
  if (isNaN(count)) {
    const manualOutput = execFileSync(
      ffprobeStatic.path,
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-count_frames',
        '-show_entries',
        'stream=nb_read_frames',
        '-of',
        'default=nokey=1:noprint_wrappers=1',
        filePath,
      ],
      { encoding: 'utf-8' }
    ).trim();
    count = parseInt(manualOutput, 10);
  }

  return count;
};

export const extractFrame = (
  videoPath: string,
  framePath: string,
  timestampSeconds?: number
): boolean => {
  let tmpDir: string | null = null;
  let sourcePath = videoPath;
  let anmfBox: ReturnType<typeof buildStaticWebpFromFirstAnmf> = null;
  let rawFramePath = framePath;

  try {
    if (videoPath.toLowerCase().endsWith('.webp')) {
      anmfBox = buildStaticWebpFromFirstAnmf(fs.readFileSync(videoPath));
      if (anmfBox) {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webp-frame-'));
        sourcePath = path.join(tmpDir, 'frame0.webp');
        rawFramePath = path.join(tmpDir, 'raw-frame0.png');
        fs.writeFileSync(sourcePath, anmfBox.buffer);
      }
    }

    const args = ['-y'];
    if (sourcePath.endsWith('.webm')) {
      // Explicitly use libvpx-vp9 to preserve the alpha channel during decoding,
      // as the default decoder may flatten transparent backgrounds to black.
      args.push('-c:v', 'libvpx-vp9');
    }
    args.push('-i', sourcePath);
    if (timestampSeconds !== undefined && timestampSeconds > 0 && !tmpDir) {
      args.push('-ss', String(timestampSeconds));
    }
    args.push('-vframes', '1', '-pix_fmt', 'rgba', rawFramePath);

    const ffmpegCmd = resolveFfmpegPath();
    const result = spawnSync(ffmpegCmd, args, { stdio: 'pipe' });

    if (result.status !== 0) {
      throw new Error(
        `ffmpeg failed to extract frame: ${result.stderr.toString()}`
      );
    }

    if (!fs.existsSync(rawFramePath)) {
      throw new Error(`ffmpeg failed to create frame at ${rawFramePath}`);
    }

    if (anmfBox) {
      const subPng = PNG.sync.read(fs.readFileSync(rawFramePath));
      const fullPng = new PNG({
        width: anmfBox.canvasW,
        height: anmfBox.canvasH,
        fill: true,
      });
      fullPng.data.fill(0);
      for (let y = 0; y < subPng.height; y++) {
        const dstY = anmfBox.frameY + y;
        if (dstY < 0 || dstY >= anmfBox.canvasH) continue;
        for (let x = 0; x < subPng.width; x++) {
          const dstX = anmfBox.frameX + x;
          if (dstX < 0 || dstX >= anmfBox.canvasW) continue;
          const srcIdx = (y * subPng.width + x) << 2;
          const dstIdx = (dstY * anmfBox.canvasW + dstX) << 2;
          fullPng.data[dstIdx] = subPng.data[srcIdx];
          fullPng.data[dstIdx + 1] = subPng.data[srcIdx + 1];
          fullPng.data[dstIdx + 2] = subPng.data[srcIdx + 2];
          fullPng.data[dstIdx + 3] = subPng.data[srcIdx + 3];
        }
      }
      fs.writeFileSync(framePath, PNG.sync.write(fullPng));
    }

    return true;
  } finally {
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
};

export const getPixelRGBA = (
  imagePath: string,
  x = 0,
  y = 0
): { r: number; g: number; b: number; a: number } => {
  const data = fs.readFileSync(imagePath);
  const png = PNG.sync.read(data);
  const idx = (png.width * y + x) << 2;
  return {
    r: png.data[idx],
    g: png.data[idx + 1],
    b: png.data[idx + 2],
    a: png.data[idx + 3],
  };
};

export const isPixelTransparent = (
  imagePath: string,
  x = 0,
  y = 0,
  tolerance = 5
): boolean => {
  const pixel = getPixelRGBA(imagePath, x, y);
  return pixel.a <= tolerance;
};

export const hasAlphaStream = (filePath: string): boolean => {
  if (filePath.toLowerCase().endsWith('.webp') && fs.existsSync(filePath)) {
    return parseWebpInfo(fs.readFileSync(filePath)).hasAlpha;
  }
  const data = getProbeMetadata(filePath);
  // WebM uses alpha_mode tag
  if (data['TAG:alpha_mode'] === '1') return true;
  // PNG, GIF report alpha in pix_fmt (rgba, bgra, yuva420p, etc.)
  if (data['pix_fmt'] && data['pix_fmt'].includes('a')) return true;
  return false;
};
