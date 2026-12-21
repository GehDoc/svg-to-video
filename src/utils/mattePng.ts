import { PNG } from 'pngjs';
import {
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '#shared/dimensionUtils.js';

export type RgbColor = readonly [number, number, number];

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const HEX_COLOR_RE = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const VALID_COLOR_TYPES = new Set([0, 2, 3, 4, 6]);
const VALID_BIT_DEPTHS = new Set([1, 2, 4, 8, 16]);

function clampByte(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid color channel value: ${value}`);
  }
  return Math.max(0, Math.min(255, Math.round(value)));
}

/**
 * Flattens an RGBA color onto an opaque white (#ffffff) backing so translucent
 * matte colors behave identically between Web Studio and CLI GIF exports.
 */
export function flattenRgbaOverWhite(
  r: number,
  g: number,
  b: number,
  a: number
): RgbColor {
  const cr = clampByte(r);
  const cg = clampByte(g);
  const cb = clampByte(b);
  const ca = clampByte(a);
  if (ca === 255) {
    return [cr, cg, cb];
  }
  const invA = 255 - ca;
  return [
    Math.round((cr * ca + 255 * invA) / 255),
    Math.round((cg * ca + 255 * invA) / 255),
    Math.round((cb * ca + 255 * invA) / 255),
  ];
}

/**
 * Fast-path hex CSS color parser (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`).
 * Returns `null` for non-hex CSS colors (`rgb(...)`, `hsl(...)`, named colors).
 */
export function parseHexMatteColor(color: string): RgbColor | null {
  const match = HEX_COLOR_RE.exec(color.trim());
  if (!match) {
    return null;
  }
  const hex = match[1];
  if (hex.length === 3 || hex.length === 4) {
    const r = parseInt(hex[0], 16) * 17;
    const g = parseInt(hex[1], 16) * 17;
    const b = parseInt(hex[2], 16) * 17;
    const a = hex.length === 4 ? parseInt(hex[3], 16) * 17 : 255;
    return flattenRgbaOverWhite(r, g, b, a);
  }
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
  return flattenRgbaOverWhite(r, g, b, a);
}

function assertValidPngStructure(
  pngBuffer: Buffer,
  expectedWidth?: number,
  expectedHeight?: number
): { width: number; height: number } {
  if (
    pngBuffer.length < 33 ||
    !pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)
  ) {
    throw new Error('Invalid PNG buffer signature.');
  }
  const ihdrLength = pngBuffer.readUInt32BE(8);
  const ihdrType = pngBuffer.toString('ascii', 12, 16);
  if (ihdrLength !== 13 || ihdrType !== 'IHDR') {
    throw new Error('Invalid PNG IHDR chunk.');
  }

  const width = pngBuffer.readUInt32BE(16);
  const height = pngBuffer.readUInt32BE(20);
  const bitDepth = pngBuffer[24];
  const colorType = pngBuffer[25];
  const compression = pngBuffer[26];
  const filter = pngBuffer[27];
  const interlace = pngBuffer[28];

  if (
    width < 1 ||
    height < 1 ||
    width > MAX_CANVAS_DIMENSION ||
    height > MAX_CANVAS_DIMENSION ||
    width * height > MAX_CANVAS_PIXELS
  ) {
    throw new Error(
      `PNG dimensions ${width}x${height} exceed safe pixel limits.`
    );
  }
  if (
    (expectedWidth !== undefined && width !== expectedWidth) ||
    (expectedHeight !== undefined && height !== expectedHeight)
  ) {
    throw new Error(
      `PNG dimensions ${width}x${height} do not match expected ${expectedWidth}x${expectedHeight}.`
    );
  }
  if (!VALID_BIT_DEPTHS.has(bitDepth) || !VALID_COLOR_TYPES.has(colorType)) {
    throw new Error(
      `Unsupported PNG IHDR format (bitDepth=${bitDepth}, colorType=${colorType}).`
    );
  }
  if (compression !== 0 || filter !== 0) {
    throw new Error(
      `Invalid PNG IHDR compression/filter method (${compression}/${filter}).`
    );
  }
  // Reject Adam7 interlaced PNGs because pngjs calls unbounded zlib.inflateSync on interlace=1
  if (interlace !== 0) {
    throw new Error('Interlaced PNG buffers are not supported.');
  }

  // Scan chunk headers in O(chunks) to reject duplicate IHDRs, truncated chunks, or missing IEND
  let offset = 8;
  let ihdrCount = 0;
  let sawIend = false;
  while (offset + 12 <= pngBuffer.length) {
    const chunkLen = pngBuffer.readUInt32BE(offset);
    if (chunkLen > 0x7fff_ffff || offset + 12 + chunkLen > pngBuffer.length) {
      throw new Error('Truncated or out-of-bounds PNG chunk length.');
    }
    const chunkType = pngBuffer.toString('ascii', offset + 4, offset + 8);
    if (chunkType === 'IHDR') {
      ihdrCount++;
      if (ihdrCount > 1) {
        throw new Error('Duplicate PNG IHDR chunk is not permitted.');
      }
    }
    offset += 12 + chunkLen;
    if (chunkType === 'IEND') {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) {
    throw new Error('PNG buffer is missing a valid IEND terminator.');
  }

  return { width, height };
}

/**
 * Composites semi-transparent edge pixels (`0 < alpha < 255`) in a straight-RGBA
 * PNG buffer against `matteRgb` while preserving original pixel alpha verbatim.
 * Returns the original buffer untouched when all pixels are 0 or 255 alpha.
 */
export function mattePngBuffer(
  pngBuffer: Buffer,
  matteRgb: RgbColor,
  expectedWidth?: number,
  expectedHeight?: number
): Buffer {
  assertValidPngStructure(pngBuffer, expectedWidth, expectedHeight);

  const mr = clampByte(matteRgb[0]);
  const mg = clampByte(matteRgb[1]);
  const mb = clampByte(matteRgb[2]);

  const png = PNG.sync.read(pngBuffer);
  const expectedBytes = png.width * png.height * 4;
  if (png.data.length !== expectedBytes) {
    throw new Error(
      `Decoded PNG buffer length ${png.data.length} does not match expected ${expectedBytes}.`
    );
  }

  const data = png.data;
  let modified = false;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a > 0 && a < 255) {
      const invA = 255 - a;
      data[i] = Math.round((data[i] * a + mr * invA) / 255);
      data[i + 1] = Math.round((data[i + 1] * a + mg * invA) / 255);
      data[i + 2] = Math.round((data[i + 2] * a + mb * invA) / 255);
      modified = true;
    }
  }

  return modified ? PNG.sync.write(png) : pngBuffer;
}
