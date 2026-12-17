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
  maxPixels: number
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
  let targetLayoutWidth = 0;
  let targetLayoutHeight = 0;

  const updatePreviewTransform = () => {
    if (
      !Number.isFinite(targetLayoutWidth) ||
      !Number.isFinite(targetLayoutHeight) ||
      targetLayoutWidth < 1 ||
      targetLayoutHeight < 1
    ) {
      svgContainer.style.transform = 'none';
      return;
    }

    const vw = document.documentElement?.clientWidth ?? 0;
    const vh = document.documentElement?.clientHeight ?? 0;
    if (!Number.isFinite(vw) || !Number.isFinite(vh) || vw < 1 || vh < 1) {
      svgContainer.style.transform = 'none';
      return;
    }

    const scale = Math.min(1, vw / targetLayoutWidth, vh / targetLayoutHeight);
    const offsetX = Math.round((vw - targetLayoutWidth * scale) / 2);
    const offsetY = Math.round((vh - targetLayoutHeight * scale) / 2);
    svgContainer.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
  };

  const handleViewportResize = () => {
    updatePreviewTransform();
  };
  window.addEventListener('resize', handleViewportResize);
  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined' && document.documentElement) {
    resizeObserver = new ResizeObserver(handleViewportResize);
    resizeObserver.observe(document.documentElement);
  }
  const handlePageHide = () => {
    window.removeEventListener('resize', handleViewportResize);
    window.removeEventListener('pagehide', handlePageHide);
    resizeObserver?.disconnect();
    resizeObserver = null;
  };
  window.addEventListener('pagehide', handlePageHide);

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
    targetLayoutWidth = normWidth;
    targetLayoutHeight = normHeight;
    svgContainer.innerHTML = svgContent;
    svgContainer.style.width = normWidth + 'px';
    svgContainer.style.height = normHeight + 'px';
    svgContainer.style.backgroundColor = 'transparent';
    updatePreviewTransform();
    captureCanvas.width = normWidth;
    captureCanvas.height = normHeight;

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
              if (val) cloneElement.style.setProperty(prop, val);
            }
          }
        });

        // 4. CLEANUP: Strip dynamic tags AFTER baking styles
        // This ensures we capture the visual state but prevent "double-running" or script execution
        const cleanupTags = clone.querySelectorAll(STRIPPED_TAGS_SELECTOR);
        cleanupTags.forEach((tag) => tag.remove());

        // Pin cloned root <svg> dimensions to exact captureCanvas bounds so author
        // !important or min/max sizing rules never skew rasterized aspect ratio.
        if (clone instanceof HTMLElement || clone instanceof SVGElement) {
          const targetW = `${captureCanvas.width}px`;
          const targetH = `${captureCanvas.height}px`;
          clone.style.setProperty('width', targetW, 'important');
          clone.style.setProperty('height', targetH, 'important');
          if (clone.style.getPropertyValue('inline-size')) {
            clone.style.setProperty('inline-size', targetW, 'important');
          }
          if (clone.style.getPropertyValue('block-size')) {
            clone.style.setProperty('block-size', targetH, 'important');
          }
          clone.style.setProperty('max-width', 'none', 'important');
          clone.style.setProperty('max-height', 'none', 'important');
          clone.style.setProperty('min-width', '0', 'important');
          clone.style.setProperty('min-height', '0', 'important');
          if (clone.style.getPropertyValue('max-inline-size')) {
            clone.style.setProperty('max-inline-size', 'none', 'important');
          }
          if (clone.style.getPropertyValue('max-block-size')) {
            clone.style.setProperty('max-block-size', 'none', 'important');
          }
          if (clone.style.getPropertyValue('min-inline-size')) {
            clone.style.setProperty('min-inline-size', '0', 'important');
          }
          if (clone.style.getPropertyValue('min-block-size')) {
            clone.style.setProperty('min-block-size', '0', 'important');
          }
        }

        // 5. SERIALIZE AND DRAW TO CANVAS
        const svgData = new XMLSerializer().serializeToString(clone);
        const svgBlob = new Blob([svgData], {
          type: 'image/svg+xml;charset=utf-8',
        });
        const url = URL.createObjectURL(svgBlob);
        const img = new Image();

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
