import {
  compositeFrame,
  compositePixelBuffer,
  type PixelBufferScratchSurface,
} from '@shared/canvasCompositing';
import { assertCanvasDimensions } from '@shared/dimensionUtils';
import { registerFormats } from '../utils/discoverFormats';
import { formatRegistry } from '../utils/encoders/Registry';
import {
  formatAlphaUnsupportedError,
  resolveVideoQuality,
  type VideoEncoder,
} from '../utils/encoders/types';
import type {
  EncodingWorkerRequest,
  EncodingWorkerResponse,
} from './encodingWorkerTypes';

// Minimal Worker scope contract so we don't depend on TypeScript's "webworker" lib
// alongside "dom" in web/tsconfig.json.
interface WorkerSelf {
  postMessage(message: EncodingWorkerResponse, transfer?: Transferable[]): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<EncodingWorkerRequest>) => void
  ): void;
}

interface WorkerEncoderState {
  encoder: VideoEncoder | null;
  canvas: OffscreenCanvas | null;
  ctx: OffscreenCanvasRenderingContext2D | null;
  scratchSurface: PixelBufferScratchSurface | null;
  backgroundColor: string | undefined;
  shouldColorKey: boolean;
}

function cleanupState(state: WorkerEncoderState, cancelEncoder: boolean): void {
  if (cancelEncoder) {
    state.encoder?.cancel();
  }
  if (state.canvas) {
    state.canvas.width = 0;
    state.canvas.height = 0;
  }
  if (state.scratchSurface) {
    state.scratchSurface.canvas.width = 0;
    state.scratchSurface.canvas.height = 0;
  }
  state.encoder = null;
  state.canvas = null;
  state.ctx = null;
  state.scratchSurface = null;
  state.backgroundColor = undefined;
  state.shouldColorKey = false;
}

function ensureWorkerScratchSurface(
  state: WorkerEncoderState,
  width: number,
  height: number
): PixelBufferScratchSurface {
  if (state.scratchSurface) {
    return state.scratchSurface;
  }
  const scratchCanvas = new OffscreenCanvas(width, height);
  // Always keep alpha=true on scratch so putImageData preserves transparency before compositing
  const scratchCtx = scratchCanvas.getContext('2d', { alpha: true });
  if (!scratchCtx) {
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
    throw new Error('Could not get scratch OffscreenCanvas 2D context');
  }
  state.scratchSurface = { canvas: scratchCanvas, ctx: scratchCtx };
  return state.scratchSurface;
}

/**
 * Create the stateful message handler for the Dedicated Encoding Worker.
 * Exported for direct unit testing without requiring Worker global scope.
 */
