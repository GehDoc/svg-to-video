/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useRenderer, RenderSettings } from './useRenderer';
import { formatRegistry } from '../utils/encoders/Registry';
import type { AnimationRendererHandle } from '../types/renderer';
import { inputFormatRegistry, type InputSource } from '@shared/inputFormats';
import { VideoEncoder, VideoFormat } from '../utils/encoders/types';
import { makeRenderSettings } from '../test/fixtures';

// Mock Format Registry
vi.mock('../utils/encoders/Registry', () => ({
  formatRegistry: {
    getFormat: vi.fn(),
  },
}));

// Mock URL.createObjectURL
global.URL.createObjectURL = vi.fn(() => 'blob:mock-url');

// Mock Canvas Context
const mockCtx = {
  clearRect: vi.fn(),
  drawImage: vi.fn(),
  fillRect: vi.fn(),
  getImageData: vi.fn().mockReturnValue({ data: new Uint8ClampedArray(4) }),
  putImageData: vi.fn(),
} satisfies Partial<CanvasRenderingContext2D> as unknown as CanvasRenderingContext2D;

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
  (contextId) => {
    if (contextId === '2d') return mockCtx;
    return null;
  }
);

describe('useRenderer hook', () => {
  const sampleSource: InputSource = {
    formatId: 'svg',
    data: '<svg></svg>',
    fileName: 'sample.svg',
  };

  const mockRenderer: AnimationRendererHandle = {
    loadSource: vi.fn().mockResolvedValue(undefined),
    seek: vi.fn().mockResolvedValue(undefined),
    capture: vi.fn().mockImplementation(async () => ({
      kind: 'bitmap' as const,
      bitmap: { close: vi.fn() } as unknown as ImageBitmap,
    })),
    isReady: vi.fn().mockReturnValue(true),
  };

  const mockEncoder: VideoEncoder = {
    init: vi.fn().mockResolvedValue(undefined),
    addFrame: vi.fn().mockResolvedValue(undefined),
    finalize: vi
      .fn()
      .mockResolvedValue(new Blob(['test'], { type: 'video/mp4' })),
    cancel: vi.fn(),
    needsColorKeying: false,
  };

  const mockFormat: VideoFormat = {
    id: 'mp4',
    label: 'MP4',
    extension: '.mp4',
    mimeType: 'video/mp4',
    supportsAlpha: false,
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
    createEncoder: vi.fn().mockReturnValue(mockEncoder),
    isSupported: vi.fn().mockResolvedValue(true),
    isAlphaSupported: vi.fn().mockResolvedValue(false),
  };

  const defaultSettings: RenderSettings = makeRenderSettings();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(formatRegistry.getFormat).mockReturnValue(mockFormat);
    vi.mocked(mockFormat.isSupported).mockResolvedValue(true);
    vi.mocked(mockFormat.isAlphaSupported).mockResolvedValue(false);
    vi.mocked(mockRenderer.loadSource).mockResolvedValue(undefined);
    vi.mocked(mockRenderer.seek).mockResolvedValue(undefined);
  });

  it('should initialize, capture frames and finalize', async () => {
    const rendererRef = { current: mockRenderer };
    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    let url: string | undefined;
    await act(async () => {
      url = await result.current.render(sampleSource, defaultSettings);
    });

    expect(url).toBe('blob:mock-url');
    expect(mockEncoder.init).toHaveBeenCalled();
    // 1s * 10fps = 10 frames
    expect(mockEncoder.addFrame).toHaveBeenCalledTimes(10);
    expect(mockEncoder.finalize).toHaveBeenCalled();
    expect(mockRenderer.loadSource).toHaveBeenCalledWith(
      sampleSource,
      1280,
      720
    );
    expect(mockRenderer.seek).toHaveBeenCalledTimes(10);
    expect(mockRenderer.capture).toHaveBeenCalledTimes(10);
    expect(result.current.state.status).toBe('Done!');
  });

  it('rejects non-finite/out-of-bounds duration, hold, fps, and totalFrames', async () => {
    const rendererRef = { current: mockRenderer };
    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    await expect(
      result.current.render(sampleSource, { ...defaultSettings, fps: 0.5 })
    ).rejects.toThrow(/FPS must be a finite number between 1 and 240/);

    await expect(
      result.current.render(sampleSource, { ...defaultSettings, fps: 241 })
    ).rejects.toThrow(/FPS must be a finite number between 1 and 240/);

    await expect(
      result.current.render(sampleSource, { ...defaultSettings, hold: -1 })
    ).rejects.toThrow(/Hold duration must be between 0s and 3600s/);

    await expect(
      result.current.render(sampleSource, {
        ...defaultSettings,
        duration: 3600,
        hold: 3600,
        fps: 60,
      })
    ).rejects.toThrow(/exceeds maximum supported limit/);
  });

  it('should handle errors gracefully', async () => {
    const rendererRef = { current: mockRenderer };
    vi.mocked(mockRenderer.loadSource).mockRejectedValueOnce(
      new Error('Failed to load')
    );

    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    await act(async () => {
      try {
        await result.current.render(sampleSource, defaultSettings);
      } catch {
        // Expected
      }
    });

    expect(result.current.state.status).toContain('Error: Failed to load');
    expect(result.current.state.isRendering).toBe(false);
  });

  it('should handle hold frames and align final hold pose timestamp with last animation frame', async () => {
    const rendererRef = { current: mockRenderer };
    const settingsWithHold: RenderSettings = { ...defaultSettings, hold: 0.5 };

    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    await act(async () => {
      await result.current.render(sampleSource, settingsWithHold);
    });

    // 1s duration + 0.5s hold = 1.5s @ 10fps = 15 frames
    expect(mockEncoder.addFrame).toHaveBeenCalledTimes(15);
    // 10 animation seeks (0..900ms) + 1 hold seek at ((10 - 1) / 10) * 1000 = 900ms (matching CLI tpad)
    expect(mockRenderer.seek).toHaveBeenCalledTimes(11);
    expect(mockRenderer.seek).toHaveBeenNthCalledWith(11, 900);

    // Fractional duration (Math.ceil(0.55 * 10) = 6 frames -> hold seeks to 500ms, not 550ms)
    vi.mocked(mockRenderer.seek).mockClear();
    await act(async () => {
      await result.current.render(sampleSource, {
        ...defaultSettings,
        duration: 0.55,
        fps: 10,
        hold: 0.2,
      });
    });
    expect(mockRenderer.seek).toHaveBeenCalledTimes(7);
    expect(mockRenderer.seek).toHaveBeenNthCalledWith(7, 500);
  });

  it('should handle cancellation', async () => {
    const rendererRef = { current: mockRenderer };

    // Slow down seek to allow time for cancellation
    vi.mocked(mockRenderer.seek).mockImplementation(
      () => new Promise((resolve) => setTimeout(resolve, 20))
    );

    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    let renderPromise: Promise<string | undefined>;
    await act(async () => {
      renderPromise = result.current.render(sampleSource, defaultSettings);

      // Wait a bit and then cancel
      await new Promise((resolve) => setTimeout(resolve, 30));
      result.current.cancel();

      await renderPromise;
    });

    expect(mockEncoder.cancel).toHaveBeenCalled();
    expect(result.current.state.status).toBe('Cancelled');
    expect(result.current.state.isRendering).toBe(false);
  });

  it('reports defaultTelemetryCaptureMethod (or "canvas") when supportsCaptureMethod is false', async () => {
    const trackMock = vi.fn();
    vi.stubGlobal('umami', { track: trackMock });

    const nonSvgProvider = {
      capability: {
        id: 'lottie-json',
        label: 'Lottie',
        extensions: ['.json'],
        mimeTypes: ['application/json'],
        isBinary: false,
        supportsCaptureMethod: false,
        supportsLivePreview: true,
        hasNativeFps: true,
      },
      canHandle: () => true,
      getBaseName: (name: string) => name.replace(/\.json$/i, ''),
      validate: () => ({ valid: true }),
      probe: () => ({
        width: 512,
        height: 512,
        isDimensionsDetected: true,
        hasAnimation: true,
        aspectRatio: 'square' as const,
      }),
    };

    const getSpy = vi
      .spyOn(inputFormatRegistry, 'get')
      .mockReturnValueOnce(nonSvgProvider);

    try {
      const rendererRef = { current: mockRenderer };
      const { result } = renderHook(() =>
        useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
      );

      await act(async () => {
        await result.current.render(
          { formatId: 'lottie-json', data: '{}', fileName: 'hero.json' },
          defaultSettings
        );
      });

      expect(trackMock).toHaveBeenCalledWith(
        'conversion-start',
        expect.objectContaining({
          inputFormat: 'lottie-json',
          captureMethod: 'canvas',
        })
      );
      expect(trackMock).toHaveBeenCalledWith(
        'conversion-success',
        expect.objectContaining({
          inputFormat: 'lottie-json',
          captureMethod: 'canvas',
        })
      );
    } finally {
      getSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('handles cancellation while encoding is in-flight without surfacing an error', async () => {
    const rendererRef = { current: mockRenderer };
    let rejectFrame!: (err: Error) => void;
    vi.mocked(mockEncoder.addFrame).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectFrame = reject;
        })
    );

    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    let url: string | undefined = 'unset';
    await act(async () => {
      const renderPromise = result.current.render(
        sampleSource,
        defaultSettings
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
      result.current.cancel();
      rejectFrame(new Error('Encoding cancelled'));
      url = await renderPromise;
    });

    expect(url).toBeUndefined();
    expect(mockEncoder.cancel).toHaveBeenCalled();
    expect(result.current.state.status).toBe('Cancelled');
    expect(result.current.state.isRendering).toBe(false);
  });

  it('disposes active encoding session on hook unmount without emitting failure telemetry', async () => {
    const trackMock = vi.fn();
    vi.stubGlobal('umami', { track: trackMock });
    try {
      const rendererRef = { current: mockRenderer };
      let rejectFrame!: (err: Error) => void;
      vi.mocked(mockEncoder.addFrame).mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFrame = reject;
          })
      );

      const { result, unmount } = renderHook(() =>
        useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
      );

      let renderPromise!: Promise<string | undefined>;
      act(() => {
        renderPromise = result.current.render(sampleSource, defaultSettings);
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      unmount();
      rejectFrame(new Error('Encoding cancelled'));
      await expect(renderPromise).resolves.toBeUndefined();

      expect(mockEncoder.cancel).toHaveBeenCalled();
      expect(trackMock).not.toHaveBeenCalledWith(
        'conversion-failed',
        expect.anything()
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects transparent render before loadSource when format.isAlphaSupported resolves false', async () => {
    const movFormat: VideoFormat = {
      ...mockFormat,
      id: 'mov',
      label: 'MOV',
      extension: '.mov',
      mimeType: 'video/quicktime',
      supportsAlpha: true,
      isAlphaSupported: vi.fn().mockResolvedValue(false),
    };
    vi.mocked(formatRegistry.getFormat).mockReturnValue(movFormat);

    const rendererRef = { current: mockRenderer };
    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    await expect(
      result.current.render(sampleSource, {
        ...defaultSettings,
        format: 'mov',
        isTransparent: true,
      })
    ).rejects.toThrow(
      'Format "mov" does not support alpha transparency in this encoder.'
    );
    expect(mockRenderer.loadSource).not.toHaveBeenCalled();
  });

  it('rejects empty 0x0 ImageBitmap returned by capture and records errorStage + failedFrame telemetry', async () => {
    const trackMock = vi.fn();
    vi.stubGlobal('umami', { track: trackMock });
    try {
      const zeroBitmap = {
        width: 0,
        height: 0,
        close: vi.fn(),
      } as unknown as ImageBitmap;
      vi.mocked(mockRenderer.capture).mockResolvedValueOnce({
        kind: 'bitmap',
        bitmap: zeroBitmap,
      });

      const rendererRef = { current: mockRenderer };
      const { result } = renderHook(() =>
        useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
      );

      await expect(
        result.current.render(sampleSource, defaultSettings)
      ).rejects.toThrow('Renderer returned an empty 0x0 frame at frame 1.');
      expect(zeroBitmap.close).toHaveBeenCalledTimes(1);
      expect(trackMock).toHaveBeenCalledWith(
        'conversion-failed',
        expect.objectContaining({
          errorStage: 'capture',
          failedFrame: 1,
          width: 1280,
          height: 720,
          resolutionPreset: 'original',
          scale: 1,
        })
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects render with a clear error when rendererRef is not mounted', async () => {
    const nullRef: React.RefObject<AnimationRendererHandle | null> = {
      current: null,
    };
    const { result } = renderHook(() => useRenderer(nullRef));

    await expect(
      result.current.render(sampleSource, defaultSettings)
    ).rejects.toThrow('Animation renderer is not mounted.');
    expect(result.current.state.isRendering).toBe(false);
  });

  it('routes raw pixel frames from capture() directly to putImageData without creating intermediate ImageBitmaps', async () => {
    class MockImageData {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number
      ) {}
    }
    vi.stubGlobal('ImageData', MockImageData);
    const createBitmapSpy = vi.fn();
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

    const pixelRenderer: AnimationRendererHandle = {
      loadSource: vi.fn().mockResolvedValue(undefined),
      seek: vi.fn().mockResolvedValue(undefined),
      capture: vi.fn().mockImplementation(async () => ({
        kind: 'pixels' as const,
        width: 1280,
        height: 720,
        buffer: new ArrayBuffer(1280 * 720 * 4),
      })),
      isReady: vi.fn().mockReturnValue(true),
    };

    const rendererRef = { current: pixelRenderer };
    const { result } = renderHook(() =>
      useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
    );

    let url: string | undefined;
    await act(async () => {
      url = await result.current.render(sampleSource, {
        ...defaultSettings,
        duration: 0.2,
        fps: 10,
        hold: 0.1,
      });
    });

    expect(url).toBe('blob:mock-url');
    expect(pixelRenderer.capture).toHaveBeenCalledTimes(3);
    expect(createBitmapSpy).not.toHaveBeenCalled();
    expect(mockCtx.putImageData).toHaveBeenCalledTimes(3);
    expect(mockEncoder.addFrame).toHaveBeenCalledTimes(3);
    vi.unstubAllGlobals();
  });

  it('populates errorDetail, formats NotSupportedError with frame/resolution guidance, and clears errorDetail on clearError', async () => {
    const trackMock = vi.fn();
    vi.stubGlobal('umami', { track: trackMock });
    try {
      const codecErr = new Error('The given encoding is not supported.');
      codecErr.name = 'NotSupportedError';
      vi.mocked(mockEncoder.addFrame).mockRejectedValueOnce(codecErr);

      const rendererRef = { current: mockRenderer };
      const { result } = renderHook(() =>
        useRenderer(rendererRef as React.RefObject<AnimationRendererHandle>)
      );

      let thrownError: unknown;
      await act(async () => {
        try {
          await result.current.render(sampleSource, defaultSettings);
        } catch (err) {
          thrownError = err;
        }
      });

      expect(thrownError).toBeInstanceOf(Error);
      expect((thrownError as Error).message).toBe(
        'The given encoding is not supported.'
      );

      expect(result.current.state.status).toContain(
        "browser's MP4 encoder failed (1280x720, frame 1/10)"
      );
      expect(result.current.state.errorDetail).toBe(
        'NotSupportedError: The given encoding is not supported.'
      );
      expect(trackMock).toHaveBeenCalledWith(
        'conversion-failed',
        expect.objectContaining({
          errorStage: 'encode',
          failedFrame: 1,
          errorName: 'NotSupportedError',
          quality: 'high',
          encodingMode: 'main-thread',
        })
      );

      act(() => {
        result.current.clearError();
      });
      expect(result.current.state.status).toBe('Ready');
      expect(result.current.state.errorDetail).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
