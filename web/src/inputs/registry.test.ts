import { describe, expect, test } from 'vitest';
import { inputFormatRegistry } from '@shared/inputFormats';
import { getWebInputAdapter, webInputRegistry } from './registry';

describe('webInputRegistry parity', () => {
  test('registers a WebInputAdapter for every supportsLivePreview provider in inputFormatRegistry', () => {
    const livePreviewProviders = inputFormatRegistry
      .getAll()
      .filter((provider) => provider.capability.supportsLivePreview);

    expect(livePreviewProviders.length).toBeGreaterThanOrEqual(2);

    for (const provider of livePreviewProviders) {
      const adapter = getWebInputAdapter(provider.capability.id);
      expect(adapter).toBeDefined();
      expect(adapter?.testId).toBeTruthy();
      expect(adapter?.badgeLabel).toBeTruthy();
      expect(adapter?.MonitorViewport).toBeDefined();
      expect(typeof adapter?.SamplePreview).toBe('function');
    }

    expect(webInputRegistry.size).toBeGreaterThanOrEqual(
      livePreviewProviders.length
    );
  });
});
