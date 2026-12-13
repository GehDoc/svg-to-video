import { useState, useEffect } from 'react';
import {
  discoverFormats,
  type DiscoveredVideoFormat,
} from '../utils/discoverFormats';

/** Probes Web Studio format and runtime alpha capabilities for the target resolution. */
export function useDiscoveredFormats(
  resolution?: { width: number; height: number } | null,
  enabled = true
): DiscoveredVideoFormat[] {
  const [formats, setFormats] = useState<DiscoveredVideoFormat[]>([]);
  const width = resolution?.width;
  const height = resolution?.height;

  useEffect(() => {
    if (!enabled) return;
    let ignore = false;
    const targetRes =
      width && height && width > 0 && height > 0
        ? { width, height }
        : undefined;
    discoverFormats(targetRes).then((discovered) => {
      if (!ignore) {
        setFormats(discovered);
      }
    });
    return () => {
      ignore = true;
    };
  }, [enabled, width, height]);

  return formats;
}
