import fs from 'fs';
import child_process from 'child_process';
import { Writable } from 'stream';
import path from 'path';
import type { Browser, Page, ScreenshotOptions } from 'puppeteer';
import {
  DEFAULT_FALLBACK_DIMENSIONS,
  formatRequiresEvenDimensions,
  resolveCliOutputDimensions,
} from '#shared/dimensionUtils.js';
import {
  clearLottieValidationCache,
  inputFormatRegistry,
  type InputData,
  type InputProbeResult,
  type InputSource,
} from '#shared/inputFormats/index.js';
import { ConversionTracker } from '#shared/rendererTracking.js';
import {
  cliInputStrategyRegistry,
  detectCliInputProvider,
  type CLIRendererStrategy,
} from '../inputs/index.js';
import { formatRegistry } from '../formats/registry.js';
import type { CLIFormatContext, CLIFormatGenerator } from '../formats/types.js';
import {
  MAX_DIMENSION_PIXELS,
  MAX_DURATION_SECONDS,
  MAX_OUTPUT_PIXELS,
  validateOptions,
  validateTotalFrames,
} from '../utils/validateOptions.js';
import { resolveDomParserForProvider } from '../utils/domParser.js';
import { resolveFfmpegPath } from '../utils/ffmpegResolver.js';
import { pkg } from '../utils/packageInfo.js';
import { trackEvent, type InterfaceType } from '../utils/analytics.js';
import {
  launchBrowser,
  parsePuppeteerArgs,
  raceWithAbort,
  type BrowserPageLease,
} from './browserPool.js';

export const MAX_CLI_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_FFMPEG_STDERR_CHARS = 65_536;

export class ConversionExecutionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ConversionExecutionError';
  }
}

export interface RenderReporter {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  writeProgress(msg: string): void;
}

export interface RenderAnimationRequest {
  inputPath: string;
  fps: number;
  outDir: string;
  duration?: number;
  keepFrames?: boolean;
  hold?: number;
  force?: boolean;
  resolution?: string;
  scale?: number;
  transparent?: boolean;
  bgColor?: string;
  metadata?: string[];
  format?: string;
  ffmpegPath?: string;
  bitrate?: string;
  crf?: number;
  quality?: number;
  loop?: number | boolean;
  noLoop?: boolean;
  interfaceType?: InterfaceType;
  stripScripts?: boolean;
  reporter?: RenderReporter;
  signal?: AbortSignal;
  acquirePage?: (signal?: AbortSignal) => Promise<BrowserPageLease>;
}

export interface RenderAnimationResult {
  outputFile: string;
  duration: number;
  fps: number;
  format: string;
  totalFrames: number;
  resolution: string;
  transparent: boolean;
  warnings: string[];
}

const NOOP_REPORTER: RenderReporter = {
  info: () => {},
  warn: () => {},
  error: () => {},
  writeProgress: () => {},
};

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) {
    throw signal.reason;
  }
  const err = new Error(
    typeof signal.reason === 'string' && signal.reason
      ? signal.reason
      : 'Conversion aborted.'
  );
  err.name = 'AbortError';
  throw err;
}

function getFrameFilename(frame: number, padWidth: number): string {
  const prefix = ('' + frame).padStart(padWidth, '0');
  return `${prefix}.png`;
}

function writeFrameToStdin(
  stdin: Writable,
  buffer: Buffer,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason instanceof Error
        ? signal.reason
        : new Error('Conversion aborted.')
    );
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(
        signal?.reason instanceof Error
          ? signal.reason
          : new Error('Conversion aborted.')
      );
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    // The write() callback is always invoked once the data is accepted,
    // regardless of backpressure — it is the only place we resolve/reject.
    stdin.write(buffer, (err) => {
      signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    });
  });
}

function calculateDimensions(
  resolutionPreset: string,
  probeResult: Pick<
    InputProbeResult,
    'width' | 'height' | 'isDimensionsDetected'
  >,
  scaleFactor: number,
  format: string,
  transparent: boolean,
  reporter: RenderReporter
): { width: number; height: number } {
  if (resolutionPreset === 'original' && !probeResult.isDimensionsDetected) {
    reporter.warn(
      `⚠️ Warning: Could not detect input dimensions. Defaulting to ${DEFAULT_FALLBACK_DIMENSIONS.width}x${DEFAULT_FALLBACK_DIMENSIONS.height}.`
    );
  }

  const requireEven = formatRequiresEvenDimensions(format, transparent);
  const { width, height, adjustedForCodec } = resolveCliOutputDimensions({
    resolutionPreset,
    origWidth: probeResult.width,
    origHeight: probeResult.height,
    scaleFactor,
    requireEven,
  });

  if (adjustedForCodec) {
    reporter.info(
      `ℹ️ Adjusted output dimensions to ${width}x${height} for ${format} yuv420p compatibility.`
    );
  }

  return { width, height };
}

