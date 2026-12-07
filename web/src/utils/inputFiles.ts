import {
  inputFormatRegistry,
  type InputFormatProvider,
} from '@shared/inputFormats';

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
