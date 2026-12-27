import { useEffect, useRef, useState, type Key, type ReactNode } from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa';
import { useHorizontalScroll } from '../../hooks/useHorizontalScroll';
import { StickyHeader } from '../StickyHeader/StickyHeader';
import './StickyScrollTable.scss';

export interface StickyScrollTableColumn<T> {
  key: string;
  header: ReactNode;
  colClassName?: string;
  cellClassName?: string;
  renderCell: (row: T) => ReactNode;
}

export interface StickyScrollTableProps<T> {
  columns: readonly StickyScrollTableColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T) => Key;
  ariaLabel: string;
  scrollLeftLabel: string;
  scrollRightLabel: string;
  className?: string;
  tableClassName?: string;
}

/** Generic horizontally scrollable table with a synchronized sticky header bar and directional scroll buttons. */
export const StickyScrollTable = <T,>({
  columns,
  rows,
  getRowKey,
  ariaLabel,
  scrollLeftLabel,
  scrollRightLabel,
  className = '',
  tableClassName = '',
}: StickyScrollTableProps<T>) => {
  const shellRef = useRef<HTMLDivElement>(null);
  const headLeftRef = useRef<HTMLDivElement>(null);
  const headViewportRef = useRef<HTMLDivElement>(null);
  const stickyTableRef = useRef<HTMLTableElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const [isMeasured, setIsMeasured] = useState(false);

  const contentSignature = `${rows.length}:${columns.map((col) => col.key).join('|')}`;
  const { trackRef, canScrollPrev, canScrollNext, scrollByStep } =
    useHorizontalScroll<HTMLDivElement>({ contentKey: contentSignature });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const shellEl = shellRef.current;
    const tableEl = tableRef.current;
    const theadEl = theadRef.current;
    const trackEl = trackRef.current;
    if (!shellEl || !tableEl || !theadEl) return;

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

      shellEl.style.setProperty(
        '--sticky-table-head-height',
        `${theadHeight}px`
      );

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
    }

    return () => {
      trackEl?.removeEventListener('scroll', syncHorizontalScroll);
      window.removeEventListener('resize', syncStickyGeometry);
      observer?.disconnect();
    };
  }, [contentSignature, trackRef]);

  return (
    <div
      ref={shellRef}
      className={`sticky-table-shell ${isMeasured ? 'is-measured' : ''} ${className}`.trim()}
    >
      <StickyHeader className="sticky-table-sticky-head" boundaryRef={shellRef}>
        <div
          ref={headLeftRef}
          className="sticky-table-head-slot sticky-table-head-slot--prev"
        >
          <button
            type="button"
            className="sticky-table-scroll-btn sticky-table-scroll-btn--prev"
            onClick={() => scrollByStep(-1)}
            disabled={!canScrollPrev}
            aria-label={scrollLeftLabel}
          >
            <FaChevronLeft size={11} aria-hidden="true" />
          </button>
        </div>
        <div
          ref={headViewportRef}
          className="sticky-table-head-viewport"
          aria-hidden="true"
        >
          <table
            ref={stickyTableRef}
            className={`sticky-table sticky-table--head ${tableClassName}`.trim()}
          >
            <colgroup>
              {columns.map((col) => (
                <col key={col.key} className={col.colClassName} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {columns.map((col) => (
                  <th key={col.key}>{col.header}</th>
                ))}
              </tr>
            </thead>
          </table>
        </div>
        <div className="sticky-table-head-slot sticky-table-head-slot--next">
          <button
            type="button"
            className="sticky-table-scroll-btn sticky-table-scroll-btn--next"
            onClick={() => scrollByStep(1)}
            disabled={!canScrollNext}
            aria-label={scrollRightLabel}
          >
            <FaChevronRight size={11} aria-hidden="true" />
          </button>
        </div>
      </StickyHeader>

      <div
        ref={trackRef}
        className="sticky-table-track"
        role="region"
        aria-label={ariaLabel}
        tabIndex={0}
      >
        <table
          ref={tableRef}
          className={`sticky-table ${tableClassName}`.trim()}
        >
          <thead ref={theadRef}>
            <tr>
              {columns.map((col) => (
                <th key={col.key}>{col.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={getRowKey(row)}>
                {columns.map((col) => (
                  <td key={col.key} className={col.cellClassName}>
                    {col.renderCell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
