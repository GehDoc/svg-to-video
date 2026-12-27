#!/usr/bin/env node
import fs from 'fs';
import child_process from 'child_process';
import { Writable } from 'stream';
import type { Page, ScreenshotOptions } from 'puppeteer';
import { Command } from 'commander';
import path from 'path';
import { DEFAULT_MATTE_COLOR } from '#shared/canvasCompositing.js';
import {
  DEFAULT_FALLBACK_DIMENSIONS,
  formatRequiresEvenDimensions,
  resolveCliOutputDimensions,
} from '#shared/dimensionUtils.js';
import {
  MAX_DIMENSION_PIXELS,
  MAX_DURATION_SECONDS,
  MAX_OUTPUT_PIXELS,
  validateOptions,
  validateTotalFrames,
} from './utils/validateOptions.js';
import { resolveDomParserForProvider } from './utils/domParser.js';
import { resolveFfmpegPath } from './utils/ffmpegResolver.js';
import {
  inputFormatRegistry,
  type InputData,
  type InputProbeResult,
  type InputSource,
} from '#shared/inputFormats/index.js';
import {
  cliInputStrategyRegistry,
  detectCliInputProvider,
  type CLIRendererStrategy,
} from './inputs/index.js';
import { formatRegistry } from './formats/registry.js';
import { CLIFormatContext, CLIFormatGenerator } from './formats/types.js';
import { pkg } from './utils/packageInfo.js';
import { Logger } from './utils/logger.js';
import { trackEvent, flushAnalytics } from './utils/analytics.js';
import {
  PuppeteerDriver,
  parsePuppeteerArgs,
  resolveSandboxArgs,
} from './utils/puppeteerDriver.js';
import { ConversionTracker } from '#shared/rendererTracking.js';

const PUPPETEER_PROTOCOL_TIMEOUT_MS = 30_000;
const BROWSER_CLOSE_TIMEOUT_MS = 5_000;

const MAX_CLI_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_FFMPEG_STDERR_CHARS = 65_536;

type FrameFileExtension = 'png';
const frameFileExtension: FrameFileExtension = 'png';

interface RunOptions {
  duration?: number;
  keepFrames: boolean;
  hold: number;
  force: boolean;
  resolution: string;
  scale: number;
  transparent: boolean;
  bgColor?: string;
  metadata?: string[];
  format?: string;
  ffmpegPath?: string;
  quiet: boolean;
  silent: boolean;
  json: boolean;
  bitrate?: string;
  crf?: number;
  quality?: number;
  loop?: number | boolean;
  noLoop?: boolean;
  allowScripts: boolean;
  sandbox: boolean;
}

