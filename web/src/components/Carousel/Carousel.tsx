import { useCallback, type ReactNode } from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import { useHorizontalScroll } from '../../hooks/useHorizontalScroll';
import './Carousel.scss';

export interface CarouselProps {
  children: ReactNode;
  ariaLabel?: string;
  prevLabel?: string;
  nextLabel?: string;
  className?: string;
  trackTestId?: string;
}

const DEFAULT_GAP_PX = 12;

export const Carousel = ({
  children,
  ariaLabel = 'Carousel items',
  prevLabel = 'Previous items',
  nextLabel = 'Next items',
  className,
  trackTestId = 'carousel-track',
}: CarouselProps) => {
  const computeStep = useCallback((track: HTMLElement, direction: -1 | 1) => {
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
    return direction * step;
  }, []);

  const { trackRef, canScrollPrev, canScrollNext, scrollByStep } =
    useHorizontalScroll<HTMLDivElement>({ computeStep });

  return (
    <div className={`carousel${className ? ` ${className}` : ''}`}>
      <button
        type="button"
        className="carousel-btn carousel-btn--prev"
        onClick={() => scrollByStep(-1)}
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
        onClick={() => scrollByStep(1)}
        disabled={!canScrollNext}
        aria-label={nextLabel}
      >
        <FaChevronRight size={13} aria-hidden="true" />
      </button>
    </div>
  );
};
