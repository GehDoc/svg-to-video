import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useEffect,
  useCallback,
  memo,
  type CSSProperties,
} from 'react';
import { seekAnimations } from '@shared/animation-engine';
import {
  isRendererMessage,
  type LoadSourcePayload,
  type SeekPayload,
  type CapturePayload,
} from '@shared/types';
import type { InputSource } from '@shared/inputFormats';
import type { AnimationRendererHandle } from '../../types/renderer';
import { getRendererScript } from './renderer';
import rendererTemplate from './renderer.html?raw';
import './SvgRenderer.scss';

export type RendererHandle = AnimationRendererHandle;

interface SvgRendererProps {
  inputSource?: InputSource | null;
  width?: number;
  height?: number;
  backgroundColor?: string;
  isTransparent?: boolean;
  isRendering?: boolean;
}

const SvgRenderer = memo(
  forwardRef<AnimationRendererHandle, SvgRendererProps>(
    (
      {
        inputSource,
        width,
        height,
        backgroundColor,
        isTransparent,
        isRendering,
      },
      ref
    ) => {
      const iframeRef = useRef<HTMLIFrameElement>(null);
      const [ready, setReady] = useState(false);
      const scriptLoadedRef = useRef(false);
      const loadQueueRef = useRef<Promise<void>>(Promise.resolve());
      const [dimensions, setDimensions] = useState({
        width: width || 0,
        height: height || 0,
      });

      // Initialize iframe with blob to ensure COOP/COEP header inheritance
      useEffect(() => {
        scriptLoadedRef.current = false;
        const parentOrigin = window.location.origin;
        const rendererScript = `(${getRendererScript.toString()})(window.seekAnimations, ${isRendererMessage.toString()}, "${parentOrigin}");`;
        const html = rendererTemplate.replace(
          '// RENDERER_SCRIPT_PLACEHOLDER',
          `
        window.seekAnimations = ${seekAnimations.toString()};
        ${rendererScript}
      `
        );

        const handler = (event: MessageEvent) => {
          const parentOrigin = window.location.origin;
          // Sandboxed iframes might have origin "null" or the parent's origin
          if (
            (event.origin !== 'null' && event.origin !== parentOrigin) ||
            event.source !== iframeRef.current?.contentWindow
          ) {
            return;
          }

          const data = event.data;
          if (isRendererMessage(data) && data.type === 'SCRIPT_LOADED') {
            scriptLoadedRef.current = true;
          }
        };
        window.addEventListener('message', handler);

        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        if (iframeRef.current) {
          iframeRef.current.src = url;
        }

        return () => {
          URL.revokeObjectURL(url);
          window.removeEventListener('message', handler);
        };
      }, []);

      const internalLoad = useCallback(
        (source: InputSource, targetWidth: number, targetHeight: number) => {
          if (source.formatId !== 'svg' || typeof source.data !== 'string') {
            return Promise.reject(
              new Error(
                'SvgRenderer only supports text SVG InputSource payloads.'
              )
            );
          }

          const svgText = source.data;
          const runLoad = async () => {
            setReady(false);
            setDimensions({ width: targetWidth, height: targetHeight });
            const iframe = iframeRef.current;
            if (!iframe || !iframe.contentWindow) {
              return;
            }

            // Wait for script to be loaded if it hasn't already
            if (!scriptLoadedRef.current) {
              await new Promise<void>((resolve) => {
                const handler = (event: MessageEvent) => {
                  const parentOrigin = window.location.origin;
                  const data = event.data;
                  if (
                    (event.origin === 'null' ||
                      event.origin === parentOrigin) &&
                    event.source === iframe.contentWindow &&
                    isRendererMessage(data) &&
                    data.type === 'SCRIPT_LOADED'
                  ) {
                    scriptLoadedRef.current = true;
                    window.removeEventListener('message', handler);
                    resolve();
                  }
                };
                window.addEventListener('message', handler);
              });
            }

            if (!iframe.contentWindow) {
              return;
            }

            await new Promise<void>((resolve) => {
              const handler = (event: MessageEvent) => {
                const parentOrigin = window.location.origin;
                const data = event.data;
                if (
                  (event.origin === 'null' || event.origin === parentOrigin) &&
                  event.source === iframe.contentWindow &&
                  isRendererMessage(data) &&
                  data.type === 'READY'
                ) {
                  window.removeEventListener('message', handler);
                  setReady(true);
                  resolve();
                }
              };
              window.addEventListener('message', handler);
              const loadPayload: LoadSourcePayload = {
                formatId: 'svg',
                content: svgText,
                width: targetWidth,
                height: targetHeight,
                timeMs: 0,
              };
              iframe.contentWindow?.postMessage(
                {
                  type: 'LOAD_SOURCE',
                  payload: loadPayload,
                },
                '*'
              );
            });
          };

          const next = loadQueueRef.current.then(runLoad, runLoad);
          loadQueueRef.current = next;
          return next;
        },
        []
      );

      // Sync from Props (Debounced Preview)
      useEffect(() => {
        if (
          inputSource &&
          inputSource.formatId === 'svg' &&
          typeof inputSource.data === 'string' &&
          width &&
          height &&
          (!isRendering || dimensions.width === 0)
        ) {
          // No delay on first load to make it feel snappier, 100ms delay for subsequent updates (e.g. scale slider)
          const delay = dimensions.width === 0 ? 0 : 100;
          const timeoutId = setTimeout(() => {
            void internalLoad(inputSource, width, height).catch(() => {});
          }, delay);
          return () => clearTimeout(timeoutId);
        }
      }, [
        inputSource,
        width,
        height,
        isRendering,
        dimensions.width,
        internalLoad,
      ]);

      useImperativeHandle(ref, () => ({
        loadSource: internalLoad,

        seek: async (timeMs: number) => {
          return new Promise<void>((resolve) => {
            const iframe = iframeRef.current;
            const handler = (event: MessageEvent) => {
              const parentOrigin = window.location.origin;
              const data = event.data;
              if (
                (event.origin === 'null' || event.origin === parentOrigin) &&
                event.source === iframe?.contentWindow &&
                isRendererMessage(data) &&
                data.type === 'SEEKED'
              ) {
                window.removeEventListener('message', handler);
                resolve();
              }
            };
            window.addEventListener('message', handler);
            const seekPayload: SeekPayload = { timeMs };
            iframe?.contentWindow?.postMessage(
              { type: 'SEEK', payload: seekPayload },
              '*'
            );
          });
        },

        capture: async (
          method: 'optimal' | 'high-fidelity',
          transparent: boolean
        ) => {
          return new Promise<ImageBitmap>((resolve) => {
            const iframe = iframeRef.current;
            const handler = (event: MessageEvent) => {
              const parentOrigin = window.location.origin;
              const data = event.data;
              if (
                (event.origin === 'null' || event.origin === parentOrigin) &&
                event.source === iframe?.contentWindow &&
                isRendererMessage(data) &&
                data.type === 'CAPTURE_RESULT'
              ) {
                window.removeEventListener('message', handler);
                resolve(data.payload);
              }
            };
            window.addEventListener('message', handler);
            const capturePayload: CapturePayload = { method, transparent };
            iframe?.contentWindow?.postMessage(
              { type: 'CAPTURE', payload: capturePayload },
              '*'
            );
          });
        },

        isReady: () => ready,
      }));

      const hasDimensions = dimensions.width > 0 && dimensions.height > 0;
      const viewportStyle = {
        '--monitor-bg': backgroundColor || 'var(--bg)',
        '--svg-w': `${dimensions.width}px`,
        '--svg-aspect': hasDimensions
          ? `${dimensions.width} / ${dimensions.height}`
          : '1',
        '--svg-ratio': hasDimensions
          ? `${dimensions.width / dimensions.height}`
          : '1',
      } as CSSProperties;

      return (
        <div className="renderer-monitor" data-testid="svg-renderer">
          <p className="monitor-label">Live Monitor</p>
          <div
            className={`monitor-viewport ${isTransparent ? 'monitor-viewport--transparent' : ''}`.trim()}
            style={viewportStyle}
          >
            <iframe
              ref={iframeRef}
              title="svg-renderer"
              sandbox="allow-scripts"
              className="monitor-iframe"
            />
          </div>
        </div>
      );
    }
  )
);

SvgRenderer.displayName = 'SvgRenderer';

export default SvgRenderer;
