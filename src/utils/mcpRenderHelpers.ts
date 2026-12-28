import fs from 'node:fs';
import { constants as bufferConstants } from 'node:buffer';
import path from 'node:path';
import { inputFormatRegistry } from '#shared/inputFormats/index.js';
import { resolveDomParserForProvider } from './domParser.js';
import { isLoggerJsonOutput } from './logger.js';

export const MAX_HOSTED_PAYLOAD_BYTES = 10 * 1024 * 1024;
export const MAX_LOCAL_INPUT_BYTES = 64 * 1024 * 1024;

export const INLINE_ARCHIVE_HINT =
  'Binary .lottie (ZIP) and .tgs (gzip) archives cannot be passed inline to inputContent. Pass the file path via inputFilePath in local mode, or decompress/extract the inner Lottie JSON string first (e.g. `gzip -dc sticker.tgs` or extract `animations/*.json` / `a/*.json` from `.lottie`) before passing UTF-8 JSON to inputContent.';

export type McpToolResponseContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | {
      type: 'resource';
      resource: { uri: string; mimeType: string; blob: string };
    };

export interface McpToolResult {
  [key: string]: unknown;
  isError?: boolean;
  content: McpToolResponseContentBlock[];
}

export type PreparedRenderInput =
  | { ok: true; kind: 'file'; filePath: string }
  | { ok: true; kind: 'inline'; content: string; ext: string }
  | { ok: false; response: McpToolResult };

export function mcpTextError(text: string): McpToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text }],
  };
}

export function combineAbortSignals(
  primary: AbortSignal,
  secondary?: AbortSignal
): AbortSignal {
  return secondary ? AbortSignal.any([primary, secondary]) : primary;
}

export function statIfExists(filePath: string): fs.Stats | null {
  try {
    return fs.statSync(filePath);
  } catch {
    return null;
  }
}

