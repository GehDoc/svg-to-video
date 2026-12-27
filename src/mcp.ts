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
import { execFile } from 'child_process';
import { constants as bufferConstants } from 'node:buffer';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  inputFormatRegistry,
  type InputData,
} from '#shared/inputFormats/index.js';
import { detectCliInputProvider } from './inputs/index.js';
import { formatRegistry } from './formats/registry.js';
import { isLoggerJsonOutput } from './utils/logger.js';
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
} from './utils/mcpConfig.js';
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

const MAX_HOSTED_PAYLOAD_BYTES = 10 * 1024 * 1024;
const MAX_LOCAL_INPUT_BYTES = 64 * 1024 * 1024;
const hostedMaxResponseBytes = resolveHostedMaxResponseBytes(
  process.env.MCP_HOSTED_MAX_RESPONSE_BYTES
);
const MCP_RENDER_TIMEOUT_MS = 180_000;
const MCP_ABORT_GRACE_MS = 6_000;
const shutdownController = new AbortController();
const activeRenderTasks = new Set<Promise<unknown>>();

function runCliExecFile(
  command: string,
  args: string[],
  signal: AbortSignal
): Promise<{ stdout: string }> {
  return new Promise((resolve, reject) => {
    let abortGraceTimer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill('SIGTERM');
        } catch {
          // Ignore ESRCH
        }
        abortGraceTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            try {
              child.kill('SIGKILL');
            } catch {
              // Ignore ESRCH
            }
          }
        }, MCP_ABORT_GRACE_MS);
      }
    };

    const child = execFile(
      command,
      args,
      {
        encoding: 'utf-8',
        cwd: process.cwd(),
        timeout: MCP_RENDER_TIMEOUT_MS,
        killSignal: 'SIGTERM',
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          SVG_TO_VIDEO_INTERFACE: 'mcp',
          ...(isHosted ? { MCP_HOSTED: 'true' } : {}),
        },
      },
      (error, stdout, stderr) => {
        clearTimeout(abortGraceTimer);
        signal.removeEventListener('abort', onAbort);
        if (error) {
          Object.assign(error, { stdout, stderr });
          reject(error);
        } else {
          resolve({ stdout });
        }
      }
    );

    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

const INLINE_ARCHIVE_HINT =
  'Binary .lottie (ZIP) and .tgs (gzip) archives cannot be passed inline to inputContent. Pass the file path via inputFilePath in local mode, or decompress/extract the inner Lottie JSON string first (e.g. `gzip -dc sticker.tgs` or extract `animations/*.json` / `a/*.json` from `.lottie`) before passing UTF-8 JSON to inputContent.';

function isInlineBinaryArchive(content: string): boolean {
  const trimmed = content.trimStart();
  if (
    /^data:(application\/(x-dotlottie|zip|x-zip-compressed|x-tgs|gzip|x-gzip|octet-stream));base64,/i.test(
      trimmed
    ) ||
    trimmed.startsWith('PK\x03\x04') ||
    trimmed.startsWith('\x1f\x8b') ||
    trimmed.startsWith('\uFFFD')
  ) {
    return true;
  }
  // Base64-encoded ZIP (`UEsDB` / `UEsFB`) or GZIP (`H4sI`) streams
  return (
    /^(UEsDB|UEsFB|H4sI)[A-Za-z0-9+/=\s]+$/.test(trimmed) &&
    trimmed.length >= 16
  );
}

function detectInlineInputProvider(content: string) {
  if (isInlineBinaryArchive(content)) {
    return undefined;
  }
  const detected = inputFormatRegistry.detect({ contentSample: content });
  if (detected) return detected;
  const trimmed = content.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return inputFormatRegistry.get('lottie-json');
  }
  return inputFormatRegistry.get('svg');
}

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

type McpToolResponseContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | {
      type: 'resource';
      resource: { uri: string; mimeType: string; blob: string };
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
  if (generator?.mimeType) {
    return generator.mimeType;
  }
  return 'application/octet-stream';
}

