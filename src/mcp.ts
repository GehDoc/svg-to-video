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
import {
  inputFormatRegistry,
  type InputData,
} from '#shared/inputFormats/index.js';
import { detectCliInputProvider } from './inputs/index.js';
import { formatRegistry } from './formats/registry.js';
import { DEFAULT_MATTE_COLOR } from '#shared/canvasCompositing.js';
import { DEFAULT_FALLBACK_DIMENSIONS } from '#shared/dimensionUtils.js';
import {
  validateOptions,
  validateTotalFrames,
} from './utils/validateOptions.js';
import { resolveDomParserForProvider } from './utils/domParser.js';
import { flushAnalytics, trackEvent } from './utils/analytics.js';
import { pkg } from './utils/packageInfo.js';
import { McpBrowserPool } from './core/browserPool.js';
import { renderAnimation } from './core/renderPipeline.js';

const isHosted =
  process.env.MCP_HOSTED === 'true' ||
  process.env.MCP_HOSTED === '1' ||
  process.argv.includes('--hosted');

const MAX_HOSTED_PAYLOAD_BYTES = 10 * 1024 * 1024;
const MAX_LOCAL_INPUT_BYTES = 64 * 1024 * 1024;
const MAX_HOSTED_MEDIA_RESPONSE_BYTES = 50 * 1024 * 1024;
const MCP_RENDER_TIMEOUT_MS = 180_000;

const browserPool = new McpBrowserPool();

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
          'Render an animated SVG (CSS/SMIL) or Lottie (.json, .lottie, .tgs) animation (from raw content or local file path) into a high-quality video (WebM, MP4, MKV, MOV) or animated image (WebP, aPNG, GIF). Returns the saved outputFile path when outDir is provided in local mode (omitting Base64), or Base64 media in-band when outDir is omitted or in hosted mode. Use inspect_svg_animation first to detect duration, dimensions, and native FPS (if available). Specify inputContent for UTF-8 SVG/Lottie JSON input or inputFilePath for local .svg/.json/.lottie/.tgs files (svgContent / svgFilePath remain supported aliases). Pass transparent: true for WebM/MKV/MOV/WebP/aPNG/GIF transparency.',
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
                      'Output directory to preserve generated file locally (returns outputFile path in JSON without Base64). Omit to deliver Base64 media in-band via ephemeral storage.',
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
    };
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

      const fps = Number(params.fps || 60);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        controller.abort(
          new Error(`Render timed out after ${MCP_RENDER_TIMEOUT_MS}ms.`)
        );
      }, MCP_RENDER_TIMEOUT_MS);
      timeoutId.unref();

      let renderResult;
      try {
        renderResult = await renderAnimation({
          inputPath: targetInputPath,
          fps,
          outDir: renderOutDir,
          duration: params.duration,
          force: true,
          resolution: params.resolution ?? 'original',
          scale: params.scale ?? 1,
          transparent: params.transparent ?? false,
          bgColor: params.bgColor,
          hold: params.hold ?? 0,
          format: params.format,
          bitrate: params.bitrate,
          crf: params.crf,
          quality: params.quality,
          loop: params.loop,
          interfaceType: 'mcp',
          stripScripts: isHosted,
          signal: controller.signal,
          acquirePage: (sig) => browserPool.acquirePage(sig),
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const responseTextObject: Record<string, unknown> = {
        success: true,
        outputFile: renderResult.outputFile,
        duration: renderResult.duration,
        fps: renderResult.fps,
        format: renderResult.format,
        totalFrames: renderResult.totalFrames,
        resolution: renderResult.resolution,
        transparent: renderResult.transparent,
        ...(renderResult.warnings.length > 0
          ? { warnings: renderResult.warnings }
          : {}),
      };

      if (isExplicitOutDir) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(responseTextObject, null, 2),
            },
          ],
        };
      }

      const generatedFilePath = renderResult.outputFile;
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
      const mimeType = getMimeType(renderResult.format);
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
            uri: 'urn:svg-to-video:media',
            mimeType,
            blob: base64Data,
          },
        });
      }

      return {
        content: responseContentList,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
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

let shutdownPromise: Promise<void> | null = null;
function shutdownMcp(): Promise<void> {
  if (!shutdownPromise) {
    shutdownPromise = (async () => {
      await browserPool.close();
      await flushAnalytics();
    })();
  }
  return shutdownPromise;
}

server.onclose = () => {
  void shutdownMcp();
};

process.once('SIGINT', () => {
  void shutdownMcp().finally(() => process.exit(0));
});
process.once('SIGTERM', () => {
  void shutdownMcp().finally(() => process.exit(0));
});

async function runMcp(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

runMcp().catch(async (err) => {
  console.error('Fatal MCP Server Error:', err);
  await shutdownMcp();
  process.exit(1);
});
