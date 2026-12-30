/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  WorkerEncodingSession,
  MainThreadEncodingSession,
  WorkerBootstrapError,
  createEncodingSession,
} from './encodingWorkerClient';
import { createEncodingWorkerHandler } from '../workers/encoding.worker';
import { formatRegistry } from './encoders/Registry';
import type {
  EncoderOptions,
  VideoEncoder,
  VideoFormat,
} from './encoders/types';
import { makeEncoderOptions } from '../test/fixtures';
import type {
  EncodingWorkerRequest,
  EncodingWorkerResponse,
} from '../workers/encodingWorkerTypes';

class MockWorker {
  onmessage: ((event: MessageEvent<EncodingWorkerResponse>) => void) | null =
    null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();

  emitMessage(data: EncodingWorkerResponse) {
    this.onmessage?.({ data } as MessageEvent<EncodingWorkerResponse>);
  }

  emitError(message: string) {
    this.onerror?.({ message } as ErrorEvent);
  }
}

const baseOptions: EncoderOptions = makeEncoderOptions({
  width: 64,
  height: 32,
  fps: 10,
  backgroundColor: '#112233',
  format: 'gif',
  mimeType: 'image/gif',
  quality: undefined,
});

describe('encodingWorkerClient & worker protocol', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('createEncodingWorkerHandler', () => {
    let mockCtx: {
      clearRect: ReturnType<typeof vi.fn>;
      drawImage: ReturnType<typeof vi.fn>;
      fillRect: ReturnType<typeof vi.fn>;
      fillStyle: string;
      globalCompositeOperation: string;
    };
    let lastCanvas: {
      width: number;
      height: number;
      getContext: ReturnType<typeof vi.fn>;
    };
    let mockEncoder: VideoEncoder;

    beforeEach(() => {
      mockCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        fillRect: vi.fn(),
        fillStyle: '',
        globalCompositeOperation: 'source-over',
      };

      const setLastCanvas = (canvas: FakeOffscreenCanvas) => {
        lastCanvas = canvas;
      };
      class FakeOffscreenCanvas {
        width: number;
        height: number;
        getContext = vi.fn().mockReturnValue(mockCtx);
        constructor(width: number, height: number) {
          this.width = width;
          this.height = height;
          setLastCanvas(this);
        }
      }
      vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);

      mockEncoder = {
        init: vi.fn().mockResolvedValue(undefined),
        addFrame: vi.fn().mockResolvedValue(undefined),
        finalize: vi
          .fn()
          .mockResolvedValue(
            new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/gif' })
          ),
        cancel: vi.fn(),
        needsColorKeying: true,
      };

      const mockFormat: VideoFormat = {
        id: 'gif',
        label: 'GIF',
        extension: '.gif',
        mimeType: 'image/gif',
        supportsAlpha: true,
        supportsMetadata: true,
        supportsLoop: true,
        needsColorKeying: true,
        createEncoder: () => mockEncoder,
        isSupported: vi.fn().mockResolvedValue(true),
        isAlphaSupported: vi.fn().mockResolvedValue(true),
      };

      vi.spyOn(formatRegistry, 'getFormat').mockReturnValue(mockFormat);
    });

    it('handles INIT, ADD_FRAME, PREPARE_HOLD, ADD_HOLD_FRAME, and FINALIZE with cleanup', async () => {
      const posted: Array<{
        msg: EncodingWorkerResponse;
        transfer?: Transferable[];
      }> = [];
      const handler = createEncodingWorkerHandler((msg, transfer) =>
        posted.push({ msg, transfer })
      );

      await handler({ id: 1, type: 'INIT', options: baseOptions });
      expect(posted[0]?.msg).toEqual({
        id: 1,
        type: 'INIT_OK',
        needsColorKeying: true,
      });
      expect(mockEncoder.init).toHaveBeenCalledWith(
        { ...baseOptions, quality: 'high' },
        lastCanvas
      );

      const frameBitmap = { close: vi.fn() } as unknown as ImageBitmap;
      await handler({
        id: 2,
        type: 'ADD_FRAME',
        bitmap: frameBitmap,
        timeMs: 0,
        durationMs: 100,
      });
      expect(frameBitmap.close).toHaveBeenCalledTimes(1);
      // Opaque GIF (isTransparent=false, needsColorKeying=true) must use solid fill, not edge-matting
      expect(mockCtx.fillRect).toHaveBeenCalledTimes(1);
      expect(mockCtx.drawImage).toHaveBeenCalledTimes(1);
      expect(mockEncoder.addFrame).toHaveBeenNthCalledWith(1, 0, 100);
      expect(posted[1]?.msg).toEqual({ id: 2, type: 'FRAME_OK' });

      const holdBitmap = { close: vi.fn() } as unknown as ImageBitmap;
      await handler({ id: 3, type: 'PREPARE_HOLD', bitmap: holdBitmap });
      expect(holdBitmap.close).toHaveBeenCalledTimes(1);
      expect(posted[2]?.msg).toEqual({ id: 3, type: 'HOLD_READY' });

      mockCtx.drawImage.mockClear();
      await handler({
        id: 4,
        type: 'ADD_HOLD_FRAME',
        timeMs: 100,
        durationMs: 100,
      });
      // Hold frame reuses composited OffscreenCanvas without drawing again
      expect(mockCtx.drawImage).not.toHaveBeenCalled();
      expect(mockEncoder.addFrame).toHaveBeenNthCalledWith(2, 100, 100);
      expect(posted[3]?.msg).toEqual({ id: 4, type: 'FRAME_OK' });

      await handler({ id: 5, type: 'FINALIZE' });
      const finalEntry = posted[4];
      expect(finalEntry?.msg.type).toBe('FINALIZE_OK');
      if (finalEntry?.msg.type === 'FINALIZE_OK') {
        expect(finalEntry.msg.mimeType).toBe('image/gif');
        expect(new Uint8Array(finalEntry.msg.buffer)).toEqual(
          new Uint8Array([1, 2, 3, 4])
        );
        expect(finalEntry.transfer).toEqual([finalEntry.msg.buffer]);
      }
      expect(lastCanvas.width).toBe(0);
      expect(lastCanvas.height).toBe(0);
    });

    it('gates shouldColorKey on isTransparent=true and delegates prepareHold/addHoldFrame in worker handler', async () => {
      const prepareHoldMock = vi.fn();
      const addHoldFrameMock = vi.fn().mockResolvedValue(undefined);
      mockEncoder.prepareHold = prepareHoldMock;
      mockEncoder.addHoldFrame = addHoldFrameMock;

      const handler = createEncodingWorkerHandler(vi.fn());
      await handler({
        id: 1,
        type: 'INIT',
        options: { ...baseOptions, isTransparent: true },
      });

      await handler({
        id: 2,
        type: 'ADD_FRAME',
        bitmap: { close: vi.fn() } as unknown as ImageBitmap,
        timeMs: 0,
        durationMs: 100,
      });
      // Transparent GIF runs destination-over (1 fillRect) + destination-in (2 drawImage)
      expect(mockCtx.fillRect).toHaveBeenCalledTimes(1);
      expect(mockCtx.drawImage).toHaveBeenCalledTimes(2);

      await handler({
        id: 3,
        type: 'PREPARE_HOLD',
        bitmap: { close: vi.fn() } as unknown as ImageBitmap,
      });
      expect(prepareHoldMock).toHaveBeenCalledTimes(1);

      await handler({
        id: 4,
        type: 'ADD_HOLD_FRAME',
        timeMs: 100,
        durationMs: 100,
      });
      expect(addHoldFrameMock).toHaveBeenCalledWith(100, 100);
      await handler({ id: 5, type: 'FINALIZE' });
    });

    it('handles ADD_FRAME_PIXELS and PREPARE_HOLD_PIXELS via putImageData and cleans up scratch surface', async () => {
      class MockImageData {
        constructor(
          public data: Uint8ClampedArray,
          public width: number,
          public height: number
        ) {}
      }
      vi.stubGlobal('ImageData', MockImageData);

      const scratchCtx = {
        clearRect: vi.fn(),
        putImageData: vi.fn(),
      };
      const mainCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        fillRect: vi.fn(),
        putImageData: vi.fn(),
        fillStyle: '',
        globalCompositeOperation: 'source-over',
      };
      const canvases: Array<{
        width: number;
        height: number;
        getContext: ReturnType<typeof vi.fn>;
      }> = [];
      class DualOffscreenCanvas {
        width: number;
        height: number;
        getContext = vi.fn((_id: string, _opts?: unknown) =>
          canvases.length === 1 ? mainCtx : scratchCtx
        );
        constructor(width: number, height: number) {
          this.width = width;
          this.height = height;
          canvases.push(this);
        }
      }
      vi.stubGlobal('OffscreenCanvas', DualOffscreenCanvas);

      const posted: EncodingWorkerResponse[] = [];
      const handler = createEncodingWorkerHandler((msg) => posted.push(msg));

      await handler({ id: 1, type: 'INIT', options: baseOptions });
      const pixelBuf = new ArrayBuffer(64 * 32 * 4);
      await handler({
        id: 2,
        type: 'ADD_FRAME_PIXELS',
        width: 64,
        height: 32,
        buffer: pixelBuf,
        timeMs: 0,
        durationMs: 100,
      });
      expect(canvases).toHaveLength(2);
      expect(canvases[1].getContext).toHaveBeenCalledWith('2d', {
        alpha: true,
      });
      expect(scratchCtx.putImageData).toHaveBeenCalledTimes(1);
      expect(mainCtx.drawImage).toHaveBeenCalled();
      expect(mockEncoder.addFrame).toHaveBeenCalledWith(0, 100);

      await handler({
        id: 3,
        type: 'PREPARE_HOLD_PIXELS',
        width: 64,
        height: 32,
        buffer: new ArrayBuffer(64 * 32 * 4),
      });
      expect(posted.at(-1)).toEqual({ id: 3, type: 'HOLD_READY' });

      await handler({ id: 4, type: 'CANCEL' });
      expect(canvases[0].width).toBe(0);
      expect(canvases[1].width).toBe(0);
    });

    it('closes bitmaps and releases encoder resources on error and CANCEL', async () => {
      const posted: EncodingWorkerResponse[] = [];
      const handler = createEncodingWorkerHandler((msg) => posted.push(msg));

      await handler({ id: 1, type: 'INIT', options: baseOptions });
      vi.mocked(mockEncoder.addFrame).mockRejectedValueOnce(
        new Error('Quantize error')
      );

      const badBitmap = { close: vi.fn() } as unknown as ImageBitmap;
      await handler({
        id: 2,
        type: 'ADD_FRAME',
        bitmap: badBitmap,
        timeMs: 0,
        durationMs: 100,
      });

      expect(badBitmap.close).toHaveBeenCalledTimes(1);
      expect(mockEncoder.cancel).toHaveBeenCalledTimes(1);
      expect(lastCanvas.width).toBe(0);
      expect(posted[1]).toEqual({
        id: 2,
        type: 'ERROR',
        message: 'Quantize error',
      });

      await handler({ id: 3, type: 'INIT', options: baseOptions });
      await handler({ id: 4, type: 'CANCEL' });
      expect(posted[3]).toEqual({ id: 4, type: 'CANCEL_OK' });
      expect(lastCanvas.width).toBe(0);
    });
  });

  describe('WorkerEncodingSession', () => {
    const createReadyMockWorker = () => {
      const worker = new MockWorker();
      queueMicrotask(() => worker.emitMessage({ type: 'READY' }));
      return worker;
    };

    it('transfers bitmaps, requests hold frames, returns Blob on finalize, and terminates worker', async () => {
      const worker = createReadyMockWorker();
      worker.postMessage.mockImplementation((msg: EncodingWorkerRequest) => {
        queueMicrotask(() => {
          if (msg.type === 'INIT') {
            worker.emitMessage({
              id: msg.id,
              type: 'INIT_OK',
              needsColorKeying: true,
            });
          } else if (
            msg.type === 'ADD_FRAME' ||
            msg.type === 'ADD_FRAME_PIXELS' ||
            msg.type === 'ADD_HOLD_FRAME'
          ) {
            worker.emitMessage({ id: msg.id, type: 'FRAME_OK' });
          } else if (
            msg.type === 'PREPARE_HOLD' ||
            msg.type === 'PREPARE_HOLD_PIXELS'
          ) {
            worker.emitMessage({ id: msg.id, type: 'HOLD_READY' });
          } else if (msg.type === 'FINALIZE') {
            worker.emitMessage({
              id: msg.id,
              type: 'FINALIZE_OK',
              buffer: new Uint8Array([7, 8]).buffer,
              mimeType: 'video/mp4',
            });
          }
        });
      });

      const session = new WorkerEncodingSession(
        () => worker as unknown as Worker
      );
      const { needsColorKeying } = await session.init(baseOptions);
      expect(needsColorKeying).toBe(true);
      expect(session.needsColorKeying).toBe(true);

      const b1 = { close: vi.fn() } as unknown as ImageBitmap;
      await session.addFrame(b1, 0, 100);
      expect(worker.postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'ADD_FRAME', bitmap: b1 }),
        [b1]
      );

      const bHold = { close: vi.fn() } as unknown as ImageBitmap;
      await session.prepareHold(bHold);
      expect(worker.postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'PREPARE_HOLD', bitmap: bHold }),
        [bHold]
      );

      const pixelBuf = new ArrayBuffer(64 * 32 * 4);
      await session.addFramePixels(64, 32, pixelBuf, 100, 100);
      expect(worker.postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: 'ADD_FRAME_PIXELS',
          width: 64,
          height: 32,
          buffer: pixelBuf,
        }),
        [pixelBuf]
      );

      const holdBuf = new ArrayBuffer(64 * 32 * 4);
      await session.prepareHoldPixels(64, 32, holdBuf);
      expect(worker.postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          type: 'PREPARE_HOLD_PIXELS',
          width: 64,
          height: 32,
          buffer: holdBuf,
        }),
        [holdBuf]
      );

      await session.addHoldFrame(100, 100);
      const blob = await session.finalize();
      expect(blob.type).toBe('video/mp4');
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
        new Uint8Array([7, 8])
      );
      expect(worker.terminate).toHaveBeenCalledTimes(1);
    });

    it('rejects in-flight promises and terminates worker on cancel or worker error', async () => {
      const worker = createReadyMockWorker();
      worker.postMessage.mockImplementation((msg: EncodingWorkerRequest) => {
        if (msg.type === 'INIT') {
          queueMicrotask(() =>
            worker.emitMessage({
              id: msg.id,
              type: 'INIT_OK',
              needsColorKeying: false,
            })
          );
        }
        // Leave ADD_FRAME pending
      });

      const session = new WorkerEncodingSession(
        () => worker as unknown as Worker
      );
      await session.init(baseOptions);

      const pendingFrame = session.addFrame(
        { close: vi.fn() } as unknown as ImageBitmap,
        0,
        100
      );
      session.cancel();

      await expect(pendingFrame).rejects.toThrow('Encoding cancelled');
      expect(worker.terminate).toHaveBeenCalledTimes(1);

      const initSpy = vi
        .spyOn(MainThreadEncodingSession.prototype, 'init')
        .mockResolvedValueOnce({
          needsColorKeying: true,
          encodingMode: 'main-thread',
        });

      const errWorker = new MockWorker();
      queueMicrotask(() => errWorker.emitError('Worker crashed'));
      const errSession = new WorkerEncodingSession(
        () => errWorker as unknown as Worker
      );
      await expect(errSession.init(baseOptions)).resolves.toEqual({
        needsColorKeying: true,
        encodingMode: 'worker-fallback',
      });
      expect(errWorker.terminate).toHaveBeenCalledTimes(1);
      expect(initSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('WorkerEncodingSession pre-READY fallback & cancellation', () => {
    it('falls back to MainThreadEncodingSession on empty-message onerror and READY timeout', async () => {
      vi.useFakeTimers();
      try {
        const mockCtx = {
          clearRect: vi.fn(),
          drawImage: vi.fn(),
          fillRect: vi.fn(),
          fillStyle: '',
          globalCompositeOperation: 'source-over',
        };
        const origCreateElement = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation((tagName) => {
          const el = origCreateElement(tagName);
          if (tagName === 'canvas') {
            (el as unknown as { getContext: unknown }).getContext = vi
              .fn()
              .mockReturnValue(mockCtx);
          }
          return el;
        });

        const mockEncoder: VideoEncoder = {
          init: vi.fn().mockResolvedValue(undefined),
          addFrame: vi.fn().mockResolvedValue(undefined),
          finalize: vi
            .fn()
            .mockResolvedValue(new Blob(['ok'], { type: 'image/gif' })),
          cancel: vi.fn(),
          needsColorKeying: true,
        };
        vi.spyOn(formatRegistry, 'getFormat').mockReturnValue({
          id: 'gif',
          label: 'GIF',
          extension: '.gif',
          mimeType: 'image/gif',
          supportsAlpha: true,
          supportsMetadata: true,
          supportsLoop: true,
          needsColorKeying: true,
          createEncoder: () => mockEncoder,
          isSupported: vi.fn().mockResolvedValue(true),
          isAlphaSupported: vi.fn().mockResolvedValue(true),
        });

        // 1. Timeout pre-READY falls back to main thread and completes full export
        const slowWorker = new MockWorker();
        const session = new WorkerEncodingSession(
          () => slowWorker as unknown as Worker,
          250
        );
        const initPromise = session.init({
          ...baseOptions,
          isTransparent: true,
        });
        await vi.advanceTimersByTimeAsync(250);

        await expect(initPromise).resolves.toEqual({
          needsColorKeying: true,
          encodingMode: 'worker-fallback',
        });
        expect(slowWorker.terminate).toHaveBeenCalledTimes(1);
        expect(session.encodingMode).toBe('worker-fallback');
        expect(session.needsColorKeying).toBe(true);

        await session.addFrame(
          { close: vi.fn() } as unknown as ImageBitmap,
          0,
          100
        );
        const blob = await session.finalize();
        expect(blob.type).toBe('image/gif');

        // 2. Empty-message onerror pre-READY formats WorkerBootstrapError and triggers fallback
        const emptyErrWorker = new MockWorker();
        queueMicrotask(() =>
          emptyErrWorker.onerror?.({ type: 'error' } as ErrorEvent)
        );
        const fallbackSpy = vi
          .spyOn(MainThreadEncodingSession.prototype, 'init')
          .mockRejectedValueOnce(new Error('Main thread failed'));
        const session2 = new WorkerEncodingSession(
          () => emptyErrWorker as unknown as Worker
        );
        await expect(session2.init(baseOptions)).rejects.toThrow(
          'Main thread failed'
        );
        expect(session2.encodingMode).toBe('worker-fallback');
        expect(fallbackSpy).toHaveBeenCalledTimes(1);
        expect(new WorkerBootstrapError('x').name).toBe('WorkerBootstrapError');
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not fall back when cancelled during bootstrap or when post-READY INIT fails', async () => {
      const mainInitSpy = vi.spyOn(MainThreadEncodingSession.prototype, 'init');

      const mockWorker = new MockWorker();
      const session = new WorkerEncodingSession(
        () => mockWorker as unknown as Worker
      );
      const initPromise = session.init(baseOptions);
      session.cancel();
      await expect(initPromise).rejects.toThrow('Encoding cancelled');
      expect(mainInitSpy).not.toHaveBeenCalled();

      const postReadyWorker = new MockWorker();
      postReadyWorker.postMessage.mockImplementation(
        (req: EncodingWorkerRequest) => {
          if (req.type === 'INIT') {
            postReadyWorker.emitMessage({
              id: req.id,
              type: 'ERROR',
              message: 'No supported video codec found.',
            });
          }
        }
      );
      const session2 = new WorkerEncodingSession(
        () => postReadyWorker as unknown as Worker
      );
      const p2 = session2.init(baseOptions);
      postReadyWorker.emitMessage({ type: 'READY' });
      await expect(p2).rejects.toThrow('No supported video codec found.');
      expect(mainInitSpy).not.toHaveBeenCalled();
    });
  });

  describe('createEncodingSession & MainThreadEncodingSession fallback', () => {
    it('selects MainThreadEncodingSession when Worker or OffscreenCanvas is unavailable', () => {
      vi.stubGlobal('Worker', undefined);
      expect(createEncodingSession()).toBeInstanceOf(MainThreadEncodingSession);

      vi.stubGlobal('Worker', MockWorker);
      vi.stubGlobal('OffscreenCanvas', undefined);
      expect(createEncodingSession()).toBeInstanceOf(MainThreadEncodingSession);

      vi.stubGlobal('OffscreenCanvas', class {});
      expect(createEncodingSession()).toBeInstanceOf(WorkerEncodingSession);
    });

    it('composites frames, reuses hold canvas, and cleans up canvas dimensions in MainThreadEncodingSession', async () => {
      const mockCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        fillRect: vi.fn(),
        fillStyle: '',
        globalCompositeOperation: 'source-over',
      } as unknown as CanvasRenderingContext2D;

      const createdCanvases: HTMLCanvasElement[] = [];
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tagName) => {
        const el = origCreateElement(tagName);
        if (tagName === 'canvas') {
          (el as HTMLCanvasElement).getContext = vi
            .fn()
            .mockReturnValue(mockCtx);
          createdCanvases.push(el as HTMLCanvasElement);
        }
        return el;
      });

      const mockEncoder: VideoEncoder = {
        init: vi.fn().mockResolvedValue(undefined),
        addFrame: vi.fn().mockResolvedValue(undefined),
        finalize: vi
          .fn()
          .mockResolvedValue(new Blob(['ok'], { type: 'image/gif' })),
        cancel: vi.fn(),
        needsColorKeying: true,
      };
      vi.spyOn(formatRegistry, 'getFormat').mockReturnValue({
        id: 'gif',
        label: 'GIF',
        extension: '.gif',
        mimeType: 'image/gif',
        supportsAlpha: true,
        supportsMetadata: true,
        supportsLoop: true,
        needsColorKeying: true,
        createEncoder: () => mockEncoder,
        isSupported: vi.fn().mockResolvedValue(true),
        isAlphaSupported: vi.fn().mockResolvedValue(true),
      });

      const session = new MainThreadEncodingSession();
      const { needsColorKeying } = await session.init({
        ...baseOptions,
        isTransparent: true,
      });
      expect(needsColorKeying).toBe(true);

      const frameBitmap = { close: vi.fn() } as unknown as ImageBitmap;
      await session.addFrame(frameBitmap, 0, 100);
      expect(mockCtx.fillRect).toHaveBeenCalled();

      const holdBitmap = { close: vi.fn() } as unknown as ImageBitmap;
      await session.prepareHold(holdBitmap);
      vi.mocked(mockCtx.drawImage).mockClear();

      await session.addHoldFrame(100, 100);
      expect(mockCtx.drawImage).not.toHaveBeenCalled();
      expect(mockEncoder.addFrame).toHaveBeenCalledTimes(2);

      const blob = await session.finalize();
      expect(blob.type).toBe('image/gif');
      expect(createdCanvases[0]?.width).toBe(0);
      expect(createdCanvases[0]?.height).toBe(0);
    });

    it('invokes optional prepareHold and addHoldFrame hooks when provided by encoder', async () => {
      const mockCtx = {
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        fillRect: vi.fn(),
        fillStyle: '',
        globalCompositeOperation: 'source-over',
      };
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
        const el = origCreateElement(tag);
        if (tag === 'canvas') {
          (el as unknown as { getContext: unknown }).getContext = vi
            .fn()
            .mockReturnValue(mockCtx);
        }
        return el;
      });

      const prepareHoldMock = vi.fn();
      const addHoldFrameMock = vi.fn().mockResolvedValue(undefined);
      const mockEncoder: VideoEncoder = {
        init: vi.fn().mockResolvedValue(undefined),
        addFrame: vi.fn().mockResolvedValue(undefined),
        prepareHold: prepareHoldMock,
        addHoldFrame: addHoldFrameMock,
        finalize: vi
          .fn()
          .mockResolvedValue(new Blob(['ok'], { type: 'image/png' })),
        cancel: vi.fn(),
      };
      vi.spyOn(formatRegistry, 'getFormat').mockReturnValue({
        id: 'apng',
        label: 'aPNG',
        extension: '.png',
        mimeType: 'image/png',
        supportsAlpha: true,
        supportsMetadata: true,
        supportsLoop: true,
        needsColorKeying: false,
        createEncoder: () => mockEncoder,
        isSupported: vi.fn().mockResolvedValue(true),
        isAlphaSupported: vi.fn().mockResolvedValue(true),
      });

      const session = new MainThreadEncodingSession();
      await session.init({ ...baseOptions, format: 'apng' });
      await session.prepareHold({ close: vi.fn() } as unknown as ImageBitmap);
      await session.addHoldFrame(100, 100);
      await session.addHoldFrame(200, 100);

      expect(prepareHoldMock).toHaveBeenCalledTimes(1);
      expect(addHoldFrameMock).toHaveBeenCalledTimes(2);
      expect(mockEncoder.addFrame).not.toHaveBeenCalled();
      await session.finalize();
    });

    it('rejects transparent init when format.isAlphaSupported resolves false in MainThreadEncodingSession and worker INIT', async () => {
      const mockEncoder: VideoEncoder = {
        init: vi.fn().mockResolvedValue(undefined),
        addFrame: vi.fn().mockResolvedValue(undefined),
        finalize: vi.fn(),
        cancel: vi.fn(),
      };
      vi.spyOn(formatRegistry, 'getFormat').mockReturnValue({
        id: 'mov',
        label: 'MOV',
        extension: '.mov',
        mimeType: 'video/quicktime',
        supportsAlpha: true,
        supportsMetadata: true,
        supportsLoop: false,
        needsColorKeying: false,
        createEncoder: () => mockEncoder,
        isSupported: vi.fn().mockResolvedValue(true),
        isAlphaSupported: vi.fn().mockResolvedValue(false),
      });

      const createElementSpy = vi.spyOn(document, 'createElement');
      const session = new MainThreadEncodingSession();
      await expect(
        session.init({
          ...baseOptions,
          format: 'mov',
          mimeType: 'video/quicktime',
          isTransparent: true,
        })
      ).rejects.toThrow(/does not support alpha transparency/i);
      expect(mockEncoder.init).not.toHaveBeenCalled();
      expect(createElementSpy).not.toHaveBeenCalled();

      const posted: Array<{ msg: EncodingWorkerResponse }> = [];
      const handler = createEncodingWorkerHandler((msg) =>
        posted.push({ msg })
      );
      await handler({
        id: 7,
        type: 'INIT',
        options: {
          ...baseOptions,
          format: 'mov',
          mimeType: 'video/quicktime',
          isTransparent: true,
        },
      });
      expect(posted[0]?.msg).toEqual({
        id: 7,
        type: 'ERROR',
        message:
          'Format "mov" does not support alpha transparency in this encoder.',
      });
      expect(mockEncoder.init).not.toHaveBeenCalled();
    });

    it('cleans up canvas and cancels encoder if encoder.init throws in MainThreadEncodingSession', async () => {
      const createdCanvases: HTMLCanvasElement[] = [];
      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tagName) => {
        const el = origCreateElement(tagName);
        if (tagName === 'canvas') {
          (el as HTMLCanvasElement).getContext = vi.fn().mockReturnValue({});
          createdCanvases.push(el as HTMLCanvasElement);
        }
        return el;
      });

      const mockEncoder: VideoEncoder = {
        init: vi
          .fn()
          .mockRejectedValue(
            new Error('No supported transparent video codec found.')
          ),
        addFrame: vi.fn(),
        finalize: vi.fn(),
        cancel: vi.fn(),
      };
      vi.spyOn(formatRegistry, 'getFormat').mockReturnValue({
        id: 'mkv',
        label: 'MKV',
        extension: '.mkv',
        mimeType: 'video/x-matroska',
        supportsAlpha: true,
        supportsMetadata: true,
        supportsLoop: false,
        needsColorKeying: false,
        createEncoder: () => mockEncoder,
        isSupported: vi.fn().mockResolvedValue(true),
        isAlphaSupported: vi.fn().mockResolvedValue(true),
      });

      const session = new MainThreadEncodingSession();
      await expect(
        session.init({
          ...baseOptions,
          format: 'mkv',
          mimeType: 'video/x-matroska',
          isTransparent: true,
        })
      ).rejects.toThrow('No supported transparent video codec found.');

      expect(mockEncoder.cancel).toHaveBeenCalledTimes(1);
      expect(createdCanvases[0]?.width).toBe(0);
      expect(createdCanvases[0]?.height).toBe(0);
    });

    it('normalizes invalid or omitted quality without mutating caller options across worker and main-thread sessions', async () => {
      const mockEncoder: VideoEncoder = {
        init: vi.fn().mockResolvedValue(undefined),
        addFrame: vi.fn(),
        finalize: vi.fn(),
        cancel: vi.fn(),
      };
      vi.spyOn(formatRegistry, 'getFormat').mockReturnValue({
        id: 'gif',
        label: 'GIF',
        extension: '.gif',
        mimeType: 'image/gif',
        supportsAlpha: true,
        supportsMetadata: true,
        supportsLoop: true,
        needsColorKeying: true,
        createEncoder: () => mockEncoder,
        isSupported: vi.fn().mockResolvedValue(true),
        isAlphaSupported: vi.fn().mockResolvedValue(true),
      });

      const origCreateElement = document.createElement.bind(document);
      vi.spyOn(document, 'createElement').mockImplementation((tagName) => {
        const el = origCreateElement(tagName);
        if (tagName === 'canvas') {
          (el as HTMLCanvasElement).getContext = vi.fn().mockReturnValue({});
        }
        return el;
      });

      const callerInvalid = {
        ...baseOptions,
        quality: 'ultra' as unknown as EncoderOptions['quality'],
      };
      const mainSession = new MainThreadEncodingSession();
      await mainSession.init(callerInvalid);
      expect(callerInvalid.quality).toBe('ultra');
      expect(mockEncoder.init).toHaveBeenCalledWith(
        { ...baseOptions, quality: 'high' },
        expect.anything()
      );
      mainSession.cancel();

      const mockWorker = new MockWorker();
      mockWorker.postMessage.mockImplementation(
        (req: EncodingWorkerRequest) => {
          if (req.type === 'INIT') {
            mockWorker.emitMessage({
              id: req.id,
              type: 'INIT_OK',
              needsColorKeying: true,
            });
          }
        }
      );
      const workerSession = new WorkerEncodingSession(
        () => mockWorker as unknown as Worker
      );
      const initPromise = workerSession.init(callerInvalid);
      mockWorker.emitMessage({ type: 'READY' });
      await initPromise;
      expect(callerInvalid.quality).toBe('ultra');
      expect(mockWorker.postMessage).toHaveBeenCalledWith({
        id: 1,
        type: 'INIT',
        options: { ...baseOptions, quality: 'high' },
      });
      workerSession.cancel();
    });
  });
});
