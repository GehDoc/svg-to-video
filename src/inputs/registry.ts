import {
  inputFormatRegistry,
  MAX_COMPRESSED_BYTES,
  type InputData,
  type InputFormatProvider,
} from '#shared/inputFormats/index.js';
import type { CLIRendererStrategy } from './types.js';
import { SvgCLIStrategy } from './SvgCLIStrategy.js';
import { LottieCLIStrategy } from './LottieCLIStrategy.js';

/**
 * Detects an input format provider from a filename and raw file buffer.
 * Uses extension first, falling back to magic-byte / UTF-8 head sniffing
 * only when the extension is missing or unrecognized.
 */
export function detectCliInputProvider(
  inputPath: string,
  rawBuffer: Buffer
): InputFormatProvider | undefined {
  const byExtension = inputFormatRegistry.detect({ fileName: inputPath });
  if (byExtension) {
    return byExtension;
  }

  const isGzip =
    rawBuffer.length >= 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b;
  const isZip =
    rawBuffer.length >= 2 && rawBuffer[0] === 0x50 && rawBuffer[1] === 0x4b;

  const slice =
    isGzip || isZip ? rawBuffer.subarray(0, MAX_COMPRESSED_BYTES) : rawBuffer;
  const contentSample: InputData =
    isGzip || isZip
      ? new Uint8Array(slice.buffer, slice.byteOffset, slice.byteLength)
      : rawBuffer.toString('utf-8');

  return inputFormatRegistry.detect({ fileName: inputPath, contentSample });
}

export class CLIInputStrategyRegistry {
  private readonly strategies = new Map<string, CLIRendererStrategy>();

  constructor() {
    this.registerDefaults();
  }

  register(strategy: CLIRendererStrategy): this {
    const key = strategy.formatId.toLowerCase().trim();
    if (!key) {
      throw new Error('CLIRendererStrategy formatId must not be empty.');
    }
    this.strategies.set(key, strategy);
    return this;
  }

  get(formatId: string): CLIRendererStrategy | undefined {
    const key = formatId.toLowerCase().trim();
    return key ? this.strategies.get(key) : undefined;
  }

  private registerDefaults(): void {
    this.register(new SvgCLIStrategy())
      .register(new LottieCLIStrategy('lottie-json'))
      .register(new LottieCLIStrategy('dotlottie'))
      .register(new LottieCLIStrategy('tgs'));
  }
}

export const cliInputStrategyRegistry = new CLIInputStrategyRegistry();
