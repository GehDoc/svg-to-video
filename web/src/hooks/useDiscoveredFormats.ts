import { useState, useEffect, useRef } from 'react';
import {
  discoverFormats,
  type DiscoveredVideoFormat,
} from '../utils/discoverFormats';
import {
  resolveVideoQuality,
  type VideoQualityPreset,
} from '../utils/encoders/types';

const REPROBE_DEBOUNCE_MS = 150;

/** Probes Web Studio format and runtime alpha capabilities for the target resolution, quality, and FPS. */
export function useDiscoveredFormats(
  resolution: { width: number; height: number },
  enabled: boolean,
  quality: VideoQualityPreset,
  frameRate: number
): DiscoveredVideoFormat[] {
  const [formats, setFormats] = useState<DiscoveredVideoFormat[]>([]);
  const width = resolution.width;
  const height = resolution.height;
  const resolvedQuality = resolveVideoQuality(quality);
  const validDimensions =
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    width > 0 &&
    height > 0;
  const validFrameRate = Number.isFinite(frameRate) && frameRate > 0;
  const hasProbedOnceRef = useRef(false);

  useEffect(() => {
    if (!enabled || !validDimensions || !validFrameRate) return;
    let ignore = false;
    const probe = {
      width,
      height,
      quality: resolvedQuality,
      frameRate,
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
  }, [
    enabled,
    validDimensions,
    validFrameRate,
    width,
    height,
    resolvedQuality,
    frameRate,
  ]);

  return formats;
}
