import { describe, it, expect } from 'vitest';
import {
  computeWebpDeltaRect,
  extractWebpFramePayload,
  injectWebpMetadata,
  muxAnimatedWebp,
  parseWebpInfo,
  MAX_WEBP_DIMENSION,
  MAX_WEBP_FRAME_DURATION_MS,
} from './webpMuxer.js';

function makeRiffWebp(
  chunks: Array<{ fourcc: string; payload: Uint8Array }>
): Uint8Array {
  const padded = chunks.map((c) => {
    const out = new Uint8Array(8 + c.payload.length + (c.payload.length & 1));
    for (let i = 0; i < 4; i++) out[i] = c.fourcc.charCodeAt(i);
    new DataView(out.buffer).setUint32(4, c.payload.length, true);
    out.set(c.payload, 8);
    return out;
  });
  const total = 4 + padded.reduce((acc, c) => acc + c.length, 0);
  const res = new Uint8Array(8 + total);
  res.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  new DataView(res.buffer).setUint32(4, total, true);
  res.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  let off = 12;
  for (const c of padded) {
    res.set(c, off);
    off += c.length;
  }
  return res;
}

function makeFakeVp8Keyframe(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(12);
  buf[3] = 0x9d;
  buf[4] = 0x01;
  buf[5] = 0x2a;
  buf[6] = width & 0xff;
  buf[7] = (width >> 8) & 0x3f;
  buf[8] = height & 0xff;
  buf[9] = (height >> 8) & 0x3f;
  return buf;
}

function makeFakeVp8l(
  width: number,
  height: number,
  hasAlpha: boolean
): Uint8Array {
  const bits =
    ((width - 1) & 0x3fff) |
    (((height - 1) & 0x3fff) << 14) |
    (hasAlpha ? 1 << 28 : 0);
  const buf = new Uint8Array(6);
  buf[0] = 0x2f;
  buf[1] = bits & 0xff;
  buf[2] = (bits >> 8) & 0xff;
  buf[3] = (bits >> 16) & 0xff;
  buf[4] = (bits >> 24) & 0xff;
  return buf;
}

