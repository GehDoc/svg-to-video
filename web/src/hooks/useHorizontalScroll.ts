import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_SCROLL_TOLERANCE_PX = 2;

export interface UseHorizontalScrollOptions {
  /** Tolerance in px for boundary comparisons (defaults to 2). */
  tolerancePx?: number;
  /** Optional dependency key that re-evaluates scroll boundaries when content changes. */
  contentKey?: unknown;
  /** Optional custom step calculation given the track element and direction. */
  computeStep?: (track: HTMLElement, direction: -1 | 1) => number;
}

export function useHorizontalScroll<T extends HTMLElement = HTMLDivElement>({
  tolerancePx = DEFAULT_SCROLL_TOLERANCE_PX,
  contentKey,
  computeStep,
}: UseHorizontalScrollOptions = {}) {
  const trackRef = useRef<T>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const { scrollLeft, scrollWidth, clientWidth } = track;
    setCanScrollPrev(scrollLeft > tolerancePx);
    setCanScrollNext(scrollLeft + clientWidth < scrollWidth - tolerancePx);
  }, [tolerancePx]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    updateScrollButtons();
    track.addEventListener('scroll', updateScrollButtons, { passive: true });
    window.addEventListener('resize', updateScrollButtons);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateScrollButtons();
      });
      observer.observe(track);
    }

    return () => {
      track.removeEventListener('scroll', updateScrollButtons);
      window.removeEventListener('resize', updateScrollButtons);
      observer?.disconnect();
    };
  }, [updateScrollButtons, contentKey]);

  const scrollByStep = useCallback(
    (direction: -1 | 1) => {
      const track = trackRef.current;
      if (!track) return;

      const delta = computeStep
        ? computeStep(track, direction)
        : direction * Math.max(160, Math.round(track.clientWidth * 0.6));

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (typeof track.scrollBy === 'function') {
        track.scrollBy({
          left: delta,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      } else {
        track.scrollLeft += delta;
        updateScrollButtons();
      }
    },
    [computeStep, updateScrollButtons]
  );

  return {
    trackRef,
    canScrollPrev,
    canScrollNext,
    updateScrollButtons,
    scrollByStep,
  };
}
