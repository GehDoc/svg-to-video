import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  clearLottieValidationCache,
  LOTTIE_INPUT_CAPABILITY,
  LOTTIE_MAX_DIMENSION,
  LottieInputProvider,
} from './LottieInputProvider.js';

const minimalValidLottie = JSON.stringify({
  v: '5.7.4',
  nm: 'Sample Dot',
  fr: 30,
  ip: 0,
  op: 60,
  w: 400,
  h: 200,
  layers: [{ ty: 4, nm: 'Shape', ip: 0, op: 60 }],
});

describe('LottieInputProvider', () => {
  const provider = new LottieInputProvider();

  afterEach(() => {
    vi.restoreAllMocks();
    clearLottieValidationCache();
  });

  it('exposes accurate capabilities and base filenames', () => {
    expect(provider.capability).toEqual(LOTTIE_INPUT_CAPABILITY);
    expect(provider.capability.id).toBe('lottie-json');
    expect(provider.capability.supportsCaptureMethod).toBe(false);
    expect(provider.capability.hasNativeFps).toBe(true);
    expect(provider.capability.defaultTelemetryCaptureMethod).toBe('canvas');
    expect(provider.getBaseName('/path/to/Hero.JSON')).toBe('Hero');
  });

  it('disambiguates Lottie JSON from generic JSON files when contentSample is provided', () => {
    expect(
      provider.canHandle({
        fileName: 'hero.json',
        mimeType: 'application/json',
      })
    ).toBe(true);
    expect(
      provider.canHandle({
        fileName: 'hero.json',
        contentSample: minimalValidLottie,
      })
    ).toBe(true);
    expect(
      provider.canHandle({
        fileName: 'package.json',
        mimeType: 'application/json',
        contentSample: '{"name":"pkg","version":"1.0.0"}',
      })
    ).toBe(false);
    expect(
      provider.canHandle({
        fileName: 'array.json',
        contentSample: '[1, 2, 3]',
      })
    ).toBe(false);
  });

  it('validates and probes valid Lottie JSON including ip !== 0, fractional fr, and static frames (op === ip)', () => {
    expect(provider.validate(minimalValidLottie)).toEqual({ valid: true });
    expect(provider.probe(minimalValidLottie)).toEqual({
      width: 400,
      height: 200,
      isDimensionsDetected: true,
      duration: 2,
      hasAnimation: true,
      nativeFps: 30,
      aspectRatio: 'landscape',
      metadata: {
        version: '5.7.4',
        name: 'Sample Dot',
        inPoint: 0,
        outPoint: 60,
        totalFrames: 60,
      },
    });

    const fractionalOffset = JSON.stringify({
      fr: 29.97,
      ip: -10,
      op: 20,
      w: 100,
      h: 200,
      layers: [{ ty: 4 }],
    });
    const probeOffset = provider.probe(fractionalOffset);
    expect(probeOffset.nativeFps).toBeCloseTo(29.97, 2);
    expect(probeOffset.duration).toBeCloseTo(30 / 29.97, 5);
    expect(probeOffset.aspectRatio).toBe('portrait');

    const staticLottie = JSON.stringify({
      fr: 24,
      ip: 10,
      op: 10,
      w: 100,
      h: 100,
      layers: [{ ty: 4 }],
    });
    const probeStatic = provider.probe(staticLottie);
    expect(probeStatic.duration).toBe(0);
    expect(probeStatic.hasAnimation).toBe(false);
    expect(probeStatic.aspectRatio).toBe('square');
  });

  it('rejects malformed payloads, invalid bounds, oversized dimensions, and payload limits', () => {
    expect(provider.validate('{bad json').valid).toBe(false);
    expect(provider.validate('[]').valid).toBe(false);
    expect(
      provider.validate(
        JSON.stringify({ fr: 0, ip: 0, op: 10, w: 100, h: 100, layers: [] })
      ).valid
    ).toBe(false);
    expect(
      provider.validate(
        JSON.stringify({ fr: 30, ip: 20, op: 10, w: 100, h: 100, layers: [] })
      ).valid
    ).toBe(false);
    expect(
      provider.validate(
        JSON.stringify({ fr: 30, ip: 0, op: 10, w: 0.5, h: 0.5, layers: [] })
      ).valid
    ).toBe(false);
    expect(
      provider.validate(
        JSON.stringify({
          fr: 30,
          ip: 0,
          op: 10,
          w: LOTTIE_MAX_DIMENSION + 1,
          h: 100,
          layers: [],
        })
      ).valid
    ).toBe(false);
    expect(
      provider.validate(minimalValidLottie, { maxPayloadBytes: 10 })
    ).toMatchObject({ valid: false });
  });

  it('blocks external asset URLs, non-raster data:image/svg+xml URIs, relative paths, and external fonts', () => {
    const withHttpAsset = JSON.stringify({
      ...JSON.parse(minimalValidLottie),
      assets: [{ id: 'img_0', u: 'https://evil.example/', p: 'a.png', e: 0 }],
    });
    expect(provider.validate(withHttpAsset).valid).toBe(false);

    const withRelativePath = JSON.stringify({
      ...JSON.parse(minimalValidLottie),
      assets: [{ id: 'img_0', u: '', p: '../../etc/passwd' }],
    });
    expect(provider.validate(withRelativePath).valid).toBe(false);

    const withSvgDataUri = JSON.stringify({
      ...JSON.parse(minimalValidLottie),
      assets: [
        {
          id: 'img_0',
          u: '',
          p: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          e: 1,
        },
      ],
    });
    expect(provider.validate(withSvgDataUri).valid).toBe(false);

    const withExternalFont = JSON.stringify({
      ...JSON.parse(minimalValidLottie),
      fonts: {
        list: [{ fName: 'Evil', fPath: 'https://evil.example/a.woff2' }],
      },
    });
    expect(provider.validate(withExternalFont).valid).toBe(false);

    // Safe inline PNG base64 asset (both e === 1 and omitted e with empty u) passes
    const withSafeRaster = JSON.stringify({
      ...JSON.parse(minimalValidLottie),
      assets: [
        {
          id: 'img_0',
          u: '',
          p: 'data:image/png;base64,iVBORw0KGgo=',
          e: 1,
        },
        {
          id: 'img_1',
          u: '',
          p: 'data:image/webp;base64,UklGRg==',
        },
      ],
    });
    expect(provider.validate(withSafeRaster).valid).toBe(true);
  });

  it('emits non-fatal warnings for expressions, 3D layers, and audio layers without false-positiving on Bezier tangents', () => {
    const withTangentsOnly = JSON.stringify({
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      layers: [
        {
          ty: 4,
          ks: { p: { k: [{ t: 0, i: { x: [0.5], y: [0.5] } }] } },
        },
      ],
    });
    expect(provider.validate(withTangentsOnly)).toEqual({ valid: true });

    const withUnsupported = JSON.stringify({
      fr: 30,
      ip: 0,
      op: 30,
      w: 100,
      h: 100,
      layers: [
        {
          ty: 6,
          ddd: 1,
          nm: 'Audio + 3D',
          ks: { o: { x: 'var $bm_rt = 100;' } },
        },
      ],
    });
    const res = provider.validate(withUnsupported);
    expect(res.valid).toBe(true);
    expect(res.warnings).toHaveLength(3);
  });

  it('blocks CSS injection in fonts.list[].fFamily, external font origins, segments, cyclic precomps, DoS repeaters, and zero-width text boxes', () => {
    const base = JSON.parse(minimalValidLottie);

    // Font family CSS injection
    const cssInjection = JSON.stringify({
      ...base,
      fonts: {
        list: [
          {
            fName: 'Bad',
            fFamily:
              'x} body { background: url(https://evil.example/track) } /*',
            fOrigin: 'p',
            fPath: 'data:font/woff2;base64,AAAA',
          },
        ],
      },
    });
    expect(provider.validate(cssInjection).valid).toBe(false);

    // External font origin ('g'/'t') with data URI
    const externalFontOrigin = JSON.stringify({
      ...base,
      fonts: {
        list: [
          {
            fFamily: 'Roboto, sans-serif',
            fOrigin: 'g',
            fPath: 'data:font/woff2;base64,AAAA',
          },
        ],
      },
    });
    expect(provider.validate(externalFontOrigin).valid).toBe(false);

    // Safe local embedded font passes
    const safeFont = JSON.stringify({
      ...base,
      fonts: {
        list: [
          {
            fName: 'Roboto-Regular',
            fFamily: 'Roboto, sans-serif',
            fStyle: 'Regular',
            fOrigin: 'p',
            fPath: 'data:font/woff2;base64,AAAA',
          },
        ],
      },
    });
    expect(provider.validate(safeFont).valid).toBe(true);

    // Segment loading XHR vector
    expect(
      provider.validate(JSON.stringify({ ...base, segments: [{ time: 1 }] }))
        .valid
    ).toBe(false);

    // Footage asset (t: 3) & empty non-precomp p & oversized asset dims
    expect(
      provider.validate(
        JSON.stringify({ ...base, assets: [{ id: 'f0', t: 3, p: '' }] })
      ).valid
    ).toBe(false);
    expect(
      provider.validate(
        JSON.stringify({ ...base, assets: [{ id: 'img_0', p: '' }] })
      ).valid
    ).toBe(false);
    expect(
      provider.validate(
        JSON.stringify({
          ...base,
          assets: [
            {
              id: 'img_0',
              u: '',
              p: 'data:image/png;base64,iVBORw0KGgo=',
              w: 1000000,
              h: 1000000,
            },
          ],
        })
      ).valid
    ).toBe(false);

    // Text layer sz[0] <= 0 with non-empty text (completeTextData infinite loop)
    const zeroWidthText = JSON.stringify({
      ...base,
      layers: [
        {
          ty: 5,
          t: { d: { k: [{ s: { t: 'Hello', sz: [0, 100] }, t: 0 }] } },
        },
      ],
    });
    expect(provider.validate(zeroWidthText).valid).toBe(false);

    // Cyclic precomp reference
    const cyclicPrecomp = JSON.stringify({
      ...base,
      assets: [{ id: 'c0', layers: [{ ty: 0, refId: 'c0' }] }],
    });
    expect(provider.validate(cyclicPrecomp).valid).toBe(false);

    // Excessive repeater copy count (static and keyframe end value)
    const massiveRepeater = JSON.stringify({
      ...base,
      layers: [
        {
          ty: 4,
          shapes: [{ ty: 'rp', c: { a: 0, k: 100000 } }],
        },
      ],
    });
    expect(provider.validate(massiveRepeater).valid).toBe(false);

    const massiveKeyframeRepeater = JSON.stringify({
      ...base,
      layers: [
        {
          ty: 4,
          shapes: [
            { ty: 'rp', c: { a: 1, k: [{ t: 0, s: [1], e: [10000] }] } },
          ],
        },
      ],
    });
    expect(provider.validate(massiveKeyframeRepeater).valid).toBe(false);

    // Whitespace-only fPath rejected
    expect(
      provider.validate(
        JSON.stringify({
          ...base,
          fonts: {
            list: [{ fFamily: 'Roboto', fOrigin: 'g', fPath: '   ' }],
          },
        })
      ).valid
    ).toBe(false);

    // Fractional dimension rounding to 0 & duration explosion via tiny fps
    expect(provider.validate(JSON.stringify({ ...base, w: 0.4 })).valid).toBe(
      false
    );
    expect(
      provider.validate(JSON.stringify({ ...base, fr: 0.01, ip: 0, op: 600 }))
        .valid
    ).toBe(false);
  });

  it('deduplicates JSON.parse across validate and probe while still enforcing maxPayloadBytes and emitting all warnings', () => {
    const warningsFixture = fs.readFileSync(
      path.resolve(process.cwd(), 'tests/fixtures/lottie-warnings.json'),
      'utf8'
    );
    clearLottieValidationCache();
    const parseSpy = vi.spyOn(JSON, 'parse');

    const validation = provider.validate(warningsFixture);
    expect(validation.valid).toBe(true);
    expect(validation.warnings).toHaveLength(3);
    expect(validation.warnings?.some((w) => /expressions/i.test(w))).toBe(true);
    expect(validation.warnings?.some((w) => /3D layers/i.test(w))).toBe(true);
    expect(validation.warnings?.some((w) => /Audio layers/i.test(w))).toBe(
      true
    );

    const probeResult = provider.probe(warningsFixture);
    expect(probeResult.warnings).toEqual(validation.warnings);
    expect(parseSpy).toHaveBeenCalledTimes(1);

    // maxPayloadBytes still rejects even when string is cached
    expect(
      provider.validate(warningsFixture, { maxPayloadBytes: 10 }).valid
    ).toBe(false);
    expect(() =>
      provider.probe(warningsFixture, { maxPayloadBytes: 10 })
    ).toThrow(/exceeds maximum allowed size/i);

    clearLottieValidationCache();
    provider.probe(warningsFixture);
    expect(parseSpy).toHaveBeenCalledTimes(2);
  });
});
