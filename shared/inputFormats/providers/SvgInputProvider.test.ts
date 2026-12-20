import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';

const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../tests/fixtures'
);
import { SvgInputProvider, SVG_INPUT_CAPABILITY } from './SvgInputProvider.js';
import {
  analyzeSvgAnimation,
  parseSvgDimensions,
} from '../../analyzeSvgAnimation.js';

const { DOMParser: JsdomDOMParser } = new JSDOM().window;

describe('SvgInputProvider', () => {
  const provider = new SvgInputProvider();

  it('exposes accurate SVG capability flags', () => {
    expect(provider.capability).toEqual(SVG_INPUT_CAPABILITY);
    expect(provider.capability.id).toBe('svg');
    expect(provider.capability.isBinary).toBe(false);
    expect(provider.capability.supportsCaptureMethod).toBe(true);
    expect(provider.capability.supportsLivePreview).toBe(true);
    expect(provider.capability.hasNativeFps).toBe(false);
  });

  it('handles content sniffing and rejects binary or JSON disguised as .svg', () => {
    expect(provider.canHandle({ fileName: 'icon.svg' })).toBe(true);
    expect(provider.canHandle({ mimeType: 'image/svg+xml' })).toBe(true);
    expect(
      provider.canHandle({
        fileName: 'anim.svg',
        contentSample: '<?xml version="1.0"?><svg width="10" height="10"/>',
      })
    ).toBe(true);
    expect(
      provider.canHandle({
        fileName: 'fake.svg',
        contentSample: '{"v":"5.7.4","layers":[]}',
      })
    ).toBe(false);
    expect(
      provider.canHandle({
        fileName: 'binary.svg',
        contentSample: new Uint8Array([1, 2, 3]),
      })
    ).toBe(false);
  });

  it('validates binary, empty, oversized, malformed XML, and non-svg root inputs', () => {
    expect(
      provider.validate(new Uint8Array([1, 2, 3]), {
        domParser: JsdomDOMParser,
      })
    ).toEqual({
      valid: false,
      reason: 'SVG input must be UTF-8 text, received binary data.',
    });

    expect(provider.validate('   ', { domParser: JsdomDOMParser }).valid).toBe(
      false
    );

    expect(
      provider.validate('<svg width="10" height="10"></svg>', {
        domParser: JsdomDOMParser,
        maxPayloadBytes: 10,
      }).valid
    ).toBe(false);

    expect(
      provider.validate('<svg><rect></svg>', { domParser: JsdomDOMParser })
        .valid
    ).toBe(false);

    expect(
      provider.validate('<div><svg width="10" height="10"></svg></div>', {
        domParser: JsdomDOMParser,
      })
    ).toEqual({
      valid: false,
      reason: 'Invalid SVG content: root element must be <svg>.',
    });
  });

  it('emits non-fatal warnings for <script> and inline event attributes', () => {
    const result = provider.validate(
      '<svg width="100" height="100" onload="init()"><script>console.log(1)</script></svg>',
      { domParser: JsdomDOMParser }
    );
    expect(result.valid).toBe(true);
    expect(result.warnings).toHaveLength(2);
  });

  it('probes dimensions, duration, aspectRatio, and hasStyles identically to analyzeSvgAnimation', () => {
    const svg = fs.readFileSync(
      path.join(FIXTURES_DIR, 'svg-css-slide.svg'),
      'utf8'
    );

    const expectedDim = parseSvgDimensions(svg, JsdomDOMParser);
    const expectedDuration = analyzeSvgAnimation(svg, JsdomDOMParser);

    const probed = provider.probe(svg, { domParser: JsdomDOMParser });
    expect(probed).toEqual({
      width: expectedDim.width,
      height: expectedDim.height,
      isDimensionsDetected: true,
      duration: expectedDuration,
      hasAnimation: true,
      aspectRatio: 'landscape',
      metadata: { hasStyles: true },
    });
  });

  it('marks static SVGs with hasAnimation: false and falls back to global DOMParser when available', () => {
    const originalDomParser = globalThis.DOMParser;
    globalThis.DOMParser = JsdomDOMParser;
    try {
      const staticSvg = '<svg viewBox="0 0 120 120"><circle r="10"/></svg>';
      const probed = provider.probe(staticSvg);
      expect(probed).toEqual({
        width: 120,
        height: 120,
        isDimensionsDetected: true,
        duration: undefined,
        hasAnimation: false,
        aspectRatio: 'square',
        metadata: { hasStyles: false },
      });
    } finally {
      globalThis.DOMParser = originalDomParser;
    }
  });

  it('accepts namespace-prefixed <svg:svg> root elements', () => {
    const namespacedSvg =
      '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" width="64" height="64"><svg:rect width="64" height="64"/></svg:svg>';
    expect(
      provider.validate(namespacedSvg, { domParser: JsdomDOMParser })
    ).toEqual({ valid: true });
  });

  it('throws if probe is called with invalid SVG XML', () => {
    expect(() =>
      provider.probe('<div>not an svg</div>', { domParser: JsdomDOMParser })
    ).toThrow(/root element must be <svg>/i);
  });

  it('extracts format-aware base names via getBaseName()', () => {
    expect(provider.getBaseName('logo.svg')).toBe('logo');
    expect(provider.getBaseName('/path/to/My.Icon.SVG')).toBe('My.Icon');
    expect(provider.getBaseName('C:\\icons\\spinner.svg')).toBe('spinner');
  });
});
