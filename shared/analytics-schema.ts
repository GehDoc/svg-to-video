/**
 * Unified Analytics Telemetry Event Schemas (Umami)
 * Shared contract between Web Studio, CLI, and MCP Server.
 */

export const UMAMI_HOST_URL = 'https://cloud.umami.is';
export const UMAMI_WEBSITE_HOSTNAME = 'gehdoc.github.io';
export const UMAMI_WEBSITE_ID = '4489aba4-cf29-439e-9491-e36f2a531a63';

export type CaptureMethodType =
  'puppeteer' | 'webcodecs' | 'optimal' | 'canvas' | (string & {});

export type ConversionFailureStage =
  | 'validation'
  | 'format-check'
  | 'renderer-load'
  | 'encoder-init'
  | 'seek'
  | 'capture'
  | 'encode'
  | 'finalize'
  | 'ffmpeg'
  | 'unknown';

export interface FileLoadEventProperties {
  method?: 'file-picker' | 'drag-and-drop' | 'sample';
  inputFormat: string;
  aspectRatio: 'square' | 'landscape' | 'portrait' | 'unknown';
  hasAnimation: boolean;
  detectedDuration?: number;
  isDimensionsDetected: boolean;
  width?: number;
  height?: number;
  probeError?: boolean;
  rejectionReason?: 'path-traversal-blocked' | 'invalid-input' | (string & {});
  isHosted?: boolean;
}

export interface ConversionStartEventProperties {
  format: string;
  inputFormat: string;
  isTransparent: boolean;
  captureMethod: CaptureMethodType;
  fps: number;
  videoDurationSec: number;
  width?: number;
  height?: number;
  resolutionPreset?: string;
  scale?: number;
  isDimensionsDetected?: boolean;
}

export interface ConversionSuccessEventProperties {
  format: string;
  inputFormat: string;
  isTransparent: boolean;
  captureMethod: CaptureMethodType;
  fps: number;
  videoDurationSec: number;
  totalFrames: number;
  processDurationSec: number;
  width?: number;
  height?: number;
  resolutionPreset?: string;
  scale?: number;
}

export interface ConversionFailedEventProperties {
  error: string;
  format: string;
  inputFormat: string;
  isTransparent: boolean;
  captureMethod: CaptureMethodType;
  processDurationSec: number;
  errorStage?: ConversionFailureStage;
  failedFrame?: number;
  width?: number;
  height?: number;
  resolutionPreset?: string;
  scale?: number;
  fps?: number;
  videoDurationSec?: number;
  isDimensionsDetected?: boolean;
}

export interface ConversionCancelEventProperties {
  format: string;
  inputFormat: string;
  isTransparent: boolean;
  captureMethod: CaptureMethodType;
  processDurationSec: number;
  width?: number;
  height?: number;
  resolutionPreset?: string;
  scale?: number;
}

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