export function isInlineBinaryArchive(content: string): boolean {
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

export function detectInlineInputProvider(content: string) {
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

export function validateFilePathInput(
  filePath: string | undefined,
  maxBytes: number = MAX_LOCAL_INPUT_BYTES
): McpToolResult | null {
  const stats = filePath ? statIfExists(filePath) : null;
  if (!stats || !stats.isFile()) {
    return mcpTextError(
      `Input file not found or not a regular file: ${filePath || 'N/A'}`
    );
  }
  if (stats.size > maxBytes) {
    return mcpTextError(
      `Input file exceeds maximum supported size (${maxBytes} bytes): ${filePath}`
    );
  }
  return null;
}

/**
 * Validates inline or file-based `render_svg_to_video` input before acquiring
 * a concurrency slot or allocating temporary directories.
 */
export async function prepareRenderInput(options: {
  inputFilePath: string | undefined;
  inputContent: string | undefined;
  isHosted: boolean;
}): Promise<PreparedRenderInput> {
  const { inputFilePath, inputContent, isHosted } = options;

  if (!inputFilePath && inputContent) {
    const inlineLimit = isHosted
      ? MAX_HOSTED_PAYLOAD_BYTES
      : MAX_LOCAL_INPUT_BYTES;
    const inlineBytes = Buffer.byteLength(inputContent, 'utf-8');
    if (inlineBytes > inlineLimit) {
      return {
        ok: false,
        response: mcpTextError(
          `Inline inputContent (${inlineBytes} bytes) exceeds maximum allowed payload size (${inlineLimit} bytes).`
        ),
      };
    }

    const provider = detectInlineInputProvider(inputContent);
    if (!provider) {
      return {
        ok: false,
        response: mcpTextError(
          isInlineBinaryArchive(inputContent)
            ? INLINE_ARCHIVE_HINT
            : 'No input format provider available for raw content.'
        ),
      };
    }

    const domParser = await resolveDomParserForProvider(provider);
    const validation = provider.validate(inputContent, {
      ...(domParser ? { domParser } : {}),
      ...(isHosted ? { maxPayloadBytes: MAX_HOSTED_PAYLOAD_BYTES } : {}),
    });
    if (!validation.valid) {
      return {
        ok: false,
        response: mcpTextError(validation.reason || 'Invalid animation input.'),
      };
    }

    return {
      ok: true,
      kind: 'inline',
      content: inputContent,
      ext: provider.capability.extensions[0] || '.svg',
    };
  }

  const fileError = validateFilePathInput(inputFilePath);
  if (fileError) {
    return { ok: false, response: fileError };
  }

  return { ok: true, kind: 'file', filePath: inputFilePath! };
}

export interface BuildRenderCliArgsOptions {
  cliIndexPath: string;
  tsxCliPath: string | null;
  inputPath: string;
  outDir: string;
  fps: number | undefined;
  duration: number | undefined;
  format: string | undefined;
  transparent: boolean | undefined;
  resolution: string | undefined;
  scale: number | undefined;
  bgColor: string | undefined;
  hold: number | undefined;
  bitrate: string | undefined;
  crf: number | undefined;
  quality: number | undefined;
  loop: number | boolean | undefined;
  isHosted: boolean;
  allowScripts: boolean | undefined;
}

export function buildRenderCliArgs(
  options: BuildRenderCliArgsOptions
): string[] {
  const fps = String(options.fps || 60);
  const resolvedInputPath = path.resolve(options.inputPath);
  const resolvedOutDir = path.resolve(options.outDir);

  const cliArgs: string[] =
    options.cliIndexPath.endsWith('.ts') && options.tsxCliPath
      ? [
          options.tsxCliPath,
          options.cliIndexPath,
          resolvedInputPath,
          fps,
          resolvedOutDir,
          '--json',
          '--force',
        ]
      : [
          options.cliIndexPath,
          resolvedInputPath,
          fps,
          resolvedOutDir,
          '--json',
          '--force',
        ];

  if (options.duration) {
    cliArgs.push('-d', String(options.duration));
  }
  if (options.format) {
    cliArgs.push('--format', options.format);
  }
  if (options.transparent) {
    cliArgs.push('--transparent');
  }
  if (options.resolution) {
    cliArgs.push('--resolution', options.resolution);
  }
  if (options.scale) {
    cliArgs.push('--scale', String(options.scale));
  }
  if (options.bgColor) {
    cliArgs.push('--bg-color', options.bgColor);
  }
  if (options.hold) {
    cliArgs.push('-h', String(options.hold));
  }
  if (options.bitrate) {
    cliArgs.push('--bitrate', options.bitrate);
  }
  if (options.crf !== undefined) {
    cliArgs.push('--crf', String(options.crf));
  }
  if (options.quality !== undefined) {
    cliArgs.push('--quality', String(options.quality));
  }
  if (options.loop !== undefined) {
    if (options.loop === false) {
      cliArgs.push('--no-loop');
    } else if (options.loop !== true) {
      cliArgs.push('--loop', String(options.loop));
    }
  }
  if (!options.isHosted && options.allowScripts === true) {
    cliArgs.push('--allow-scripts');
  }

  return cliArgs;
}

export function buildRenderSuccessResponse(options: {
  rawOutput: string;
  isExplicitOutDir: boolean;
  isHosted: boolean;
  hostedMaxResponseBytes: number | null;
  fallbackFormat: string | undefined;
  getMimeType: (format: string) => string;
}): McpToolResult {
  const {
    rawOutput,
    isExplicitOutDir,
    isHosted,
    hostedMaxResponseBytes,
    fallbackFormat,
    getMimeType,
  } = options;

  const parsed: unknown = JSON.parse(rawOutput.trim());
  if (!isLoggerJsonOutput(parsed)) {
    return mcpTextError('CLI returned unexpected output format.');
  }

  if (parsed.success !== true || !parsed.outputFile) {
    const errorMsg =
      'error' in parsed && typeof parsed.error === 'string'
        ? parsed.error
        : 'Conversion failed';
    return mcpTextError(errorMsg);
  }

  const generatedFilePath = parsed.outputFile;
  const outputStats = statIfExists(generatedFilePath);
  if (!outputStats || !outputStats.isFile()) {
    return mcpTextError(
      isHosted
        ? 'Rendered output file not found or not a regular file.'
        : `Rendered output file not found or not a regular file: ${generatedFilePath}`
    );
  }

  if (isExplicitOutDir) {
    return {
      content: [{ type: 'text', text: JSON.stringify(parsed, null, 2) }],
    };
  }

  if (
    isHosted &&
    hostedMaxResponseBytes !== null &&
    outputStats.size > hostedMaxResponseBytes
  ) {
    return mcpTextError(
      `Rendered output (${outputStats.size} bytes) exceeds maximum hosted inline response size (${hostedMaxResponseBytes} bytes). Reduce duration/resolution, use a more compact format such as webm/mp4, or set MCP_HOSTED_MAX_RESPONSE_BYTES (0 to disable).`
    );
  }

  const projectedBase64Chars = Math.ceil(outputStats.size / 3) * 4;
  if (projectedBase64Chars + 4096 > bufferConstants.MAX_STRING_LENGTH) {
    return mcpTextError(
      `Rendered output (${outputStats.size} bytes) exceeds maximum inline Node.js Base64/JSON string capacity. Reduce duration/resolution or use a more compact format such as webm/mp4.`
    );
  }

  const mediaBuffer = fs.readFileSync(generatedFilePath);
  const base64Data = mediaBuffer.toString('base64');
  const resolvedFormat = parsed.format || fallbackFormat || 'webm';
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
        uri: 'urn:svg-to-video:media',
        mimeType,
        blob: base64Data,
      },
    });
  }

  return { content: responseContentList };
}

export function formatCliExecutionError(error: unknown): string {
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
  return errorMsg;
}
