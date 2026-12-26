/**
 * @vitest-environment jsdom
 */
import { render, screen, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { BackToTopButton, type BackToTopButtonProps } from './BackToTopButton';

function setWindowScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', {
    value,
    writable: true,
    configurable: true,
  });
}

function mockRectTop(top: number, height = 30): DOMRect {
  return {
    top,
    bottom: top + height,
    left: 0,
    right: 300,
    width: 300,
    height,
    x: 0,
    y: top,
    toJSON: () => {},
  };
}

function renderBackToTop(overrides: Partial<BackToTopButtonProps> = {}) {
  return render(
    <BackToTopButton
      href="#top"
      label="Back to top"
      revealWhen={{ scrollY: 400 }}
      {...overrides}
    />
  );
}

describe('BackToTopButton', () => {
  let originalScrollY: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    setWindowScrollY(0);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalScrollY) {
      Object.defineProperty(window, 'scrollY', originalScrollY);
    }
  });

  it('remains hidden below threshold and becomes visible past scroll threshold', () => {
    const { container } = renderBackToTop();
    const link = container.querySelector('.back-to-top-btn')!;

    expect(link).toHaveAttribute('href', '#top');
    expect(link).toHaveAttribute('aria-hidden', 'true');
    expect(link).toHaveAttribute('tabindex', '-1');
    expect(link).not.toHaveClass('is-visible');

    act(() => {
      setWindowScrollY(450);
      window.dispatchEvent(new Event('scroll'));
      vi.runAllTimers();
    });

    const visibleLink = screen.getByRole('link', { name: /Back to top/i });
    expect(visibleLink).toHaveClass('is-visible');
    expect(visibleLink).toHaveAttribute('aria-hidden', 'false');
    expect(visibleLink).toHaveAttribute('tabindex', '0');
  });

  it('evaluates scrollY immediately on mount for deep links', () => {
    setWindowScrollY(600);

    renderBackToTop();
    const link = screen.getByRole('link', { name: /Back to top/i });
    expect(link).toHaveClass('is-visible');
  });

  it('hides when site-footer becomes visible in viewport and blurs if focused', () => {
    let observerCallback: IntersectionObserverCallback | null = null;
    const disconnectMock = vi.fn();
    const observeMock = vi.fn();

    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = observeMock;
      disconnect = disconnectMock;
      unobserve = vi.fn();
      takeRecords = () => [];
      root = null;
      rootMargin = '';
      thresholds = [0];
    }

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    const footer = document.createElement('footer');
    footer.id = 'site-footer';
    document.body.appendChild(footer);
    setWindowScrollY(700);

    try {
      const { unmount } = renderBackToTop({ footerId: 'site-footer' });
      const link = screen.getByRole('link', { name: /Back to top/i });
      expect(observeMock).toHaveBeenCalledWith(footer);
      link.focus();
      expect(document.activeElement).toBe(link);

      act(() => {
        observerCallback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver
        );
      });

      expect(link).not.toHaveClass('is-visible');
      expect(link).toHaveAttribute('aria-hidden', 'true');
      expect(document.activeElement).not.toBe(link);

      unmount();
      expect(disconnectMock).toHaveBeenCalled();
    } finally {
      footer.remove();
      vi.unstubAllGlobals();
    }
  });

  it('reveals when triggerId element enters viewport and stays hidden before it appears', () => {
    const originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      'innerHeight'
    );
    Object.defineProperty(window, 'innerHeight', {
      value: 800,
      writable: true,
      configurable: true,
    });

    const trigger = document.createElement('h2');
    trigger.id = 'why-title';
    document.body.appendChild(trigger);

    const rectSpy = vi.spyOn(trigger, 'getBoundingClientRect');
    rectSpy.mockReturnValue(mockRectTop(1200));

    try {
      const { container } = renderBackToTop({
        revealWhen: { elementId: 'why-title' },
      });
      const link = container.querySelector('.back-to-top-btn')!;
      expect(link).not.toHaveClass('is-visible');

      rectSpy.mockReturnValue(mockRectTop(740));

      act(() => {
        window.dispatchEvent(new Event('scroll'));
        vi.runAllTimers();
      });

      expect(link).toHaveClass('is-visible');
    } finally {
      trigger.remove();
      if (originalInnerHeight) {
        Object.defineProperty(window, 'innerHeight', originalInnerHeight);
      }
    }
  });
});
