import { describe, it, expect } from 'vitest';
import {
  isValidCssColor,
  parsePixelDimension,
  resolveFallbackViewBoxDimensions,
} from './cssUtils.js';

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

  it('parses finite positive px/unitless dimensions and stays self-contained for .toString() serialization', () => {
    const isolatedParsePx = new Function(
      `return (${parsePixelDimension.toString()})`
    )() as typeof parsePixelDimension;

    expect(isolatedParsePx('400')).toBe(400);
    expect(isolatedParsePx(' 200.5px ')).toBe(200.5);
    expect(isolatedParsePx('1e2px')).toBe(100);
    expect(isolatedParsePx('100%')).toBeNaN();
    expect(isolatedParsePx('0')).toBeNaN();
    expect(isolatedParsePx('-10px')).toBeNaN();
    expect(isolatedParsePx('1e309')).toBeNaN();
    expect(isolatedParsePx(`${'1'.repeat(129)}px`)).toBeNaN();
  });

  it('resolves paired viewBox dimensions from attributes, inline styles, or canvas fallback', () => {
    const isolatedResolve = new Function(
      `return (${resolveFallbackViewBoxDimensions.toString()})`
    )() as typeof resolveFallbackViewBoxDimensions;

    expect(
      isolatedResolve(
        '200',
        '150px',
        '100px',
        '100px',
        400,
        400,
        parsePixelDimension
      )
    ).toEqual({ width: 200, height: 150 });
    expect(
      isolatedResolve(
        undefined,
        null,
        '200px',
        '300px',
        400,
        400,
        parsePixelDimension
      )
    ).toEqual({ width: 200, height: 300 });
    expect(
      isolatedResolve('200', '100%', '', '', 400, 400, parsePixelDimension)
    ).toEqual({ width: 400, height: 400 });
    expect(
      isolatedResolve(
        '100%',
        '100%',
        '',
        '200px',
        640,
        360,
        parsePixelDimension
      )
    ).toEqual({ width: 640, height: 360 });
  });
});
