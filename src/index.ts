#!/usr/bin/env node
import { Command } from 'commander';
import { DEFAULT_MATTE_COLOR } from '#shared/canvasCompositing.js';
import { formatRegistry } from './formats/registry.js';
import { pkg } from './utils/packageInfo.js';
import { Logger } from './utils/logger.js';
import { flushAnalytics } from './utils/analytics.js';
import {
  ConversionExecutionError,
  renderAnimation,
} from './core/renderPipeline.js';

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

  const controller = new AbortController();
  let isCancelled = false;
  let renderPromise: Promise<unknown> | null = null;

  const handleSignal = async (signal: string) => {
    if (isCancelled) return;
    isCancelled = true;
    logger.info(`\n⚠️ Received ${signal}. Cancelling conversion...`);
    controller.abort(new Error(`Conversion cancelled by ${signal}.`));
    if (renderPromise) {
      await Promise.race([
        renderPromise.catch(() => {}),
        new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 5000);
          timer.unref();
        }),
      ]);
    }
    await flushAnalytics();
    process.exit(130);
  };

  const sigintListener = () => void handleSignal('SIGINT');
  const sigtermListener = () => void handleSignal('SIGTERM');

  process.once('SIGINT', sigintListener);
  process.once('SIGTERM', sigtermListener);

  try {
    const activeRender = renderAnimation({
      inputPath,
      fps,
      outDir,
      duration: options.duration,
      keepFrames: options.keepFrames,
      hold: options.hold,
      force: options.force,
      resolution: options.resolution,
      scale: options.scale,
      transparent: options.transparent,
      bgColor: options.bgColor,
      metadata: options.metadata,
      format: options.format,
      ffmpegPath: options.ffmpegPath,
      bitrate: options.bitrate,
      crf: options.crf,
      quality: options.quality,
      loop: options.loop,
      noLoop: options.noLoop,
      interfaceType: 'cli',
      reporter: logger,
      signal: controller.signal,
    });
    renderPromise = activeRender;
    const result = await activeRender;

    await flushAnalytics();
    logger.done(result.outputFile, {
      duration: result.duration,
      fps: result.fps,
      format: result.format,
      totalFrames: result.totalFrames,
      resolution: result.resolution,
      transparent: result.transparent,
    });
  } catch (error) {
    if (!isCancelled) {
      await flushAnalytics();
      if (error instanceof ConversionExecutionError) {
        await logger.fatal('Conversion failed', error.message);
      } else {
        const errorMsg = error instanceof Error ? error.message : String(error);
        await logger.fatal(errorMsg);
      }
    }
  } finally {
    process.removeListener('SIGINT', sigintListener);
    process.removeListener('SIGTERM', sigtermListener);
  }
}

main().catch(async (err) => {
  await flushAnalytics();
  console.error(err);
  process.exit(1);
});
