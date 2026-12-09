import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import './Carousel.scss';

export interface CarouselProps {
  children: ReactNode;
  ariaLabel?: string;
  prevLabel?: string;
  nextLabel?: string;
  className?: string;
  trackTestId?: string;
}

const SCROLL_TOLERANCE_PX = 2;
const DEFAULT_GAP_PX = 12;

export const Carousel = ({
  children,
  ariaLabel = 'Carousel items',
  prevLabel = 'Previous items',
  nextLabel = 'Next items',
  className,
  trackTestId = 'carousel-track',
}: CarouselProps) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const { scrollLeft, scrollWidth, clientWidth } = track;
    setCanScrollPrev(scrollLeft > SCROLL_TOLERANCE_PX);
    setCanScrollNext(
      scrollLeft + clientWidth < scrollWidth - SCROLL_TOLERANCE_PX
    );
  }, []);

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
  }, [updateScrollButtons]);

  const handleStep = useCallback(
    (direction: -1 | 1) => {
      const track = trackRef.current;
      if (!track) return;

      const firstItem = track.firstElementChild as HTMLElement | null;
      const computedGap =
        typeof window !== 'undefined' &&
        typeof window.getComputedStyle === 'function'
          ? parseFloat(window.getComputedStyle(track).columnGap)
          : NaN;
      const gapPx =
        Number.isFinite(computedGap) && computedGap >= 0
          ? computedGap
          : DEFAULT_GAP_PX;
      const step =
        firstItem && firstItem.offsetWidth > 0
          ? firstItem.offsetWidth + gapPx
          : Math.max(200, track.clientWidth * 0.8);
      const delta = direction * step;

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
    [updateScrollButtons]
  );

  return (
    <div className={`carousel${className ? ` ${className}` : ''}`}>
      <button
        type="button"
        className="carousel-btn carousel-btn--prev"
        onClick={() => handleStep(-1)}
        disabled={!canScrollPrev}
        aria-label={prevLabel}
      >
        <FaChevronLeft size={13} aria-hidden="true" />
      </button>
      <div
        ref={trackRef}
        className="carousel-track"
        role="region"
        aria-label={ariaLabel}
        tabIndex={0}
        data-testid={trackTestId}
      >
        {children}
      </div>
      <button
        type="button"
        className="carousel-btn carousel-btn--next"
        onClick={() => handleStep(1)}
        disabled={!canScrollNext}
        aria-label={nextLabel}
      >
        <FaChevronRight size={13} aria-hidden="true" />
      </button>
    </div>
  );
};
