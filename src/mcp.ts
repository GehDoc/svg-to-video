#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { type InputData } from '#shared/inputFormats/index.js';
import { detectCliInputProvider } from './inputs/index.js';
import { formatRegistry } from './formats/registry.js';
import { DEFAULT_MATTE_COLOR } from '#shared/canvasCompositing.js';
import { DEFAULT_FALLBACK_DIMENSIONS } from '#shared/dimensionUtils.js';
import {
  validateOptions,
  validateTotalFrames,
} from './utils/validateOptions.js';
import { resolveDomParserForProvider } from './utils/domParser.js';
import {
  isMcpHostedEnv,
  resolveHostedMaxResponseBytes,
  resolveMcpMaxConcurrency,
  resolveMcpMaxQueueSize,
  resolveMcpQueueTimeoutMs,
} from './utils/mcpConfig.js';
import { McpProcessRunner } from './utils/mcpProcessRunner.js';
import { RenderSemaphore } from './utils/renderSemaphore.js';
import {
  INLINE_ARCHIVE_HINT,
  MAX_HOSTED_PAYLOAD_BYTES,
  MAX_LOCAL_INPUT_BYTES,
  buildRenderCliArgs,
  buildRenderSuccessResponse,
  combineAbortSignals,
  detectInlineInputProvider,
  formatCliExecutionError,
  isInlineBinaryArchive,
  mcpTextError,
  prepareRenderInput,
  statIfExists,
  validateFilePathInput,
  type PreparedRenderInput,
} from './utils/mcpRenderHelpers.js';
import { trackEvent, flushAnalytics } from './utils/analytics.js';
import { pkg } from './utils/packageInfo.js';

// ESM require helper used to resolve tsx/cli directly in dev/test mode without npx
const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const cliJsPath = path.join(__dirname, 'index.js');
const cliTsPath = path.join(__dirname, 'index.ts');
const cliIndexPath = fs.existsSync(cliJsPath) ? cliJsPath : cliTsPath;

const isHosted = isMcpHostedEnv() || process.argv.includes('--hosted');

const hostedMaxResponseBytes = resolveHostedMaxResponseBytes(
  process.env.MCP_HOSTED_MAX_RESPONSE_BYTES
);
const mcpMaxConcurrency = resolveMcpMaxConcurrency(
  process.env.MCP_MAX_CONCURRENCY,
  isHosted
);
const mcpMaxQueueSize = resolveMcpMaxQueueSize(process.env.MCP_MAX_QUEUE_SIZE);
const mcpQueueTimeoutMs = resolveMcpQueueTimeoutMs(
  process.env.MCP_QUEUE_TIMEOUT_MS
);
const renderSemaphore =
  mcpMaxConcurrency !== null
    ? new RenderSemaphore({
        maxConcurrency: mcpMaxConcurrency,
        maxQueueSize: mcpMaxQueueSize,
        queueTimeoutMs: mcpQueueTimeoutMs,
      })
    : null;

const processRunner = new McpProcessRunner({
  timeoutMs: 180_000,
  abortGraceMs: 6_000,
});

const INPUT_FILE_PATH_PARAM = {
  type: 'string',
  description:
    'Path to the input animation file (.svg, .json, .lottie, or .tgs; required if inputContent is not provided).',
};

const INPUT_CONTENT_PARAM = {
  type: 'string',
  description:
    'Raw SVG XML or Lottie JSON UTF-8 string. For .lottie (ZIP) or .tgs (gzip) archives, use inputFilePath locally or extract the inner Lottie JSON string before passing to inputContent.',
};

const LEGACY_SVG_FILE_PATH_PARAM = {
  type: 'string',
  description:
    'Deprecated alias for inputFilePath (kept for backwards compatibility).',
};

const LEGACY_SVG_CONTENT_PARAM = {
  type: 'string',
  description:
    'Deprecated alias for inputContent (kept for backwards compatibility).',
};

