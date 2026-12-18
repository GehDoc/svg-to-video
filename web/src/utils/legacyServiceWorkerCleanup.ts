import pkg from '../../package.json';

const LEGACY_COI_SW_SUFFIX = '/coi-serviceworker.js';
const PAGES_BASE_PATH =
  new URL(pkg.homepage).pathname.replace(/\/+$/, '') || '/';

function extractPathname(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.split(/[?#]/, 1)[0] ?? '';
  }
}

function getExpectedScopePrefix(): string {
  if (typeof window === 'undefined' || PAGES_BASE_PATH === '/') return '/';
  const pathname = window.location?.pathname ?? '/';
  return pathname === PAGES_BASE_PATH ||
    pathname.startsWith(`${PAGES_BASE_PATH}/`)
    ? `${PAGES_BASE_PATH}/`
    : '/';
}

function matchesScopePrefix(pathname: string, expectedPrefix: string): boolean {
  if (expectedPrefix === '/') return pathname.startsWith('/');
  return pathname === PAGES_BASE_PATH || pathname.startsWith(expectedPrefix);
}

function isLegacyCoiRegistration(
  reg: ServiceWorkerRegistration,
  expectedPrefix: string
): boolean {
  if (typeof reg.scope === 'string' && reg.scope.length > 0) {
    const scopePath = extractPathname(reg.scope);
    if (!matchesScopePrefix(scopePath, expectedPrefix)) {
      return false;
    }
  }

  const candidates = [reg.active, reg.waiting, reg.installing];
  return candidates.some((worker) => {
    const url = worker?.scriptURL;
    if (!url) return false;
    const scriptPath = extractPathname(url);
    return (
      scriptPath.endsWith(LEGACY_COI_SW_SUFFIX) &&
      matchesScopePrefix(scriptPath, expectedPrefix)
    );
  });
}

/**
 * Unregisters any legacy `coi-serviceworker.js` Service Worker still cached
 * in returning visitors' browsers for this app scope so GitHub Pages no
 * longer runs stale COOP/COEP fetch interception after the script is removed.
 */
export async function unregisterLegacyCoiServiceWorkers(): Promise<number> {
  if (
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    typeof navigator.serviceWorker?.getRegistrations !== 'function'
  ) {
    return 0;
  }

  const expectedPrefix = getExpectedScopePrefix();

  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    const legacyRegs = registrations.filter((reg) =>
      isLegacyCoiRegistration(reg, expectedPrefix)
    );
    if (legacyRegs.length === 0) return 0;

    const results = await Promise.all(
      legacyRegs.map((reg) => reg.unregister().catch(() => false))
    );
    return results.filter(Boolean).length;
  } catch {
    return 0;
  }
}
