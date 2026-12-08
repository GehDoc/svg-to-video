import { test, expect } from 'vitest';
import {
  detectInputProviderForFile,
  getAcceptedInputTypes,
  isSupportedInputFile,
} from './inputFiles';

test('isSupportedInputFile returns true for image/svg+xml MIME type', () => {
  const file = new File(['<svg></svg>'], 'test.txt', { type: 'image/svg+xml' });
  expect(isSupportedInputFile(file)).toBe(true);
  expect(detectInputProviderForFile(file)?.capability.id).toBe('svg');
});

test('isSupportedInputFile returns true for .svg file extension even if MIME type is empty', () => {
  const file = new File(['<svg></svg>'], 'test.SVG', { type: '' });
  expect(isSupportedInputFile(file)).toBe(true);
});

test('isSupportedInputFile returns false for unsupported files', () => {
  const pngFile = new File(['png data'], 'test.png', { type: 'image/png' });
  const txtFile = new File(['text'], 'test.txt', { type: 'text/plain' });
  expect(isSupportedInputFile(pngFile)).toBe(false);
  expect(isSupportedInputFile(txtFile)).toBe(false);
});

test('getAcceptedInputTypes builds accept string from registered input capabilities', () => {
  expect(getAcceptedInputTypes()).toBe(
    '.svg,image/svg+xml,.json,application/json,.lottie,application/x-dotlottie,application/zip,application/x-zip-compressed,.tgs,application/x-tgs,application/gzip,application/x-gzip'
  );
});

test('isSupportedInputFile detects .json, .lottie, and .tgs Lottie candidate files', () => {
  const jsonFile = new File(['{}'], 'anim.json', { type: 'application/json' });
  expect(isSupportedInputFile(jsonFile)).toBe(true);
  expect(detectInputProviderForFile(jsonFile)?.capability.id).toBe(
    'lottie-json'
  );

  const dotLottieFile = new File([new Uint8Array([0x50, 0x4b])], 'hero.lottie');
  expect(isSupportedInputFile(dotLottieFile)).toBe(true);
  expect(detectInputProviderForFile(dotLottieFile)?.capability.id).toBe(
    'dotlottie'
  );

  const tgsFile = new File([new Uint8Array([0x1f, 0x8b])], 'wave.tgs');
  expect(isSupportedInputFile(tgsFile)).toBe(true);
  expect(detectInputProviderForFile(tgsFile)?.capability.id).toBe('tgs');
});
