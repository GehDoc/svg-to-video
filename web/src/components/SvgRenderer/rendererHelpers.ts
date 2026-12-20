/**
 * Self-contained DOM baking, @font-face collection, and SMIL snapshot helpers
 * serialized via `.toString()` into the sandboxed SVG renderer iframe.
 *
 * IMPORTANT: Functions in this module execute inside an isolated `blob:` document
 * and MUST NOT reference module-level imports or closures at runtime.
 */

/**
 * Collects sanitized `@font-face` rules across all `<style>` elements inside `svg`,
 * bounding total rule count and total byte length.
 */
export function collectSafeFontFaceRules(
  svg: Element,
  extractSafeFontFaceRules: (cssText: string) => string
): string {
  const maxFontFaceRules = 64;
  const maxFontFaceBytes = 16 * 1024 * 1024;
  const collectedFontRules: string[] = [];
  let collectedFontBytes = 0;
  let collectedRuleCount = 0;

  svg.querySelectorAll('style').forEach((styleTag) => {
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

  return collectedFontRules.join('\n');
}

/**
 * Bakes computed styles from live `svgElements` onto corresponding `cloneElements`,
 * using either all computed properties (`high-fidelity`) or curated SVG/CSS
 * presentation and geometry properties (`optimal`).
 */
export function bakeComputedStyles(
  svgElements: Element[],
  cloneElements: Element[],
  method: 'high-fidelity' | 'optimal',
  strippedTagSet: Set<string>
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

  svgElements.forEach((svgElement, svgElementIndex) => {
    const cloneElement = cloneElements[svgElementIndex];
    if (!(
      cloneElement instanceof HTMLElement || cloneElement instanceof SVGElement
    )) {
      return;
    }

    // Skip animation, style, and script tags (they will be stripped anyway)
    const tagName = svgElement.tagName.toLowerCase();
    if (strippedTagSet.has(tagName)) {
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
}

/**
 * Snapshots evaluated SMIL `animVal` SVG DOM attributes (`points`, `viewBox`,
 * `gradientTransform`, `patternTransform`, `offset`, `stdDeviation`, `pathLength`,
 * geometry lengths) and `<animateMotion>` CTMs onto `cloneElements` before SMIL
 * tags are stripped from the clone.
 */
export function snapshotSmilAnimations(
  svg: Element,
  svgElements: Element[],
  cloneElements: Element[]
): void {
  const smilNodes = svg.querySelectorAll(
    'animate, animateTransform, animateMotion, set'
  );
  if (smilNodes.length === 0) return;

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
      if (typeof asLen.valueAsString === 'string' && asLen.valueAsString) {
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
      !(cloneTarget instanceof HTMLElement || cloneTarget instanceof SVGElement)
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
        const det = parentCtm.a * parentCtm.d - parentCtm.b * parentCtm.c;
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
      const vb = (liveTarget as { viewBox?: { animVal?: DOMRectReadOnly } })
        .viewBox?.animVal;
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

    if (attrKey === 'gradienttransform' || attrKey === 'patterntransform') {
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
      const offsetVal = (liveTarget as { offset?: { animVal?: number } }).offset
        ?.animVal;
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
      const dVal = window.getComputedStyle(liveTarget).getPropertyValue('d');
      if (dVal && dVal !== 'none') {
        const match = /^path\((["'])([\s\S]*)\1\)$/i.exec(dVal.trim());
        if (match) {
          cloneTarget.setAttribute('d', match[2]);
        }
        cloneTarget.style.setProperty('d', dVal);
      }
      return;
    }

    if (Object.prototype.hasOwnProperty.call(CANONICAL_LENGTH_ATTRS, attrKey)) {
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