export function createEncodingWorkerHandler(
  postMessage: (
    message: EncodingWorkerResponse,
    transfer?: Transferable[]
  ) => void
): (msg: EncodingWorkerRequest) => Promise<void> {
  const state: WorkerEncoderState = {
    encoder: null,
    canvas: null,
    ctx: null,
    scratchSurface: null,
    backgroundColor: undefined,
    shouldColorKey: false,
  };

  return async (msg: EncodingWorkerRequest): Promise<void> => {
    try {
      switch (msg.type) {
        case 'INIT': {
          cleanupState(state, true);
          registerFormats();

          const normalizedOptions = {
            ...msg.options,
            quality: resolveVideoQuality(msg.options.quality),
          };

          assertCanvasDimensions(
            normalizedOptions.width,
            normalizedOptions.height,
            'Encoding canvas',
            { requireInteger: true }
          );

          const format = formatRegistry.getFormat(normalizedOptions.format);
          if (!format) {
            throw new Error(`Unsupported format: ${normalizedOptions.format}`);
          }
          if (
            normalizedOptions.isTransparent &&
            !(await format.isAlphaSupported({
              width: normalizedOptions.width,
              height: normalizedOptions.height,
              quality: resolveVideoQuality(normalizedOptions.quality),
              frameRate: normalizedOptions.fps,
            }))
          ) {
            throw new Error(
              formatAlphaUnsupportedError(normalizedOptions.format)
            );
          }

          const canvas = new OffscreenCanvas(
            normalizedOptions.width,
            normalizedOptions.height
          );
          const ctx = canvas.getContext('2d', {
            alpha: normalizedOptions.isTransparent,
          });
          if (!ctx) {
            canvas.width = 0;
            canvas.height = 0;
            throw new Error('Could not get OffscreenCanvas 2D context');
          }

          const encoder = format.createEncoder();
          state.encoder = encoder;
          state.canvas = canvas;
          state.ctx = ctx;

          await encoder.init(normalizedOptions, canvas);

          state.backgroundColor =
            !normalizedOptions.isTransparent || encoder.needsColorKeying
              ? normalizedOptions.backgroundColor
              : undefined;
          state.shouldColorKey = Boolean(
            normalizedOptions.isTransparent && encoder.needsColorKeying
          );

          postMessage({
            id: msg.id,
            type: 'INIT_OK',
            needsColorKeying: Boolean(encoder.needsColorKeying),
          });
          break;
        }

        case 'ADD_FRAME': {
          try {
            if (!state.encoder || !state.ctx || !state.canvas) {
              throw new Error('Worker encoder not initialized');
            }

            compositeFrame(
              state.ctx,
              msg.bitmap,
              state.canvas.width,
              state.canvas.height,
              state.backgroundColor,
              state.shouldColorKey
            );

            await state.encoder.addFrame(msg.timeMs, msg.durationMs);
            postMessage({ id: msg.id, type: 'FRAME_OK' });
          } finally {
            msg.bitmap.close();
          }
          break;
        }

        case 'ADD_FRAME_PIXELS': {
          if (!state.encoder || !state.ctx || !state.canvas) {
            throw new Error('Worker encoder not initialized');
          }

          compositePixelBuffer(
            state.ctx,
            msg.width,
            msg.height,
            msg.buffer,
            state.canvas.width,
            state.canvas.height,
            () => ensureWorkerScratchSurface(state, msg.width, msg.height),
            state.backgroundColor,
            state.shouldColorKey
          );

          await state.encoder.addFrame(msg.timeMs, msg.durationMs);
          postMessage({ id: msg.id, type: 'FRAME_OK' });
          break;
        }

        case 'PREPARE_HOLD': {
          try {
            if (!state.encoder || !state.ctx || !state.canvas) {
              throw new Error('Worker encoder not initialized');
            }

            compositeFrame(
              state.ctx,
              msg.bitmap,
              state.canvas.width,
              state.canvas.height,
              state.backgroundColor,
              state.shouldColorKey
            );
            state.encoder.prepareHold?.();

            postMessage({ id: msg.id, type: 'HOLD_READY' });
          } finally {
            msg.bitmap.close();
          }
          break;
        }

        case 'PREPARE_HOLD_PIXELS': {
          if (!state.encoder || !state.ctx || !state.canvas) {
            throw new Error('Worker encoder not initialized');
          }

          compositePixelBuffer(
            state.ctx,
            msg.width,
            msg.height,
            msg.buffer,
            state.canvas.width,
            state.canvas.height,
            () => ensureWorkerScratchSurface(state, msg.width, msg.height),
            state.backgroundColor,
            state.shouldColorKey
          );
          state.encoder.prepareHold?.();

          postMessage({ id: msg.id, type: 'HOLD_READY' });
          break;
        }

        case 'ADD_HOLD_FRAME': {
          if (!state.encoder) {
            throw new Error('Worker encoder not initialized');
          }

          if (state.encoder.addHoldFrame) {
            await state.encoder.addHoldFrame(msg.timeMs, msg.durationMs);
          } else {
            await state.encoder.addFrame(msg.timeMs, msg.durationMs);
          }
          postMessage({ id: msg.id, type: 'FRAME_OK' });
          break;
        }

        case 'FINALIZE': {
          if (!state.encoder) {
            throw new Error('Worker encoder not initialized');
          }

          const encoder = state.encoder;
          try {
            const blob = await encoder.finalize();
            const buffer = await blob.arrayBuffer();
            const mimeType = blob.type || 'application/octet-stream';
            cleanupState(state, false);
            postMessage(
              {
                id: msg.id,
                type: 'FINALIZE_OK',
                buffer,
                mimeType,
              },
              [buffer]
            );
          } catch (err) {
            cleanupState(state, true);
            throw err;
          }
          break;
        }

        case 'CANCEL': {
          cleanupState(state, true);
          postMessage({ id: msg.id, type: 'CANCEL_OK' });
          break;
        }
      }
    } catch (err) {
      cleanupState(state, true);
      const message = err instanceof Error ? err.message : String(err);
      postMessage({ id: msg.id, type: 'ERROR', message });
    }
  };
}

// Attach only when executing inside a Worker global scope (never on main thread window).
// Avoid `typeof window` here because Next.js constant-folds it to `false` in client bundles.
const globalRecord = globalThis as unknown as Partial<WorkerSelf> & {
  document?: unknown;
};
if (
  typeof globalRecord.document === 'undefined' &&
  typeof globalRecord.postMessage === 'function' &&
  typeof globalRecord.addEventListener === 'function'
) {
  const workerSelf = globalThis as unknown as WorkerSelf;
  const handleMessage = createEncodingWorkerHandler((message, transfer) =>
    workerSelf.postMessage(message, transfer)
  );
  workerSelf.addEventListener('message', (event) => {
    if (!event.data || typeof event.data !== 'object') {
      return;
    }
    void handleMessage(event.data);
  });
  workerSelf.postMessage({ type: 'READY' });
}
