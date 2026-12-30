/**
 * Unified Analytics Telemetry Event Schemas (Umami)
 * Shared contract between Web Studio, CLI, and MCP Server.
 */

export const UMAMI_HOST_URL = 'https://cloud.umami.is';
export const UMAMI_WEBSITE_HOSTNAME = 'gehdoc.github.io';
export const UMAMI_WEBSITE_ID = '4489aba4-cf29-439e-9491-e36f2a531a63';

export type CaptureMethodType =
  'puppeteer' | 'webcodecs' | 'optimal' | 'canvas' | (string & {});

export type EncodingMode = 'worker' | 'main-thread' | 'worker-fallback';

export type PreValidationFailureStage = 'validation' | 'unknown';
export type PostValidationFailureStage =
  | 'validation'
  | 'format-check'
  | 'renderer-load'
  | 'worker-bootstrap'
  | 'encoder-init'
  | 'finalize'
  | 'unknown';
export type FrameLoopFailureStage = 'seek' | 'capture' | 'encode' | 'ffmpeg';

export type ConversionFailureStage =
  PostValidationFailureStage | FrameLoopFailureStage;

export interface FileLoadRejectedEventProperties {
  inputFormat: string;
  aspectRatio: 'unknown';
  hasAnimation: false;
  isDimensionsDetected: false;
  rejectionReason: 'path-traversal-blocked' | 'invalid-input' | (string & {});
  isHosted?: boolean;
}

export interface FileLoadProbeErrorEventProperties {
  method: 'file-picker' | 'drag-and-drop' | 'sample';
  inputFormat: string;
  aspectRatio: 'unknown';
  hasAnimation: boolean;
  detectedDuration: number;
  isDimensionsDetected: false;
  probeError: true;
}

export interface FileLoadProbedEventProperties {
  method?: 'file-picker' | 'drag-and-drop' | 'sample';
  inputFormat: string;
  aspectRatio: 'square' | 'landscape' | 'portrait' | 'unknown';
  hasAnimation: boolean;
  detectedDuration: number;
  isDimensionsDetected: boolean;
  width: number;
  height: number;
  isHosted?: boolean;
}

export type FileLoadEventProperties =
  | FileLoadRejectedEventProperties
  | FileLoadProbeErrorEventProperties
  | FileLoadProbedEventProperties;

export interface ConversionBaseEventProperties {
  format: string;
  inputFormat: string;
  isTransparent: boolean;
  captureMethod: CaptureMethodType;
  fps: number;
  videoDurationSec: number;
  resolutionPreset: string;
  scale: number;
  quality?: string;
  encodingMode?: EncodingMode;
}

export interface ConversionResolvedDimensions {
  width: number;
  height: number;
  isDimensionsDetected: boolean;
}

export type ConversionStartEventProperties = ConversionBaseEventProperties &
  ConversionResolvedDimensions;

export interface ConversionSuccessEventProperties
  extends ConversionBaseEventProperties, ConversionResolvedDimensions {
  totalFrames: number;
  processDurationSec: number;
}

interface ConversionFailedBaseProperties extends ConversionBaseEventProperties {
  error: string;
  errorName?: string;
  processDurationSec: number;
}

export interface ConversionPreDimensionFailedEventProperties extends ConversionFailedBaseProperties {
  errorStage: PreValidationFailureStage;
}

export interface ConversionResolvedFailedEventProperties
  extends ConversionFailedBaseProperties, ConversionResolvedDimensions {
  errorStage: PostValidationFailureStage;
}

export interface ConversionFrameFailedEventProperties
  extends ConversionFailedBaseProperties, ConversionResolvedDimensions {
  errorStage: FrameLoopFailureStage;
  failedFrame: number;
}

export type ConversionFailedEventProperties =
  | ConversionPreDimensionFailedEventProperties
  | ConversionResolvedFailedEventProperties
  | ConversionFrameFailedEventProperties;

export interface ConversionPreDimensionCancelEventProperties extends ConversionBaseEventProperties {
  processDurationSec: number;
}

export interface ConversionResolvedCancelEventProperties
  extends ConversionBaseEventProperties, ConversionResolvedDimensions {
  processDurationSec: number;
}

export type ConversionCancelEventProperties =
  | ConversionPreDimensionCancelEventProperties
  | ConversionResolvedCancelEventProperties;

export interface ClickSponsorEventProperties {
  location:
    'header' | 'dropdown' | 'success-view' | 'mobile-drawer' | 'seo-content';
}

export interface CopyDataUrlEventProperties {
  success: boolean;
  format?: string;
  inputFormat: string;
  isTransparent?: boolean;
}

export interface DownloadResultEventProperties {
  format?: string;
  inputFormat: string;
  isTransparent?: boolean;
}

export interface BackToStudioEventProperties {
  format?: string;
  isTransparent?: boolean;
}

export interface ClickHomeEventProperties {
  location: 'header' | 'config-source';
}

export interface ClickStarEventProperties {
  location?: 'header' | 'mobile-drawer' | 'seo-content' | 'success-view';
}

export interface OpenSamplesEventProperties {
  location: 'config-source';
}

export type EmptyEventProperties = Record<string, never> | void;

export interface AnalyticsEventMap {
  'file-load': FileLoadEventProperties;
  'conversion-start': ConversionStartEventProperties;
  'conversion-success': ConversionSuccessEventProperties;
  'conversion-failed': ConversionFailedEventProperties;
  'conversion-cancel': ConversionCancelEventProperties;
  'click-sponsor': ClickSponsorEventProperties;
  'copy-data-url': CopyDataUrlEventProperties;
  'download-result': DownloadResultEventProperties;
  'back-to-studio': BackToStudioEventProperties;
  'click-home': ClickHomeEventProperties;
  'open-samples': OpenSamplesEventProperties;
  'click-star'?: ClickStarEventProperties;
  'click-issue-report'?: EmptyEventProperties;
  'click-source-code'?: EmptyEventProperties;
}

export type AnalyticsEventName = keyof AnalyticsEventMap;