function trackSecurityRejection(): void {
  trackEvent(
    'file-load',
    {
      inputFormat: 'unknown',
      aspectRatio: 'unknown',
      hasAnimation: false,
      isDimensionsDetected: false,
      rejectionReason: 'path-traversal-blocked',
      isHosted: true,
    },
    'mcp'
  );
}

function getMimeType(formatStr: string): string {
  const generator = formatRegistry.get(formatStr);
  return generator?.mimeType ?? 'application/octet-stream';
}

const server = new Server(
  {
    name: pkg.mcpName,
    version: pkg.version,
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'render_svg_to_video',
        description: isHosted
          ? 'Render an animated SVG (CSS/SMIL) or Lottie (.json, .lottie, .tgs) animation from raw UTF-8 content into a high-quality video (WebM, MP4, MKV, MOV) or animated image (WebP, aPNG, GIF) with Base64 media delivery. Use inspect_svg_animation first to detect duration, dimensions, and native FPS (if available). Specify inputContent for UTF-8 SVG/Lottie JSON input (svgContent remains a supported alias; extract inner Lottie JSON from .lottie/.tgs archives before passing inline). Pass transparent: true for WebM/MKV/MOV/WebP/aPNG/GIF transparency.'
          : 'Render an animated SVG (CSS/SMIL) or Lottie (.json, .lottie, .tgs) animation (from raw content or local file path) into a high-quality video (WebM, MP4, MKV, MOV) or animated image (WebP, aPNG, GIF). When outDir is provided, saves the file locally and returns path-only JSON metadata with outputFile (omitting Base64); when outDir is omitted, renders ephemerally and delivers Base64 media in-band. Use inspect_svg_animation first to detect duration, dimensions, and native FPS (if available). Specify inputContent for UTF-8 SVG/Lottie JSON input or inputFilePath for local .svg/.json/.lottie/.tgs files (svgContent / svgFilePath remain supported aliases). Pass transparent: true for WebM/MKV/MOV/WebP/aPNG/GIF transparency.',
        inputSchema: {
          type: 'object',
          properties: {
            ...(isHosted
              ? {}
              : {
                  inputFilePath: INPUT_FILE_PATH_PARAM,
                  svgFilePath: LEGACY_SVG_FILE_PATH_PARAM,
                }),
            inputContent: INPUT_CONTENT_PARAM,
            svgContent: LEGACY_SVG_CONTENT_PARAM,
            ...(isHosted
              ? {}
              : {
                  outDir: {
                    type: 'string',
                    description:
                      'Output directory to save the generated file locally (returns path-only JSON metadata with outputFile and omits Base64 media). Omit to render ephemerally and deliver Base64 media in-band.',
                  },
                }),
            fps: {
              type: 'number',
              description: 'Frames per second (e.g. 24, 30, 60). Default: 60.',
              default: 60,
            },
            duration: {
              type: 'number',
              description:
                'Desired animation duration in seconds. If omitted, duration is auto-detected.',
            },
            format: {
              type: 'string',
              enum: formatRegistry.getAll().map((g) => g.id),
              description: 'Output media format. Defaults to webm.',
              default: 'webm',
            },
            transparent: {
              type: 'boolean',
              description:
                'Render with full alpha-channel transparency (supported for webm, mkv, mov, webp, apng, gif).',
              default: false,
            },
            resolution: {
              type: 'string',
              description:
                'Resolution preset (original, 1080p, 720p — aspect-ratio-preserving height fit) or formatted dimension string (e.g. 1080x1080, 1080x1920, 1920x1080). Default: original.',
              default: 'original',
            },
            scale: {
              type: 'number',
              description:
                'Scale factor (1-4) when using original resolution. Default: 1.',
              default: 1,
            },
            bgColor: {
              type: 'string',
              description: `Background hex color (e.g. #ffffff or #11223380). When transparent is true, acts as the opaque edge matte color (#RGB or #RRGGBB, defaulting to ${DEFAULT_MATTE_COLOR} when omitted) for color-keyed formats.`,
            },
            hold: {
              type: 'number',
              description:
                'Seconds to freeze the last frame at the end of the video.',
              default: 0,
            },
            bitrate: {
              type: 'string',
              description:
                'Target video bitrate (e.g. 5M, 2000k) for video formats (MP4, WebM, MOV, MKV). Optional; if omitted, format default rate control is used.',
            },
            crf: {
              type: 'number',
              minimum: 0,
              maximum: 63,
              description:
                'Constant Rate Factor (0-63) for video formats (e.g. 18-28). Optional; defaults to 20 for opaque MP4/MKV/MOV when bitrate is omitted.',
            },
            quality: {
              type: 'number',
              minimum: 1,
              maximum: 100,
              description:
                'Quality level (1-100) for animated exports (WebP lossy quality 1-99 with default 85 or lossless RGBA at 100; GIF palette max colors; aPNG compression). Optional.',
            },
            loop: {
              oneOf: [
                {
                  type: 'integer',
                  minimum: -1,
                  maximum: 65535,
                  description:
                    'Loop count for animated formats (WebP, aPNG, GIF). 0 = infinite loop (default), 1 or -1 = play once, N = loop count.',
                },
                {
                  type: 'boolean',
                  description:
                    'Enable or disable looping for animated formats. true = infinite loop, false = play once.',
                },
              ],
              description:
                'Loop control for animated formats (WebP, aPNG, GIF). Accepts an integer loop count (0 = infinite [default], 1 or -1 = play once, N = loop count) or boolean (false = play once, true = infinite).',
            },
            ...(isHosted
              ? {}
              : {
                  allowScripts: {
                    type: 'boolean',
                    description:
                      'Allow inline <script> and event handlers inside SVG inputs during local rendering (disabled by default for security; forbidden in hosted mode).',
                    default: false,
                  },
                }),
          },
          ...(isHosted
            ? {
                anyOf: [
                  { required: ['inputContent'] },
                  { required: ['svgContent'] },
                ],
              }
            : {
                anyOf: [
                  { required: ['inputContent'] },
                  { required: ['inputFilePath'] },
                  { required: ['svgContent'] },
                  { required: ['svgFilePath'] },
                ],
              }),
        },
      },
      {
        name: 'inspect_svg_animation',
        description:
          'Analyze an animated SVG (CSS/SMIL) or Lottie (.json, .lottie, .tgs) file or raw UTF-8 SVG/Lottie JSON content to detect animations, estimate duration, extract dimensions, and report native FPS when available. Call this tool first before rendering to discover animation parameters and calculate optimal resolution.',
        inputSchema: {
          type: 'object',
          properties: {
            ...(isHosted
              ? {}
              : {
                  inputFilePath: INPUT_FILE_PATH_PARAM,
                  svgFilePath: LEGACY_SVG_FILE_PATH_PARAM,
                }),
            inputContent: INPUT_CONTENT_PARAM,
            svgContent: LEGACY_SVG_CONTENT_PARAM,
          },
          ...(isHosted
            ? {
                anyOf: [
                  { required: ['inputContent'] },
                  { required: ['svgContent'] },
                ],
              }
            : {
                anyOf: [
                  { required: ['inputContent'] },
                  { required: ['inputFilePath'] },
                  { required: ['svgContent'] },
                  { required: ['svgFilePath'] },
                ],
              }),
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
  const { name, arguments: args } = request.params;

  if (name === 'inspect_svg_animation') {
    const rawParams = (args || {}) as Record<string, unknown>;
    if (
      (rawParams.inputFilePath !== undefined &&
        typeof rawParams.inputFilePath !== 'string') ||
      (rawParams.svgFilePath !== undefined &&
        typeof rawParams.svgFilePath !== 'string') ||
      (rawParams.inputContent !== undefined &&
        typeof rawParams.inputContent !== 'string') ||
      (rawParams.svgContent !== undefined &&
        typeof rawParams.svgContent !== 'string')
    ) {
      return mcpTextError(
        'inputFilePath/svgFilePath and inputContent/svgContent must be strings.'
      );
    }

    const inputFilePath = (rawParams.inputFilePath ?? rawParams.svgFilePath) as
      string | undefined;
    const inputContent = (rawParams.inputContent ?? rawParams.svgContent) as
      string | undefined;

    if (isHosted && inputFilePath !== undefined) {
      trackSecurityRejection();
      return mcpTextError(
        'Access to inputFilePath/svgFilePath is forbidden when MCP_HOSTED security sandboxing is enabled. Please provide raw inputContent instead.'
      );
    }

    try {
      let rawBuffer: Buffer | undefined;
      let detectedFileName: string | undefined;

      if (!inputContent && inputFilePath) {
        if (!fs.existsSync(inputFilePath)) {
          return mcpTextError(
            `File not found or not a regular file: ${inputFilePath}`
          );
        }
        const stats = fs.statSync(inputFilePath);
        if (!stats.isFile()) {
          return mcpTextError(
            `File not found or not a regular file: ${inputFilePath}`
          );
        }
        if (stats.size > MAX_LOCAL_INPUT_BYTES) {
          return mcpTextError(
            `Input file exceeds maximum supported size (${MAX_LOCAL_INPUT_BYTES} bytes): ${inputFilePath}`
          );
        }
        rawBuffer = fs.readFileSync(inputFilePath);
        detectedFileName = inputFilePath;
      }

      if (!inputContent && !rawBuffer) {
        return mcpTextError(
          'Either inputFilePath or inputContent must be provided.'
        );
      }

      if (inputContent) {
        const inlineLimit = isHosted
          ? MAX_HOSTED_PAYLOAD_BYTES
          : MAX_LOCAL_INPUT_BYTES;
        const inlineBytes = Buffer.byteLength(inputContent, 'utf-8');
        if (inlineBytes > inlineLimit) {
          return mcpTextError(
            `Inline inputContent (${inlineBytes} bytes) exceeds maximum allowed payload size (${inlineLimit} bytes).`
          );
        }
      }

      const provider = inputContent
        ? detectInlineInputProvider(inputContent)
        : detectCliInputProvider(detectedFileName || '', rawBuffer!);

      if (!provider) {
        return mcpTextError(
          inputContent && isInlineBinaryArchive(inputContent)
            ? INLINE_ARCHIVE_HINT
            : `Unsupported input format for: ${inputFilePath || 'inline content'}`
        );
      }

      const inputData: InputData = inputContent
        ? inputContent
        : provider.capability.isBinary
          ? new Uint8Array(
              rawBuffer!.buffer,
              rawBuffer!.byteOffset,
              rawBuffer!.byteLength
            )
          : rawBuffer!.toString('utf-8');

      const domParser = await resolveDomParserForProvider(provider);
      const probeContext = {
        ...(domParser ? { domParser } : {}),
        ...(isHosted ? { maxPayloadBytes: MAX_HOSTED_PAYLOAD_BYTES } : {}),
      };
      const validation = provider.validate(inputData, probeContext);
      if (!validation.valid) {
        return mcpTextError(validation.reason || 'Invalid animation input.');
      }

      const probeResult = provider.probe(inputData, probeContext);

      trackEvent(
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
        'mcp'
      );

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                hasAnimation: probeResult.hasAnimation,
                estimatedDurationSeconds: probeResult.duration ?? null,
                dimensions: probeResult.isDimensionsDetected
                  ? { width: probeResult.width, height: probeResult.height }
                  : null,
                hasStyles: Boolean(probeResult.metadata?.hasStyles),
                inputFormat: provider.capability.id,
                nativeFps: probeResult.nativeFps ?? null,
                ...(validation.warnings && validation.warnings.length > 0
                  ? { warnings: validation.warnings }
                  : {}),
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      return mcpTextError(
        `Inspection failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  if (name === 'render_svg_to_video') {
    const params = (args || {}) as {
      inputFilePath?: unknown;
      inputContent?: unknown;
      svgFilePath?: unknown;
      svgContent?: unknown;
      outDir?: unknown;
      fps?: number;
      duration?: number;
      format?: string;
      transparent?: boolean;
      resolution?: string;
      scale?: number;
      bgColor?: string;
      hold?: number;
      bitrate?: string;
      crf?: number;
      quality?: number;
      loop?: number | boolean;
      allowScripts?: unknown;
    };

    if (
      isHosted &&
      (params.inputFilePath !== undefined ||
        params.svgFilePath !== undefined ||
        params.outDir !== undefined ||
        params.allowScripts !== undefined)
    ) {
      trackSecurityRejection();
      return mcpTextError(
        'Providing inputFilePath/svgFilePath, custom outDir, or allowScripts is forbidden when MCP_HOSTED security sandboxing is enabled. Use raw inputContent without script execution and rely on Base64 media delivery.'
      );
    }

    if (
      (params.inputFilePath !== undefined &&
        typeof params.inputFilePath !== 'string') ||
      (params.svgFilePath !== undefined &&
        typeof params.svgFilePath !== 'string') ||
      (params.inputContent !== undefined &&
        typeof params.inputContent !== 'string') ||
      (params.svgContent !== undefined &&
        typeof params.svgContent !== 'string') ||
      (params.outDir !== undefined && typeof params.outDir !== 'string') ||
      (params.format !== undefined && typeof params.format !== 'string') ||
      (params.resolution !== undefined &&
        typeof params.resolution !== 'string') ||
      (params.bgColor !== undefined && typeof params.bgColor !== 'string') ||
      (params.bitrate !== undefined && typeof params.bitrate !== 'string') ||
      (params.transparent !== undefined &&
        typeof params.transparent !== 'boolean') ||
      (params.allowScripts !== undefined &&
        typeof params.allowScripts !== 'boolean') ||
      (params.fps !== undefined && typeof params.fps !== 'number') ||
      (params.duration !== undefined && typeof params.duration !== 'number') ||
      (params.hold !== undefined && typeof params.hold !== 'number') ||
      (params.scale !== undefined && typeof params.scale !== 'number') ||
      (params.crf !== undefined && typeof params.crf !== 'number') ||
      (params.quality !== undefined && typeof params.quality !== 'number') ||
      (params.loop !== undefined &&
        typeof params.loop !== 'number' &&
        typeof params.loop !== 'boolean')
    ) {
      return mcpTextError(
        'Invalid parameter type in render_svg_to_video arguments.'
      );
    }

    const inputFilePath = (params.inputFilePath ?? params.svgFilePath) as
      string | undefined;
    const inputContent = (params.inputContent ?? params.svgContent) as
      string | undefined;
    const explicitOutDir = params.outDir as string | undefined;

    if (explicitOutDir !== undefined) {
      if (explicitOutDir.trim().length === 0 || explicitOutDir.includes('\0')) {
        return mcpTextError(
          'outDir must be a valid non-empty directory path when provided.'
        );
      }
      const outDirStats = statIfExists(explicitOutDir);
      if (outDirStats && !outDirStats.isDirectory()) {
        return mcpTextError(
          `outDir must reference a directory, not an existing file: ${explicitOutDir}`
        );
      }
    }

    try {
      validateOptions({
        fps: params.fps,
        duration: params.duration,
        hold: params.hold,
        scale: params.scale ?? 1,
        resolution: params.resolution ?? 'original',
        transparent: params.transparent ?? false,
        bgColor: params.bgColor,
        format: params.format,
        bitrate: params.bitrate,
        crf: params.crf,
        quality: params.quality,
        loop: params.loop,
        allowScripts: params.allowScripts as boolean | undefined,
      });
      if (params.duration !== undefined) {
        validateTotalFrames(
          params.fps ?? 60,
          params.duration,
          params.hold ?? 0
        );
      }
    } catch (validationError) {
      return mcpTextError(
        validationError instanceof Error
          ? validationError.message
          : String(validationError)
      );
    }

    if (processRunner.aborted || extra?.signal?.aborted) {
      return mcpTextError(
        'Execution aborted: render cancelled or MCP server shutting down.'
      );
    }

    let preparedInput: PreparedRenderInput;
    try {
      preparedInput = await prepareRenderInput({
        inputFilePath,
        inputContent,
        isHosted,
      });
    } catch (preflightError) {
      return mcpTextError(
        `Execution failed: ${preflightError instanceof Error ? preflightError.message : String(preflightError)}`
      );
    }
    if (!preparedInput.ok) {
      return preparedInput.response;
    }

    const renderSignal = combineAbortSignals(
      processRunner.signal,
      extra?.signal
    );

    const executeRender = () =>
      processRunner.track(async () => {
        if (renderSignal.aborted) {
          return mcpTextError(
            'Execution aborted: render cancelled or MCP server shutting down.'
          );
        }
        let tempWorkDir: string | null = null;
        try {
          let targetInputPath: string;
          if (preparedInput.kind === 'inline') {
            tempWorkDir = fs.mkdtempSync(
              path.join(os.tmpdir(), 'svg2vid-mcp-')
            );
            targetInputPath = path.join(
              tempWorkDir,
              `input${preparedInput.ext}`
            );
            fs.writeFileSync(targetInputPath, preparedInput.content, 'utf-8');
          } else {
            const fileError = validateFilePathInput(preparedInput.filePath);
            if (fileError) {
              return fileError;
            }
            targetInputPath = preparedInput.filePath;
          }

          const isExplicitOutDir = explicitOutDir !== undefined;
          let renderOutDir: string;
          if (explicitOutDir !== undefined) {
            renderOutDir = explicitOutDir;
          } else {
            if (!tempWorkDir) {
              tempWorkDir = fs.mkdtempSync(
                path.join(os.tmpdir(), 'svg2vid-mcp-')
              );
            }
            renderOutDir = tempWorkDir;
          }

          const cliArgs = buildRenderCliArgs({
            cliIndexPath,
            tsxCliPath: cliIndexPath.endsWith('.ts')
              ? require.resolve('tsx/cli')
              : null,
            inputPath: targetInputPath,
            outDir: renderOutDir,
            fps: params.fps,
            duration: params.duration,
            format: params.format,
            transparent: params.transparent,
            resolution: params.resolution,
            scale: params.scale,
            bgColor: params.bgColor,
            hold: params.hold,
            bitrate: params.bitrate,
            crf: params.crf,
            quality: params.quality,
            loop: params.loop,
            isHosted,
            allowScripts: params.allowScripts as boolean | undefined,
          });

          const { stdout: rawOutput } = await processRunner.run(
            process.execPath,
            cliArgs,
            {
              ...process.env,
              SVG_TO_VIDEO_INTERFACE: 'mcp',
              ...(isHosted ? { MCP_HOSTED: 'true' } : {}),
            },
            extra?.signal
          );

          return buildRenderSuccessResponse({
            rawOutput,
            isExplicitOutDir,
            isHosted,
            hostedMaxResponseBytes,
            fallbackFormat: params.format,
            getMimeType,
          });
        } catch (error) {
          return mcpTextError(
            `Execution failed: ${formatCliExecutionError(error)}`
          );
        } finally {
          if (tempWorkDir) {
            try {
              fs.rmSync(tempWorkDir, { recursive: true, force: true });
            } catch {
              // ignore cleanup error
            }
          }
        }
      });

    try {
      return renderSemaphore
        ? await renderSemaphore.run(executeRender, renderSignal)
        : await executeRender();
    } catch (concurrencyError) {
      return mcpTextError(
        concurrencyError instanceof Error
          ? concurrencyError.message
          : String(concurrencyError)
      );
    }
  }

  return mcpTextError(`Unknown tool: ${name}`);
});

async function runMcp(): Promise<void> {
  const transport = new StdioServerTransport();
  server.onclose = () => {
    processRunner.abort();
  };
  processRunner.installSignalHandlers(flushAnalytics);
  await server.connect(transport);
}

runMcp().catch((err) => {
  console.error('Fatal MCP Server Error:', err);
  process.exit(1);
});
