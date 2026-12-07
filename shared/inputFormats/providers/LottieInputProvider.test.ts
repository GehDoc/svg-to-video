import { describe, it, expect } from 'vitest';
import {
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
});