async function acquireEphemeralPage(
  puppeteerArgs: string[],
  reporter: RenderReporter,
  signal?: AbortSignal
): Promise<BrowserPageLease> {
  let browser: Browser | null = null;
  let released = false;
  const onAbort = () => {
    void browser?.close().catch(() => {});
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    browser = await launchBrowser(puppeteerArgs, (msg) => reporter.info(msg));
    throwIfAborted(signal);
    const page: Page = await browser.newPage();
    throwIfAborted(signal);

    return {
      page,
      release: async (): Promise<void> => {
        if (released) return;
        released = true;
        signal?.removeEventListener('abort', onAbort);
        await browser?.close().catch(() => {});
      },
    };
  } catch (err) {
    signal?.removeEventListener('abort', onAbort);
    await browser?.close().catch(() => {});
    throw err;
  }
}

async function renderAndEncodeFrames(params: {
  source: InputSource;
  strategy: CLIRendererStrategy;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  padWidth: number;
  outDir: string;
  outputFileName: string;
  ffmpegPath: string;
  puppeteerArgs: string[];
  transparent: boolean;
  bgColor?: string;
  keepFrames: boolean;
  hold: number;
  metadata?: string[];
  bitrate?: string;
  crf?: number;
  quality?: number;
  loop?: number | boolean;
  noLoop?: boolean;
  stripScripts?: boolean;
  generator: CLIFormatGenerator;
  sourceLabel: string;
  reporter: RenderReporter;
  warnings: string[];
  tracker: ConversionTracker;
  signal?: AbortSignal;
  acquirePage?: (signal?: AbortSignal) => Promise<BrowserPageLease>;
}): Promise<void> {
  const { width, height, signal } = params;

  const formatOptions: CLIFormatContext = {
    outputFileName: params.outputFileName,
    fps: params.fps,
    padWidth: params.padWidth,
    hold: params.hold || 0,
    outDir: params.outDir,
    transparent: !!params.transparent,
    bgColor: params.bgColor,
    metadata: params.metadata,
    inputPattern: 'pipe:0',
    pkgVersion: pkg.version,
    bitrate: params.bitrate,
    crf: params.crf,
    quality: params.quality,
    loop: params.loop,
    noLoop: params.noLoop,
    sourceLabel: params.sourceLabel,
    width,
    height,
    totalFrames: params.totalFrames,
  };

  for (const warning of params.generator.getWarnings?.(formatOptions) ?? []) {
    params.warnings.push(warning);
    params.reporter.warn(`⚠️ ${warning}`);
  }

  let lease: BrowserPageLease | null = null;
  let activeFfmpegProcess: child_process.ChildProcess | null = null;
  let ffmpegExitPromise: Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }> | null = null;
  let hasFailed = false;
  let poisonedLease = false;

  const onAbort = () => {
    poisonedLease = true;
    if (activeFfmpegProcess && !activeFfmpegProcess.killed) {
      activeFfmpegProcess.kill('SIGKILL');
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    throwIfAborted(signal);
    params.reporter.info('🚀 Preparing Puppeteer browser...');
    params.tracker.setStage('renderer-load');

    lease = params.acquirePage
      ? await params.acquirePage(signal)
      : await acquireEphemeralPage(
          params.puppeteerArgs,
          params.reporter,
          signal
        );
    throwIfAborted(signal);

    const page = lease.page;
    await raceWithAbort(page.setViewport({ width, height }), signal);
    throwIfAborted(signal);

    const directCapture = typeof params.strategy.captureFrame === 'function';
    await raceWithAbort(
      params.strategy.setupPage(page, params.source, {
        width,
        height,
        transparent: params.transparent,
        bgColor: params.bgColor,
        directCapture,
        stripScripts: params.stripScripts,
      }),
      signal
    );
    throwIfAborted(signal);

    params.tracker.setStage('encoder-init');
    const args = params.generator.buildFfmpegArgs(formatOptions);

    params.reporter.info('📦 Encoding output with FFmpeg...');
    const ffmpegProcess = child_process.spawn(params.ffmpegPath, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    activeFfmpegProcess = ffmpegProcess;

    ffmpegProcess.stdin.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code !== 'EPIPE' && err.code !== 'ERR_STREAM_DESTROYED') {
        params.reporter.error('FFmpeg stdin error:', err);
      }
    });

    let ffmpegStderr = '';
    ffmpegProcess.stderr.on('data', (chunk) => {
      ffmpegStderr += chunk.toString();
      if (ffmpegStderr.length > MAX_FFMPEG_STDERR_CHARS) {
        ffmpegStderr = ffmpegStderr.slice(-MAX_FFMPEG_STDERR_CHARS);
      }
    });

    ffmpegExitPromise = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve, reject) => {
      ffmpegProcess.on('error', (err) => reject(err));
      ffmpegProcess.on('close', (code, sig) => resolve({ code, signal: sig }));
    });
    ffmpegExitPromise.catch(() => {});

    const screenshotOptions: ScreenshotOptions = {
      omitBackground: params.transparent,
      optimizeForSpeed: true,
    };

    const progressInterval = Math.max(1, Math.floor(params.totalFrames * 0.05));

    params.reporter.info('📸 Rendering frames with Puppeteer...');
    for (let frame = 1; frame <= params.totalFrames; ++frame) {
      throwIfAborted(signal);

      if (
        frame === 1 ||
        frame === params.totalFrames ||
        frame % progressInterval === 0
      ) {
        params.reporter.writeProgress(
          `\r📸 Rendering frame ${frame}/${params.totalFrames}`
        );
      }
      const timeMs = ((frame - 1) / params.fps) * 1000;
      params.tracker.setStage('seek', frame);
      await raceWithAbort(params.strategy.seekFrame(page, timeMs), signal);
      throwIfAborted(signal);

      params.tracker.setStage('capture', frame);
      const frameBuffer = await raceWithAbort(
        params.strategy.captureFrame
          ? params.strategy.captureFrame(page)
          : (page.screenshot(screenshotOptions) as Promise<Buffer>),
        signal
      );
      throwIfAborted(signal);

      if (params.keepFrames) {
        const filename = path.join(
          params.outDir,
          getFrameFilename(frame, params.padWidth)
        );
        fs.writeFileSync(filename, frameBuffer);
      }

      try {
        params.tracker.setStage('ffmpeg', frame);
        await writeFrameToStdin(ffmpegProcess.stdin, frameBuffer, signal);
      } catch (writeError) {
        throwIfAborted(signal);
        const { code } = await ffmpegExitPromise;
        if (code !== 0 && code !== null) {
          throw new Error(
            `FFmpeg execution failed (exit code ${code}): ${ffmpegStderr.trim()}`,
            { cause: writeError }
          );
        }
        throw writeError;
      }
    }
    params.reporter.info('');

    params.tracker.setStage('finalize');
    ffmpegProcess.stdin.end();

    const { code } = await raceWithAbort(ffmpegExitPromise, signal);
    throwIfAborted(signal);
    if (code !== 0) {
      throw new Error(
        `FFmpeg execution failed (exit code ${code}): ${ffmpegStderr.trim()}`
      );
    }

    const outputFullPath = path.join(params.outDir, params.outputFileName);
    if (params.generator.postProcess) {
      params.generator.postProcess(outputFullPath, formatOptions);
    }
  } catch (error) {
    hasFailed = true;
    poisonedLease = true;
    if (activeFfmpegProcess && !activeFfmpegProcess.killed) {
      activeFfmpegProcess.kill('SIGKILL');
    }
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (
      activeFfmpegProcess?.stdin &&
      !hasFailed &&
      !activeFfmpegProcess.stdin.destroyed &&
      !activeFfmpegProcess.stdin.writableEnded
    ) {
      params.tracker.setStage('finalize');
      activeFfmpegProcess.stdin.end();
    }
    await ffmpegExitPromise?.catch(() => {});
    if (hasFailed) {
      const outputFullPath = path.join(params.outDir, params.outputFileName);
      if (fs.existsSync(outputFullPath)) {
        try {
          fs.unlinkSync(outputFullPath);
        } catch {
          // Ignore unlink error during cleanup
        }
      }
    }
    await lease?.release(poisonedLease).catch(() => {});
  }
}

