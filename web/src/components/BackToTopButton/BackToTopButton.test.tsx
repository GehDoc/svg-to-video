/**
 * @vitest-environment jsdom
 */
import { render, screen, act, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { BackToTopButton } from './BackToTopButton';

describe('BackToTopButton', () => {
  let originalScrollY: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
    Object.defineProperty(window, 'scrollY', {
      value: 0,
      writable: true,
      configurable: true,
    });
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
    const { container } = render(
      <BackToTopButton
        href="#top"
        label="Back to top"
        revealWhen={{ scrollY: 400 }}
      />
    );
    const link = container.querySelector('.back-to-top-btn')!;

    expect(link).toHaveAttribute('href', '#top');
    expect(link).toHaveAttribute('aria-hidden', 'true');
    expect(link).toHaveAttribute('tabindex', '-1');
    expect(link).not.toHaveClass('is-visible');

    act(() => {
      Object.defineProperty(window, 'scrollY', {
        value: 450,
        writable: true,
        configurable: true,
      });
      window.dispatchEvent(new Event('scroll'));
      vi.runAllTimers();
    });

    const visibleLink = screen.getByRole('link', { name: /Back to top/i });
    expect(visibleLink).toHaveClass('is-visible');
    expect(visibleLink).toHaveAttribute('aria-hidden', 'false');
    expect(visibleLink).toHaveAttribute('tabindex', '0');
  });

  it('evaluates scrollY immediately on mount for deep links', () => {
    Object.defineProperty(window, 'scrollY', {
      value: 600,
      writable: true,
      configurable: true,
    });

    render(
      <BackToTopButton
        href="#top"
        label="Back to top"
        revealWhen={{ scrollY: 400 }}
      />
    );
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

    Object.defineProperty(window, 'scrollY', {
      value: 700,
      writable: true,
      configurable: true,
    });

    try {
      const { unmount } = render(
        <BackToTopButton
          href="#top"
          label="Back to top"
          revealWhen={{ scrollY: 400 }}
          footerId="site-footer"
        />
      );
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
    rectSpy.mockReturnValue({
      top: 1200,
      bottom: 1230,
      left: 0,
      right: 300,
      width: 300,
      height: 30,
      x: 0,
      y: 1200,
      toJSON: () => {},
    });

    try {
      const { container } = render(
        <BackToTopButton
          href="#top"
          label="Back to top"
          revealWhen={{ elementId: 'why-title' }}
        />
      );
      const link = container.querySelector('.back-to-top-btn')!;
      expect(link).not.toHaveClass('is-visible');

      rectSpy.mockReturnValue({
        top: 740,
        bottom: 770,
        left: 0,
        right: 300,
        width: 300,
        height: 30,
        x: 0,
        y: 740,
        toJSON: () => {},
      });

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
