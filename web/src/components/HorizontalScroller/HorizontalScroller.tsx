import type { ReactNode } from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import { useHorizontalScroll } from '../../hooks/useHorizontalScroll';
import './HorizontalScroller.scss';

export interface HorizontalScrollerProps {
  children: ReactNode;
  ariaLabel: string;
  prevLabel: string;
  nextLabel: string;
  className?: string;
  trackClassName?: string;
  role?: string;
  tabIndex?: number;
  contentKey?: unknown;
}

export const HorizontalScroller = ({
  children,
  ariaLabel,
  prevLabel,
  nextLabel,
  className = '',
  trackClassName = '',
  role = 'region',
  tabIndex = 0,
  contentKey,
}: HorizontalScrollerProps) => {
  const { trackRef, canScrollPrev, canScrollNext, scrollByStep } =
    useHorizontalScroll<HTMLDivElement>({ contentKey });

  return (
    <div className={`horizontal-scroller ${className}`.trim()}>
      <button
        type="button"
        className="horizontal-scroller__btn horizontal-scroller__btn--prev"
        onClick={() => scrollByStep(-1)}
        disabled={!canScrollPrev}
        aria-label={prevLabel}
      >
        <FaChevronLeft size={11} aria-hidden="true" />
      </button>
      <div
        ref={trackRef}
        className={`horizontal-scroller__track ${trackClassName}`.trim()}
        role={role}
        aria-label={ariaLabel}
        tabIndex={tabIndex}
      >
        {children}
      </div>
      <button
        type="button"
        className="horizontal-scroller__btn horizontal-scroller__btn--next"
        onClick={() => scrollByStep(1)}
        disabled={!canScrollNext}
        aria-label={nextLabel}
      >
        <FaChevronRight size={11} aria-hidden="true" />
      </button>
    </div>
  );
};
