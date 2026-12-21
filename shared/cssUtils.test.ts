import { describe, it, expect } from 'vitest';
import {
  extractSafeFontFaceRules,
  isOpaqueHexColor,
  isValidHexColor,
  parseCssDeclarationBlocks,
  parseHexRgba,
  parseOpaqueHexRgb,
  parseInlineStyleDimensions,
  parsePixelDimension,
  resolveCssVars,
  resolveFallbackViewBoxDimensions,
} from './cssUtils.js';

describe('cssUtils', () => {
  it('accepts hex RGB and RGBA colors and distinguishes opaque vs translucent hex', () => {
    expect(isValidHexColor('#fff')).toBe(true);
    expect(isValidHexColor('#ffffff')).toBe(true);
    expect(isValidHexColor('#f008')).toBe(true);
    expect(isValidHexColor('#11223380')).toBe(true);
    expect(isOpaqueHexColor('#fff')).toBe(true);
    expect(isOpaqueHexColor('#112233ff')).toBe(true);
    expect(isOpaqueHexColor('#f008')).toBe(false);
    expect(isOpaqueHexColor('#11223380')).toBe(false);
    expect(parseOpaqueHexRgb('#f00')).toEqual([255, 0, 0]);
    expect(parseOpaqueHexRgb('#112233ff')).toEqual([0x11, 0x22, 0x33]);
    expect(parseOpaqueHexRgb('#f008')).toBeNull();
    expect(parseOpaqueHexRgb('rebeccapurple')).toBeNull();
    expect(parseHexRgba(' #123456 ')).toEqual([0x12, 0x34, 0x56, 255]);
    expect(parseHexRgba('#f008')).toEqual([255, 0, 0, 0x88]);
  });

  it('rejects CSS named colors, functional colors, and injectable strings', () => {
    expect(isValidHexColor('')).toBe(false);
    expect(isValidHexColor('   ')).toBe(false);
    expect(isValidHexColor('transparent')).toBe(false);
    expect(isValidHexColor('rebeccapurple')).toBe(false);
    expect(isValidHexColor('rgb(255, 0, 128)')).toBe(false);
    expect(isValidHexColor('rgba(255, 0, 128, 0.5)')).toBe(false);
    expect(isValidHexColor('hsl(120deg, 50%, 50%)')).toBe(false);
    expect(isValidHexColor('#fff; background: url(https://evil.test)')).toBe(
      false
    );
    expect(isValidHexColor('var(--secret)')).toBe(false);
    expect(isValidHexColor(`#${'f'.repeat(64)}`)).toBe(false);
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

  it('extracts and sanitizes safe @font-face rules while remaining self-contained for .toString()', () => {
    const isolatedExtract = new Function(
      `return (${extractSafeFontFaceRules.toString()})`
    )() as typeof extractSafeFontFaceRules;

    const css = `
      @media screen {
        /* keep safe candidates, drop external URLs, avoid dangling commas */
        @font-face {
          font-family: "DemoFont";
          src: local("Fallback"), url("https://evil.test/font.woff2") format("woff2"), url("data:font/woff2;base64,d09GMgAB") format("woff2");
          font-weight: 400 700;
          unicode-range: U+0000-00FF;
          font-display: swap;
          unknown-prop: url("https://evil.test/track");
        }
      }
      @font-face {
        font-family: "ExternalOnly";
        src: url("https://evil.test/only.woff2") format("woff2");
      }
      @font-face {
        font-family: "SvgFont";
        src: url("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=");
      }
      @font-face {
        font-family: "Breakout</style><script>alert(1)</script>";
        src: url("data:font/ttf;base64,AAEAAA==");
      }
      @font-face-fake {
        font-family: "NotReal";
        src: local("Arial");
      }
      .other { color: red; }
    `;

    const extracted = isolatedExtract(css);
    expect(extracted).toContain('font-family: "DemoFont"');
    expect(extracted).toContain('local("Fallback")');
    expect(extracted).toContain(
      'url("data:font/woff2;base64,d09GMgAB") format("woff2")'
    );
    expect(extracted).toContain('font-weight: 400 700');
    expect(extracted).toContain('unicode-range: U+0000-00FF');
    expect(extracted).toContain('font-display: swap');
    expect(extracted).not.toContain('evil.test');
    expect(extracted).not.toContain('unknown-prop');
    expect(extracted).not.toContain('ExternalOnly');
    expect(extracted).not.toContain('SvgFont');
    expect(extracted).not.toContain('NotReal');
    expect(extracted).not.toContain('</style>');
    expect(extracted).not.toContain('<script>');
    expect(extracted).not.toContain(', ,');
    expect(extracted).not.toContain('src: ,');
    expect(extracted).not.toContain('.other');

    // Linear-time behavior on large adversarial CSS input
    const large = `@keyframes x { ${'from { opacity: 0; } '.repeat(5000)} }`;
    const start = performance.now();
    expect(isolatedExtract(large)).toBe('');
    expect(performance.now() - start).toBeLessThan(100);
  });

  it('keeps local() font rules and handles whitespace inside base64 data URIs', () => {
    const css = `
      @font-face {
        font-family: 'LocalOnly';
        src: local('Inter'), url('data:font/woff2;base64,d09G MgAB\tAA==') format('woff2');
      }
    `;
    const extracted = extractSafeFontFaceRules(css);
    expect(extracted).toContain(`font-family: 'LocalOnly'`);
    expect(extracted).toContain(`local('Inter')`);
    expect(extracted).toContain(
      `url("data:font/woff2;base64,d09GMgABAA==") format('woff2')`
    );
  });

  it('rejects newline breakouts in quoted local() and avoids ReDoS on long whitespace runs', () => {
    const breakouts = [
      `@font-face { font-family: "x"; src: local("a\n)} @font-face { font-family: y; src: url(https://evil.example/f); } /*"); }`,
      `@font-face { font-family: "x"; src: local('a\n)} .evil { color: red; } /*'); }`,
      `@font-face { font-family: "x"; src: local("a\r)} @keyframes k {} /*"); }`,
      `@font-face { font-family: "x"; src: local("a\f)} @keyframes k {} /*"); }`,
      `@font-face { font-family: "x\n"; src: local("Arial"); }`,
    ];
    for (const css of breakouts) {
      expect(extractSafeFontFaceRules(css)).toBe('');
    }

    const spaces = ' '.repeat(50_000);
    const start = performance.now();
    expect(
      extractSafeFontFaceRules(
        `@font-face { font-family: "x"; src: local(${spaces}!); }`
      )
    ).toBe('');
    expect(
      extractSafeFontFaceRules(
        `@font-face { font-family: "x"; src: url("data:font/woff2;base64,AAAA") format(${spaces}!); }`
      )
    ).toBe('');
    expect(
      extractSafeFontFaceRules(
        `@font-face { font-family: "x"; src: url("data:font/woff2;base64,AAAA") tech(${spaces}!); }`
      )
    ).toBe('');
    expect(performance.now() - start).toBeLessThan(200);
  });

  it('handles Unicode İ before @font-face without UTF-16 offset drift', () => {
    const css = `
      /* İİİİİ */
      .tr { content: "İİİ"; }
      @font-face {
        font-family: "UnicodeSafe";
        src: local("Inter");
      }
    `;
    const extracted = extractSafeFontFaceRules(css);
    expect(extracted).toContain('UnicodeSafe');
    expect(extracted).toContain('local("Inter")');
  });

  it('parses nested CSS blocks, resolves scoped custom properties, and reads inline dimensions', () => {
    const blocks = parseCssDeclarationBlocks(
      `@keyframes ign { 50% { animation: x 9s; } }
       @media screen { .box { --d: 2s; animation: spin var(--d); } }`
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].selector).toBe('.box');

    expect(
      resolveCssVars(
        'fade var(--d) var(--missing, 1s)',
        new Map([['--d', '2s']]),
        new Map()
      )
    ).toBe('fade 2s 1s');

    expect(
      parseInlineStyleDimensions('fill: red; width: 320px; height: 180px;')
    ).toEqual({
      width: 320,
      height: 180,
    });
  });
});
