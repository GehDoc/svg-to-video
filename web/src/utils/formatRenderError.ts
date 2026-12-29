import type { ConversionFailureStage } from '@shared/analytics-schema';
import { WorkerBootstrapError } from './encodingWorkerClient';

export interface RenderErrorContext {
  formatLabel: string;
  width: number | undefined;
  height: number | undefined;
  stage: ConversionFailureStage;
  failedFrame: number | undefined;
  totalFrames: number;
}

export interface FormattedRenderError {
  summary: string;
  detail: string | undefined;
}

function buildLocationNote(context: RenderErrorContext): string {
  const parts: string[] = [];
  if (context.width !== undefined && context.height !== undefined) {
    parts.push(`${context.width}x${context.height}`);
  }
  if (context.failedFrame !== undefined && context.totalFrames > 0) {
    parts.push(`frame ${context.failedFrame}/${context.totalFrames}`);
  }
  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function buildTechnicalDetail(error: Error): string {
  const rawMessage = error.message || 'Unknown error';
  if (error.name && error.name !== 'Error') {
    return `${error.name}: ${rawMessage}`;
  }
  return rawMessage;
}

/**
 * Translates cryptic WebCodecs / Dedicated Worker errors into actionable user guidance
 * while preserving unrecognized error messages and exposing technical details separately.
 */
export function formatRenderError(
  error: Error,
  context: RenderErrorContext
): FormattedRenderError {
  const rawMessage = error.message || 'An unexpected rendering error occurred.';
  const locationNote = buildLocationNote(context);

  if (error instanceof WorkerBootstrapError) {
    return {
      summary:
        'Error: Could not start the background encoding worker (often caused by a stale cached page after an update or a script/privacy blocker). Reload the page and try again, or disable script blockers for this site.',
      detail: buildTechnicalDetail(error),
    };
  }

  if (
    error.name === 'NotSupportedError' ||
    /the given encoding is not supported/i.test(rawMessage) ||
    /no supported (?:transparent )?video codec found/i.test(rawMessage) ||
    /encoder configuration .* is not supported/i.test(rawMessage)
  ) {
    const formatAlternative =
      context.formatLabel.toLowerCase() === 'webm'
        ? 'switching to another format (e.g., MP4 or GIF)'
        : 'switching format to WebM';
    return {
      summary: `Error: Your browser's ${context.formatLabel} encoder failed${locationNote}. High resolutions or long renders can exceed browser or GPU encoder limits. Try lowering Resolution to 1080p or 720p, ${formatAlternative}, or exporting via Chrome/Edge or the CLI.`,
      detail: buildTechnicalDetail(error),
    };
  }

  if (
    error.name === 'QuotaExceededError' ||
    /out of memory|allocation failed|array buffer allocation|exceeds safe browser/i.test(
      rawMessage
    )
  ) {
    return {
      summary: `Error: The browser ran out of memory or encoder quota while rendering ${context.formatLabel}${locationNote}. Lower Resolution, Scale, or FPS, or use the CLI/Docker for large exports.`,
      detail: buildTechnicalDetail(error),
    };
  }

  return {
    summary: `Error: ${rawMessage}`,
    detail: undefined,
  };
}