/**
 * Daemon-safe core rendering pipeline shared by CLI and MCP server.
 * Never writes to stdout directly, never registers process signals, and never calls process.exit().
 */
export async function renderAnimation(
  request: RenderAnimationRequest
): Promise<RenderAnimationResult> {
  const reporter = request.reporter ?? NOOP_REPORTER;
  const interfaceType: InterfaceType = request.interfaceType ?? 'cli';
  const resolution = request.resolution ?? 'original';
  const scale = request.scale ?? 1;
  const hold = request.hold ?? 0;
  const transparent = Boolean(request.transparent);
  const keepFrames = Boolean(request.keepFrames);
  const force = Boolean(request.force);

  const { generator, format, extension } =
    formatRegistry.resolveFormatAndExtension(request.format);

  validateOptions({
    fps: request.fps,
    duration: request.duration,
    hold,
    scale,
    resolution,
    transparent,
    bgColor: request.bgColor,
    format: request.format,
    bitrate: request.bitrate,
    crf: request.crf,
    quality: request.quality,
    loop: request.loop,
    noLoop: request.noLoop,
  });

  if (!fs.existsSync(request.inputPath)) {
    throw new Error(`Input file "${request.inputPath}" does not exist.`);
  }

  const inputStats = fs.statSync(request.inputPath);
  if (!inputStats.isFile()) {
    throw new Error(`Input path "${request.inputPath}" is not a file.`);
  }
  if (inputStats.size > MAX_CLI_INPUT_BYTES) {
    throw new Error(
      `Input file "${request.inputPath}" (${inputStats.size} bytes) exceeds maximum supported size (${MAX_CLI_INPUT_BYTES} bytes).`
    );
  }

  const rawBuffer = fs.readFileSync(request.inputPath);
  const provider = detectCliInputProvider(request.inputPath, rawBuffer);
  if (!provider) {
    throw new Error(
      `Unsupported input format for "${request.inputPath}". Supported extensions: ${inputFormatRegistry.getSupportedExtensions().join(', ')}.`
    );
  }

  const inputBasename = provider.getBaseName(request.inputPath);
  const ext = extension.startsWith('.') ? extension : `.${extension}`;
  const outputFileName = `${inputBasename}${ext}`;
  const outputFullPath = path.join(request.outDir, outputFileName);

  if (fs.existsSync(outputFullPath) && !force) {
    throw new Error(
      `Output file "${outputFullPath}" already exists. Use the --force (-f) flag to overwrite it.`
    );
  }

  const strategy = cliInputStrategyRegistry.get(provider.capability.id);
  if (!strategy) {
    throw new Error(
      `No CLI renderer strategy registered for input format "${provider.capability.id}".`
    );
  }

  const inputData: InputData = provider.capability.isBinary
    ? new Uint8Array(
        rawBuffer.buffer,
        rawBuffer.byteOffset,
        rawBuffer.byteLength
      )
    : rawBuffer.toString('utf-8');

  let tracker: ConversionTracker | null = null;
  const warnings: string[] = [];

  try {
    throwIfAborted(request.signal);

    const domParser = await resolveDomParserForProvider(provider);
    const validation = provider.validate(inputData, {
      ...(domParser ? { domParser } : {}),
    });
    if (!validation.valid) {
      throw new Error(validation.reason || 'Invalid input file.');
    }
    for (const warning of validation.warnings ?? []) {
      warnings.push(warning);
      reporter.warn(`⚠️ ${warning}`);
    }

    const probeResult = provider.probe(inputData, {
      ...(domParser ? { domParser } : {}),
    });
    const source: InputSource = {
      formatId: provider.capability.id,
      data: inputData,
      fileName: request.inputPath,
    };

    let duration = request.duration;
    if (duration === undefined) {
      reporter.info('🔍 Duration not provided, attempting to auto-detect...');
      duration =
        probeResult.duration !== undefined && probeResult.duration > 0
          ? probeResult.duration
          : undefined;
      if (duration === undefined) {
        throw new Error(
          'Could not detect duration. Please provide a duration using -d or --duration.'
        );
      }
      reporter.info(`✅ Auto-detected duration: ${duration}s`);
    }

    void trackEvent(
      'file-load',
      {
        inputFormat: provider.capability.id,
        detectedDuration: probeResult.duration ?? 0,
        hasAnimation: probeResult.hasAnimation,
        aspectRatio: probeResult.aspectRatio,
        isDimensionsDetected: probeResult.isDimensionsDetected,
        width:
          probeResult.width > 0
            ? probeResult.width
            : DEFAULT_FALLBACK_DIMENSIONS.width,
        height:
          probeResult.height > 0
            ? probeResult.height
            : DEFAULT_FALLBACK_DIMENSIONS.height,
      },
      interfaceType
    );

    if (!Number.isFinite(duration) || duration > MAX_DURATION_SECONDS) {
      throw new Error(
        `Duration (${duration}s) exceeds maximum supported limit (${MAX_DURATION_SECONDS}s).`
      );
    }

    const { totalFrames } = validateTotalFrames(request.fps, duration, hold);
    const padWidth = Math.floor(Math.log10(totalFrames)) + 1;
    const puppeteerArgs = parsePuppeteerArgs();

    reporter.info('🚀 Starting conversion:');
    reporter.info(`  Source:     ${request.inputPath}`);
    reporter.info(`  Target:     ${outputFullPath}`);
    reporter.info(
      `  Settings:   ${duration}s @ ${request.fps}fps (Format: ${format}, Input: ${provider.capability.label}, Hold: ${hold}s, Resolution: ${resolution}, Scale: ${scale}x, Transparent: ${transparent}, BGColor: ${request.bgColor || 'default'}${request.bitrate ? `, Bitrate: ${request.bitrate}` : ''}${request.crf !== undefined ? `, CRF: ${request.crf}` : ''}${request.quality !== undefined ? `, Quality: ${request.quality}` : ''}${request.noLoop || request.loop === false ? ', Loop: disabled' : request.loop !== undefined ? `, Loop: ${request.loop}` : ''})`
    );
    if (puppeteerArgs.length > 0) {
      reporter.info(`  Puppeteer:  ${puppeteerArgs.join(' ')}`);
    }
    reporter.info(`  Frames:     ${totalFrames} total`);
    reporter.info('---');

    tracker = new ConversionTracker(
      {
        format,
        inputFormat: provider.capability.id,
        isTransparent: transparent,
        captureMethod: 'puppeteer',
        fps: request.fps,
        videoDurationSec: duration,
        resolutionPreset: resolution,
        scale,
      },
      (eventName, props) => trackEvent(eventName, props, interfaceType)
    );

    try {
      tracker.setStage('validation');
      const { width, height } = calculateDimensions(
        resolution,
        probeResult,
        scale,
        format,
        transparent,
        reporter
      );

      if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width < 1 ||
        height < 1 ||
        width > MAX_DIMENSION_PIXELS ||
        height > MAX_DIMENSION_PIXELS ||
        width * height > MAX_OUTPUT_PIXELS
      ) {
        throw new Error(
          `Resolved viewport dimensions ${width}x${height} exceed safe limits (${MAX_DIMENSION_PIXELS}px max side, ${MAX_OUTPUT_PIXELS} max pixels).`
        );
      }

      tracker.updateDimensions({
        width,
        height,
        isDimensionsDetected: probeResult.isDimensionsDetected,
      });
      reporter.info(`  Viewport:   ${width}x${height}`);

      tracker.start();
      fs.mkdirSync(request.outDir, { recursive: true });

      const ffmpegPath = resolveFfmpegPath(request.ffmpegPath, reporter);

      await renderAndEncodeFrames({
        source,
        strategy,
        width,
        height,
        fps: request.fps,
        totalFrames,
        padWidth,
        outDir: request.outDir,
        outputFileName,
        ffmpegPath,
        puppeteerArgs,
        transparent,
        bgColor: request.bgColor,
        keepFrames,
        hold,
        metadata: request.metadata,
        bitrate: request.bitrate,
        crf: request.crf,
        quality: request.quality,
        loop: request.loop,
        noLoop: request.noLoop,
        stripScripts: request.stripScripts,
        generator,
        sourceLabel: provider.capability.label,
        reporter,
        warnings,
        tracker,
        signal: request.signal,
        acquirePage: request.acquirePage,
      });
    } catch (execError) {
      const msg =
        execError instanceof Error ? execError.message : String(execError);
      throw new ConversionExecutionError(msg, { cause: execError });
    }

    tracker.success(totalFrames);

    return {
      outputFile: outputFullPath,
      duration,
      fps: request.fps,
      format,
      totalFrames,
      resolution,
      transparent,
      warnings,
    };
  } catch (error) {
    if (request.signal?.aborted) {
      tracker?.cancel();
    } else if (tracker) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      const telemetryError = errorMsg.startsWith('FFmpeg execution failed')
        ? errorMsg.split(':')[0]
        : errorMsg;
      tracker.failed(telemetryError);
    }
    throw error;
  } finally {
    // Prevent cached multi-MiB Lottie JSON payloads from lingering in daemon heap
    clearLottieValidationCache();
  }
}
