import type { InputFormatProvider } from '#shared/inputFormats/index.js';

let cachedDomParserPromise: Promise<typeof DOMParser> | undefined;

/**
 * Lazily imports `jsdom` once and caches the `DOMParser` constructor across CLI/MCP calls.
 */
export function getDomParser(): Promise<typeof DOMParser> {
  if (!cachedDomParserPromise) {
    cachedDomParserPromise = import('jsdom').then(
      ({ JSDOM }) => new JSDOM('').window.DOMParser
    );
  }
  return cachedDomParserPromise;
}

/**
 * Resolves a lazy `DOMParser` only when the detected input provider requires DOM parsing.
 */
export async function resolveDomParserForProvider(
  provider: Pick<InputFormatProvider, 'capability'>
): Promise<typeof DOMParser | undefined> {
  return provider.capability.supportsCaptureMethod ? getDomParser() : undefined;
}
