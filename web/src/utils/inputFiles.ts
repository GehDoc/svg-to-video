import {
  inputFormatRegistry,
  MAX_COMPRESSED_BYTES,
  type InputFormatProvider,
} from '@shared/inputFormats';

export const MAX_WEB_INPUT_BYTES = 32 * 1024 * 1024; // 32 MiB text input cap

/**
 * Returns the maximum accepted raw upload byte size for a given input provider.
 */
export function getMaxInputBytesForProvider(
  provider: InputFormatProvider
): number {
  return provider.capability.isBinary
    ? MAX_COMPRESSED_BYTES
    : MAX_WEB_INPUT_BYTES;
}

/**
 * Checks whether decoded text content starts with binary ZIP/GZIP headers,
 * catching renamed binary archives dropped under text extensions.
 */
export function isMismatchedBinaryTextPayload(text: string): boolean {
  return (
    text.startsWith('PK\x03\x04') ||
    text.startsWith('\x1f\x8b') ||
    text.startsWith('\uFFFD')
  );
}

/**
 * Resolves the input format provider for a browser File using its name and MIME type.
 */
export function detectInputProviderForFile(
  file: Pick<File, 'name' | 'type'>
): InputFormatProvider | undefined {
  return inputFormatRegistry.detect({
    fileName: file.name,
    mimeType: file.type,
  });
}

/**
 * Checks whether a given File object matches any registered input format.
 */
export function isSupportedInputFile(
  file: Pick<File, 'name' | 'type'>
): boolean {
  return detectInputProviderForFile(file) !== undefined;
}

/**
 * Builds the HTML <input accept="..."> attribute value from registered input formats.
 */
export function getAcceptedInputTypes(): string {
  const tokens = new Set<string>();
  for (const cap of inputFormatRegistry.getAllCapabilities()) {
    for (const ext of cap.extensions) {
      tokens.add(ext);
    }
    for (const mime of cap.mimeTypes) {
      tokens.add(mime);
    }
  }
  return Array.from(tokens).join(',');
}

/**
 * Formats registered input format labels (e.g. "SVG and Lottie JSON") for UI messaging.
 */
export function getSupportedInputLabelsText(): string {
  const labels = inputFormatRegistry
    .getAllCapabilities()
    .map((cap) => cap.label);
  if (labels.length === 0) return 'animation';
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}
