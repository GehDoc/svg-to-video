import { describe, it, expect } from 'vitest';
import { getInputByteLength, isInputBinaryData } from './types.js';

describe('shared inputFormats binary helpers', () => {
  it('identifies ArrayBuffer, Uint8Array, and Node Buffer cleanly while rejecting non-byte views', () => {
    expect(isInputBinaryData(new ArrayBuffer(4))).toBe(true);
    expect(isInputBinaryData(new Uint8Array([1, 2, 3]))).toBe(true);
    expect(isInputBinaryData(Buffer.from('hello'))).toBe(true);

    expect(isInputBinaryData(new Int32Array([1, 2]))).toBe(false);
    expect(isInputBinaryData(new DataView(new ArrayBuffer(4)))).toBe(false);
    expect(isInputBinaryData('string')).toBe(false);
    expect(isInputBinaryData(null)).toBe(false);
  });

  it('computes accurate byte length for multi-byte UTF-8 text and binary payloads', () => {
    expect(getInputByteLength('abc')).toBe(3);
    expect(getInputByteLength('🚀')).toBe(4);
    expect(getInputByteLength(new ArrayBuffer(12))).toBe(12);
    expect(getInputByteLength(new Uint8Array(7))).toBe(7);
  });
});
