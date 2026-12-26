/**
 * Shared SVG sandboxing primitives (CSP policy builder, SVG data URI matcher,
 * and self-contained inert DOM sanitizer/mounter) reused by both Web Studio's
 * sandboxed iframe renderer and CLI/MCP's headless Chromium strategy.
 */

export const SAFE_SVG_DATA_URI_RE =
  /^data:image\/svg\+xml(?:;[a-z0-9=_-]+)*(?:;base64)?,/i;

const VALID_CSP_NONCE_RE = /^[a-z0-9]+$/i;

export interface SvgSandboxCspOptions {
  /** Allow inline `<script>` / `on*` execution (local CLI/MCP opt-in or Lottie local loader only). */
  allowScripts?: boolean;
  /** Cryptographic nonce for isolated Web Studio iframe scripts (`script-src 'nonce-...'`). */
  scriptNonce?: string;
  /** Allow `blob:` image URLs alongside `data:` (required by Web Studio's Bake & Clean pipeline). */
  allowBlobImages?: boolean;
}

/**
 * Builds the canonical Content-Security-Policy string for SVG and Lottie
 * sandboxes across Web Studio and CLI/MCP.
 */
export function buildSvgSandboxCsp(options: SvgSandboxCspOptions = {}): string {
  const {
    allowScripts = false,
    scriptNonce,
    allowBlobImages = false,
  } = options;

  if (allowScripts && scriptNonce !== undefined) {
    throw new Error(
      'Invalid SVG sandbox CSP options: allowScripts cannot be combined with scriptNonce.'
    );
  }

  let scriptSrc: string;
  if (scriptNonce !== undefined) {
    if (
      typeof scriptNonce !== 'string' ||
      !VALID_CSP_NONCE_RE.test(scriptNonce)
    ) {
      throw new Error('Invalid SVG sandbox CSP nonce.');
    }
    scriptSrc = `'nonce-${scriptNonce}'`;
  } else {
    scriptSrc = allowScripts ? "'unsafe-inline'" : "'none'";
  }

  const imgSrc = allowBlobImages ? 'blob: data:' : 'data:';

  return (
    [
      "default-src 'none'",
      `script-src ${scriptSrc}`,
      "style-src 'unsafe-inline'",
      `img-src ${imgSrc}`,
      'font-src data:',
      "connect-src 'none'",
      "object-src 'none'",
      "frame-src 'none'",
      "child-src 'none'",
      "worker-src 'none'",
      "media-src 'none'",
      "manifest-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join('; ') + ';'
  );
}

/**
 * Parses `svgContent` inside an inert detached HTML document, strips dangerous
 * elements, SMIL targets, event handlers (unless `allowScripts` is true), and
 * unsafe URI schemes, and mounts solely the sanitized root `<svg>` element into
 * `container`.
 *
 * IMPORTANT: This function MUST remain 100% self-contained (zero references to
 * module-level imports or closures) because it is serialized via `.toString()`
 * into both Web Studio's `blob:` iframe bundle (`'use strict';`) and
 * Puppeteer's `page.evaluate(...)`.
 *
 * @returns `true` if a root `<svg>` was mounted, or `false` if none was found.
 */
export function mountSanitizedSvg(
  container: HTMLElement | null,
  svgContent: string,
  allowScripts = false
): boolean {
  const target = container ?? document.body;
  if (!target) {
    return false;
  }

  const inertDoc = document.implementation.createHTMLDocument('');
  inertDoc.body.innerHTML = svgContent;

  const svgEl = inertDoc.body.querySelector('svg');
  if (!svgEl) {
    target.replaceChildren();
    return false;
  }

  const alwaysStripSelector =
    'link, meta, base, iframe, frame, frameset, object, embed, portal, template';
  const uriAttrs = new Set([
    'href',
    'src',
    'action',
    'formaction',
    'poster',
    'data',
  ]);
  const smilUriTags = new Set(['set', 'animate', 'animatecolor']);
  const dangerousUriRe =
    /^(?:javascript:|vbscript:|data:(?:text\/html|application\/xhtml\+xml|text\/xml|application\/xml|text\/javascript|text\/ecmascript|application\/javascript|application\/x-javascript|application\/ecmascript))/i;
  const blockedScriptAttrs = new Set([
    'src',
    'href',
    'xlink:href',
    'defer',
    'async',
  ]);

  svgEl.querySelectorAll(alwaysStripSelector).forEach((el) => el.remove());
  if (!allowScripts) {
    svgEl.querySelectorAll('script').forEach((el) => el.remove());
  }

  const allElements = [svgEl, ...Array.from(svgEl.querySelectorAll('*'))];
  for (const el of allElements) {
    if (!el.parentNode && el !== svgEl) {
      continue;
    }

    const tagName = el.tagName.toLowerCase();
    if (smilUriTags.has(tagName)) {
      const rawAttrName = (el.getAttribute('attributeName') || '')
        .trim()
        .toLowerCase();
      const normAttrName = rawAttrName.startsWith('xlink:')
        ? rawAttrName.slice(6)
        : rawAttrName;
      if (!allowScripts && normAttrName.startsWith('on')) {
        el.remove();
        continue;
      }
      if (uriAttrs.has(normAttrName)) {
        const singleCandidates = [
          el.getAttribute('to'),
          el.getAttribute('from'),
          el.getAttribute('by'),
        ];
        const valuesAttr = el.getAttribute('values');
        const listCandidates = valuesAttr ? valuesAttr.split(';') : [];
        let hasDangerousSmilUri = false;
        for (const candidate of [...singleCandidates, ...listCandidates]) {
          if (!candidate) continue;
          let normalized = '';
          for (let i = 0; i < candidate.length; i++) {
            if (candidate.charCodeAt(i) > 0x20) {
              normalized += candidate[i];
            }
          }
          if (dangerousUriRe.test(normalized)) {
            hasDangerousSmilUri = true;
            break;
          }
        }
        if (hasDangerousSmilUri) {
          el.remove();
          continue;
        }
      }
    }

    for (const attr of Array.from(el.attributes)) {
      const attrName = attr.name.toLowerCase();
      const attrLocal = (attr.localName || attr.name).toLowerCase();
      if (
        !allowScripts &&
        (attrName.startsWith('on') || attrLocal.startsWith('on'))
      ) {
        el.removeAttributeNode(attr);
        continue;
      }
      if (
        uriAttrs.has(attrName) ||
        uriAttrs.has(attrLocal) ||
        attrName === 'xlink:href'
      ) {
        let normalized = '';
        for (let i = 0; i < attr.value.length; i++) {
          if (attr.value.charCodeAt(i) > 0x20) {
            normalized += attr.value[i];
          }
        }
        if (dangerousUriRe.test(normalized)) {
          el.removeAttributeNode(attr);
        }
      }
    }
  }

  const importedSvg = document.importNode(svgEl, true);

  if (allowScripts) {
    const scripts = Array.from(importedSvg.querySelectorAll('script'));
    for (const scriptEl of scripts) {
      const freshScript = document.createElementNS(
        scriptEl.namespaceURI || 'http://www.w3.org/2000/svg',
        'script'
      );
      for (const attr of Array.from(scriptEl.attributes)) {
        const attrName = attr.name.toLowerCase();
        const attrLocal = (attr.localName || attr.name).toLowerCase();
        if (
          blockedScriptAttrs.has(attrName) ||
          blockedScriptAttrs.has(attrLocal)
        ) {
          continue;
        }
        freshScript.setAttribute(attr.name, attr.value);
      }
      freshScript.textContent = scriptEl.textContent;
      scriptEl.parentNode?.replaceChild(freshScript, scriptEl);
    }
  }

  target.replaceChildren(importedSvg);
  return true;
}
