/**
 * This is the isolated renderer script that will run inside the iframe.
 * It is injected by SvgRenderer via Blob.
 * @param seekAnimations - The animation seeking function from the shared engine.
 * @param isRendererMessage - Self-contained runtime message type guard.
 * @param parentOrigin - The origin of the parent window for secure postMessage.
 */
import type { RendererMessage } from '../../../../shared/types';

export function getRendererScript(
  seekAnimations: (timeMs: number) => void,
  isRendererMessage: (data: unknown) => data is RendererMessage,
  parentOrigin: string,
  maxDimension: number,
  maxPixels: number,
  parsePixelDimension: (val: string | null | undefined) => number,
  resolveFallbackViewBoxDimensions: (
    attrWidth: string | null | undefined,
    attrHeight: string | null | undefined,
    styleWidth: string | null | undefined,
    styleHeight: string | null | undefined,
    fallbackWidth: number,
    fallbackHeight: number,
    parsePx: (val: string | null | undefined) => number
  ) => { width: number; height: number },
  extractSafeFontFaceRules: (cssText: string) => string
): void {
  const OPTIMAL_PROPS = [
    'fill',
    'fill-opacity',
    'fill-rule',
    'stroke',
    'stroke-opacity',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-miterlimit',
    'stroke-dasharray',
    'stroke-dashoffset',
    'opacity',
    'display',
    'visibility',
    'filter',
    'mask',
    'clip-path',
    'clip-rule',
    'stop-color',
    'stop-opacity',
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'text-anchor',
    'text-decoration',
    'dominant-baseline',
    'alignment-baseline',
    'baseline-shift',
    'transform',
    'transform-origin',
    'transform-box',
    'translate',
    'rotate',
    'scale',
    'vector-effect',
    'paint-order',
    'marker-start',
    'marker-mid',
    'marker-end',
    'd',
    'x',
    'y',
    'width',
    'height',
    'cx',
    'cy',
    'r',
    'rx',
    'ry',
    'color',
    'flood-color',
    'flood-opacity',
    'lighting-color',
    'mix-blend-mode',
    'isolation',
  ];

  const STRIPPED_TAGS = [
    'animate',
    'animateTransform',
    'animateMotion',
    'animateColor',
    'set',
    'style',
    'script',
  ] as const;
  const STRIPPED_TAG_SET = new Set(
    STRIPPED_TAGS.map((tag) => tag.toLowerCase())
  );
  const STRIPPED_TAGS_SELECTOR = STRIPPED_TAGS.join(', ');

  const isNamedError = (
    err: unknown,
    expectedName: string
  ): err is { name: string } =>
    !!err &&
    typeof err === 'object' &&
    'name' in err &&
    (err as { name?: unknown }).name === expectedName;

  const postReply = (
    message: Record<string, unknown>,
    requestId: number,
    transfer?: Transferable[]
  ) => {
    message.requestId = requestId;
    if (transfer && transfer.length > 0) {
      window.parent.postMessage(message, parentOrigin, transfer);
    } else {
      window.parent.postMessage(message, parentOrigin);
    }
  };

  const postError = (message: string, requestId?: number) => {
    const errorMessage: {
      type: 'RENDER_ERROR';
      payload: string;
      requestId?: number;
    } = {
      type: 'RENDER_ERROR',
      payload: message,
    };
    if (requestId !== undefined) {
      errorMessage.requestId = requestId;
    }
    window.parent.postMessage(errorMessage, parentOrigin);
  };

  let svgContainer: HTMLElement | null = null;
  let captureCanvas: HTMLCanvasElement | null = null;

  try {
    const containerEl = document.getElementById('svg-container');
    const canvasEl = document.getElementById('capture-canvas');
    if (
      !(containerEl instanceof HTMLElement) ||
      !(canvasEl instanceof HTMLCanvasElement)
    ) {
      console.error('[Renderer] Required DOM elements not found.');
      postError('SVG renderer DOM elements are missing.');
      return;
    }
    svgContainer = containerEl;
    captureCanvas = canvasEl;
  } catch (err) {
    console.error('[Renderer] Initialization failed:', err);
    postError(
      err instanceof Error ? err.message : 'SVG renderer initialization failed.'
    );
    return;
  }

  let isReady = false;
  let activeLoadToken = 0;
  let cachedFontFaceRules = '';

  /**
   * Yield one browser render tick without hanging when the tab is hidden or
   * occluded (where requestAnimationFrame is suspended/throttled).
   */
  const waitForRenderTick = (): Promise<void> => {
    if (document.hidden && typeof MessageChannel !== 'undefined') {
      return new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.onmessage = null;
          channel.port1.close();
          channel.port2.close();
          resolve();
        };
        channel.port2.postMessage(null);
      });
    }

    return new Promise<void>((resolve) => {
      let settled = false;
      let rafId: number | null = null;
      let timerId: ReturnType<typeof setTimeout> | null = null;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        resolve();
      };

      rafId = requestAnimationFrame(finish);
      timerId = setTimeout(finish, 100);
    });
  };

  const loadSvgIntoContainer = async (
    svgContent: string,
    width: number,
    height: number,
    timeMs: number,
    requestId: number
  ) => {
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width < 1 ||
      height < 1 ||
      width > maxDimension ||
      height > maxDimension ||
      width * height > maxPixels
    ) {
      throw new Error(
        `SVG dimensions ${width}x${height} exceed safe browser canvas limits.`
      );
    }

    const normWidth = Math.round(width);
    const normHeight = Math.round(height);
    if (
      normWidth < 1 ||
      normHeight < 1 ||
      normWidth > maxDimension ||
      normHeight > maxDimension ||
      normWidth * normHeight > maxPixels
    ) {
      throw new Error(
        `SVG dimensions ${normWidth}x${normHeight} exceed safe browser canvas limits.`
      );
    }
    const loadToken = ++activeLoadToken;
    isReady = false;
    svgContainer.innerHTML = svgContent;
    svgContainer.style.width = normWidth + 'px';
    svgContainer.style.height = normHeight + 'px';
    svgContainer.style.backgroundColor = 'transparent';
    captureCanvas.width = normWidth;
    captureCanvas.height = normHeight;

    // Pre-extract and sanitize @font-face rules once per SVG load instead of every frame.
    const maxFontFaceRules = 64;
    const maxFontFaceBytes = 16 * 1024 * 1024;
    const collectedFontRules: string[] = [];
    let collectedFontBytes = 0;
    let collectedRuleCount = 0;
    const loadedSvg = svgContainer.querySelector('svg');
    if (loadedSvg) {
      loadedSvg.querySelectorAll('style').forEach((styleTag) => {
        if (collectedRuleCount >= maxFontFaceRules) return;
        const css = styleTag.textContent;
        if (!css) return;
        const extracted = extractSafeFontFaceRules(css);
        if (!extracted) return;
        const extractedRules = extracted.split('\n').filter(Boolean);
        for (const rule of extractedRules) {
          if (collectedRuleCount >= maxFontFaceRules) break;
          if (collectedFontBytes + rule.length > maxFontFaceBytes) break;
          collectedFontRules.push(rule);
          collectedFontBytes += rule.length + 1;
          collectedRuleCount++;
        }
      });
    }
    cachedFontFaceRules = collectedFontRules.join('\n');

    if (
      captureCanvas.width !== normWidth ||
      captureCanvas.height !== normHeight ||
      captureCanvas.width < 1 ||
      captureCanvas.height < 1
    ) {
      throw new Error(
        `Browser refused SVG capture canvas dimensions ${normWidth}x${normHeight} (allocated ${captureCanvas.width}x${captureCanvas.height}).`
      );
    }

    // Position all animations at the correct frame before the first render
    seekAnimations(timeMs);

    // Wait for a render tick to ensure innerHTML is parsed and laid out
    await waitForRenderTick();
    if (loadToken !== activeLoadToken) {
      return;
    }

    isReady = true;
    postReply({ type: 'READY' }, requestId);
  };

  window.addEventListener('message', async (event: MessageEvent) => {
    if (event.origin !== parentOrigin || event.source !== window.parent) {
      return;
    }

    const data = event.data;
    if (!isRendererMessage(data)) {
      return;
    }

    const requestId =
      'requestId' in data && typeof data.requestId === 'number'
        ? data.requestId
        : undefined;

    try {
      if (data.type === 'LOAD_SVG') {
        const { svgContent, width, height, timeMs } = data.payload;
        await loadSvgIntoContainer(
          svgContent,
          width,
          height,
          timeMs,
          data.requestId
        );
        return;
      }

      if (data.type === 'LOAD_SOURCE') {
        const { formatId, content, width, height, timeMs } = data.payload;
        if (formatId !== 'svg' || typeof content !== 'string') {
          postError(
            'SvgRenderer only supports text SVG inputs.',
            data.requestId
          );
          return;
        }
        await loadSvgIntoContainer(
          content,
          width,
          height,
          timeMs,
          data.requestId
        );
        return;
      }

      if (data.type === 'SEEK') {
        if (!isReady) {
          postError('SVG renderer is not ready to seek.', data.requestId);
          return;
        }
        const { timeMs } = data.payload;
        seekAnimations(timeMs);
        await waitForRenderTick();
        postReply({ type: 'SEEKED' }, data.requestId);
        return;
      }

      if (data.type === 'CAPTURE') {
        if (!isReady) {
          postError('SVG renderer is not ready to capture.', data.requestId);
          return;
        }
        const { method, forcePixels } = data.payload;
        const svg = svgContainer.querySelector('svg');
        const ctx = captureCanvas.getContext('2d');
        if (!svg || !ctx) {
          postError(
            'SVG element or 2D canvas context missing.',
            data.requestId
          );
          return;
        }
        if (captureCanvas.width < 1 || captureCanvas.height < 1) {
          postError(
            'SVG capture canvas has invalid zero dimensions.',
            data.requestId
          );
          return;
        }

        // 1. CLONE THE SVG
        const cloneNode = svg.cloneNode(true);
        if (!(cloneNode instanceof Element)) {
          postError('Failed to clone SVG element.', data.requestId);
          return;
        }
        const clone = cloneNode as HTMLElement | SVGElement;

        // Preserve original coordinate space when viewBox is absent before
        // overriding width/height attributes or baking preview styles.
        if (!clone.getAttribute('viewBox')?.trim()) {
          const hasInlineStyle =
            clone instanceof HTMLElement || clone instanceof SVGElement;
          const { width: vbWidth, height: vbHeight } =
            resolveFallbackViewBoxDimensions(
              clone.getAttribute('width'),
              clone.getAttribute('height'),
              hasInlineStyle ? clone.style.width : null,
              hasInlineStyle ? clone.style.height : null,
              captureCanvas.width,
              captureCanvas.height,
              parsePixelDimension
            );
          clone.setAttribute('viewBox', `0 0 ${vbWidth} ${vbHeight}`);
        }

        // 2. MAP ELEMENTS BETWEEN ORIGINAL AND CLONE
        // We use a flat list to avoid recursion and index mismatches
        const svgElements = [svg, ...Array.from(svg.querySelectorAll('*'))];
        const cloneElements = [
          clone,
          ...Array.from(clone.querySelectorAll('*')),
        ];

        if (svgElements.length !== cloneElements.length) {
          console.error('[Renderer] Clone structure mismatch');
          postError('SVG clone structure mismatch.', data.requestId);
          return;
        }

        // 3. BAKE COMPUTED STYLES INTO CLONE
        svgElements.forEach((svgElement, svgElementIndex) => {
          const cloneElement = cloneElements[svgElementIndex];
          // Ensure cloneElement is an element with a style property (covers both HTMLElement and SVGElement)
          if (!(
            cloneElement instanceof HTMLElement ||
            cloneElement instanceof SVGElement
          )) {
            return;
          }

          // Skip animation, style, and script tags (they will be stripped anyway)
          const tagName = svgElement.tagName.toLowerCase();
          if (STRIPPED_TAG_SET.has(tagName)) {
            return;
          }

          const style = window.getComputedStyle(svgElement);

          if (method === 'high-fidelity') {
            for (let i = 0; i < style.length; i++) {
              const propertyName = style[i];
              cloneElement.style.setProperty(
                propertyName,
                style.getPropertyValue(propertyName),
                style.getPropertyPriority(propertyName)
              );
            }
          } else {
            // OPTIMAL MODE: Focus on properties that typically change in animations
            for (const prop of OPTIMAL_PROPS) {
              const val = style.getPropertyValue(prop);
              if (val && !(prop === 'd' && val === 'none')) {
                cloneElement.style.setProperty(prop, val);
              }
            }
          }
        });

        // 3b. SNAPSHOT TARGETED SMIL animVal ATTRIBUTES & <animateMotion> CTMs
        const smilNodes = svg.querySelectorAll(
          'animate, animateTransform, animateMotion, set'
        );
        if (smilNodes.length > 0) {
          const liveToClone = new Map<Element, Element>();
          let idToElement: Map<string, Element> | null = null;
          for (let i = 0; i < svgElements.length; i++) {
            liveToClone.set(svgElements[i], cloneElements[i]);
          }

          const getElementByIdLazy = (id: string): Element | null => {
            if (!idToElement) {
              idToElement = new Map<string, Element>();
              for (let i = 0; i < svgElements.length; i++) {
                const elId = svgElements[i].id;
                if (elId && !idToElement.has(elId)) {
                  idToElement.set(elId, svgElements[i]);
                }
              }
            }
            return idToElement.get(id) ?? null;
          };

          const resolveSmilTarget = (animEl: Element): Element | null => {
            const candidate = (animEl as { targetElement?: Element | null })
              .targetElement;
            if (candidate && svg.contains(candidate)) {
              return candidate;
            }
            const href =
              animEl.getAttribute('href') ||
              animEl.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
            if (href && href.startsWith('#') && href.length > 1) {
              const found = getElementByIdLazy(href.slice(1));
              if (found) return found;
            }
            const parent = animEl.parentElement;
            if (parent && svg.contains(parent)) {
              return parent;
            }
            return null;
          };

          const isFiniteMatrix = (m: DOMMatrixReadOnly): boolean =>
            Number.isFinite(m.a) &&
            Number.isFinite(m.b) &&
            Number.isFinite(m.c) &&
            Number.isFinite(m.d) &&
            Number.isFinite(m.e) &&
            Number.isFinite(m.f);

          const CANONICAL_LENGTH_ATTRS: Record<string, string> = {
            cx: 'cx',
            cy: 'cy',
            r: 'r',
            rx: 'rx',
            ry: 'ry',
            x: 'x',
            y: 'y',
            width: 'width',
            height: 'height',
            x1: 'x1',
            y1: 'y1',
            x2: 'x2',
            y2: 'y2',
            dx: 'dx',
            dy: 'dy',
            fx: 'fx',
            fy: 'fy',
            fr: 'fr',
            markerwidth: 'markerWidth',
            markerheight: 'markerHeight',
            refx: 'refX',
            refy: 'refY',
            startoffset: 'startOffset',
          };

          const snapshotTransformList = (
            list: SVGTransformList | undefined
          ): string | null => {
            if (!list || list.numberOfItems === 0) return null;
            if (typeof DOMMatrix === 'undefined') return null;
            let combined = new DOMMatrix();
            for (let i = 0; i < list.numberOfItems; i++) {
              const itemMatrix = list.getItem(i)?.matrix;
              if (!itemMatrix) continue;
              combined = combined.multiply(itemMatrix);
            }
            if (!isFiniteMatrix(combined)) return null;
            return `matrix(${combined.a}, ${combined.b}, ${combined.c}, ${combined.d}, ${combined.e}, ${combined.f})`;
          };

          const snapshotLengthOrList = (
            prop: { animVal?: unknown } | undefined
          ): string | null => {
            const animVal = prop?.animVal;
            if (animVal === null || animVal === undefined) return null;
            if (typeof animVal === 'number') {
              return Number.isFinite(animVal) ? String(animVal) : null;
            }
            if (typeof animVal === 'object') {
              const asList = animVal as {
                numberOfItems?: unknown;
                getItem?: (i: number) => { valueAsString?: string };
              };
              if (
                typeof asList.numberOfItems === 'number' &&
                typeof asList.getItem === 'function'
              ) {
                if (asList.numberOfItems === 0) return null;
                const vals: string[] = [];
                for (let i = 0; i < asList.numberOfItems; i++) {
                  const s = asList.getItem(i)?.valueAsString;
                  if (typeof s === 'string' && s) vals.push(s);
                }
                return vals.length > 0 ? vals.join(' ') : null;
              }
              const asLen = animVal as { valueAsString?: unknown };
              if (
                typeof asLen.valueAsString === 'string' &&
                asLen.valueAsString
              ) {
                return asLen.valueAsString;
              }
            }
            return null;
          };

          const snapshottedKeys = new Set<string>();
          const targetIds = new Map<Element, number>();
          let nextTargetId = 1;

          const markSnapshotted = (target: Element, key: string): boolean => {
            let tid = targetIds.get(target);
            if (tid === undefined) {
              tid = nextTargetId++;
              targetIds.set(target, tid);
            }
            const fullKey = `${tid}:${key}`;
            if (snapshottedKeys.has(fullKey)) return false;
            snapshottedKeys.add(fullKey);
            return true;
          };

          smilNodes.forEach((animEl) => {
            const liveTarget = resolveSmilTarget(animEl);
            if (!liveTarget) return;
            const cloneTarget = liveToClone.get(liveTarget);
            if (
              !cloneTarget ||
              !(
                cloneTarget instanceof HTMLElement ||
                cloneTarget instanceof SVGElement
              )
            ) {
              return;
            }

            const smilTag = (animEl.localName || animEl.tagName).toLowerCase();

            if (smilTag === 'animatemotion') {
              if (!markSnapshotted(liveTarget, '__motion__')) return;
              if (typeof SVGGraphicsElement === 'undefined') return;
              const parent = liveTarget.parentElement;
              if (
                !(liveTarget instanceof SVGGraphicsElement) ||
                !(parent instanceof SVGGraphicsElement)
              ) {
                return;
              }
              try {
                const parentCtm = parent.getCTM();
                const elCtm = liveTarget.getCTM();
                if (!parentCtm || !elCtm) return;
                const det =
                  parentCtm.a * parentCtm.d - parentCtm.b * parentCtm.c;
                if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return;
                const rel = parentCtm.inverse().multiply(elCtm);
                if (!isFiniteMatrix(rel)) return;
                // removeProperty clears baked `!important` priorities before setting new values.
                cloneTarget.style.removeProperty('transform');
                cloneTarget.style.removeProperty('transform-origin');
                cloneTarget.style.removeProperty('transform-box');
                cloneTarget.style.setProperty(
                  'transform',
                  `matrix(${rel.a}, ${rel.b}, ${rel.c}, ${rel.d}, ${rel.e}, ${rel.f})`
                );
                cloneTarget.style.setProperty('transform-origin', '0px 0px');
                cloneTarget.style.setProperty('transform-box', 'view-box');
                cloneTarget.style.removeProperty('translate');
                cloneTarget.style.removeProperty('rotate');
                cloneTarget.style.removeProperty('scale');
                cloneTarget.removeAttribute('transform');
              } catch {
                // Keep baked computed style when CTM cannot be inverted.
              }
              return;
            }

            const rawAttr = animEl.getAttribute('attributeName')?.trim();
            if (!rawAttr) return;
            const attrKey = rawAttr.toLowerCase();
            if (!markSnapshotted(liveTarget, attrKey)) return;

            if (attrKey === 'points') {
              const pts = (liveTarget as { animatedPoints?: SVGPointList })
                .animatedPoints;
              if (pts && pts.numberOfItems > 0) {
                const serialized: string[] = [];
                for (let i = 0; i < pts.numberOfItems; i++) {
                  const pt = pts.getItem(i);
                  if (Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
                    serialized.push(`${pt.x},${pt.y}`);
                  }
                }
                if (serialized.length > 0) {
                  cloneTarget.setAttribute('points', serialized.join(' '));
                }
              }
              return;
            }

            if (attrKey === 'viewbox') {
              const vb = (
                liveTarget as { viewBox?: { animVal?: DOMRectReadOnly } }
              ).viewBox?.animVal;
              if (
                vb &&
                Number.isFinite(vb.x) &&
                Number.isFinite(vb.y) &&
                Number.isFinite(vb.width) &&
                Number.isFinite(vb.height) &&
                vb.width > 0 &&
                vb.height > 0
              ) {
                cloneTarget.setAttribute(
                  'viewBox',
                  `${vb.x} ${vb.y} ${vb.width} ${vb.height}`
                );
              }
              return;
            }

            if (
              attrKey === 'gradienttransform' ||
              attrKey === 'patterntransform'
            ) {
              const propName =
                attrKey === 'gradienttransform'
                  ? 'gradientTransform'
                  : 'patternTransform';
              const list = (
                liveTarget as unknown as Record<
                  string,
                  { animVal?: SVGTransformList } | undefined
                >
              )[propName]?.animVal;
              const matrixStr = snapshotTransformList(list);
              if (matrixStr) {
                cloneTarget.setAttribute(propName, matrixStr);
              }
              return;
            }

            if (attrKey === 'offset') {
              const offsetVal = (
                liveTarget as { offset?: { animVal?: number } }
              ).offset?.animVal;
              if (typeof offsetVal === 'number' && Number.isFinite(offsetVal)) {
                cloneTarget.setAttribute('offset', String(offsetVal));
              }
              return;
            }

            if (attrKey === 'stddeviation') {
              const blurTarget = liveTarget as {
                stdDeviationX?: { animVal?: number };
                stdDeviationY?: { animVal?: number };
              };
              const sx = blurTarget.stdDeviationX?.animVal;
              const sy = blurTarget.stdDeviationY?.animVal;
              if (
                typeof sx === 'number' &&
                Number.isFinite(sx) &&
                typeof sy === 'number' &&
                Number.isFinite(sy)
              ) {
                cloneTarget.setAttribute(
                  'stdDeviation',
                  sx === sy ? String(sx) : `${sx} ${sy}`
                );
              }
              return;
            }

            if (attrKey === 'pathlength') {
              const pl = (liveTarget as { pathLength?: { animVal?: number } })
                .pathLength?.animVal;
              if (typeof pl === 'number' && Number.isFinite(pl) && pl > 0) {
                cloneTarget.setAttribute('pathLength', String(pl));
              }
              return;
            }

            if (attrKey === 'd') {
              const dVal = window
                .getComputedStyle(liveTarget)
                .getPropertyValue('d');
              if (dVal && dVal !== 'none') {
                const match = /^path\((["'])([\s\S]*)\1\)$/i.exec(dVal.trim());
                if (match) {
                  cloneTarget.setAttribute('d', match[2]);
                }
                cloneTarget.style.setProperty('d', dVal);
              }
              return;
            }

            if (
              Object.prototype.hasOwnProperty.call(
                CANONICAL_LENGTH_ATTRS,
                attrKey
              )
            ) {
              const canonicalAttr = CANONICAL_LENGTH_ATTRS[attrKey];
              const prop = (
                liveTarget as unknown as Record<
                  string,
                  { animVal?: unknown } | undefined
                >
              )[canonicalAttr];
              const serialized = snapshotLengthOrList(prop);
              if (serialized !== null) {
                cloneTarget.setAttribute(canonicalAttr, serialized);
              }
            }
          });
        }

        // 4. CLEANUP: Strip dynamic tags AFTER baking styles
        // This ensures we capture the visual state but prevent "double-running" or script execution
        const cleanupTags = clone.querySelectorAll(STRIPPED_TAGS_SELECTOR);
        cleanupTags.forEach((tag) => tag.remove());

        // 4b. RE-INJECT CACHED SANITIZED @font-face RULES AFTER CLEANUP
        if (cachedFontFaceRules.length > 0) {
          const fontStyleEl = document.createElementNS(
            'http://www.w3.org/2000/svg',
            'style'
          );
          fontStyleEl.textContent = cachedFontFaceRules;
          clone.insertBefore(fontStyleEl, clone.firstChild);
        }

        // 5. SERIALIZE AND DRAW TO CANVAS
        // Pin explicit pixel XML attributes and CSS dimensions so off-DOM
        // Image rasterization matches captureCanvas instead of browser defaults
        // (e.g. 300x150 on Firefox Mobile or 150x150 on Chromium for width="100%").
        clone.setAttribute('width', String(captureCanvas.width));
        clone.setAttribute('height', String(captureCanvas.height));
        if (clone instanceof HTMLElement || clone instanceof SVGElement) {
          clone.style.setProperty(
            'width',
            `${captureCanvas.width}px`,
            'important'
          );
          clone.style.setProperty(
            'height',
            `${captureCanvas.height}px`,
            'important'
          );
        }

        const svgData = new XMLSerializer().serializeToString(clone);
        const svgBlob = new Blob([svgData], {
          type: 'image/svg+xml;charset=utf-8',
        });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();
        img.width = captureCanvas.width;
        img.height = captureCanvas.height;

        try {
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () =>
              reject(new Error('Failed to rasterize SVG frame.'));
            img.onabort = () =>
              reject(new Error('SVG frame rasterization was aborted.'));
            img.src = url;
          });

          ctx.clearRect(0, 0, captureCanvas.width, captureCanvas.height);
          ctx.drawImage(img, 0, 0, captureCanvas.width, captureCanvas.height);

          const sendPixelResult = () => {
            let imageData: ImageData;
            try {
              imageData = ctx.getImageData(
                0,
                0,
                captureCanvas.width,
                captureCanvas.height
              );
            } catch (readErr) {
              if (isNamedError(readErr, 'SecurityError')) {
                throw new Error(
                  'SVG contains external resources that taint the canvas and cannot be exported.',
                  { cause: readErr }
                );
              }
              throw readErr;
            }

            const rawBuffer =
              imageData.data.byteOffset === 0 &&
              imageData.data.buffer.byteLength === imageData.data.byteLength
                ? imageData.data.buffer
                : imageData.data.slice().buffer;

            postReply(
              {
                type: 'CAPTURE_RESULT_PIXELS',
                payload: {
                  width: captureCanvas.width,
                  height: captureCanvas.height,
                  buffer: rawBuffer,
                },
              },
              data.requestId,
              [rawBuffer]
            );
          };

          if (forcePixels) {
            sendPixelResult();
          } else {
            const bitmap = await createImageBitmap(captureCanvas);
            const hasEmptyBitmap =
              !bitmap ||
              (typeof bitmap.width === 'number' &&
                typeof bitmap.height === 'number' &&
                (!Number.isFinite(bitmap.width) ||
                  !Number.isFinite(bitmap.height) ||
                  bitmap.width < 1 ||
                  bitmap.height < 1));

            if (hasEmptyBitmap) {
              try {
                bitmap?.close();
              } catch {
                /* ignored */
              }
              sendPixelResult();
            } else {
              try {
                postReply(
                  { type: 'CAPTURE_RESULT', payload: bitmap },
                  data.requestId,
                  [bitmap]
                );
              } catch (postErr) {
                try {
                  bitmap.close();
                } catch {
                  /* ignored */
                }

                if (!isNamedError(postErr, 'DataCloneError')) {
                  throw postErr;
                }

                sendPixelResult();
              }
            }
          }
        } finally {
          img.onload = null;
          img.onerror = null;
          img.onabort = null;
          URL.revokeObjectURL(url);
        }
      }
    } catch (err) {
      console.error('[Renderer] Operation failed:', err);
      postError(
        err instanceof Error ? err.message : 'SVG renderer operation failed.',
        requestId
      );
    }
  });

  // Signal that the script is loaded and listening
  window.parent.postMessage({ type: 'SCRIPT_LOADED' }, parentOrigin);
}
