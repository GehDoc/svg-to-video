import type { Page } from 'puppeteer';
import { seekAnimations } from '#shared/animation-engine.js';
import { isValidHexColor } from '#shared/cssUtils.js';
import { assertCanvasDimensions } from '#shared/dimensionUtils.js';
import {
  SAFE_FONT_DATA_URI_RE,
  SAFE_RASTER_DATA_URI_RE,
  type InputSource,
} from '#shared/inputFormats/index.js';
import { getDomParser } from '../utils/domParser.js';
import type { CLIRendererStrategy, CLISetupOptions } from './types.js';

const SAFE_SVG_DATA_URI_RE =
  /^data:image\/svg\+xml(?:;[a-z0-9=_-]+)*(?:;base64)?,/i;
const BLOCKED_SVG_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'meta',
  'portal',
]);
const URL_BEARING_ATTRS = new Set([
  'href',
  'xlink:href',
  'src',
  'data',
  'action',
  'formaction',
]);
const SMIL_ANIMATION_ELEMENTS = new Set([
  'set',
  'animate',
  'animatetransform',
  'animatemotion',
  'animatecolor',
]);
const DANGEROUS_URI_SCHEME_RE = /^(?:javascript|vbscript):|^data:text\/html/i;
const SVG_DATA_URI_SCHEME_RE = /^data:image\/svg\+xml/i;

function stripAsciiControlAndWhitespace(value: string): string {
  let result = '';
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) > 0x20) {
      result += value[i];
    }
  }
  return result;
}

function hasDangerousUri(value: string, blockSvgDataUri: boolean): boolean {
  const normalized = stripAsciiControlAndWhitespace(value);
  if (DANGEROUS_URI_SCHEME_RE.test(normalized)) {
    return true;
  }
  return blockSvgDataUri && SVG_DATA_URI_SCHEME_RE.test(normalized);
}

/**
 * Strips scripts, HTML5/subframe containers, event handlers, and dangerous URIs
 * (including SMIL attribute mutations) before loading untrusted SVGs in hosted mode.
 */
export async function stripUntrustedSvgScripts(
  svgContent: string
): Promise<string> {
  const DomParserClass = await getDomParser();
  const parser = new DomParserClass();
  const doc = parser.parseFromString(svgContent, 'image/svg+xml');
  const root = doc.documentElement;
  if (
    doc.querySelector('parsererror') ||
    !root ||
    root.localName.toLowerCase() !== 'svg'
  ) {
    throw new Error('Invalid SVG document provided for script sanitization.');
  }

  for (const el of Array.from(doc.querySelectorAll('*'))) {
    const tag = el.localName.toLowerCase();
    if (BLOCKED_SVG_ELEMENTS.has(tag)) {
      el.remove();
      continue;
    }

    if (SMIL_ANIMATION_ELEMENTS.has(tag)) {
      const targetAttr = (el.getAttribute('attributeName') || '')
        .trim()
        .toLowerCase();
      const targetLocalAttr = targetAttr.includes(':')
        ? targetAttr.split(':').pop() || targetAttr
        : targetAttr;
      const isDangerousTarget =
        targetLocalAttr.startsWith('on') ||
        targetAttr === 'srcdoc' ||
        URL_BEARING_ATTRS.has(targetAttr) ||
        URL_BEARING_ATTRS.has(targetLocalAttr);
      if (isDangerousTarget) {
        const candidateValues = ['from', 'to', 'by', 'values']
          .map((name) => el.getAttribute(name) || '')
          .flatMap((v) => v.split(';'));
        if (
          targetLocalAttr.startsWith('on') ||
          targetAttr === 'srcdoc' ||
          candidateValues.some((val) => hasDangerousUri(val, true))
        ) {
          el.remove();
          continue;
        }
      }
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const localName = attr.localName?.toLowerCase() ?? name;
      if (
        name.startsWith('on') ||
        localName.startsWith('on') ||
        name === 'srcdoc' ||
        localName === 'srcdoc'
      ) {
        el.removeAttribute(attr.name);
        continue;
      }
      if (URL_BEARING_ATTRS.has(name) || URL_BEARING_ATTRS.has(localName)) {
        const blockSvg =
          name === 'src' || name === 'data' || localName === 'src';
        if (hasDangerousUri(attr.value, blockSvg)) {
          el.removeAttribute(attr.name);
        }
      }
    }
  }

  return root.outerHTML;
}

export class SvgCLIStrategy implements CLIRendererStrategy {
  readonly formatId = 'svg';

  async setupPage(
    page: Page,
    source: InputSource,
    options: CLISetupOptions
  ): Promise<void> {
    if (typeof source.data !== 'string') {
      throw new Error('SvgCLIStrategy requires UTF-8 string SVG content.');
    }

    assertCanvasDimensions(options.width, options.height, 'CLI SVG viewport', {
      requireInteger: true,
    });
    if (options.bgColor !== undefined && !isValidHexColor(options.bgColor)) {
      throw new Error(
        `Invalid background color "${options.bgColor}" for SVG strategy.`
      );
    }

    // Register request listener before enabling interception to prevent any listener race
    page.on('request', (request) => {
      if (request.isInterceptResolutionHandled()) return;
      const url = request.url();
      if (
        url === 'about:blank' ||
        SAFE_RASTER_DATA_URI_RE.test(url) ||
        SAFE_FONT_DATA_URI_RE.test(url) ||
        (!options.stripScripts && SAFE_SVG_DATA_URI_RE.test(url))
      ) {
        void request.continue();
      } else {
        void request.abort('blockedbyclient');
      }
    });
    await page.setRequestInterception(true);

    let contentToLoad = source.data;
    if (options.stripScripts) {
      const sanitizedSvg = await stripUntrustedSvgScripts(source.data);
      contentToLoad = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; object-src 'none'; frame-src 'none'; child-src 'none'; base-uri 'none'; form-action 'none';" />
  </head>
  <body>${sanitizedSvg}</body>
</html>`;
    }

    await page.setContent(contentToLoad, { waitUntil: 'domcontentloaded' });

    const hasSvgElement = await page.evaluate(() =>
      Boolean(document.querySelector('svg'))
    );
    if (!hasSvgElement) {
      throw new Error(
        'Rendered SVG document does not contain a root <svg> element.'
      );
    }

    await page.addStyleTag({
      content: `
        html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
        body > svg, :root > svg { width: 100%; height: 100%; display: block; }
      `.trim(),
    });

    if (options.transparent) {
      await page.evaluate(() => {
        document.documentElement.style.setProperty(
          'background',
          'transparent',
          'important'
        );
        document.body?.style.setProperty(
          'background',
          'transparent',
          'important'
        );
      });
    } else if (options.bgColor) {
      await page.evaluate((bgColor: string) => {
        document.documentElement.style.setProperty(
          'background-color',
          bgColor,
          'important'
        );
        document.body?.style.setProperty(
          'background-color',
          bgColor,
          'important'
        );
      }, options.bgColor);
    }
  }

  async seekFrame(page: Page, timeMs: number): Promise<void> {
    await page.evaluate(seekAnimations, timeMs);
  }
}
