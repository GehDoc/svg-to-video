import type { InputSource } from '@shared/inputFormats';
import type { RenderSettings } from '../hooks/useRenderer';
import type { DiscoveredVideoFormat } from '../utils/discoverFormats';
import {
  DEFAULT_VIDEO_QUALITY_PRESET,
  type EncoderOptions,
} from '../utils/encoders/types';

export function makeEncoderOptions(
  overrides: Partial<EncoderOptions> = {}
): EncoderOptions {
  return {
    width: 120,
    height: 80,
    fps: 30,
    duration: 1,
    isTransparent: false,
    format: 'webm',
    mimeType: 'video/webm',
    quality: DEFAULT_VIDEO_QUALITY_PRESET,
    sourceLabel: 'SVG',
    ...overrides,
  };
}

export function makeDiscoveredFormat(
  overrides: Partial<DiscoveredVideoFormat> = {}
): DiscoveredVideoFormat {
  const id = overrides.id ?? 'fmt-alpha';
  return {
    id,
    label: id.toUpperCase(),
    extension: `.${id}`,
    mimeType: 'application/octet-stream',
    supportsAlpha: true,
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
    isSupported: true,
    ...overrides,
  };
}

export function makeRenderSettings(
  overrides: Partial<RenderSettings> = {}
): RenderSettings {
  return {
    duration: 1,
    fps: 10,
    preset: 'original',
    scale: 1,
    backgroundColor: '#ffffff',
    format: 'mp4',
    quality: DEFAULT_VIDEO_QUALITY_PRESET,
    isTransparent: false,
    captureMethod: 'optimal',
    hold: 0,
    ...overrides,
  };
}

export function makeSvgSource(
  overrides: Partial<InputSource> = {}
): InputSource {
  return {
    formatId: 'svg',
    data: '<svg></svg>',
    fileName: 'animation.svg',
    ...overrides,
  };
}

export function makeTestFile(
  content = '<svg><rect /></svg>',
  fileName = 'test.svg',
  type = 'image/svg+xml'
): File {
  return new File([content], fileName, { type });
}

export function makeSafariDiscoveredFormats(): DiscoveredVideoFormat[] {
  return [
    makeDiscoveredFormat({
      id: 'mp4',
      label: 'MP4',
      extension: '.mp4',
      mimeType: 'video/mp4',
      supportsAlpha: false,
      isSupported: true,
    }),
    makeDiscoveredFormat({
      id: 'webm',
      label: 'WebM',
      extension: '.webm',
      mimeType: 'video/webm',
      supportsAlpha: false,
      isSupported: false,
    }),
    makeDiscoveredFormat({
      id: 'mkv',
      label: 'MKV',
      extension: '.mkv',
      mimeType: 'video/x-matroska',
      supportsAlpha: false,
      isSupported: true,
    }),
    makeDiscoveredFormat({
      id: 'mov',
      label: 'MOV',
      extension: '.mov',
      mimeType: 'video/quicktime',
      supportsAlpha: false,
      isSupported: true,
    }),
    makeDiscoveredFormat({
      id: 'webp',
      label: 'WebP',
      extension: '.webp',
      mimeType: 'image/webp',
      supportsAlpha: true,
      supportsLoop: true,
      isSupported: false,
    }),
    makeDiscoveredFormat({
      id: 'apng',
      label: 'aPNG',
      extension: '.png',
      mimeType: 'image/png',
      supportsAlpha: true,
      supportsLoop: true,
      isSupported: true,
    }),
    makeDiscoveredFormat({
      id: 'gif',
      label: 'GIF',
      extension: '.gif',
      mimeType: 'image/gif',
      supportsAlpha: true,
      supportsLoop: true,
      needsColorKeying: true,
      isSupported: true,
    }),
  ];
}