function statIfExists(filePath: string): fs.Stats | null {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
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
                'Resolution preset (original, 1080p, 720p) or formatted dimension string (e.g. 1080x1080, 1080x1920). Default: original.',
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

server.setRequestHandler(CallToolRequestSchema, async (request) => {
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
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'inputFilePath/svgFilePath and inputContent/svgContent must be strings.',
          },
        ],
      };
    }

    const inputFilePath = (rawParams.inputFilePath ?? rawParams.svgFilePath) as
      string | undefined;
    const inputContent = (rawParams.inputContent ?? rawParams.svgContent) as
      string | undefined;

    if (isHosted && inputFilePath !== undefined) {
      trackSecurityRejection();
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Access to inputFilePath/svgFilePath is forbidden when MCP_HOSTED security sandboxing is enabled. Please provide raw inputContent instead.',
          },
        ],
      };
    }

    try {
      let rawBuffer: Buffer | undefined;
      let detectedFileName: string | undefined;

      if (!inputContent && inputFilePath) {
        if (!fs.existsSync(inputFilePath)) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: `File not found or not a regular file: ${inputFilePath}`,
              },
            ],
          };
        }
        const stats = fs.statSync(inputFilePath);
        if (!stats.isFile()) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: `File not found or not a regular file: ${inputFilePath}`,
              },
            ],
          };
        }
        if (stats.size > MAX_LOCAL_INPUT_BYTES) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Input file exceeds maximum supported size (${MAX_LOCAL_INPUT_BYTES} bytes): ${inputFilePath}`,
              },
            ],
          };
        }
        rawBuffer = fs.readFileSync(inputFilePath);
        detectedFileName = inputFilePath;
      }

      if (!inputContent && !rawBuffer) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Either inputFilePath or inputContent must be provided.',
            },
          ],
        };
      }

      if (inputContent) {
        const inlineLimit = isHosted
          ? MAX_HOSTED_PAYLOAD_BYTES
          : MAX_LOCAL_INPUT_BYTES;
        const inlineBytes = Buffer.byteLength(inputContent, 'utf-8');
        if (inlineBytes > inlineLimit) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Inline inputContent (${inlineBytes} bytes) exceeds maximum allowed payload size (${inlineLimit} bytes).`,
              },
            ],
          };
        }
      }

      const provider = inputContent
        ? detectInlineInputProvider(inputContent)
        : detectCliInputProvider(detectedFileName || '', rawBuffer!);

      if (!provider) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                inputContent && isInlineBinaryArchive(inputContent)
                  ? INLINE_ARCHIVE_HINT
                  : `Unsupported input format for: ${inputFilePath || 'inline content'}`,
            },
          ],
        };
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
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: validation.reason || 'Invalid animation input.',
            },
          ],
        };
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
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Inspection failed: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
      };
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
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Providing inputFilePath/svgFilePath, custom outDir, or allowScripts is forbidden when MCP_HOSTED security sandboxing is enabled. Use raw inputContent without script execution and rely on Base64 media delivery.',
          },
        ],
      };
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
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Invalid parameter type in render_svg_to_video arguments.',
          },
        ],
      };
    }
    const inputFilePath = (params.inputFilePath ?? params.svgFilePath) as
      string | undefined;
    const inputContent = (params.inputContent ?? params.svgContent) as
      string | undefined;
    const explicitOutDir = params.outDir as string | undefined;

    if (explicitOutDir !== undefined) {
      if (explicitOutDir.trim().length === 0 || explicitOutDir.includes('\0')) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'outDir must be a valid non-empty directory path when provided.',
            },
          ],
        };
      }
      if (
        fs.existsSync(explicitOutDir) &&
        !fs.statSync(explicitOutDir).isDirectory()
      ) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `outDir must reference a directory, not an existing file: ${explicitOutDir}`,
            },
          ],
        };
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
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text:
              validationError instanceof Error
                ? validationError.message
                : String(validationError),
          },
        ],
      };
    }

    let tempWorkDir: string | null = null;
    let targetInputPath = inputFilePath;

    const taskPromise = (async () => {
      try {
        if (!targetInputPath && inputContent) {
          const inlineLimit = isHosted
            ? MAX_HOSTED_PAYLOAD_BYTES
            : MAX_LOCAL_INPUT_BYTES;
          const inlineBytes = Buffer.byteLength(inputContent, 'utf-8');
          if (inlineBytes > inlineLimit) {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Inline inputContent (${inlineBytes} bytes) exceeds maximum allowed payload size (${inlineLimit} bytes).`,
                },
              ],
            };
          }

          const provider = detectInlineInputProvider(inputContent);
          if (!provider) {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: isInlineBinaryArchive(inputContent)
                    ? INLINE_ARCHIVE_HINT
                    : 'No input format provider available for raw content.',
                },
              ],
            };
          }
          const domParser = await resolveDomParserForProvider(provider);
          const validation = provider.validate(inputContent, {
            ...(domParser ? { domParser } : {}),
            ...(isHosted ? { maxPayloadBytes: MAX_HOSTED_PAYLOAD_BYTES } : {}),
          });
          if (!validation.valid) {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: validation.reason || 'Invalid animation input.',
                },
              ],
            };
          }

          const ext = provider.capability.extensions[0] || '.svg';
          tempWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svg2vid-mcp-'));
          targetInputPath = path.join(tempWorkDir, `input${ext}`);
          fs.writeFileSync(targetInputPath, inputContent, 'utf-8');
        }

        if (!targetInputPath || !fs.existsSync(targetInputPath)) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: `Input file not found or not a regular file: ${targetInputPath || 'N/A'}`,
              },
            ],
          };
        }
        const targetStats = fs.statSync(targetInputPath);
        if (!targetStats.isFile() || targetStats.size > MAX_LOCAL_INPUT_BYTES) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: !targetStats.isFile()
                  ? `Input file not found or not a regular file: ${targetInputPath}`
                  : `Input file exceeds maximum supported size (${MAX_LOCAL_INPUT_BYTES} bytes): ${targetInputPath}`,
              },
            ],
          };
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

        const fps = String(params.fps || 60);

        const command = process.execPath;
        const resolvedInputPath = path.resolve(targetInputPath);
        const resolvedOutDir = path.resolve(renderOutDir);
        const cliArgs: string[] = cliIndexPath.endsWith('.ts')
          ? [
              require.resolve('tsx/cli'),
              cliIndexPath,
              resolvedInputPath,
              fps,
              resolvedOutDir,
              '--json',
              '--force',
            ]
          : [
              cliIndexPath,
              resolvedInputPath,
              fps,
              resolvedOutDir,
              '--json',
              '--force',
            ];

        if (params.duration) {
          cliArgs.push('-d', String(params.duration));
        }
        if (params.format) {
          cliArgs.push('--format', params.format);
        }
        if (params.transparent) {
          cliArgs.push('--transparent');
        }
        if (params.resolution) {
          cliArgs.push('--resolution', params.resolution);
        }
        if (params.scale) {
          cliArgs.push('--scale', String(params.scale));
        }
        if (params.bgColor) {
          cliArgs.push('--bg-color', params.bgColor);
        }
        if (params.hold) {
          cliArgs.push('-h', String(params.hold));
        }
        if (params.bitrate) {
          cliArgs.push('--bitrate', params.bitrate);
        }
        if (params.crf !== undefined) {
          cliArgs.push('--crf', String(params.crf));
        }
        if (params.quality !== undefined) {
          cliArgs.push('--quality', String(params.quality));
        }
        if (params.loop !== undefined) {
          if (params.loop === false) {
            cliArgs.push('--no-loop');
          } else if (params.loop !== true) {
            cliArgs.push('--loop', String(params.loop));
          }
        }
        if (!isHosted && params.allowScripts === true) {
          cliArgs.push('--allow-scripts');
        }

        const { stdout: rawOutput } = await runCliExecFile(
          command,
          cliArgs,
          shutdownController.signal
        );

        const parsed: unknown = JSON.parse(rawOutput.trim());
        if (isLoggerJsonOutput(parsed)) {
          if (parsed.success === true && parsed.outputFile) {
            const generatedFilePath = parsed.outputFile;
            const outputStats = statIfExists(generatedFilePath);
            if (!outputStats || !outputStats.isFile()) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: isHosted
                      ? 'Rendered output file not found or not a regular file.'
                      : `Rendered output file not found or not a regular file: ${generatedFilePath}`,
                  },
                ],
              };
            }

            if (isExplicitOutDir) {
              return {
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify(parsed, null, 2),
                  },
                ],
              };
            }

            if (
              isHosted &&
              hostedMaxResponseBytes !== null &&
              outputStats.size > hostedMaxResponseBytes
            ) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: `Rendered output (${outputStats.size} bytes) exceeds maximum hosted inline response size (${hostedMaxResponseBytes} bytes). Reduce duration/resolution, use a more compact format such as webm/mp4, or set MCP_HOSTED_MAX_RESPONSE_BYTES (0 to disable).`,
                  },
                ],
              };
            }
            const projectedBase64Chars = Math.ceil(outputStats.size / 3) * 4;
            if (
              projectedBase64Chars + 4096 >
              bufferConstants.MAX_STRING_LENGTH
            ) {
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: `Rendered output (${outputStats.size} bytes) exceeds maximum inline Node.js Base64/JSON string capacity. Reduce duration/resolution or use a more compact format such as webm/mp4.`,
                  },
                ],
              };
            }
            const mediaBuffer = fs.readFileSync(generatedFilePath);
            const base64Data = mediaBuffer.toString('base64');
            const resolvedFormat = parsed.format || params.format || 'webm';
            const mimeType = getMimeType(resolvedFormat);

            const responseTextObject: Record<string, unknown> = { ...parsed };
            delete responseTextObject['outputFile'];

            const responseContentList: McpToolResponseContentBlock[] = [
              {
                type: 'text',
                text: JSON.stringify(responseTextObject, null, 2),
              },
            ];

            if (mimeType.startsWith('image/')) {
              responseContentList.push({
                type: 'image',
                data: base64Data,
                mimeType,
              });
            } else {
              responseContentList.push({
                type: 'resource',
                resource: {
                  uri: `urn:svg-to-video:media`,
                  mimeType,
                  blob: base64Data,
                },
              });
            }

            return {
              content: responseContentList,
            };
          } else {
            const errorMsg =
              'error' in parsed && typeof parsed.error === 'string'
                ? parsed.error
                : 'Conversion failed';
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: errorMsg,
                },
              ],
            };
          }
        } else {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: 'CLI returned unexpected output format.',
              },
            ],
          };
        }
      } catch (error) {
        let errorMsg = error instanceof Error ? error.message : String(error);
        if (error && typeof error === 'object') {
          const stdoutStr =
            'stdout' in error && error.stdout
              ? String(error.stdout).trim()
              : '';
          const stderrStr =
            'stderr' in error && error.stderr
              ? String(error.stderr).trim()
              : '';

          if (stdoutStr) {
            try {
              const parsedJson: unknown = JSON.parse(stdoutStr);
              if (
                parsedJson &&
                typeof parsedJson === 'object' &&
                'error' in parsedJson &&
                typeof parsedJson.error === 'string'
              ) {
                const details =
                  'details' in parsedJson &&
                  typeof parsedJson.details === 'string' &&
                  parsedJson.details.trim()
                    ? ` (${parsedJson.details.trim()})`
                    : '';
                errorMsg = `${parsedJson.error}${details}`;
              }
            } catch {
              // Non-JSON stdout; preserve original errorMsg
            }
          }

          if (stderrStr && errorMsg !== stderrStr) {
            errorMsg = errorMsg ? `${errorMsg}\n${stderrStr}` : stderrStr;
          }
        }

        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Execution failed: ${errorMsg}`,
            },
          ],
        };
      } finally {
        if (tempWorkDir) {
          try {
            fs.rmSync(tempWorkDir, { recursive: true, force: true });
          } catch {
            // ignore cleanup error
          }
        }
      }
    })();
    activeRenderTasks.add(taskPromise);
    try {
      return await taskPromise;
    } finally {
      activeRenderTasks.delete(taskPromise);
    }
  }

  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: `Unknown tool: ${name}`,
      },
    ],
  };
});

async function runMcp(): Promise<void> {
  const transport = new StdioServerTransport();
  server.onclose = () => {
    shutdownController.abort();
  };
  let isShuttingDown = false;
  const onSignal = (code: number) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    shutdownController.abort();
    void Promise.race([
      Promise.allSettled([...activeRenderTasks, flushAnalytics()]),
      new Promise<void>((resolve) =>
        setTimeout(resolve, MCP_ABORT_GRACE_MS + 1_000)
      ),
    ]).finally(() => process.exit(code));
  };
  process.once('SIGINT', () => onSignal(130));
  process.once('SIGTERM', () => onSignal(0));
  await server.connect(transport);
}

runMcp().catch((err) => {
  console.error('Fatal MCP Server Error:', err);
  process.exit(1);
});
