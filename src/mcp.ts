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
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { JSDOM } from 'jsdom';
import {
  inputFormatRegistry,
  type InputData,
} from '#shared/inputFormats/index.js';
import { detectCliInputProvider } from './inputs/index.js';
import { formatRegistry } from './formats/registry.js';
import { isLoggerJsonOutput } from './utils/logger.js';
import { trackEvent } from './utils/analytics.js';
import { pkg } from './utils/packageInfo.js';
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
          'Render an animated SVG (CSS/SMIL) or Lottie (.json, .lottie, .tgs) animation (from raw content or local file path) into a high-quality video (MP4, WebM, MKV, MOV) or animated image (aPNG, GIF) with Base64 media delivery. Use inspect_svg_animation first to detect duration, dimensions, and native FPS (if available). Specify inputContent for UTF-8 SVG/Lottie JSON input or inputFilePath for local .svg/.json/.lottie/.tgs files (svgContent / svgFilePath remain supported aliases). Pass transparent: true for WebM/MKV/MOV/GIF/aPNG transparency.',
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
              enum: ['mp4', 'webm', 'gif', 'apng', 'mkv', 'mov'],
              description:
                'Output media format. Defaults to webm if transparent is true, otherwise mp4.',
            },
            transparent: {
              type: 'boolean',
              description:
                'Render with full alpha-channel transparency (supported for webm, mkv, mov, gif, apng).',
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
              description:
                'Background color hex code (e.g. #ffffff). When transparent is true, acts as a keying/matting color for formats requiring color keying (e.g. gif).',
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
                'Quality level (1-100) for animated exports (GIF palette generation max colors, APNG compression). Optional; defaults to max quality (100) if omitted.',
            },
            loop: {
              oneOf: [
                {
                  type: 'integer',
                  minimum: -1,
                  maximum: 65535,
                  description:
                    'Loop count for animated formats (GIF, aPNG). 0 = infinite loop (default), 1 or -1 = play once, N = loop count.',
                },
                {
                  type: 'boolean',
                  description:
                    'Enable or disable looping for animated formats. true = infinite loop, false = play once.',
                },
              ],
              description:
                'Loop control for animated formats (GIF, aPNG). Accepts an integer loop count (0 = infinite [default], 1 or -1 = play once, N = loop count) or boolean (false = play once, true = infinite).',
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
        if (
          !fs.existsSync(inputFilePath) ||
          !fs.statSync(inputFilePath).isFile()
        ) {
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

      const dom = new JSDOM('');
      const probeContext = {
        domParser: dom.window.DOMParser,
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
      (params.outDir !== undefined && typeof params.outDir !== 'string')
    ) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'inputFilePath/svgFilePath, inputContent/svgContent, and outDir must be strings.',
          },
        ],
      };
    }
    const inputFilePath = rawFilePath as string | undefined;
    const inputContent = rawContent as string | undefined;
    const explicitOutDir = params.outDir as string | undefined;

    if (isHosted && (inputFilePath || explicitOutDir)) {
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

    let tempWorkDir: string | null = null;
    let targetInputPath = inputFilePath;

    try {
      if (!targetInputPath && inputContent) {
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
        const dom = new JSDOM('');
        const validation = provider.validate(inputContent, {
          domParser: dom.window.DOMParser,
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

      if (
        !targetInputPath ||
        !fs.existsSync(targetInputPath) ||
        !fs.statSync(targetInputPath).isFile()
      ) {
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

      const rawOutput = execFileSync(command, cliArgs, {
        encoding: 'utf-8',
        cwd: process.cwd(),
        env: {
          ...process.env,
          SVG_TO_VIDEO_INTERFACE: 'mcp',
        },
      });

      const parsed: unknown = JSON.parse(rawOutput.trim());
      if (isLoggerJsonOutput(parsed)) {
        if (parsed.success === true && parsed.outputFile) {
          const generatedFilePath = parsed.outputFile;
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
