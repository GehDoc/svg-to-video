import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import pkg from '../../package.json';
import { Providers } from './Providers';
import { unregisterLegacyCoiServiceWorkers } from '../utils/legacyServiceWorkerCleanup';

const HOMEPAGE_URL = new URL(pkg.homepage);
const PAGES_ORIGIN = HOMEPAGE_URL.origin;
const PAGES_BASE_PATH = HOMEPAGE_URL.pathname.replace(/\/+$/, '') || '/';
const PAGES_SCOPE =
  PAGES_BASE_PATH === '/'
    ? `${PAGES_ORIGIN}/`
    : `${PAGES_ORIGIN}${PAGES_BASE_PATH}/`;
const STORYBOOK_SCOPE = `${PAGES_SCOPE}storybook/`;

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
    scope = PAGES_SCOPE,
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
      `${PAGES_SCOPE}coi-serviceworker.js`
    );
    const legacyWaiting = createMockRegistration(
      'waiting',
      `${STORYBOOK_SCOPE}coi-serviceworker.js?v=1`,
      { scope: STORYBOOK_SCOPE }
    );
    const unrelated = createMockRegistration(
      'active',
      `${PAGES_ORIGIN}/other-app/sw.js`,
      { scope: `${PAGES_ORIGIN}/other-app/` }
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

  it('preserves sibling repo coi-serviceworker registrations on the same origin under app basePath', async () => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: new URL(PAGES_SCOPE),
    });

    const ownLegacy = createMockRegistration(
      'active',
      `${PAGES_SCOPE}coi-serviceworker.js`,
      { scope: PAGES_SCOPE }
    );
    const siblingLegacy = createMockRegistration(
      'active',
      `${PAGES_ORIGIN}/other-repo/coi-serviceworker.js`,
      { scope: `${PAGES_ORIGIN}/other-repo/` }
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
      `${PAGES_SCOPE}coi-serviceworker.js`,
      { rejectUnregister: true }
    );
    const succeedingReg = createMockRegistration(
      'waiting',
      `${STORYBOOK_SCOPE}coi-serviceworker.js`,
      { scope: STORYBOOK_SCOPE }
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
      `${PAGES_SCOPE}coi-serviceworker.js`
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
