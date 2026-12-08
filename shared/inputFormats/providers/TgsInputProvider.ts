import {
  extractInputBaseName,
  isInputBinaryData,
  type InputCapability,
  type InputData,
  type InputDetectionMeta,
  type InputFormatProvider,
  type InputProbeContext,
  type InputProbeResult,
  type InputValidationResult,
} from '../types.js';
import { isGzipBytes, toUint8Array, unpackTgs } from '../lottieContainer.js';
import { probeParsedLottie } from './LottieInputProvider.js';

export const TGS_INPUT_CAPABILITY: InputCapability = Object.freeze({
  id: 'tgs',
  label: 'TGS',
  extensions: Object.freeze(['.tgs']),
  mimeTypes: Object.freeze([
    'application/x-tgs',
    'application/gzip',
    'application/x-gzip',
  ]),
  isBinary: true,
  supportsCaptureMethod: false,
  supportsLivePreview: true,
  hasNativeFps: true,
  defaultTelemetryCaptureMethod: 'canvas',
});

export class TgsInputProvider implements InputFormatProvider {
  readonly capability: InputCapability = TGS_INPUT_CAPABILITY;

  canHandle(meta: InputDetectionMeta): boolean {
    const extMatch = Boolean(
      meta.fileName && meta.fileName.toLowerCase().trim().endsWith('.tgs')
    );
    const mime = meta.mimeType
      ? meta.mimeType.toLowerCase().split(';')[0].trim()
      : '';
    const explicitMime = mime === 'application/x-tgs';
    const gzipMime =
      mime === 'application/gzip' || mime === 'application/x-gzip';

    if (meta.contentSample !== undefined) {
      if (!isInputBinaryData(meta.contentSample)) {
        return false;
      }
      const bytes = toUint8Array(meta.contentSample);
      if (!isGzipBytes(bytes)) {
        return false;
      }
      if (extMatch || explicitMime) {
        return true;
      }
      // For generic gzip/extensionless files, verify inflated payload is valid Lottie JSON
      try {
        unpackTgs(meta.contentSample);
        return true;
      } catch {
        return false;
      }
    }

    return extMatch || explicitMime || gzipMime;
  }

  getBaseName(fileName: string): string {
    return extractInputBaseName(fileName, this.capability.extensions);
  }

  validate(
    data: InputData,
    context?: InputProbeContext
  ): InputValidationResult {
    if (!isInputBinaryData(data)) {
      return {
        valid: false,
        reason: 'TGS input must be binary GZIP data.',
      };
    }

    try {
      const { warnings } = unpackTgs(data, context?.maxPayloadBytes);
      return {
        valid: true,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    } catch (error) {
      return {
        valid: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
  }

  probe(data: InputData, context?: InputProbeContext): InputProbeResult {
    if (!isInputBinaryData(data)) {
      throw new Error('TGS input must be binary GZIP data.');
    }

    const { parsed, warnings } = unpackTgs(data, context?.maxPayloadBytes);
    return probeParsedLottie(parsed, warnings);
  }
}
