import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { gzipSync, strToU8, zipSync } from 'fflate';
import {
  decompressGzipBounded,
  detectSafeRasterMime,
  extractZipEntriesBounded,
  normalizeZipEntryPath,
  resolveLottieJsonData,
  unpackDotLottie,
  unpackTgs,
} from './lottieContainer.js';
import { TgsInputProvider } from './providers/TgsInputProvider.js';

const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52,
]);

const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../tests/fixtures'
);

const BASE_LOTTIE = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'lottie-container-base.json'), 'utf8')
) as Record<string, unknown>;

describe('lottieContainer hardening & unpacking', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  it('rejects non-gzip inputs, truncated streams, and gzip decompression bombs', () => {
    expect(() => decompressGzipBounded(new Uint8Array([1, 2, 3, 4]))).toThrow(
      /GZIP header/i
    );

    const gz = gzipSync(strToU8(JSON.stringify(BASE_LOTTIE)));
    expect(() => decompressGzipBounded(gz.subarray(0, gz.length - 6))).toThrow(
      /truncated|corrupt/i
    );

    const huge = gzipSync(
      strToU8(JSON.stringify({ ...BASE_LOTTIE, pad: 'a'.repeat(5000) }))
    );
    expect(() => decompressGzipBounded(huge, 1024)).toThrow(
      /exceeds maximum size/i
    );
  });

  it('normalizes safe ZIP paths and rejects traversal, backslashes, and null bytes', () => {
    expect(normalizeZipEntryPath('animations/hero.json')).toBe(
      'animations/hero.json'
    );
    expect(normalizeZipEntryPath('images/')).toBe('images');

    for (const bad of [
      '../secret.json',
      'a/../../etc/passwd',
      '/abs/path.json',
      'C:\\windows\\foo.json',
      'images\\logo.png',
      'a/./b.json',
      'bad\0name.json',
    ]) {
      expect(() => normalizeZipEntryPath(bad)).toThrow(/Unsafe/i);
    }
  });

  it('enforces ZIP entry limits and uncompressed size caps', () => {
    const entries: Record<string, Uint8Array> = {};
    for (let i = 0; i < 6; i++) {
      entries[`f${i}.txt`] = strToU8('ok');
    }
    const zip = zipSync(entries);
    expect(() => extractZipEntriesBounded(zip, { maxEntries: 5 })).toThrow(
      /maximum entry limit/i
    );

    const bigZip = zipSync({
      'manifest.json': strToU8('a'.repeat(2048)),
    });
    expect(() =>
      extractZipEntriesBounded(bigZip, { maxEntryBytes: 1024 })
    ).toThrow(/exceeds maximum size/i);
    expect(() =>
      extractZipEntriesBounded(bigZip, { maxTotalBytes: 1024 })
    ).toThrow(/exceeds maximum total size/i);
  });

  it('sniffs safe raster magic bytes and rejects SVG/XML disguises', () => {
    expect(detectSafeRasterMime(TINY_PNG)).toBe('image/png');
    expect(detectSafeRasterMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'image/jpeg'
    );
    // Reject loose 2-byte 'BM' header and unaligned AVIF spoofs
    expect(
      detectSafeRasterMime(new Uint8Array([0x42, 0x4d, 0x00, 0x00]))
    ).toBeNull();
    const validBmpHeader = new Uint8Array(20);
    validBmpHeader[0] = 0x42;
    validBmpHeader[1] = 0x4d;
    validBmpHeader[14] = 40; // BITMAPINFOHEADER
    expect(detectSafeRasterMime(validBmpHeader)).toBe('image/bmp');
    expect(
      detectSafeRasterMime(strToU8('<svg xmlns="http://www.w3.org/2000/svg"/>'))
    ).toBeNull();
    expect(
      detectSafeRasterMime(strToU8('<?xml version="1.0"?><svg/>'))
    ).toBeNull();
  });

  it('unpacks dotLottie v1 & v2 archives and inlines safe raster image assets', () => {
    const lottieWithImage = {
      ...BASE_LOTTIE,
      assets: [{ id: 'img_0', u: 'images/', p: 'dot.png', e: 0 }],
    };
    const dotLottieV1 = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({ version: '1.0', animations: [{ id: 'intro' }] })
      ),
      'animations/intro.json': strToU8(JSON.stringify(lottieWithImage)),
      'images/dot.png': TINY_PNG,
    });

    const unpackedV1 = unpackDotLottie(dotLottieV1, { inlineAssets: true });
    const parsedV1 = JSON.parse(unpackedV1.json);
    expect(parsedV1.assets[0].e).toBe(1);
    expect(parsedV1.assets[0].u).toBe('');
    expect(parsedV1.assets[0].p).toMatch(/^data:image\/png;base64,/);

    const dotLottieV2 = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          version: '2',
          activeAnimationId: 'second',
          animations: [{ id: 'first' }, { id: 'second' }],
        })
      ),
      'a/first.json': strToU8(JSON.stringify(BASE_LOTTIE)),
      'a/second.json': strToU8(JSON.stringify({ ...BASE_LOTTIE, fr: 48 })),
    });

    const unpackedV2 = unpackDotLottie(dotLottieV2, { inlineAssets: true });
    expect(unpackedV2.parsed.fr).toBe(48);
    expect(unpackedV2.warnings.some((w) => w.includes('Multi-animation'))).toBe(
      true
    );
  });

  it('blocks SVG files disguised as raster assets and external URLs inside dotLottie', () => {
    const disguisedSvg = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({ animations: [{ id: 'main' }] })
      ),
      'animations/main.json': strToU8(
        JSON.stringify({
          ...BASE_LOTTIE,
          assets: [{ id: 'bad', u: 'images/', p: 'fake.png', e: 0 }],
        })
      ),
      'images/fake.png': strToU8('<svg><script>alert(1)</script></svg>'),
    });
    expect(() => unpackDotLottie(disguisedSvg)).toThrow(
      /Unsupported or unsafe image asset/i
    );

    const externalAsset = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({ animations: [{ id: 'main' }] })
      ),
      'animations/main.json': strToU8(
        JSON.stringify({
          ...BASE_LOTTIE,
          assets: [{ id: 'ext', u: 'https://evil.test/', p: 'x.png', e: 0 }],
        })
      ),
    });
    expect(() => unpackDotLottie(externalAsset)).toThrow(/blocked/i);
  });

  it('resolves unified Lottie JSON strings for lottie-json, dotlottie, and tgs', () => {
    const jsonText = JSON.stringify(BASE_LOTTIE);
    const tgsBytes = gzipSync(strToU8(jsonText));
    const zipBytes = zipSync({
      'animations/clip.json': strToU8(jsonText),
    });

    expect(
      resolveLottieJsonData({ formatId: 'lottie-json', data: jsonText })
    ).toBe(jsonText);
    expect(
      JSON.parse(resolveLottieJsonData({ formatId: 'tgs', data: tgsBytes }))
    ).toMatchObject({ fr: 30, w: 300 });
    expect(
      JSON.parse(
        resolveLottieJsonData({ formatId: 'dotlottie', data: zipBytes })
      )
    ).toMatchObject({ fr: 30, w: 300 });
    expect(unpackTgs(tgsBytes).parsed.nm).toBe('Container Sample');
  });

  it('deduplicates JSON.parse across TGS validate, probe, and resolveLottieJsonData via tgsCache', () => {
    const warningsJson = fs.readFileSync(
      path.join(FIXTURES_DIR, 'lottie-warnings.json'),
      'utf8'
    );
    const tgsBytes = gzipSync(strToU8(warningsJson));
    const provider = new TgsInputProvider();
    const parseSpy = vi.spyOn(JSON, 'parse');

    const validation = provider.validate(tgsBytes);
    expect(validation.valid).toBe(true);
    expect(validation.warnings).toHaveLength(3);

    const probeResult = provider.probe(tgsBytes);
    expect(probeResult.warnings).toEqual(validation.warnings);

    const resolvedJson = resolveLottieJsonData({
      formatId: 'tgs',
      data: tgsBytes,
    });
    expect(resolvedJson).toBe(warningsJson);
    expect(parseSpy).toHaveBeenCalledTimes(1);
  });
});
