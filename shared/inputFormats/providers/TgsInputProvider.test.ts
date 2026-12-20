import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { gzipSync, strToU8 } from 'fflate';
import { TGS_INPUT_CAPABILITY, TgsInputProvider } from './TgsInputProvider.js';

const stickerLottie = JSON.parse(
  fs.readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../tests/fixtures/lottie-sticker.json'
    ),
    'utf8'
  )
) as Record<string, unknown>;

describe('TgsInputProvider', () => {
  const provider = new TgsInputProvider();

  it('exposes accurate capabilities and base filenames', () => {
    expect(provider.capability).toEqual(TGS_INPUT_CAPABILITY);
    expect(provider.capability.isBinary).toBe(true);
    expect(provider.capability.hasNativeFps).toBe(true);
    expect(provider.getBaseName('/stickers/Wave.TGS')).toBe('Wave');
  });

  it('handles .tgs gzipped Lottie and rejects unrelated gzip files when contentSample is inspected', () => {
    const validTgs = gzipSync(strToU8(JSON.stringify(stickerLottie)));
    const plainGzip = gzipSync(strToU8('plain text archive'));

    expect(
      provider.canHandle({ fileName: 'wave.tgs', contentSample: validTgs })
    ).toBe(true);
    expect(
      provider.canHandle({
        mimeType: 'application/gzip',
        contentSample: plainGzip,
      })
    ).toBe(false);
    expect(
      provider.canHandle({ fileName: 'renamed.bin', contentSample: validTgs })
    ).toBe(true);
  });

  it('validates and probes dimensions, duration, aspectRatio, and nativeFps', () => {
    const validTgs = gzipSync(strToU8(JSON.stringify(stickerLottie)));

    expect(provider.validate(validTgs)).toEqual({ valid: true });
    expect(provider.probe(validTgs)).toMatchObject({
      width: 512,
      height: 512,
      duration: 3,
      nativeFps: 60,
      hasAnimation: true,
      aspectRatio: 'square',
      isDimensionsDetected: true,
    });
    expect(provider.validate('not-binary').valid).toBe(false);
  });
});
