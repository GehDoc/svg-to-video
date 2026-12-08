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
import {
  isZipBytes,
  toUint8Array,
  unpackDotLottie,
} from '../lottieContainer.js';
import { probeParsedLottie } from './LottieInputProvider.js';

export const DOTLOTTIE_INPUT_CAPABILITY: InputCapability = Object.freeze({
  id: 'dotlottie',
  label: 'dotLottie',
  extensions: Object.freeze(['.lottie']),
  mimeTypes: Object.freeze([
    'application/x-dotlottie',
    'application/zip',
    'application/x-zip-compressed',
  ]),
  isBinary: true,
  supportsCaptureMethod: false,
  supportsLivePreview: true,
  hasNativeFps: true,
  defaultTelemetryCaptureMethod: 'canvas',
});

export class DotLottieInputProvider implements InputFormatProvider {
  readonly capability: InputCapability = DOTLOTTIE_INPUT_CAPABILITY;

  canHandle(meta: InputDetectionMeta): boolean {
    const extMatch = Boolean(
      meta.fileName && meta.fileName.toLowerCase().trim().endsWith('.lottie')
    );
    const mime = meta.mimeType
      ? meta.mimeType.toLowerCase().split(';')[0].trim()
      : '';
    const explicitMime = mime === 'application/x-dotlottie';
    const zipMime =
      mime === 'application/zip' || mime === 'application/x-zip-compressed';

    if (meta.contentSample !== undefined) {
      if (!isInputBinaryData(meta.contentSample)) {
        return false;
      }
      const bytes = toUint8Array(meta.contentSample);
      if (!isZipBytes(bytes)) {
        return false;
      }
      if (extMatch || explicitMime) {
        return true;
      }
      // For ambiguous/extensionless ZIP samples, inspect whether it unpacks as dotLottie
      try {
        unpackDotLottie(meta.contentSample, { inlineAssets: false });
        return true;
      } catch {
        return false;
      }
    }

    return extMatch || explicitMime || zipMime;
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
        reason: 'dotLottie input must be binary ZIP data.',
      };
    }

    try {
      const { warnings } = unpackDotLottie(data, {
        inlineAssets: false,
        maxPayloadBytes: context?.maxPayloadBytes,
      });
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
      throw new Error('dotLottie input must be binary ZIP data.');
    }

    const { parsed, warnings } = unpackDotLottie(data, {
      inlineAssets: false,
      maxPayloadBytes: context?.maxPayloadBytes,
    });
    return probeParsedLottie(parsed, warnings);
  }
}
