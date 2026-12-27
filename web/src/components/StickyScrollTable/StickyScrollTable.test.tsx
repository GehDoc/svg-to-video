// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import {
  StickyScrollTable,
  type StickyScrollTableColumn,
} from './StickyScrollTable';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface SampleRow {
  id: string;
  name: string;
  engine: string;
  notes: string;
}

const sampleColumns: readonly StickyScrollTableColumn<SampleRow>[] = [
  { key: 'name', header: 'Name', renderCell: (row) => row.name },
  {
    key: 'engine',
    header: 'Engine',
    renderCell: (row) => <code>{row.engine}</code>,
  },
  { key: 'notes', header: 'Notes', renderCell: (row) => row.notes },
];

const sampleRows: readonly SampleRow[] = [
  {
    id: 'alpha',
    name: 'Alpha',
    engine: 'WebCodecs',
    notes: 'Hardware fast path.',
  },
  { id: 'beta', name: 'Beta', engine: 'WASM', notes: 'Portable fallback.' },
];

test('StickyScrollTable renders generic columns, rows, and disabled boundary scroll buttons', () => {
  render(
    <StickyScrollTable
      columns={sampleColumns}
      rows={sampleRows}
      getRowKey={(row) => row.id}
      ariaLabel="Sample comparison table"
      scrollLeftLabel="Scroll sample table left"
      scrollRightLabel="Scroll sample table right"
    />
  );

  expect(
    screen.getByRole('region', { name: 'Sample comparison table' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('columnheader', { name: 'Name' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('columnheader', { name: 'Engine' })
  ).toBeInTheDocument();
  expect(screen.getByText('Alpha')).toBeInTheDocument();
  expect(screen.getByText('WebCodecs')).toBeInTheDocument();

  expect(
    screen.getByRole('button', { name: 'Scroll sample table left' })
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Scroll sample table right' })
  ).toBeDisabled();
});

test('StickyScrollTable syncs sticky header widths, scrollLeft, and header scroll controls', () => {
  const { container } = render(
    <StickyScrollTable
      columns={sampleColumns}
      rows={sampleRows}
      getRowKey={(row) => row.id}
      ariaLabel="Sample comparison table"
      scrollLeftLabel="Scroll sample table left"
      scrollRightLabel="Scroll sample table right"
    />
  );

  const shell = container.querySelector('.sticky-table-shell') as HTMLElement;
  const bodyTable = container.querySelector(
    '.sticky-table-track .sticky-table'
  ) as HTMLTableElement;
  const bodyThead = bodyTable.querySelector('thead')!;
  const bodyThs = bodyThead.querySelectorAll('th');
  const track = container.querySelector('.sticky-table-track') as HTMLElement;
  const headLeft = container.querySelector(
    '.sticky-table-head-slot--prev'
  ) as HTMLElement;
  const headViewport = container.querySelector(
    '.sticky-table-head-viewport'
  ) as HTMLElement;
  const stickyTable = container.querySelector(
    '.sticky-table--head'
  ) as HTMLTableElement;

  const prevBtn = screen.getByRole('button', {
    name: 'Scroll sample table left',
  });
  const nextBtn = screen.getByRole('button', {
    name: 'Scroll sample table right',
  });

  vi.spyOn(headLeft, 'getBoundingClientRect').mockReturnValue({
    top: 48,
    bottom: 92,
    left: 0,
    right: 40,
    width: 40,
    height: 44,
    x: 0,
    y: 48,
    toJSON: () => {},
  });

  vi.spyOn(bodyTable, 'getBoundingClientRect').mockReturnValue({
    top: 48,
    bottom: 448,
    left: 0,
    right: 880,
    width: 880,
    height: 400,
    x: 0,
    y: 48,
    toJSON: () => {},
  });

  vi.spyOn(bodyThead, 'getBoundingClientRect').mockReturnValue({
    top: 48,
    bottom: 92,
    left: 0,
    right: 880,
    width: 880,
    height: 44,
    x: 0,
    y: 48,
    toJSON: () => {},
  });

  const colWidths = [180, 260, 440];
  bodyThs.forEach((th, idx) => {
    vi.spyOn(th, 'getBoundingClientRect').mockReturnValue({
      top: 48,
      bottom: 92,
      left: 0,
      right: colWidths[idx],
      width: colWidths[idx],
      height: 44,
      x: 0,
      y: 48,
      toJSON: () => {},
    });
  });

  let mockScrollLeft = 0;
  Object.defineProperty(track, 'clientWidth', {
    configurable: true,
    value: 500,
  });
  Object.defineProperty(track, 'scrollWidth', {
    configurable: true,
    value: 880,
  });
  Object.defineProperty(track, 'scrollLeft', {
    configurable: true,
    get: () => mockScrollLeft,
    set: (val: number) => {
      mockScrollLeft = val;
    },
  });

  let headScrollLeft = 0;
  Object.defineProperty(headViewport, 'scrollLeft', {
    configurable: true,
    get: () => headScrollLeft,
    set: (val: number) => {
      headScrollLeft = val;
    },
  });

  fireEvent(window, new Event('resize'));

  expect(shell).toHaveClass('is-measured');
  expect(shell.style.getPropertyValue('--sticky-table-head-height')).toBe(
    '44px'
  );
  expect(stickyTable.style.width).toBe('880px');
  expect(prevBtn).toBeDisabled();
  expect(nextBtn).toBeEnabled();

  const stickyCols = stickyTable.querySelectorAll('col');
  colWidths.forEach((w, idx) => {
    expect(stickyCols[idx].style.width).toBe(`${w}px`);
  });

  const scrollByMock = vi.fn(({ left }: { left?: number }) => {
    mockScrollLeft = Math.min(380, Math.max(0, mockScrollLeft + (left ?? 0)));
    fireEvent.scroll(track);
  });
  Object.defineProperty(track, 'scrollBy', {
    configurable: true,
    value: scrollByMock,
  });

  fireEvent.click(nextBtn);
  expect(scrollByMock).toHaveBeenCalledTimes(1);
  expect(headScrollLeft).toBe(40 + mockScrollLeft);
  expect(prevBtn).toBeEnabled();
});
