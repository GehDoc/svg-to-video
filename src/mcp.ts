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
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { JSDOM } from 'jsdom';
import {
  inputFormatRegistry,
  type InputData,
} from '#shared/inputFormats/index.js';
import { detectCliInputProvider } from './inputs/index.js';
import { formatRegistry } from './formats/registry.js';
import { type CLIFormatGenerator } from './formats/types.js';
import { isLoggerJsonOutput } from './utils/logger.js';
import { DEFAULT_MATTE_COLOR } from '#shared/canvasCompositing.js';
import { isOpaqueHexColor, isValidHexColor } from '#shared/cssUtils.js';
import { DEFAULT_FALLBACK_DIMENSIONS } from '#shared/dimensionUtils.js';
import {
  MAX_DURATION_SECONDS,
  MAX_FPS,
  MAX_SCALE_FACTOR,
} from './utils/validateOptions.js';
import { trackEvent } from './utils/analytics.js';
import { pkg } from './utils/packageInfo.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const cliJsPath = path.join(__dirname, 'index.js');
const cliTsPath = path.join(__dirname, 'index.ts');
const cliIndexPath = fs.existsSync(cliJsPath) ? cliJsPath : cliTsPath;

const isHosted =
  process.env.MCP_HOSTED === 'true' ||
  process.env.MCP_HOSTED === '1' ||
  process.argv.includes('--hosted');

