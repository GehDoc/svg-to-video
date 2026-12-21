import { describe, it } from 'node:test';
import assert from 'node:assert';
import { PNG } from 'pngjs';
import {
  flattenRgbaOverWhite,
  mattePngBuffer,
  parseHexMatteColor,
} from './mattePng.js';

function createTestPng(
  width: number,
  height: number,
  pixels: number[]
): Buffer {
  const png = new PNG({ width, height });
  Buffer.from(pixels).copy(png.data);
  return PNG.sync.write(png);
}

describe('mattePng', () => {
  it('parses 3, 4, 6, and 8 digit hex colors and flattens translucent alpha over white', () => {
    assert.deepStrictEqual(parseHexMatteColor('#f00'), [255, 0, 0]);
    assert.deepStrictEqual(parseHexMatteColor('#123456'), [0x12, 0x34, 0x56]);
    assert.deepStrictEqual(parseHexMatteColor(' #00000000 '), [255, 255, 255]);
    assert.deepStrictEqual(flattenRgbaOverWhite(0, 0, 0, 0), [255, 255, 255]);
    assert.strictEqual(parseHexMatteColor('rebeccapurple'), null);
    assert.strictEqual(parseHexMatteColor('rgb(10, 20, 30)'), null);
  });

  it('blends semi-transparent pixels against matteRgb without modifying alpha', () => {
    // Pixel 0: transparent (0), Pixel 1: alpha=77 (<128), Pixel 2: alpha=191 (>=128), Pixel 3: opaque (255)
    const input = createTestPng(
      4,
      1,
      [0, 0, 255, 0, 0, 0, 255, 77, 0, 0, 255, 191, 0, 0, 255, 255]
    );

    const matted = mattePngBuffer(input, [255, 0, 0], 4, 1);
    const decoded = PNG.sync.read(matted);

    // Pixel 0: transparent untouched
    assert.strictEqual(decoded.data[3], 0);
    // Pixel 1: alpha remains 77 (<128, no halo promotion)
    assert.strictEqual(decoded.data[7], 77);
    // Pixel 2: alpha remains 191, RGB blended ~75% blue + ~25% red
    assert.strictEqual(decoded.data[11], 191);
    assert.strictEqual(decoded.data[8], Math.round((0 * 191 + 255 * 64) / 255));
    assert.strictEqual(decoded.data[10], 191);
    // Pixel 3: opaque blue untouched
    assert.deepStrictEqual(
      Array.from(decoded.data.subarray(12, 16)),
      [0, 0, 255, 255]
    );
  });

  it('returns the original buffer reference when all pixels are 0 or 255 alpha', () => {
    const input = createTestPng(2, 1, [0, 0, 0, 0, 10, 20, 30, 255]);
    const result = mattePngBuffer(input, [255, 255, 255], 2, 1);
    assert.strictEqual(result, input);
  });

  it('rejects invalid signatures, mismatched dimensions, and oversized IHDR claims before decoding', () => {
    assert.throws(
      () => mattePngBuffer(Buffer.from('not a png'), [255, 255, 255]),
      /Invalid PNG buffer signature/
    );

    const valid = createTestPng(2, 2, new Array(16).fill(0));
    assert.throws(
      () => mattePngBuffer(valid, [255, 255, 255], 4, 2),
      /do not match expected 4x2/
    );

    const fakeHuge = Buffer.from(valid);
    fakeHuge.writeUInt32BE(20000, 16);
    fakeHuge.writeUInt32BE(20000, 20);
    assert.throws(
      () => mattePngBuffer(fakeHuge, [255, 255, 255]),
      /exceed safe pixel limits/
    );

    const interlaced = Buffer.from(valid);
    interlaced[28] = 1;
    assert.throws(
      () => mattePngBuffer(interlaced, [255, 255, 255]),
      /Interlaced PNG buffers are not supported/
    );

    // Duplicate IHDR chunk inserted before IEND
    const ihdrChunk = valid.subarray(8, 33);
    const duplicateIhdr = Buffer.concat([
      valid.subarray(0, 33),
      ihdrChunk,
      valid.subarray(33),
    ]);
    assert.throws(
      () => mattePngBuffer(duplicateIhdr, [255, 255, 255]),
      /Duplicate PNG IHDR chunk/
    );

    // Missing IEND terminator
    const truncated = valid.subarray(0, valid.length - 12);
    assert.throws(
      () => mattePngBuffer(truncated, [255, 255, 255]),
      /missing a valid IEND/
    );

    // Clamping & non-finite guard
    assert.deepStrictEqual(
      flattenRgbaOverWhite(300, -10, 128, 255),
      [255, 0, 128]
    );
    assert.throws(
      () => flattenRgbaOverWhite(Number.NaN, 0, 0, 255),
      /Invalid color channel value/
    );
  });
});
