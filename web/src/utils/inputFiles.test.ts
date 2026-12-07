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
    '.svg,image/svg+xml,.json,application/json'
  );
});

test('isSupportedInputFile detects .json Lottie candidate files', () => {
  const file = new File(['{}'], 'anim.json', { type: 'application/json' });
  expect(isSupportedInputFile(file)).toBe(true);
  expect(detectInputProviderForFile(file)?.capability.id).toBe('lottie-json');
});
