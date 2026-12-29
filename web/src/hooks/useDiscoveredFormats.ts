import { useState, useEffect, useRef } from 'react';
import {
  discoverFormats,
  type DiscoveredVideoFormat,
} from '../utils/discoverFormats';
import {
  DEFAULT_VIDEO_QUALITY_PRESET,
  resolveVideoQuality,
  type VideoQualityPreset,
} from '../utils/encoders/types';

const REPROBE_DEBOUNCE_MS = 150;

/** Probes Web Studio format and runtime alpha capabilities for the target resolution, quality, and FPS. */
export function useDiscoveredFormats(
  resolution?: { width: number; height: number } | null,
  enabled = true,
  quality: VideoQualityPreset = DEFAULT_VIDEO_QUALITY_PRESET,
  frameRate?: number
): DiscoveredVideoFormat[] {
  const [formats, setFormats] = useState<DiscoveredVideoFormat[]>([]);
  const width = resolution?.width;
  const height = resolution?.height;
  const resolvedQuality = resolveVideoQuality(quality);
  const validFrameRate =
    frameRate !== undefined && Number.isFinite(frameRate) && frameRate > 0
      ? frameRate
      : undefined;
  const hasProbedOnceRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let ignore = false;
    const probe =
      width && height && width > 0 && height > 0
        ? {
            width,
            height,
            quality: resolvedQuality,
            ...(validFrameRate !== undefined
              ? { frameRate: validFrameRate }
              : {}),
          }
        : {
            width: 1920,
            height: 1080,
            quality: resolvedQuality,
            ...(validFrameRate !== undefined
              ? { frameRate: validFrameRate }
              : {}),
          };

    const runProbe = () => {
      discoverFormats(probe).then((discovered) => {
        if (!ignore) {
          setFormats(discovered);
        }
      });
    };

    if (!hasProbedOnceRef.current) {
      hasProbedOnceRef.current = true;
      runProbe();
      return () => {
        ignore = true;
      };
    }

    const timerId = setTimeout(runProbe, REPROBE_DEBOUNCE_MS);
    return () => {
      ignore = true;
      clearTimeout(timerId);
    };
  }, [enabled, width, height, resolvedQuality, validFrameRate]);

  return formats;
}