describe('shared webpMuxer', () => {
  it('extracts ALPH + VP8 payload and deduplicates ICCP profile', () => {
    const iccp = new Uint8Array([1, 2, 3, 4]);
    const alph = new Uint8Array([0, 1, 2]); // odd length to test padding
    const vp8 = makeFakeVp8Keyframe(100, 50);
    const vp8x = new Uint8Array(10);
    vp8x[0] = 0x30; // ICCP + Alpha

    const frame = makeRiffWebp([
      { fourcc: 'VP8X', payload: vp8x },
      { fourcc: 'ICCP', payload: iccp },
      { fourcc: 'ALPH', payload: alph },
      { fourcc: 'VP8 ', payload: vp8 },
    ]);

    const extracted = extractWebpFramePayload(frame);
    expect(extracted.hasAlpha).toBe(true);
    expect(extracted.iccpChunk).toEqual(iccp);
    // ALPH (8 + 3 + 1 pad = 12) + VP8 (8 + 12 = 20) = 32 bytes
    expect(extracted.payload.length).toBe(32);
  });

  it('detects alpha from VP8L header bit when ALPH chunk is absent', () => {
    const vp8lAlpha = makeRiffWebp([
      { fourcc: 'VP8L', payload: makeFakeVp8l(64, 32, true) },
    ]);
    const vp8lOpaque = makeRiffWebp([
      { fourcc: 'VP8L', payload: makeFakeVp8l(64, 32, false) },
    ]);

    expect(extractWebpFramePayload(vp8lAlpha).hasAlpha).toBe(true);
    expect(extractWebpFramePayload(vp8lOpaque).hasAlpha).toBe(false);
  });

  it('throws if frame has no VP8 or VP8L bitstream chunk', () => {
    const badFrame = makeRiffWebp([
      { fourcc: 'ICCP', payload: new Uint8Array(4) },
    ]);
    expect(() => extractWebpFramePayload(badFrame)).toThrow(
      /missing VP8 or VP8L/
    );
  });

  it('muxes multi-frame animated WebP with single ICCP, BGRA background, loop count, and XMP', () => {
    const f1 = extractWebpFramePayload(
      makeRiffWebp([
        { fourcc: 'ICCP', payload: new Uint8Array([9, 8, 7, 6]) },
        { fourcc: 'ALPH', payload: new Uint8Array([1, 2]) },
        { fourcc: 'VP8 ', payload: makeFakeVp8Keyframe(320, 240) },
      ])
    );
    const f2 = extractWebpFramePayload(
      makeRiffWebp([{ fourcc: 'VP8L', payload: makeFakeVp8l(320, 240, true) }])
    );

    const out = muxAnimatedWebp(
      [
        { payload: f1.payload, durationMs: 42 },
        { payload: f2.payload, durationMs: 83 },
      ],
      {
        width: 320,
        height: 240,
        loopCount: 1,
        transparent: false,
        backgroundColor: '#112233',
        hasAlpha: f1.hasAlpha || f2.hasAlpha,
        iccpChunk: f1.iccpChunk,
        metadata: {
          title: 'My <WebP> & "Anim"',
          comment: 'Test\x00\x07 note',
        },
        version: '0.49.0',
        sourceLabel: 'SVG',
      }
    );

    const info = parseWebpInfo(out);
    expect(info.width).toBe(320);
    expect(info.height).toBe(240);
    expect(info.hasAlpha).toBe(true);
    expect(info.isAnimated).toBe(true);
    expect(info.loopCount).toBe(1);
    expect(info.frameCount).toBe(2);
    expect(info.hasXmp).toBe(true);
    expect(info.xmpTitle).toBe('My <WebP> & "Anim"');
    expect(info.xmpComment).toContain(
      'Test note | Converted from SVG by svg-to-video v0.49.0'
    );

    // Verify ANIM chunk BGRA bytes (#112233 -> B=0x33, G=0x22, R=0x11, A=0xFF)
    // Header (12) + VP8X (18) + ICCP (12) = offset 42 -> ANIM header (8) -> payload at 50
    expect(String.fromCharCode(...out.subarray(42, 46))).toBe('ANIM');
    expect(out[50]).toBe(0x33);
    expect(out[51]).toBe(0x22);
    expect(out[52]).toBe(0x11);
    expect(out[53]).toBe(0xff);
  });

  it('always emits VP8X + ANIM + ANMF for 1-frame animated exports', () => {
    const f1 = extractWebpFramePayload(
      makeRiffWebp([{ fourcc: 'VP8L', payload: makeFakeVp8l(16, 16, true) }])
    );
    const out = muxAnimatedWebp([{ payload: f1.payload, durationMs: 100 }], {
      width: 16,
      height: 16,
      loopCount: 0,
      transparent: true,
      hasAlpha: true,
      version: '0.49.0',
    });
    const info = parseWebpInfo(out);
    expect(info.isAnimated).toBe(true);
    expect(info.frameCount).toBe(1);
    expect(info.loopCount).toBe(0);
    expect(info.hasAlpha).toBe(true);
    expect(info.hasXmp).toBe(true);
  });

  it('promotes simple VP8 and VP8L images to VP8X when injecting metadata', () => {
    const simpleVp8 = makeRiffWebp([
      { fourcc: 'VP8 ', payload: makeFakeVp8Keyframe(120, 80) },
    ]);
    const withMetaVp8 = injectWebpMetadata(
      simpleVp8,
      { title: 'Promoted VP8' },
      '1.0.0',
      'SVG'
    );
    const infoVp8 = parseWebpInfo(withMetaVp8);
    expect(infoVp8.width).toBe(120);
    expect(infoVp8.height).toBe(80);
    expect(infoVp8.hasAlpha).toBe(false);
    expect(infoVp8.hasXmp).toBe(true);
    expect(infoVp8.xmpTitle).toBe('Promoted VP8');

    const simpleVp8l = makeRiffWebp([
      { fourcc: 'VP8L', payload: makeFakeVp8l(64, 48, true) },
    ]);
    const withMetaVp8l = injectWebpMetadata(
      simpleVp8l,
      undefined,
      '1.0.0',
      'Lottie'
    );
    const infoVp8l = parseWebpInfo(withMetaVp8l);
    expect(infoVp8l.width).toBe(64);
    expect(infoVp8l.height).toBe(48);
    expect(infoVp8l.hasAlpha).toBe(true);
    expect(infoVp8l.hasXmp).toBe(true);
    expect(infoVp8l.xmpComment).toContain(
      'Converted from Lottie by svg-to-video v1.0.0'
    );
  });

  it('replaces duplicate XMP chunks cleanly on re-injection', () => {
    const simple = makeRiffWebp([
      { fourcc: 'VP8L', payload: makeFakeVp8l(32, 32, false) },
    ]);
    const first = injectWebpMetadata(simple, { title: 'First' }, '1.0.0');
    const second = injectWebpMetadata(first, { title: 'Second' }, '1.0.0');
    const info = parseWebpInfo(second);
    expect(info.xmpTitle).toBe('Second');
    const xmpMatches = new TextDecoder().decode(second).match(/XMP /g);
    expect(xmpMatches).toHaveLength(1);
  });

  it('rejects invalid dimensions and malformed RIFF containers', () => {
    expect(() => muxAnimatedWebp([], { width: 10, height: 10 })).toThrow(
      /0 frames/
    );
    expect(() =>
      muxAnimatedWebp([{ payload: new Uint8Array(8), durationMs: 10 }], {
        width: MAX_WEBP_DIMENSION + 1,
        height: 10,
      })
    ).toThrow(/within 1\.\.16383/);

    expect(() => parseWebpInfo(new Uint8Array(5))).toThrow(/smaller than 12/);
    expect(() =>
      parseWebpInfo(new TextEncoder().encode('NOTARIFFWEBP'))
    ).toThrow(/missing RIFF\/WEBP/);

    const truncated = makeRiffWebp([
      { fourcc: 'VP8 ', payload: makeFakeVp8Keyframe(10, 10) },
    ]);
    new DataView(truncated.buffer).setUint32(4, 999999, true);
    expect(() => parseWebpInfo(truncated)).toThrow(/out-of-bounds RIFF/);

    const badChunk = makeRiffWebp([
      { fourcc: 'VP8 ', payload: makeFakeVp8Keyframe(10, 10) },
    ]);
    new DataView(badChunk.buffer).setUint32(16, 999999, true);
    expect(() => parseWebpInfo(badChunk)).toThrow(/exceeds container bounds/);
  });

  it('enforces ANMF subchunk bounds, VP8X dimensions, bitstream integrity, and XML noncharacter stripping', () => {
    expect(() =>
      muxAnimatedWebp(
        [{ payload: new Uint8Array(8), durationMs: Number.NaN }],
        {
          width: 16,
          height: 16,
        }
      )
    ).toThrow(/non-finite WebP duration/);

    // Oversized VP8X width in parseWebpInfo and injectWebpMetadata
    const hugeVp8x = new Uint8Array(10);
    hugeVp8x[0] = 0x02;
    hugeVp8x[4] = (MAX_WEBP_DIMENSION + 1 - 1) & 0xff;
    hugeVp8x[5] = ((MAX_WEBP_DIMENSION + 1 - 1) >> 8) & 0xff;
    hugeVp8x[6] = ((MAX_WEBP_DIMENSION + 1 - 1) >> 16) & 0xff;
    const hugeContainer = makeRiffWebp([{ fourcc: 'VP8X', payload: hugeVp8x }]);
    expect(() => parseWebpInfo(hugeContainer)).toThrow(/within 1\.\.16383/);
    expect(() => injectWebpMetadata(hugeContainer)).toThrow(
      /within 1\.\.16383/
    );

    // Truncated ANMF subchunk exceeding ANMF frame payload bounds
    const anmfPayload = new Uint8Array(16 + 8 + 4);
    anmfPayload.set([0x56, 0x50, 0x38, 0x4c], 16); // 'VP8L'
    new DataView(anmfPayload.buffer).setUint32(20, 999, true);
    const vp8xOk = new Uint8Array(10);
    vp8xOk[0] = 0x02;
    vp8xOk[4] = 15;
    vp8xOk[7] = 15;
    expect(() =>
      parseWebpInfo(
        makeRiffWebp([
          { fourcc: 'VP8X', payload: vp8xOk },
          { fourcc: 'ANMF', payload: anmfPayload },
        ])
      )
    ).toThrow(/exceeds frame bounds/);

    // Corrupt VP8 frame or duplicate bitstream chunks in extractWebpFramePayload
    expect(() =>
      extractWebpFramePayload(
        makeRiffWebp([{ fourcc: 'VP8 ', payload: new Uint8Array(12) }])
      )
    ).toThrow(/missing keyframe sync code/);
    expect(() =>
      extractWebpFramePayload(
        makeRiffWebp([
          { fourcc: 'VP8L', payload: makeFakeVp8l(8, 8, false) },
          { fourcc: 'VP8L', payload: makeFakeVp8l(8, 8, false) },
        ])
      )
    ).toThrow(/multiple image bitstream chunks/);

    // Strips U+FFFE and U+FFFF XML 1.0 noncharacters from XMP metadata
    const valid = makeRiffWebp([
      { fourcc: 'VP8L', payload: makeFakeVp8l(16, 16, false) },
    ]);
    const injected = injectWebpMetadata(valid, {
      title: 'Hello\uFFFE\uFFFFWorld',
    });
    expect(parseWebpInfo(injected).xmpTitle).toBe('HelloWorld');
  });

  it('computes even-origin delta bounding boxes, collapses identical frames, and validates frame buffers', () => {
    const w = 10;
    const h = 10;
    const makeRgba = (fill?: (buf: Uint8ClampedArray) => void) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      fill?.(buf);
      return buf;
    };

    const frame0 = makeRgba((buf) => {
      // Zero-alpha pixel with non-zero RGB
      buf[0] = 255;
      buf[3] = 0;
    });
    expect(computeWebpDeltaRect(null, frame0, w, h, true)).toEqual({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    });

    // Zero-alpha pixels with differing RGB are visually identical when transparent
    const frame0AltRgb = makeRgba((buf) => {
      buf[0] = 12;
      buf[1] = 34;
      buf[3] = 0;
    });
    expect(computeWebpDeltaRect(frame0, frame0AltRgb, w, h, true)).toBeNull();
    expect(computeWebpDeltaRect(frame0, frame0AltRgb, w, h, false)).toEqual({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });

    // Changed pixels at odd coordinates (3,3) and (6,7) snap minX/minY down to even (2,2)
    const frame1 = makeRgba((buf) => {
      const p1 = (3 * w + 3) * 4;
      buf[p1] = 200;
      buf[p1 + 3] = 255;
      const p2 = (7 * w + 6) * 4;
      buf[p2 + 1] = 150;
      buf[p2 + 3] = 255;
    });
    expect(computeWebpDeltaRect(frame0, frame1, w, h, true)).toEqual({
      x: 2,
      y: 2,
      width: 5,
      height: 6,
    });

    expect(() =>
      computeWebpDeltaRect(null, new Uint8ClampedArray(4), w, h, true)
    ).toThrow(/does not match 10x10 RGBA/);
    expect(() =>
      computeWebpDeltaRect(new Uint8ClampedArray(4), frame0, w, h, true)
    ).toThrow(/does not match 10x10 RGBA/);
  });

  it('muxes and validates ANMF delta rectangles, subchunks, and out-of-order VP8X bounds', () => {
    const f0 = extractWebpFramePayload(
      makeRiffWebp([{ fourcc: 'VP8L', payload: makeFakeVp8l(32, 32, true) }])
    );
    const f1 = extractWebpFramePayload(
      makeRiffWebp([{ fourcc: 'VP8L', payload: makeFakeVp8l(10, 12, true) }])
    );

    const out = muxAnimatedWebp(
      [
        {
          payload: f0.payload,
          durationMs: 50,
          x: 0,
          y: 0,
          width: 32,
          height: 32,
          disposeToBackground: false,
          blend: false,
        },
        {
          payload: f1.payload,
          durationMs: MAX_WEBP_FRAME_DURATION_MS,
          x: 4,
          y: 6,
          width: 10,
          height: 12,
          disposeToBackground: false,
          blend: false,
        },
      ],
      { width: 32, height: 32, transparent: true, hasAlpha: true }
    );

    const info = parseWebpInfo(out);
    expect(info.frameCount).toBe(2);
    expect(info.frames).toEqual([
      {
        x: 0,
        y: 0,
        width: 32,
        height: 32,
        durationMs: 50,
        disposeToBackground: false,
        blend: false,
      },
      {
        x: 4,
        y: 6,
        width: 10,
        height: 12,
        durationMs: MAX_WEBP_FRAME_DURATION_MS,
        disposeToBackground: false,
        blend: false,
      },
    ]);

    // Odd ANMF offsets and out-of-bounds rectangles are rejected by muxAnimatedWebp
    expect(() =>
      muxAnimatedWebp(
        [
          {
            payload: f1.payload,
            durationMs: 50,
            x: 3,
            y: 0,
            width: 10,
            height: 10,
          },
        ],
        { width: 32, height: 32 }
      )
    ).toThrow(/even non-negative integers/);
    expect(() =>
      muxAnimatedWebp(
        [
          {
            payload: f1.payload,
            durationMs: 50,
            x: 24,
            y: 0,
            width: 10,
            height: 10,
          },
        ],
        { width: 32, height: 32 }
      )
    ).toThrow(/exceeds canvas 32x32/);

    // Truncated < 16-byte ANMF header rejected
    const vp8x32 = new Uint8Array(10);
    vp8x32[0] = 0x02;
    vp8x32[4] = 31;
    vp8x32[7] = 31;
    expect(() =>
      parseWebpInfo(
        makeRiffWebp([
          { fourcc: 'VP8X', payload: vp8x32 },
          { fourcc: 'ANMF', payload: new Uint8Array(8) },
        ])
      )
    ).toThrow(/header smaller than 16 bytes/);

    // VP8 subchunk larger than ANMF rect rejected
    const oversizedSubAnmf = new Uint8Array(16 + 8 + 12);
    oversizedSubAnmf[6] = 7; // frameW = 8
    oversizedSubAnmf[9] = 7; // frameH = 8
    oversizedSubAnmf.set([0x56, 0x50, 0x38, 0x20], 16); // 'VP8 '
    new DataView(oversizedSubAnmf.buffer).setUint32(20, 12, true);
    oversizedSubAnmf.set(makeFakeVp8Keyframe(16, 8), 24);
    expect(() =>
      parseWebpInfo(
        makeRiffWebp([
          { fourcc: 'VP8X', payload: vp8x32 },
          { fourcc: 'ANMF', payload: oversizedSubAnmf },
        ])
      )
    ).toThrow(/VP8 bitstream \(16x8\) exceeds frame bounds \(8x8\)/);

    // Out-of-order ANMF appearing before VP8X is still validated against VP8X bounds
    const oobAnmf = new Uint8Array(16);
    oobAnmf[0] = 10; // x = 20
    oobAnmf[6] = 15; // w = 16 -> 20 + 16 = 36 > 32
    oobAnmf[9] = 7; // h = 8
    expect(() =>
      parseWebpInfo(
        makeRiffWebp([
          { fourcc: 'ANMF', payload: oobAnmf },
          { fourcc: 'VP8X', payload: vp8x32 },
        ])
      )
    ).toThrow(/exceeds VP8X canvas 32x32/);

    // Duplicate VP8X chunks rejected
    expect(() =>
      parseWebpInfo(
        makeRiffWebp([
          { fourcc: 'VP8X', payload: vp8x32 },
          { fourcc: 'VP8X', payload: vp8x32 },
        ])
      )
    ).toThrow(/duplicate VP8X chunk/);
  });
});
