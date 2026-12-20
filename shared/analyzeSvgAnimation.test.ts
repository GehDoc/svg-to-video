// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  analyzeSvgAnimation,
  detectUnsupportedWebSmilAttributes,
  parseSvgDimensions,
  parsePixelDimension,
  calculateAspectRatio,
  parseClockValue,
  gcd,
  lcm,
  calculateLCM,
  extractTimes,
} from './analyzeSvgAnimation.js';

describe('extractTimes', () => {
  it('should extract seconds and milliseconds from strings', () => {
    expect(extractTimes('animation: fade 2s ease-in 100ms')).toEqual([2, 0.1]);
    expect(extractTimes('transition: opacity 1.5s, transform 0.5s')).toEqual([
      1.5, 0.5,
    ]);
    expect(extractTimes('animation: pop .5s ease .25ms')).toEqual([
      0.5, 0.00025,
    ]);
    expect(extractTimes('animation: slide 2s -0.5s -.25s')).toEqual([2]);
    expect(extractTimes('2step foo2s bar100ms')).toEqual([]);
    expect(extractTimes('no-times-here')).toEqual([]);
  });
});

describe('gcd', () => {
  it('should compute GCD correctly', () => {
    expect(gcd(48, 18)).toBe(6);
    expect(gcd(54, 24)).toBe(6);
    expect(gcd(7, 3)).toBe(1);
    expect(gcd(0, 5)).toBe(5);
  });
});

describe('lcm', () => {
  it('should compute LCM correctly', () => {
    expect(lcm(4, 6)).toBe(12);
    expect(lcm(5, 7)).toBe(35);
    expect(lcm(0, 5)).toBe(0);
  });
});

describe('calculateLCM', () => {
  it('should compute LCM for an array of numbers', () => {
    expect(calculateLCM([2, 3, 4])).toBe(12);
    expect(calculateLCM([10, 15, 20])).toBe(60);
    expect(calculateLCM([])).toBe(0);
  });

  it('should cap the result at 1 hour', () => {
    // 1 hour is 3,600,000 ms
    expect(calculateLCM([3600001])).toBe(3600000);
    expect(calculateLCM([3000000, 4000000])).toBe(3600000);
  });
});

describe('parseClockValue', () => {
  it('should parse simple seconds', () => {
    expect(parseClockValue('5s')).toBe(5);
    expect(parseClockValue('5')).toBe(5);
  });

  it('should parse milliseconds', () => {
    expect(parseClockValue('100ms')).toBe(0.1);
  });

  it('should parse minutes and hours', () => {
    expect(parseClockValue('1min')).toBe(60);
    expect(parseClockValue('1h')).toBe(3600);
  });

  it('should parse clock formats', () => {
    expect(parseClockValue('01:30')).toBe(90);
    expect(parseClockValue('01:00:00')).toBe(3600);
  });

  it('should handle indefinite', () => {
    expect(parseClockValue('indefinite')).toBe(Infinity);
  });
});

