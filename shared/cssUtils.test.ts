import { describe, it, expect } from 'vitest';
import { isValidCssColor } from './cssUtils.js';

describe('cssUtils', () => {
  it('accepts safe hex, named, and functional CSS colors', () => {
    expect(isValidCssColor('#fff')).toBe(true);
    expect(isValidCssColor('#ffffff')).toBe(true);
    expect(isValidCssColor('#11223380')).toBe(true);
    expect(isValidCssColor('transparent')).toBe(true);
    expect(isValidCssColor('rebeccapurple')).toBe(true);
    expect(isValidCssColor('rgb(255, 0, 128)')).toBe(true);
    expect(isValidCssColor('rgba(255, 0, 128, 0.5)')).toBe(true);
    expect(isValidCssColor('hsl(120deg, 50%, 50%)')).toBe(true);
  });

  it('rejects empty, oversized, or potentially injectable CSS color strings', () => {
    expect(isValidCssColor('')).toBe(false);
    expect(isValidCssColor('   ')).toBe(false);
    expect(isValidCssColor('#fff; background: url(https://evil.test)')).toBe(
      false
    );
    expect(isValidCssColor('red } body { color: blue')).toBe(false);
    expect(isValidCssColor('url(javascript:alert(1))')).toBe(false);
    expect(isValidCssColor('var(--secret)')).toBe(false);
    expect(isValidCssColor(`#${'f'.repeat(64)}`)).toBe(false);
  });
});
