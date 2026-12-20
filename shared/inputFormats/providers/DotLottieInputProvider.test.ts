import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  DOTLOTTIE_INPUT_CAPABILITY,
  DotLottieInputProvider,
} from './DotLottieInputProvider.js';

const baseAnim = JSON.parse(
  fs.readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../tests/fixtures/lottie-sample-dot.json'
    ),
    'utf8'
  )
) as Record<string, unknown>;

const sampleAnim = {
  ...baseAnim,
  nm: 'dotLottie Box',
  fr: 60,
  ip: 0,
  op: 120,
  w: 500,
  h: 250,
  layers: [{ ty: 4, nm: 'Layer', ip: 0, op: 120 }],
};

describe('DotLottieInputProvider', () => {
  const provider = new DotLottieInputProvider();

  it('exposes accurate capability metadata and strips .lottie base names cleanly', () => {
    expect(provider.capability).toEqual(DOTLOTTIE_INPUT_CAPABILITY);
    expect(provider.capability.isBinary).toBe(true);
    expect(provider.capability.hasNativeFps).toBe(true);
    expect(provider.capability.supportsCaptureMethod).toBe(false);
    expect(provider.getBaseName('/path/to/Hero.LOTTIE')).toBe('Hero');
  });

  it('handles .lottie archives and rejects plain non-Lottie ZIP files on contentSample', () => {
    const validArchive = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({ animations: [{ id: 'hero' }] })
      ),
      'animations/hero.json': strToU8(JSON.stringify(sampleAnim)),
    });
    const randomZip = zipSync({ 'hello.txt': strToU8('not a lottie') });

    expect(
      provider.canHandle({
        fileName: 'hero.lottie',
        contentSample: validArchive,
      })
    ).toBe(true);
    expect(provider.canHandle({ fileName: 'hero.lottie.json' })).toBe(false);
    expect(
      provider.canHandle({
        fileName: 'hero.lottie.json',
        contentSample: strToU8(JSON.stringify(sampleAnim)),
      })
    ).toBe(false);
    expect(
      provider.canHandle({
        mimeType: 'application/zip',
        contentSample: randomZip,
      })
    ).toBe(false);
    expect(
      provider.canHandle({
        fileName: 'archive.bin',
        contentSample: validArchive,
      })
    ).toBe(true);
  });

  it('validates and probes duration, dimensions, aspectRatio, and nativeFps', () => {
    const archive = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({ animations: [{ id: 'hero' }] })
      ),
      'animations/hero.json': strToU8(JSON.stringify(sampleAnim)),
    });

    expect(provider.validate(archive)).toEqual({ valid: true });
    expect(provider.probe(archive)).toMatchObject({
      width: 500,
      height: 250,
      duration: 2,
      nativeFps: 60,
      hasAnimation: true,
      aspectRatio: 'landscape',
      isDimensionsDetected: true,
    });
    expect(provider.validate(archive, { maxPayloadBytes: 10 }).valid).toBe(
      false
    );
  });
});