function writeFrameToStdin(stdin: Writable, buffer: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    // The write() callback is always invoked once the data is accepted,
    // regardless of backpressure — it is the only place we resolve/reject.
    // The boolean return value of write() is only a flow-control hint and
    // must not be used to gate resolution (doing so causes the promise to
    // hang when canWrite is false but the callback fires before drain).
    stdin.write(buffer, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

async function main(): Promise<void> {
  const program = new Command();
  program
    .name('svg-to-video')
    .version(pkg.version)
    .description(
      `svg-to-video v${pkg.version} - Render animated SVG (CSS & SMIL) or Lottie (.json, .lottie, .tgs) files to a high-quality video or animated image (WebM, MP4, MKV, MOV, WebP, aPNG, GIF)`
    )
    .usage('<inputPath> <fps> <outDir> [options]')
    .addHelpText(
      'after',
      `
Resources:
  GitHub:  ${pkg.homepage}
  Support: ${pkg.funding.url} (Buy me a coffee! \u2615)`
    )
    .argument('<inputPath>', 'input animated file (.svg, .json, .lottie, .tgs)')
    .argument('<fps>', 'frames per second', (v) => parseInt(v, 10))
    .argument('<outDir>', 'output directory')
    .option(
      '-d, --duration <seconds>',
      'desired animation duration (seconds)',
      (v) => parseFloat(v)
    )
    .option(
      '-h, --hold <seconds>',
      'additional seconds to freeze last frame',
      (v) => {
        const num = parseFloat(v);
        if (isNaN(num) || num < 0) {
          console.warn(`Warning: Invalid hold value "${v}". Defaulting to 0.`);
          return 0;
        }
        return num;
      },
      0
    )
    .option(
      '--keep-frames',
      'keep temporary frames after creating video',
      false
    )
    .option(
      '-f, --force',
      'overwrite existing output files without asking',
      false
    )
    .option(
      '--resolution <preset>',
      'resolution preset (720p, 1080p, original) or custom dimensions (e.g. 1080x1080, 1080x1920)',
      'original'
    )
    .option(
      '--scale <number>',
      'scale factor for original resolution (1-4)',
      (v) => parseFloat(v),
      1
    )
    .option('--transparent', 'render with a transparent background', false)
    .option(
      '--bg-color <hex>',
      `background color for the video (e.g., #FFFFFF). With --transparent on color-keyed formats, sets edge matte color (defaults to ${DEFAULT_MATTE_COLOR})`
    )
    .option(
      '--metadata <items...>',
      'metadata tags (e.g., --metadata title="My Video" author="Me")'
    )
    .option(
      '--format <format>',
      `output format: ${formatRegistry.getSupportedFormatNames().join(', ')}`
    )
    .option(
      '--ffmpeg-path <path>',
      'custom path to ffmpeg executable (overrides system PATH and FFMPEG_PATH)'
    )
    .option(
      '--bitrate <rate>',
      'encoding bitrate for video formats (e.g. 5M, 2000k)'
    )
    .option(
      '--crf <value>',
      'constant rate factor (0-63) for video formats (e.g. 18-28)',
      (val) => parseInt(val, 10)
    )
    .option(
      '--quality <level>',
      'quality/compression level (1-100) for animated exports',
      (val) => parseInt(val, 10)
    )
    .option(
      '--loop <count>',
      'loop count for animated formats (0 = infinite [default], 1 or -1 = play once, N = loop count)',
      (val) => parseInt(val, 10)
    )
    .option('--no-loop', 'disable looping for animated formats (play once)')
    .option(
      '--allow-scripts',
      'allow inline <script> and event handlers in SVG inputs (unsafe; forbidden in hosted MCP)',
      false
    )
    .option(
      '--no-sandbox',
      'disable Chromium OS sandbox (required in restricted containers or systems without user namespaces)'
    )
    .option('-q, --quiet', 'suppress interactive progress output', false)
    .option('--silent', 'alias for --quiet', false)
    .option(
      '--json',
      'output final conversion result as JSON (implies quiet mode)',
      false
    )
    .action(run);

  program
    .command('mcp')
    .description('Start Model Context Protocol (MCP) server over stdio')
    .action(async () => {
      await import('./mcp.js');
    });

  await program.parseAsync(process.argv);
}

/**
 * main function to run the conversion process
 */
async function run(
  inputPath: string,
  fps: number,
  outDir: string,
  options: RunOptions
): Promise<void> {
  const logger = new Logger({
    quiet: options.quiet || options.silent,
    json: options.json,
    homepage: pkg.homepage,
  });

  // Resolve format generator and output file extension via format registry
  const { generator, format, extension } =
    formatRegistry.resolveFormatAndExtension(options.format);

  try {
    validateOptions({ ...options, fps });
  } catch (error) {
    await logger.fatal(error instanceof Error ? error.message : String(error));
    return;
  }

  if (!fs.existsSync(inputPath)) {
    await logger.fatal(`Input file "${inputPath}" does not exist.`);
    return;
  }

  const inputStats = fs.statSync(inputPath);
  if (!inputStats.isFile()) {
    await logger.fatal(`Input path "${inputPath}" is not a file.`);
    return;
  }
  if (inputStats.size > MAX_CLI_INPUT_BYTES) {
    await logger.fatal(
      `Input file "${inputPath}" (${inputStats.size} bytes) exceeds maximum supported size (${MAX_CLI_INPUT_BYTES} bytes).`
    );
    return;
  }

  const rawBuffer = fs.readFileSync(inputPath);
  const provider = detectCliInputProvider(inputPath, rawBuffer);
  if (!provider) {
    await logger.fatal(
      `Unsupported input format for "${inputPath}". Supported extensions: ${inputFormatRegistry.getSupportedExtensions().join(', ')}.`
    );
    return;
  }

  const inputBasename = provider.getBaseName(inputPath);
  const ext = extension.startsWith('.') ? extension : `.${extension}`;
  const outputFileName = `${inputBasename}${ext}`;
  const outputFullPath = path.join(outDir, outputFileName);

  if (fs.existsSync(outputFullPath) && !options.force) {
    await logger.fatal(
      `Output file "${outputFullPath}" already exists. Use the --force (-f) flag to overwrite it.`
    );
    return;
  }

  const strategy = cliInputStrategyRegistry.get(provider.capability.id);
  if (!strategy) {
    await logger.fatal(
      `No CLI renderer strategy registered for input format "${provider.capability.id}".`
    );
    return;
  }

  const inputData: InputData = provider.capability.isBinary
    ? new Uint8Array(
        rawBuffer.buffer,
        rawBuffer.byteOffset,
        rawBuffer.byteLength
      )
    : rawBuffer.toString('utf-8');

  const domParser = await resolveDomParserForProvider(provider);
  const validation = provider.validate(inputData, {
    ...(domParser ? { domParser } : {}),
  });
  if (!validation.valid) {
    await logger.fatal(validation.reason || 'Invalid input file.');
    return;
  }
  for (const warning of validation.warnings ?? []) {
    logger.warn(`⚠️ ${warning}`);
  }

  const probeResult = provider.probe(inputData, {
    ...(domParser ? { domParser } : {}),
  });
  const source: InputSource = {
    formatId: provider.capability.id,
    data: inputData,
    fileName: inputPath,
  };

  let duration = options.duration;
  if (duration === undefined) {
    logger.info('🔍 Duration not provided, attempting to auto-detect...');

    duration =
      probeResult.duration !== undefined && probeResult.duration > 0
        ? probeResult.duration
        : undefined;
    if (duration === undefined) {
      await logger.fatal(
        'Could not detect duration. Please provide a duration using -d or --duration.'
      );
      return;
    }
    logger.info(`✅ Auto-detected duration: ${duration}s`);
  }

  trackEvent('file-load', {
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
  });

  const puppeteerArgs = parsePuppeteerArgs(process.env.PUPPETEER_ARGS);
  const { args: browserArgs, sandboxDisabled } = resolveSandboxArgs(
    puppeteerArgs,
    options.sandbox === false
  );

  if (!Number.isFinite(duration) || duration > MAX_DURATION_SECONDS) {
    await logger.fatal(
      `Duration (${duration}s) exceeds maximum supported limit (${MAX_DURATION_SECONDS}s).`
    );
    return;
  }

  let totalFrames: number;
  try {
    ({ totalFrames } = validateTotalFrames(fps, duration, options.hold));
  } catch (error) {
    await logger.fatal(error instanceof Error ? error.message : String(error));
    return;
  }
  const padWidth = Math.floor(Math.log10(totalFrames)) + 1;

  logger.info('🚀 Starting conversion:');
  logger.info(`  Source:     ${inputPath}`);
  logger.info(`  Target:     ${path.join(outDir, outputFileName)}`);

  logger.info(
    `  Settings:   ${duration}s @ ${fps}fps (Format: ${format}, Input: ${provider.capability.label}, Hold: ${options.hold}s, Resolution: ${options.resolution}, Scale: ${options.scale}x, Transparent: ${options.transparent}, BGColor: ${options.bgColor || 'default'}${options.bitrate ? `, Bitrate: ${options.bitrate}` : ''}${options.crf !== undefined ? `, CRF: ${options.crf}` : ''}${options.quality !== undefined ? `, Quality: ${options.quality}` : ''}${options.noLoop || options.loop === false ? ', Loop: disabled' : options.loop !== undefined ? `, Loop: ${options.loop}` : ''})`
  );
  if (puppeteerArgs.length > 0) {
    logger.info(`  Puppeteer:  ${puppeteerArgs.join(' ')}`);
  }
  if (sandboxDisabled) {
    logger.info('  Sandbox:    disabled (--no-sandbox)');
  }
  if (options.allowScripts) {
    logger.warn('⚠️ Scripts: enabled (unsafe local mode)');
  }
  logger.info(`  Frames:     ${totalFrames} total`);
  logger.info('---');

  const tracker = new ConversionTracker(
    {
      format,
      inputFormat: provider.capability.id,
      isTransparent: options.transparent,
      captureMethod: 'puppeteer',
      fps,
      videoDurationSec: duration,
      resolutionPreset: options.resolution,
      scale: options.scale,
    },
    trackEvent
  );

  let abortedBySignal = false;

  try {
    await withAbortSignals(
      (signal) => {
        abortedBySignal = true;
        logger.info(`\n⚠️ Received ${signal}. Cancelling conversion...`);
        tracker.cancel();
      },
      async (signal) => {
        tracker.setStage('validation');
        const { width, height } = calculateDimensions(
          options.resolution,
          probeResult,
          options.scale,
          format,
          options.transparent,
          logger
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
        logger.info(`  Viewport:   ${width}x${height}`);

        tracker.start();

        fs.mkdirSync(outDir, { recursive: true });

        const ffmpegPath = resolveFfmpegPath(options.ffmpegPath, logger);
        const browserDriver = new PuppeteerDriver({
          browserArgs,
          protocolTimeoutMs: PUPPETEER_PROTOCOL_TIMEOUT_MS,
          closeTimeoutMs: BROWSER_CLOSE_TIMEOUT_MS,
          signal,
          executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
        });

        await renderAndEncodeFrames({
          source,
          strategy,
          width,
          height,
          fps,
          totalFrames,
          padWidth,
          outDir,
          outputFileName,
          ffmpegPath,
          browserDriver,
          signal,
          transparent: options.transparent,
          bgColor: options.bgColor,
          keepFrames: options.keepFrames,
          hold: options.hold,
          metadata: options.metadata,
          bitrate: options.bitrate,
          crf: options.crf,
          quality: options.quality,
          loop: options.loop,
          noLoop: options.noLoop,
          allowScripts: Boolean(options.allowScripts),
          generator,
          sourceLabel: provider.capability.label,
          logger,
          tracker,
        });
      }
    );

    if (abortedBySignal) {
      await flushAnalytics();
      process.exit(130);
    }

    tracker.success(totalFrames);
    await flushAnalytics();

    logger.done(outputFullPath, {
      duration,
      fps,
      format,
      totalFrames,
      resolution: options.resolution,
      transparent: options.transparent,
    });
  } catch (error) {
    if (abortedBySignal) {
      await flushAnalytics();
      process.exit(130);
    }
    const errorMsg = error instanceof Error ? error.message : String(error);
    const telemetryError = errorMsg.startsWith('FFmpeg execution failed')
      ? errorMsg.split(':')[0]
      : errorMsg;
    tracker.failed(telemetryError);
    await flushAnalytics();
    await logger.fatal('Conversion failed', errorMsg);
  }
}

/**
 * Bridges `SIGINT`, `SIGTERM`, and `SIGHUP` into an `AbortSignal` for the
 * duration of `work` and cleans up all listeners on exit.
 */
async function withAbortSignals<T>(
  onSignal: (signal: string) => void,
  work: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  const handle = (signal: string) => {
    if (controller.signal.aborted) return;
    onSignal(signal);
    controller.abort();
  };
  const onSigint = () => handle('SIGINT');
  const onSigterm = () => handle('SIGTERM');
  const onSighup = () => handle('SIGHUP');

  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  process.on('SIGHUP', onSighup);
  try {
    return await work(controller.signal);
  } finally {
    process.removeListener('SIGINT', onSigint);
    process.removeListener('SIGTERM', onSigterm);
    process.removeListener('SIGHUP', onSighup);
  }
}

/**
 * Resolves output viewport dimensions based on preset, probed dimensions, scale, and codec even-dimension requirements.
 */
function calculateDimensions(
  resolutionPreset: string,
  probeResult: Pick<
    InputProbeResult,
    'width' | 'height' | 'isDimensionsDetected'
  >,
  scaleFactor: number,
  format: string,
  transparent: boolean,
  logger: Logger
): { width: number; height: number } {
  if (resolutionPreset === 'original' && !probeResult.isDimensionsDetected) {
    logger.warn(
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
    logger.info(
      `ℹ️ Adjusted output dimensions to ${width}x${height} for ${format} yuv420p compatibility.`
    );
  }

  return { width, height };
}

/**
 * Render frames with Puppeteer and stream PNG buffers into FFmpeg stdin.
 */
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
  browserDriver: PuppeteerDriver;
  signal: AbortSignal;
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
  allowScripts: boolean;
  generator: CLIFormatGenerator;
  sourceLabel: string;
  logger: Logger;
  tracker: ConversionTracker;
}): Promise<void> {
  const { width, height } = params;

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
    params.logger.warn(`⚠️ ${warning}`);
  }

  let activeFfmpegProcess: child_process.ChildProcess | null = null;
  let ffmpegExitPromise: Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }> | null = null;
  let hasFailed = false;

  try {
    params.logger.info('🚀 Preparing Puppeteer browser...');
    params.tracker.setStage('renderer-load');
    const browser = await params.browserDriver.launch(() =>
      params.logger.info(
        '🔍 Bundled Chrome not found, attempting system Chrome...'
      )
    );

    const page: Page = await browser.newPage();
    await page.setViewport({ width, height });

    await params.strategy.setupPage(page, params.source, {
      width,
      height,
      transparent: params.transparent,
      bgColor: params.bgColor,
      allowScripts: params.allowScripts,
    });

    params.tracker.setStage('encoder-init');
    const args = params.generator.buildFfmpegArgs(formatOptions);

    if (params.signal.aborted) {
      throw new Error('Conversion cancelled');
    }

    params.logger.info('📦 Encoding output with FFmpeg...');
    const ffmpegProcess = child_process.spawn(params.ffmpegPath, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      signal: params.signal,
      killSignal: 'SIGKILL',
    });
    activeFfmpegProcess = ffmpegProcess;

    // Prevent unhandled EPIPE exception if FFmpeg exits before or during writes
    ffmpegProcess.stdin.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code !== 'EPIPE' && err.code !== 'ERR_STREAM_DESTROYED') {
        params.logger.error('FFmpeg stdin error:', err);
      }
    });

    let ffmpegStderr = '';
    ffmpegProcess.stderr.on('data', (chunk) => {
      ffmpegStderr += chunk.toString();
      if (ffmpegStderr.length > MAX_FFMPEG_STDERR_CHARS) {
        ffmpegStderr = ffmpegStderr.slice(-MAX_FFMPEG_STDERR_CHARS);
      }
    });

    // Wait for `close` before rejecting on post-spawn AbortError so open output handles
    // are released before `finally` unlinks partial files.
    let ffmpegError: Error | null = null;
    ffmpegExitPromise = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve, reject) => {
      ffmpegProcess.on('error', (err) => {
        ffmpegError = err;
        if (ffmpegProcess.pid === undefined) {
          reject(err);
        }
      });
      ffmpegProcess.on('close', (code, sig) => {
        if (ffmpegError) {
          reject(ffmpegError);
        } else {
          resolve({ code, signal: sig });
        }
      });
    });
    ffmpegExitPromise.catch(() => {});

    const screenshotOptions: ScreenshotOptions = {
      omitBackground: params.transparent,
      optimizeForSpeed: true,
    };

    const progressInterval = Math.max(1, Math.floor(params.totalFrames * 0.05));

    params.logger.info('📸 Rendering frames with Puppeteer...');
    for (let frame = 1; frame <= params.totalFrames; ++frame) {
      if (params.signal.aborted) {
        throw new Error('Conversion cancelled');
      }
      if (
        frame === 1 ||
        frame === params.totalFrames ||
        frame % progressInterval === 0
      ) {
        params.logger.writeProgress(
          `\r📸 Rendering frame ${frame}/${params.totalFrames}`
        );
      }
      const timeMs = ((frame - 1) / params.fps) * 1000;
      params.tracker.setStage('seek', frame);
      await params.strategy.seekFrame(page, timeMs);

      params.tracker.setStage('capture', frame);
      const frameBuffer = (await page.screenshot(screenshotOptions)) as Buffer;

      if (params.keepFrames) {
        const filename = path.join(
          params.outDir,
          getFrameFilename(frame, params.padWidth)
        );
        fs.writeFileSync(filename, frameBuffer);
      }

      try {
        params.tracker.setStage('ffmpeg', frame);
        await writeFrameToStdin(ffmpegProcess.stdin, frameBuffer);
      } catch (writeError) {
        // If writing to stdin failed (e.g. EPIPE), await FFmpeg to capture its real exit code and stderr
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
    params.logger.info('');

    params.tracker.setStage('finalize');
    ffmpegProcess.stdin.end();

    const { code } = await ffmpegExitPromise;
    if (params.signal.aborted) {
      throw new Error('Conversion cancelled');
    }
    if (code !== 0) {
      throw new Error(
        `FFmpeg execution failed (exit code ${code}): ${ffmpegStderr.trim()}`
      );
    }

    const outputFullPath = path.join(params.outDir, params.outputFileName);
    if (params.generator.postProcess) {
      params.generator.postProcess(outputFullPath, formatOptions);
    }
    if (params.signal.aborted) {
      throw new Error('Conversion cancelled');
    }
  } catch (error) {
    hasFailed = true;
    // On conversion failure, terminate FFmpeg immediately rather than letting it produce a corrupt/partial file
    activeFfmpegProcess?.stdin?.destroy();
    if (
      activeFfmpegProcess &&
      activeFfmpegProcess.exitCode === null &&
      activeFfmpegProcess.signalCode === null
    ) {
      try {
        activeFfmpegProcess.kill('SIGKILL');
      } catch {
        // Ignore ESRCH
      }
    }
    throw error;
  } finally {
    // End stdin cleanly only if not already failed or destroyed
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
    await params.browserDriver.close();
    if (hasFailed || params.signal.aborted) {
      // Unlink partial output only after FFmpeg and browser teardown settle
      const outputFullPath = path.join(params.outDir, params.outputFileName);
      if (fs.existsSync(outputFullPath)) {
        try {
          fs.unlinkSync(outputFullPath);
        } catch {
          // ignore unlink error during error handling
        }
      }
    }
  }
}

/**
 * Generates a padded filename for a given frame number.
 */
function getFrameFilename(frame: number, padWidth: number): string {
  const prefix = ('' + frame).padStart(padWidth, '0');
  return `${prefix}.${frameFileExtension}`;
}

main().catch(async (err) => {
  await flushAnalytics();
  console.error(err);
  process.exit(1);
});