describe('analyzeSvgAnimation', () => {
  it('should return undefined for non-animated SVG', () => {
    const svg = '<svg><rect width="100" height="100"/></svg>';
    expect(analyzeSvgAnimation(svg)).toBeUndefined();
  });

  it('should accept an injected DOMParser', () => {
    const svgContent =
      '<svg><rect><animate attributeName="opacity" dur="3s" /></rect></svg>';
    const result = analyzeSvgAnimation(svgContent, DOMParser);
    expect(result).toBe(3);
  });

  it('should detect SMIL animation duration', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="3s" />
        </rect>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(3);
  });

  it('should detect multiple SMIL animations and return max if no loop', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="3s" />
          <animate attributeName="width" dur="5s" />
        </rect>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(5);
  });

  it('should detect SMIL repeats', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="2s" repeatCount="3" />
        </rect>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(6);
  });

  it('should handle LCM for looping SMIL animations', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="2s" repeatCount="indefinite" />
          <animate attributeName="width" dur="3s" repeatCount="indefinite" />
        </rect>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(6);
  });

  it('should combine looping LCM with non-looping max', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="2s" repeatCount="indefinite" />
          <animate attributeName="width" dur="7s" />
        </rect>
      </svg>
    `;
    // LCM of looping is 2. Max non-looping is 7.
    // Smallest multiple of 2 >= 7 is 8.
    expect(analyzeSvgAnimation(svg)).toBe(8);
  });

  it('should detect CSS animations (heuristic)', () => {
    const svg = `
      <svg>
        <style>
          .fade { animation: fade 4s infinite; }
          @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
        </style>
        <rect class="fade" />
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(4);
  });

  it('should detect inline CSS animations (heuristic)', () => {
    const svg = `
      <svg>
        <rect style="animation: bounce 2.5s" />
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(2.5);
  });

  it('should correctly handle CSS animations with delays and multiple animations', () => {
    const svg = `
      <svg>
        <style>
          .box-lid { animation: closeLidPerspective 0.8s forwards 7.5s; }
          .char-group { animation: walkAndSitFinal 4s linear 8.5s forwards; }
          .char-legs { 
            animation: 
              legSwingWalk 0.4s infinite 8.5s, 
              legsFinal 4s steps(1) 8.5s forwards; 
          }
        </style>
        <rect class="box-lid" />
        <rect class="char-group" />
        <rect class="char-legs" />
      </svg>
    `;
    // Expected:
    // closeLidPerspective: 7.5 + 0.8 = 8.3
    // walkAndSitFinal: 8.5 + 4 = 12.5
    // legSwingWalk: loop 0.4, starts at 8.5
    // legsFinal: 8.5 + 4 = 12.5
    // LCM of loops is 0.4. Max non-loop is 12.5.
    // Smallest multiple of 0.4 >= 12.5 is 12.8.
    expect(analyzeSvgAnimation(svg)).toBe(12.8);
  });

  it('should handle SMIL begin delays', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="2s" begin="3s" />
        </rect>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(5);
  });

  it('should handle SMIL repeatDur', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="2s" repeatDur="5s" />
        </rect>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(5);
  });

  it('should detect CSS transitions', () => {
    const svg = `
      <svg>
        <rect style="transition: opacity 1.5s 0.5s" />
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(2.0);
  });

  it('should handle standalone CSS duration and delay properties', () => {
    const svg = `
      <svg>
        <style>
          rect { 
            animation-name: fade;
            animation-duration: 2s;
            animation-delay: 1.5s;
          }
        </style>
        <rect />
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(3.5);
  });

  it('should parse nested @media, @supports, @layer, and CSS nesting while skipping @keyframes', () => {
    const svg = `
      <svg>
        <style>
          @keyframes spin {
            from { transform: rotate(0deg); }
            50% { --ignored: 99s; animation-duration: 99s; }
            to { transform: rotate(360deg); }
          }
          @media (min-width: 1px) {
            @supports (animation-name: spin) {
              .outer {
                animation: spin 3s linear;
                .inner {
                  animation: spin 4.5s ease-in;
                }
              }
            }
          }
          .after-media {
            background: url("data:image/svg+xml;utf8,<svg/>");
            animation-duration: .5s;
            animation-delay: 1s;
          }
        </style>
        <rect class="outer" />
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(4.5);
  });

  it('should detect duration from parent block when nested child rule follows', () => {
    const svg = `
      <svg>
        <style>
          .parent {
            animation: fade 6s linear;
            .child {
              fill: red;
            }
          }
        </style>
        <g class="parent"><rect class="child" /></g>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(6);
  });

  it('should resolve CSS custom properties (case-sensitive, local override, fallback, cycle)', () => {
    const svg = `
      <svg>
        <style>
          :root { --myDur: 2s; --delay: .5s; --loop: var(--loop, 1.5s); }
          .global { animation: fade var(--myDur) var(--delay); }
          .local { --myDur: 4s; animation: fade var(--myDur); }
          .fallback { animation: fade var(--missing, var(--also-missing, 3s)); }
          .cycle-fallback { animation: fade var(--loop); }
          .bad-cycle { --x: var(--y); --y: var(--x); animation: fade var(--x); }
        </style>
        <rect class="global" />
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(4);

    const inlineOverride = `
      <svg>
        <style>:root { --dur: 10s; }</style>
        <rect style="--dur: 1.25s; animation: spin var(--dur) linear" />
      </svg>
    `;
    expect(analyzeSvgAnimation(inlineOverride)).toBe(1.25);

    const cycleFallback = `
      <svg>
        <style>
          :root { --loop: var(--loop, 1.5s); }
          .a { animation: fade var(--loop); }
        </style>
        <rect class="a" />
      </svg>
    `;
    expect(analyzeSvgAnimation(cycleFallback)).toBe(1.5);
  });

  it('should enforce var() anti-amplification caps against Billion-Laughs CSS', () => {
    const bomb = `
      <svg>
        <style>
          :root {
            --a: var(--b) var(--b) var(--b) var(--b) var(--b) var(--b) var(--b) var(--b) var(--b) var(--b);
            --b: var(--c) var(--c) var(--c) var(--c) var(--c) var(--c) var(--c) var(--c) var(--c) var(--c);
            --c: var(--d) var(--d) var(--d) var(--d) var(--d) var(--d) var(--d) var(--d) var(--d) var(--d);
            --d: var(--e) var(--e) var(--e) var(--e) var(--e) var(--e) var(--e) var(--e) var(--e) var(--e);
            --e: 2s;
          }
          .bomb { animation: fade var(--a); }
        </style>
        <rect class="bomb" />
      </svg>
    `;
    const start = performance.now();
    expect(analyzeSvgAnimation(bomb)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(100);
  });

  it('should not let negative CSS delays inflate detected animation duration', () => {
    const svg = `
      <svg>
        <style>
          .a { animation: slide 2s -.5s linear; }
        </style>
        <rect class="a" />
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(2);
  });

  it('should avoid allocating/scanning huge custom properties referenced by non-timing declarations', () => {
    const huge = 'x'.repeat(200_000);
    const rules = Array.from(
      { length: 500 },
      (_, i) => `.r${i} { color: var(--huge); }`
    ).join('\n');
    const svg = `
      <svg>
        <style>
          :root { --huge: ${huge}; }
          ${rules}
        </style>
        <rect />
      </svg>
    `;
    const start = performance.now();
    expect(analyzeSvgAnimation(svg)).toBeUndefined();
    expect(performance.now() - start).toBeLessThan(150);
  });

  it('should not return NaN or Infinity when looping animation has 0s duration', () => {
    const svg = `
      <svg>
        <rect>
          <animate attributeName="opacity" dur="0s" repeatCount="indefinite" />
          <animate attributeName="width" dur="2s" />
        </rect>
      </svg>
    `;
    expect(analyzeSvgAnimation(svg)).toBe(2);
  });
});

describe('detectUnsupportedWebSmilAttributes', () => {
  it('warns once per unsupported SMIL element/attribute and ignores supported ones', () => {
    const svg = `
      <svg width="100" height="100" viewBox="0 0 100 100">
        <defs>
          <linearGradient id="g">
            <stop offset="0" stop-color="red"><animate attributeName="offset" from="0" to="1" dur="1s"/></stop>
            <animateTransform attributeName="gradientTransform" type="rotate" from="0" to="90" dur="1s"/>
          </linearGradient>
          <filter id="f">
            <feGaussianBlur stdDeviation="2"><animate attributeName="stdDeviation" from="2" to="8" dur="1s"/></feGaussianBlur>
            <feFuncR type="table" tableValues="0 1">
              <animate attributeName="tableValues" from="0 1" to="1 0" dur="1s"/>
              <animate attributeName="tableValues" from="1 0" to="0 1" dur="1s"/>
            </feFuncR>
          </filter>
        </defs>
        <polygon points="0,0 10,0 5,10"><animate attributeName="points" from="0,0 10,0 5,10" to="0,0 20,0 10,20" dur="1s"/></polygon>
        <path d="M 0 0 L 10 10"><animate attributeName="d" from="M 0 0 L 10 10" to="M 0 0 L 20 20" dur="1s"/></path>
        <rect width="10" height="10">
          <animateColor attributeName="fill" from="red" to="blue" dur="1s"/>
          <animateColor attributeName="stroke" from="green" to="yellow" dur="1s"/>
          <set attributeName="class" to="active" begin="0.5s"/>
        </rect>
        <circle r="10"><animateMotion path="M 0 0 L 50 50" dur="1s"/></circle>
      </svg>
    `;
    const warnings = detectUnsupportedWebSmilAttributes(svg);
    expect(warnings).toHaveLength(3);
    expect(warnings.some((w) => w.includes('animateColor'))).toBe(true);
    expect(warnings.some((w) => w.includes('tableValues'))).toBe(true);
    expect(warnings.some((w) => w.includes('attributeName="class"'))).toBe(
      true
    );
  });

  it('returns empty array for fully supported SMIL attributes', () => {
    const svg = `
      <svg width="100" height="100" viewBox="0 0 100 100">
        <animate attributeName="viewBox" from="0 0 100 100" to="0 0 50 50" dur="1s"/>
        <circle cx="10" cy="10" r="5" fill="red">
          <animate attributeName="cx" from="10" to="90" dur="1s"/>
          <animate attributeName="fill" from="red" to="blue" dur="1s"/>
          <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="1s"/>
        </circle>
      </svg>
    `;
    expect(detectUnsupportedWebSmilAttributes(svg)).toEqual([]);
  });

  it('sanitizes control/bidi/quote characters, truncates long attributeName, and caps total warnings', () => {
    const anims = Array.from(
      { length: 20 },
      (_, i) => `<animate attributeName="badAttr${i}" dur="1s" />`
    ).join('\n');
    const svg = `
      <svg width="100" height="100">
        <rect>
          <animate attributeName="spoof\u202e\n&quot;&lt;x&gt;${'a'.repeat(120)}" dur="1s" />
          ${anims}
        </rect>
      </svg>
    `;
    const warnings = detectUnsupportedWebSmilAttributes(svg);
    expect(warnings).toHaveLength(13); // 12 warnings + summary
    expect(warnings[0]).not.toContain('\u202e');
    expect(warnings[0]).not.toContain('\n');
    expect(warnings[0]).not.toContain('<x>');
    expect(warnings[0]).toContain('…');
    expect(warnings[12]).toMatch(/9 more unsupported SMIL animations/);
  });
});

describe('parsePixelDimension', () => {
  it('should parse unitless pixel numbers', () => {
    expect(parsePixelDimension('800')).toBe(800);
    expect(parsePixelDimension('100.5')).toBe(100.5);
  });

  it('should parse px values', () => {
    expect(parsePixelDimension('800px')).toBe(800);
    expect(parsePixelDimension(' 600PX ')).toBe(600);
  });

  it('should return NaN for percentage or non-pixel units', () => {
    expect(parsePixelDimension('100%')).toBeNaN();
    expect(parsePixelDimension('10em')).toBeNaN();
    expect(parsePixelDimension('10pt')).toBeNaN();
    expect(parsePixelDimension('10vh')).toBeNaN();
  });

  it('should return NaN for negative, non-finite, or malformed values without ReDoS backtracking', () => {
    expect(parsePixelDimension('-100')).toBeNaN();
    expect(parsePixelDimension('0')).toBeNaN();
    expect(parsePixelDimension('1e309')).toBeNaN();
    expect(parsePixelDimension('100-200')).toBeNaN();

    const start = performance.now();
    expect(parsePixelDimension('1'.repeat(50_000) + '!')).toBeNaN();
    expect(performance.now() - start).toBeLessThan(50);
  });

  it('should return NaN for empty, null, or invalid strings', () => {
    expect(parsePixelDimension('')).toBeNaN();
    expect(parsePixelDimension(null)).toBeNaN();
    expect(parsePixelDimension('auto')).toBeNaN();
  });
});

describe('parseSvgDimensions', () => {
  it('should parse width and height from attributes', () => {
    const svg = '<svg width="800" height="600"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 800,
      height: 600,
      isDimensionsDetected: true,
    });
  });

  it('should parse width and height from space-separated viewBox', () => {
    const svg = '<svg viewBox="0 0 1024 768"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 1024,
      height: 768,
      isDimensionsDetected: true,
    });
  });

  it('should parse width and height from comma-separated viewBox', () => {
    const svg = '<svg viewBox="0, 0, 500, 300"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 500,
      height: 300,
      isDimensionsDetected: true,
    });
  });

  it('should fallback to viewBox when width and height are percentage values', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="100%" height="100%"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 400,
      height: 400,
      isDimensionsDetected: true,
    });
  });

  it('should fallback to default dimensions when width/height are percentage values and viewBox is missing', () => {
    const svg = '<svg width="100%" height="100%"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 1280,
      height: 720,
      isDimensionsDetected: false,
    });
  });

  it('should handle mixed percentage and absolute dimensions with viewBox fallback', () => {
    const svg =
      '<svg width="100%" height="200" viewBox="0 0 800 600"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 800,
      height: 600,
      isDimensionsDetected: true,
    });
  });

  it('should fallback to viewBox when width/height attributes are zero or negative', () => {
    const svg = '<svg width="0" height="0" viewBox="0 0 640 360"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 640,
      height: 360,
      isDimensionsDetected: true,
    });
  });

  it('should extract inline style px dimensions with !important and last-win without misreading stroke-width or min-width', () => {
    const svg =
      '<svg style="/* width: 99px */ stroke-width: 4px; min-width: 50px; width: 100px; width: 320px !important; height: 240px;"><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 320,
      height: 240,
      isDimensionsDetected: true,
    });
  });

  it('should fallback to default dimensions when viewBox or attributes are non-finite or zero', () => {
    expect(
      parseSvgDimensions('<svg viewBox="0 0 0 100"><rect/></svg>')
    ).toEqual({
      width: 1280,
      height: 720,
      isDimensionsDetected: false,
    });
    expect(
      parseSvgDimensions('<svg width="1e309" height="100"><rect/></svg>')
    ).toEqual({
      width: 1280,
      height: 720,
      isDimensionsDetected: false,
    });
  });

  it('should fallback to default dimensions when dimensions are missing or invalid', () => {
    const svg = '<svg><rect/></svg>';
    expect(parseSvgDimensions(svg)).toEqual({
      width: 1280,
      height: 720,
      isDimensionsDetected: false,
    });
  });

  it('should accept parserOverride', () => {
    const svg = '<svg width="400" height="400"><rect/></svg>';
    expect(parseSvgDimensions(svg, DOMParser)).toEqual({
      width: 400,
      height: 400,
      isDimensionsDetected: true,
    });
  });

  it('should throw error on invalid SVG without svg root element', () => {
    const svg = '<div>not an svg</div>';
    expect(() => parseSvgDimensions(svg)).toThrow('Invalid SVG content');
  });
});

describe('calculateAspectRatio', () => {
  it('should calculate square aspect ratio', () => {
    expect(calculateAspectRatio(500, 500, true)).toBe('square');
  });

  it('should calculate landscape aspect ratio', () => {
    expect(calculateAspectRatio(1920, 1080, true)).toBe('landscape');
  });

  it('should calculate portrait aspect ratio', () => {
    expect(calculateAspectRatio(1080, 1920, true)).toBe('portrait');
  });

  it('should return unknown if isDimensionsDetected is false', () => {
    expect(calculateAspectRatio(1920, 1080, false)).toBe('unknown');
  });

  it('should return unknown for invalid or non-positive dimensions', () => {
    expect(calculateAspectRatio(0, 100, true)).toBe('unknown');
    expect(calculateAspectRatio(100, -50, true)).toBe('unknown');
    expect(calculateAspectRatio(NaN, 100, true)).toBe('unknown');
  });
});
