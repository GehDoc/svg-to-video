import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { Providers } from './Providers';
import { unregisterLegacyCoiServiceWorkers } from '../utils/legacyServiceWorkerCleanup';

function createMockRegistration(
  state: 'active' | 'waiting' | 'installing',
  scriptURL: string,
  options: {
    scope?: string;
    unregisterResult?: boolean;
    rejectUnregister?: boolean;
  } = {}
): ServiceWorkerRegistration {
  const {
    scope = 'https://gehdoc.github.io/svg-to-video/',
    unregisterResult = true,
    rejectUnregister = false,
  } = options;
  const unregister = rejectUnregister
    ? vi.fn().mockRejectedValue(new Error('UnregisterError'))
    : vi.fn().mockResolvedValue(unregisterResult);
  return {
    scope,
    active: state === 'active' ? ({ scriptURL } as ServiceWorker) : null,
    waiting: state === 'waiting' ? ({ scriptURL } as ServiceWorker) : null,
    installing:
      state === 'installing' ? ({ scriptURL } as ServiceWorker) : null,
    unregister,
  } as unknown as ServiceWorkerRegistration;
}

describe('Providers / legacy coi-serviceworker cleanup', () => {
  const originalServiceWorker = Object.getOwnPropertyDescriptor(
    navigator,
    'serviceWorker'
  );
  const originalLocation = window.location;

  afterEach(() => {
    if (originalServiceWorker) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
    } else {
      delete (navigator as unknown as Record<string, unknown>).serviceWorker;
    }
    if (window.location !== originalLocation) {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
    vi.restoreAllMocks();
  });

  it('unregisters active, waiting, or installing coi-serviceworker registrations and ignores others', async () => {
    const legacyActive = createMockRegistration(
      'active',
      'https://gehdoc.github.io/svg-to-video/coi-serviceworker.js'
    );
    const legacyWaiting = createMockRegistration(
      'waiting',
      'https://gehdoc.github.io/svg-to-video/storybook/coi-serviceworker.js?v=1',
      { scope: 'https://gehdoc.github.io/svg-to-video/storybook/' }
    );
    const unrelated = createMockRegistration(
      'active',
      'https://gehdoc.github.io/other-app/sw.js',
      { scope: 'https://gehdoc.github.io/other-app/' }
    );

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistrations: vi
          .fn()
          .mockResolvedValue([legacyActive, legacyWaiting, unrelated]),
      },
    });

    const removed = await unregisterLegacyCoiServiceWorkers();
    expect(removed).toBe(2);
    expect(legacyActive.unregister).toHaveBeenCalledTimes(1);
    expect(legacyWaiting.unregister).toHaveBeenCalledTimes(1);
    expect(unrelated.unregister).not.toHaveBeenCalled();
  });

  it('preserves sibling repo coi-serviceworker registrations on the same origin under /svg-to-video/', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL('https://gehdoc.github.io/svg-to-video/'),
    });

    const ownLegacy = createMockRegistration(
      'active',
      'https://gehdoc.github.io/svg-to-video/coi-serviceworker.js',
      { scope: 'https://gehdoc.github.io/svg-to-video/' }
    );
    const siblingLegacy = createMockRegistration(
      'active',
      'https://gehdoc.github.io/other-repo/coi-serviceworker.js',
      { scope: 'https://gehdoc.github.io/other-repo/' }
    );

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistrations: vi.fn().mockResolvedValue([ownLegacy, siblingLegacy]),
      },
    });

    const removed = await unregisterLegacyCoiServiceWorkers();
    expect(removed).toBe(1);
    expect(ownLegacy.unregister).toHaveBeenCalledTimes(1);
    expect(siblingLegacy.unregister).not.toHaveBeenCalled();
  });

  it('handles individual unregister rejections and missing serviceWorker gracefully', async () => {
    const failingReg = createMockRegistration(
      'active',
      'https://gehdoc.github.io/svg-to-video/coi-serviceworker.js',
      { rejectUnregister: true }
    );
    const succeedingReg = createMockRegistration(
      'waiting',
      'https://gehdoc.github.io/svg-to-video/storybook/coi-serviceworker.js',
      { scope: 'https://gehdoc.github.io/svg-to-video/storybook/' }
    );

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistrations: vi
          .fn()
          .mockResolvedValue([failingReg, succeedingReg]),
      },
    });

    await expect(unregisterLegacyCoiServiceWorkers()).resolves.toBe(1);

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: undefined,
    });
    await expect(unregisterLegacyCoiServiceWorkers()).resolves.toBe(0);
  });

  it('returns 0 gracefully when getRegistrations throws', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistrations: vi.fn().mockRejectedValue(new Error('SecurityError')),
      },
    });

    await expect(unregisterLegacyCoiServiceWorkers()).resolves.toBe(0);
  });

  it('triggers cleanup on Providers mount', async () => {
    const legacyReg = createMockRegistration(
      'installing',
      'https://gehdoc.github.io/svg-to-video/coi-serviceworker.js'
    );
    const getRegistrations = vi.fn().mockResolvedValue([legacyReg]);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistrations },
    });

    render(
      <Providers>
        <span>child</span>
      </Providers>
    );

    await waitFor(() => {
      expect(getRegistrations).toHaveBeenCalledTimes(1);
      expect(legacyReg.unregister).toHaveBeenCalledTimes(1);
    });
  });
});
