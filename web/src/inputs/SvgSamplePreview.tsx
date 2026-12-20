import { useEffect, useRef } from 'react';
import { stripCssCommentsLinear } from '@shared/cssUtils';
import { SAFE_RASTER_DATA_URI_RE } from '@shared/inputFormats';
import type { SamplePreviewProps } from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SAFE_FRAGMENT_REF_RE = /^#[A-Za-z_][A-Za-z0-9_.:-]*$/;
const BLOCKED_SVG_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'link',
  'meta',
  'base',
  'form',
  'audio',
  'video',
]);
const SMIL_ELEMENTS = new Set([
  'animate',
  'set',
  'animatetransform',
  'animatemotion',
  'animatecolor',
]);
const BLOCKED_SMIL_TARGET_ATTRS = new Set([
  'href',
  'xlink:href',
  'src',
  'style',
  'attributename',
  'action',
  'formaction',
]);
const URL_REF_ATTRS = new Set([
  'href',
  'xlink:href',
  'src',
  'action',
  'formaction',
]);
const CSS_URL_CALL_RE = /url\s*\(\s*(['"]?)([^)'"]*)\1\s*\)/gi;

function hasOnlySafeFragmentCssUrls(cssText: string): boolean {
  const stripped = stripCssCommentsLinear(cssText);
  if (stripped.includes('\\')) {
    return false;
  }
  const lowered = stripped.toLowerCase();
  if (
    lowered.includes('@import') ||
    lowered.includes('expression(') ||
    lowered.includes('-moz-binding') ||
    lowered.includes('behavior:') ||
    lowered.includes('image-set(') ||
    lowered.includes('src(')
  ) {
    return false;
  }

  CSS_URL_CALL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CSS_URL_CALL_RE.exec(stripped)) !== null) {
    const target = match[2].trim();
    if (!SAFE_FRAGMENT_REF_RE.test(target)) {
      return false;
    }
  }
  // Reject any remaining malformed/quoted url(...) calls that CSS_URL_CALL_RE skipped
  if (/url\s*\(/i.test(stripped.replace(CSS_URL_CALL_RE, ''))) {
    return false;
  }
  return true;
}

function sanitizeElementAttributes(el: Element, tag: string): void {
  for (const attr of Array.from(el.attributes)) {
    const attrName = attr.name.toLowerCase();
    const localName = (attr.localName || attr.name).toLowerCase();
    if (attrName.startsWith('on') || localName.startsWith('on')) {
      el.removeAttribute(attr.name);
      continue;
    }

    if (localName === 'style') {
      if (!hasOnlySafeFragmentCssUrls(attr.value)) {
        el.removeAttribute(attr.name);
      }
      continue;
    }

    if (
      URL_REF_ATTRS.has(attrName) ||
      URL_REF_ATTRS.has(localName) ||
      (attr.namespaceURI === 'http://www.w3.org/1999/xlink' &&
        localName === 'href')
    ) {
      const val = attr.value.trim();
      const isSafeFragment = SAFE_FRAGMENT_REF_RE.test(val);
      const isSafeRasterData =
        tag !== 'svg' &&
        tag !== 'use' &&
        localName !== 'action' &&
        localName !== 'formaction' &&
        SAFE_RASTER_DATA_URI_RE.test(val);
      if (!isSafeFragment && !isSafeRasterData) {
        el.removeAttribute(attr.name);
      }
      continue;
    }

    if (
      /url\s*\(/i.test(attr.value) &&
      !hasOnlySafeFragmentCssUrls(attr.value)
    ) {
      el.removeAttribute(attr.name);
    }
  }
}

function sanitizeSvgSubtree(node: Element): void {
  const children = Array.from(node.children);
  for (const child of children) {
    const tag = child.localName.toLowerCase();
    if (child.namespaceURI !== SVG_NS || BLOCKED_SVG_ELEMENTS.has(tag)) {
      child.remove();
      continue;
    }

    if (SMIL_ELEMENTS.has(tag)) {
      const targetAttr = child
        .getAttribute('attributeName')
        ?.trim()
        .toLowerCase();
      const targetLocal = targetAttr?.split(':').pop();
      if (
        targetAttr &&
        (targetAttr.startsWith('on') ||
          BLOCKED_SMIL_TARGET_ATTRS.has(targetAttr) ||
          (targetLocal !== undefined &&
            (targetLocal.startsWith('on') ||
              BLOCKED_SMIL_TARGET_ATTRS.has(targetLocal))))
      ) {
        child.remove();
        continue;
      }
    }

    if (
      tag === 'style' &&
      !hasOnlySafeFragmentCssUrls(child.textContent ?? '')
    ) {
      child.remove();
      continue;
    }

    sanitizeElementAttributes(child, tag);
    sanitizeSvgSubtree(child);
  }
}

function parseAndSanitizeSampleSvg(svgText: string): SVGSVGElement | null {
  if (!svgText.trim() || typeof DOMParser === 'undefined') {
    return null;
  }
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    return null;
  }
  const root = doc.documentElement;
  if (
    !root ||
    root.namespaceURI !== SVG_NS ||
    root.localName.toLowerCase() !== 'svg'
  ) {
    return null;
  }

  sanitizeElementAttributes(root, 'svg');
  sanitizeSvgSubtree(root);
  return root as unknown as SVGSVGElement;
}

/**
 * Sample card SVG thumbnail preview.
 * Intended strictly for built-in static `SAMPLES`; parses via `DOMParser`
 * and strips active/external SVG vectors rather than using `dangerouslySetInnerHTML`.
 */
export const SvgSamplePreview = ({ data, isPlaying }: SamplePreviewProps) => {
  const previewRef = useRef<HTMLDivElement>(null);
  const svgHtml = typeof data === 'string' ? data : '';

  useEffect(() => {
    const container = previewRef.current;
    if (!container) return;

    container.replaceChildren();
    const sanitizedRoot = parseAndSanitizeSampleSvg(svgHtml);
    if (!sanitizedRoot) {
      return;
    }

    const importedSvg = document.importNode(sanitizedRoot, true);
    container.appendChild(importedSvg);

    return () => {
      container.replaceChildren();
    };
  }, [svgHtml]);

  useEffect(() => {
    const svg = previewRef.current?.querySelector('svg');
    if (!svg) return;

    try {
      if (isPlaying) {
        svg.unpauseAnimations?.();
      } else {
        svg.pauseAnimations?.();
      }
    } catch {
      /* ignore preview pause/unpause errors in restricted environments */
    }
  }, [svgHtml, isPlaying]);

  return <div ref={previewRef} className="sample-preview-svg" />;
};
