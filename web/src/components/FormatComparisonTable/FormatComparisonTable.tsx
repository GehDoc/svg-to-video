import { useEffect, useRef, useState } from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import { useHorizontalScroll } from '../../hooks/useHorizontalScroll';
import { StickyHeader } from '../StickyHeader/StickyHeader';
import './FormatComparisonTable.scss';

export interface FormatComparisonRow {
  format: string;
  codec: string;
  transparency: string;
  qualityLevels: string;
  bestFor: string;
  description: string;
}

export interface FormatComparisonTableProps {
  items: readonly FormatComparisonRow[];
}

const COLUMN_HEADERS = [
  'Format',
  'Codec / Standard',
  'Alpha Transparency',
  'Quality Presets',
  'Best Used For',
  'Details',
] as const;

export const FormatComparisonTable = ({
  items,
}: FormatComparisonTableProps) => {
  const shellRef = useRef<HTMLDivElement>(null);
  const headLeftRef = useRef<HTMLDivElement>(null);
  const headViewportRef = useRef<HTMLDivElement>(null);
  const stickyTableRef = useRef<HTMLTableElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const [isMeasured, setIsMeasured] = useState(false);

  const { trackRef, canScrollPrev, canScrollNext, scrollByStep } =
    useHorizontalScroll<HTMLDivElement>({ contentKey: items.length });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const shellEl = shellRef.current;
    const tableEl = tableRef.current;
    const theadEl = theadRef.current;
    const trackEl = trackRef.current;
    if (!shellEl || !tableEl || !theadEl) return;

    const blockHeaderEl = shellEl
      .closest('.seo-block')
      ?.querySelector('.block-header') as HTMLElement | null;

    const syncHorizontalScroll = () => {
      const headViewportEl = headViewportRef.current;
      if (trackEl && headViewportEl) {
        const leftInset = headLeftRef.current
          ? headLeftRef.current.getBoundingClientRect().width
          : 0;
        headViewportEl.scrollLeft = leftInset + trackEl.scrollLeft;
      }
    };

    const syncStickyGeometry = () => {
      const theadHeight = theadEl.getBoundingClientRect().height;
      if (theadHeight <= 0) return;

      const blockHeaderHeight = blockHeaderEl
        ? blockHeaderEl.getBoundingClientRect().height
        : 52;
      if (blockHeaderHeight > 0) {
        shellEl.style.setProperty(
          '--block-header-height',
          `${blockHeaderHeight}px`
        );
      }

      shellEl.style.setProperty('--format-thead-height', `${theadHeight}px`);

      const stickyTableEl = stickyTableRef.current;
      if (stickyTableEl) {
        const sourceCells = theadEl.querySelectorAll('th');
        const stickyCols = stickyTableEl.querySelectorAll('col');
        stickyTableEl.style.width = `${tableEl.getBoundingClientRect().width}px`;
        sourceCells.forEach((cell, idx) => {
          const col = stickyCols[idx];
          if (col) {
            col.style.width = `${cell.getBoundingClientRect().width}px`;
          }
        });
      }

      syncHorizontalScroll();
      setIsMeasured(true);
    };

    syncStickyGeometry();
    trackEl?.addEventListener('scroll', syncHorizontalScroll, {
      passive: true,
    });
    window.addEventListener('resize', syncStickyGeometry);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncStickyGeometry);
      observer.observe(tableEl);
      observer.observe(theadEl);
      if (blockHeaderEl) observer.observe(blockHeaderEl);
    }

    return () => {
      trackEl?.removeEventListener('scroll', syncHorizontalScroll);
      window.removeEventListener('resize', syncStickyGeometry);
      observer?.disconnect();
    };
  }, [items.length, trackRef]);

  return (
    <div
      ref={shellRef}
      className={`format-table-shell ${isMeasured ? 'is-measured' : ''}`.trim()}
    >
      <StickyHeader className="format-table-sticky-head" boundaryRef={shellRef}>
        <div
          ref={headLeftRef}
          className="format-table-head-slot format-table-head-slot--prev"
        >
          <button
            type="button"
            className="format-table-scroll-btn format-table-scroll-btn--prev"
            onClick={() => scrollByStep(-1)}
            disabled={!canScrollPrev}
            aria-label="Scroll output formats table left"
          >
            <FaChevronLeft size={11} aria-hidden="true" />
          </button>
        </div>
        <div
          ref={headViewportRef}
          className="format-table-head-viewport"
          aria-hidden="true"
        >
          <table
            ref={stickyTableRef}
            className="format-table format-table--head"
          >
            <colgroup>
              {COLUMN_HEADERS.map((heading) => (
                <col key={heading} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {COLUMN_HEADERS.map((heading) => (
                  <th key={heading}>{heading}</th>
                ))}
              </tr>
            </thead>
          </table>
        </div>
        <div className="format-table-head-slot format-table-head-slot--next">
          <button
            type="button"
            className="format-table-scroll-btn format-table-scroll-btn--next"
            onClick={() => scrollByStep(1)}
            disabled={!canScrollNext}
            aria-label="Scroll output formats table right"
          >
            <FaChevronRight size={11} aria-hidden="true" />
          </button>
        </div>
      </StickyHeader>

      <div
        ref={trackRef}
        className="table-responsive"
        role="region"
        aria-label="Supported output formats"
        tabIndex={0}
      >
        <table ref={tableRef} className="format-table">
          <thead ref={theadRef}>
            <tr>
              {COLUMN_HEADERS.map((heading) => (
                <th key={heading}>{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.format}>
                <td>
                  <span
                    className={`format-badge format-${item.format.toLowerCase()}`}
                  >
                    {item.format}
                  </span>
                </td>
                <td>
                  <code>{item.codec}</code>
                </td>
                <td>
                  <span
                    className={
                      item.transparency.startsWith('Yes')
                        ? 'status-yes'
                        : 'status-no'
                    }
                  >
                    {item.transparency}
                  </span>
                </td>
                <td>{item.qualityLevels}</td>
                <td>{item.bestFor}</td>
                <td>{item.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
