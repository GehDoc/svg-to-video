import { PNG } from 'pngjs';
import { parseHexRgba } from '#shared/cssUtils.js';
import {
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '#shared/dimensionUtils.js';

export type RgbColor = readonly [number, number, number];

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const VALID_COLOR_TYPES = new Set([0, 2, 3, 4, 6]);
const VALID_BIT_DEPTHS = new Set([1, 2, 4, 8, 16]);

function clampByte(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid color channel value: ${value}`);
  }
  return Math.max(0, Math.min(255, Math.round(value)));
}

/**
 * Parses an opaque hex RGB color (`#RGB`, `#RRGGBB`, or `#RGBA`/`#RRGGBBAA` with
 * full 255 alpha) for color-keyed GIF matting.
 */
export function parseOpaqueHexRgb(color: string): RgbColor {
  const rgba = parseHexRgba(color);
  if (!rgba) {
    throw new Error(
      `Invalid matte color "${color}". Expected a hex color (e.g., #ffffff).`
    );
  }
  if (rgba[3] !== 255) {
    throw new Error(
      `Translucent matte color "${color}" is not supported for color-keyed GIF transparency. Expected an opaque hex RGB color.`
    );
  }
  return [rgba[0], rgba[1], rgba[2]];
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
