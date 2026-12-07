import {
  analyzeSvgAnimation,
  calculateAspectRatio,
  parseSvgDimensions,
} from '../../analyzeSvgAnimation.js';
import {
  extractInputBaseName,
  getInputByteLength,
  type InputCapability,
  type InputData,
  type InputDetectionMeta,
  type InputFormatProvider,
  type InputProbeContext,
  type InputProbeResult,
  type InputValidationResult,
} from '../types.js';

export const SVG_INPUT_CAPABILITY: InputCapability = Object.freeze({
  id: 'svg',
  label: 'SVG',
  extensions: Object.freeze(['.svg']),
  mimeTypes: Object.freeze(['image/svg+xml']),
  isBinary: false,
  supportsCaptureMethod: true,
  supportsLivePreview: true,
  hasNativeFps: false,
});

function resolveDomParser(context?: InputProbeContext): typeof DOMParser {
  const Parser =
    context?.domParser ||
    (typeof DOMParser !== 'undefined' ? DOMParser : undefined);
  if (!Parser) {
    throw new Error(
      'DOMParser is not available. Provide it via context.domParser.'
    );
  }
  return Parser;
}

function hasInlineEventHandlers(doc: Document): boolean {
  const elements = doc.getElementsByTagName('*');
  for (let i = 0; i < elements.length; i++) {
    const attrs = elements[i].attributes;
    for (let j = 0; j < attrs.length; j++) {
      if (/^on[a-z]/i.test(attrs[j].name)) {
        return true;
      }
    }
  }
  return false;
}

export class SvgInputProvider implements InputFormatProvider {
  readonly capability: InputCapability = SVG_INPUT_CAPABILITY;

  canHandle(meta: InputDetectionMeta): boolean {
    const hasSvgExt = Boolean(
      meta.fileName && meta.fileName.toLowerCase().trim().endsWith('.svg')
    );
    const hasSvgMime = Boolean(
      meta.mimeType &&
      meta.mimeType.toLowerCase().split(';')[0].trim() === 'image/svg+xml'
    );

    if (meta.contentSample !== undefined) {
      if (typeof meta.contentSample !== 'string') {
        return false;
      }
      const trimmed = meta.contentSample.trim();
      if (!trimmed) return false;
      if (/<svg[\s>/]/i.test(trimmed)) return true;
      return (
        (hasSvgExt || hasSvgMime) &&
        /^(?:<\?xml|<!DOCTYPE\s+svg|<!--)/i.test(trimmed)
      );
    }

    return hasSvgExt || hasSvgMime;
  }

  getBaseName(fileName: string): string {
    return extractInputBaseName(fileName, this.capability.extensions);
  }

  validate(
    data: InputData,
    context?: InputProbeContext
  ): InputValidationResult {
    if (typeof data !== 'string') {
      return {
        valid: false,
        reason: 'SVG input must be UTF-8 text, received binary data.',
      };
    }

    if (data.trim().length === 0) {
      return {
        valid: false,
        reason: 'SVG content is empty.',
      };
    }

    if (context?.maxPayloadBytes !== undefined) {
      const byteLength = getInputByteLength(data);
      if (byteLength > context.maxPayloadBytes) {
        return {
          valid: false,
          reason: `SVG payload (${byteLength} bytes) exceeds maximum allowed size (${context.maxPayloadBytes} bytes).`,
        };
      }
    }

    const Parser = resolveDomParser(context);
    const parser = new Parser();
    const doc = parser.parseFromString(data, 'image/svg+xml');

    const hasParseError =
      doc.getElementsByTagName('parsererror').length > 0 ||
      Boolean(doc.querySelector('parsererror'));
    if (hasParseError) {
      return {
        valid: false,
        reason: 'Invalid SVG XML syntax.',
      };
    }

    const rootTag = (
      doc.documentElement?.localName ??
      doc.documentElement?.tagName ??
      ''
    ).toLowerCase();
    if (rootTag !== 'svg') {
      return {
        valid: false,
        reason: 'Invalid SVG content: root element must be <svg>.',
      };
    }

    const warnings: string[] = [];
    if (doc.getElementsByTagName('script').length > 0) {
      warnings.push(
        'SVG contains <script> elements which are stripped during high-fidelity capture.'
      );
    }
    if (hasInlineEventHandlers(doc)) {
      warnings.push('SVG contains inline event handler attributes.');
    }

    return {
      valid: true,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  probe(data: InputData, context?: InputProbeContext): InputProbeResult {
    const validation = this.validate(data, context);
    if (!validation.valid || typeof data !== 'string') {
      throw new Error(validation.reason || 'Invalid SVG content');
    }

    const { width, height, isDimensionsDetected } = parseSvgDimensions(
      data,
      context?.domParser
    );
    const duration = analyzeSvgAnimation(data, context?.domParser);
    const aspectRatio = calculateAspectRatio(
      width,
      height,
      isDimensionsDetected
    );
    const hasAnimation = duration !== undefined && duration > 0;

    return {
      width,
      height,
      isDimensionsDetected,
      duration,
      hasAnimation,
      aspectRatio,
      ...(validation.warnings ? { warnings: validation.warnings } : {}),
      metadata: {
        hasStyles: data.includes('<style>'),
      },
    };
  }
}