const MAX_HOSTED_PAYLOAD_BYTES = 10 * 1024 * 1024;
const MAX_LOCAL_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_HOSTED_MEDIA_RESPONSE_BYTES = 50 * 1024 * 1024;
const MCP_RENDER_TIMEOUT_MS = 180_000;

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
        description:
          'Render an animated SVG (CSS/SMIL) or Lottie (.json, .lottie, .tgs) animation (from raw content or local file path) into a high-quality video (WebM, MP4, MKV, MOV) or animated image (WebP, aPNG, GIF) with Base64 media delivery. Use inspect_svg_animation first to detect duration, dimensions, and native FPS (if available). Specify inputContent for UTF-8 SVG/Lottie JSON input or inputFilePath for local .svg/.json/.lottie/.tgs files (svgContent / svgFilePath remain supported aliases). Pass transparent: true for WebM/MKV/MOV/WebP/aPNG/GIF transparency.',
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
                      'Output directory to preserve generated file locally. Omit to deliver purely in-band via ephemeral storage.',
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
                'Constant Rate Factor (0-63) for video formats (e.g. 18-28). Optional; defaults to 20 for MP4/MKV when bitrate is omitted.',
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
    const rawFilePath = rawParams.inputFilePath ?? rawParams.svgFilePath;
    const rawContent = rawParams.inputContent ?? rawParams.svgContent;

    if (
      (rawFilePath !== undefined && typeof rawFilePath !== 'string') ||
      (rawContent !== undefined && typeof rawContent !== 'string')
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

    const inputFilePath = rawFilePath as string | undefined;
    const inputContent = rawContent as string | undefined;

    if (isHosted && inputFilePath) {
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

      const domParser = provider.capability.supportsCaptureMethod
        ? new JSDOM('').window.DOMParser
        : undefined;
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
    };
    const rawFilePath = params.inputFilePath ?? params.svgFilePath;
    const rawContent = params.inputContent ?? params.svgContent;
    if (
      (rawFilePath !== undefined && typeof rawFilePath !== 'string') ||
      (rawContent !== undefined && typeof rawContent !== 'string') ||
      (params.outDir !== undefined && typeof params.outDir !== 'string') ||
      (params.format !== undefined && typeof params.format !== 'string') ||
      (params.resolution !== undefined &&
        typeof params.resolution !== 'string') ||
      (params.bgColor !== undefined && typeof params.bgColor !== 'string') ||
      (params.bitrate !== undefined && typeof params.bitrate !== 'string') ||
      (params.transparent !== undefined &&
        typeof params.transparent !== 'boolean') ||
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
    const inputFilePath = rawFilePath as string | undefined;
    const inputContent = rawContent as string | undefined;
    const explicitOutDir = params.outDir as string | undefined;

    if (
      isHosted &&
      (params.inputFilePath !== undefined ||
        params.svgFilePath !== undefined ||
        explicitOutDir !== undefined)
    ) {
      trackSecurityRejection();
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Providing inputFilePath/svgFilePath or custom outDir is forbidden when MCP_HOSTED security sandboxing is enabled. Use raw inputContent and rely on Base64 media delivery.',
          },
        ],
      };
    }

    if (params.bgColor !== undefined && !isValidHexColor(params.bgColor)) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Invalid background color "${params.bgColor}". Expected a hex color (#RGB, #RGBA, #RRGGBB, or #RRGGBBAA).`,
          },
        ],
      };
    }
    if (params.transparent && params.bgColor) {
      let resolved: { generator: CLIFormatGenerator; format: string };
      try {
        resolved = formatRegistry.resolveFormatAndExtension(params.format);
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: err instanceof Error ? err.message : String(err),
            },
          ],
        };
      }
      if (!resolved.generator.supportsAlpha) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Format "${resolved.format}" does not support transparency.`,
            },
          ],
        };
      }
      if (!resolved.generator.needsColorKeying) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `--transparent and --bg-color cannot be used together for format "${resolved.format}".`,
            },
          ],
        };
      }
      if (!isOpaqueHexColor(params.bgColor)) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Translucent background color "${params.bgColor}" cannot be used with transparent format "${resolved.format}". Expected an opaque hex RGB color (e.g., #ffffff).`,
            },
          ],
        };
      }
    }

    let tempWorkDir: string | null = null;
    let targetInputPath = inputFilePath;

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
        const domParser = provider.capability.supportsCaptureMethod
          ? new JSDOM('').window.DOMParser
          : undefined;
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

      if (
        params.fps !== undefined &&
        (!Number.isFinite(params.fps) || params.fps < 1 || params.fps > MAX_FPS)
      ) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `FPS must be a finite number between 1 and ${MAX_FPS}.`,
            },
          ],
        };
      }
      if (
        params.duration !== undefined &&
        (!Number.isFinite(params.duration) ||
          params.duration <= 0 ||
          params.duration > MAX_DURATION_SECONDS)
      ) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Duration must be a finite positive number <= ${MAX_DURATION_SECONDS} seconds.`,
            },
          ],
        };
      }
      if (
        params.hold !== undefined &&
        (!Number.isFinite(params.hold) ||
          params.hold < 0 ||
          params.hold > MAX_DURATION_SECONDS)
      ) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Hold must be a finite non-negative number <= ${MAX_DURATION_SECONDS} seconds.`,
            },
          ],
        };
      }
      if (
        params.scale !== undefined &&
        (!Number.isFinite(params.scale) ||
          params.scale <= 0 ||
          params.scale > MAX_SCALE_FACTOR)
      ) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Scale must be a finite positive number <= ${MAX_SCALE_FACTOR}.`,
            },
          ],
        };
      }

      const isExplicitOutDir = Boolean(params.outDir);
      let renderOutDir: string;
      if (isExplicitOutDir && params.outDir) {
        renderOutDir = params.outDir;
      } else {
        if (!tempWorkDir) {
          tempWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svg2vid-mcp-'));
        }
        renderOutDir = tempWorkDir;
      }

      const fps = String(params.fps || 60);

      const command = cliIndexPath.endsWith('.ts') ? 'npx' : process.execPath;
      const cliArgs: string[] = cliIndexPath.endsWith('.ts')
        ? [
            'tsx',
            cliIndexPath,
            targetInputPath,
            fps,
            renderOutDir,
            '--json',
            '--force',
          ]
        : [
            cliIndexPath,
            targetInputPath,
            fps,
            renderOutDir,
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

      const { stdout: rawOutput } = await execFileAsync(command, cliArgs, {
        encoding: 'utf-8',
        cwd: process.cwd(),
        timeout: MCP_RENDER_TIMEOUT_MS,
        killSignal: 'SIGKILL',
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          SVG_TO_VIDEO_INTERFACE: 'mcp',
        },
      });

      const parsed: unknown = JSON.parse(rawOutput.trim());
      if (isLoggerJsonOutput(parsed)) {
        if (parsed.success === true && parsed.outputFile) {
          const generatedFilePath = parsed.outputFile;
          const outputStats = fs.statSync(generatedFilePath);
          if (isHosted && outputStats.size > MAX_HOSTED_MEDIA_RESPONSE_BYTES) {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Rendered output (${outputStats.size} bytes) exceeds maximum hosted inline response size (${MAX_HOSTED_MEDIA_RESPONSE_BYTES} bytes).`,
                },
              ],
            };
          }
          const mediaBuffer = fs.readFileSync(generatedFilePath);
          const base64Data = mediaBuffer.toString('base64');
          const resolvedFormat = parsed.format || params.format || 'webm';
          const mimeType = getMimeType(resolvedFormat);

          const responseTextObject: Record<string, unknown> = { ...parsed };
          if (!isExplicitOutDir) {
            delete responseTextObject['outputFile'];
          }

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
          'stdout' in error && error.stdout ? String(error.stdout).trim() : '';
        const stderrStr =
          'stderr' in error && error.stderr ? String(error.stderr).trim() : '';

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
  await server.connect(transport);
}

runMcp().catch((err) => {
  console.error('Fatal MCP Server Error:', err);
  process.exit(1);
});
