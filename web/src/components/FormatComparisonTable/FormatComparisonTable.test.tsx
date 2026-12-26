// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { FormatComparisonTable } from './FormatComparisonTable';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sampleItems = [
  {
    format: 'WebM',
    codec: 'VP9 / AV1',
    transparency: 'Yes (8-bit Alpha)',
    qualityLevels: 'WebCodecs scale: 0.25 / 0.50 / 0.75 / 1.00',
    bestFor: 'Web overlays',
    description: 'Open web video.',
  },
  {
    format: 'MP4',
    codec: 'H.264',
    transparency: 'No (Opaque)',
    qualityLevels: 'WebCodecs scale: 0.25 / 0.50 / 0.75 / 1.00',
    bestFor: 'Universal playback',
    description: 'Standard opaque container.',
  },
];

test('FormatComparisonTable renders columns, rows, and table-header scroll buttons', () => {
  render(<FormatComparisonTable items={sampleItems} />);

  expect(
    screen.getByRole('columnheader', { name: 'Format' })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('columnheader', { name: 'Quality Presets' })
  ).toBeInTheDocument();
  expect(screen.getByText('WebM')).toBeInTheDocument();
  expect(screen.getByText('MP4')).toBeInTheDocument();
  expect(screen.getByText('Yes (8-bit Alpha)')).toHaveClass('status-yes');
  expect(screen.getByText('No (Opaque)')).toHaveClass('status-no');

  expect(
    screen.getByRole('button', { name: 'Scroll output formats table left' })
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Scroll output formats table right' })
  ).toBeDisabled();
});

test('FormatComparisonTable syncs native sticky header widths, horizontal scrollLeft, and header scroll buttons', () => {
  const { container } = render(
    <section className="seo-block">
      <div className="block-header" data-testid="block-header">
        Formats
      </div>
      <FormatComparisonTable items={sampleItems} />
    </section>
  );

  const shell = container.querySelector('.format-table-shell') as HTMLElement;
  const blockHeader = screen.getByTestId('block-header');
  const bodyTable = container.querySelector(
    '.table-responsive .format-table'
  ) as HTMLTableElement;
  const bodyThead = bodyTable.querySelector('thead')!;
  const bodyThs = bodyThead.querySelectorAll('th');
  const track = container.querySelector('.table-responsive') as HTMLElement;
  const headLeft = container.querySelector(
    '.format-table-head-slot--prev'
  ) as HTMLElement;
  const headViewport = container.querySelector(
    '.format-table-head-viewport'
  ) as HTMLElement;
  const stickyTable = container.querySelector(
    '.format-table--head'
  ) as HTMLTableElement;

  const prevBtn = screen.getByRole('button', {
    name: 'Scroll output formats table left',
  });
  const nextBtn = screen.getByRole('button', {
    name: 'Scroll output formats table right',
  });

  vi.spyOn(blockHeader, 'getBoundingClientRect').mockReturnValue({
    top: 48,
    bottom: 102,
    left: 0,
    right: 600,
    width: 600,
    height: 54,
    x: 0,
    y: 48,
    toJSON: () => {},
  });

  vi.spyOn(headLeft, 'getBoundingClientRect').mockReturnValue({
    top: 102,
    bottom: 146,
    left: 0,
    right: 40,
    width: 40,
    height: 44,
    x: 0,
    y: 102,
    toJSON: () => {},
  });

  vi.spyOn(bodyTable, 'getBoundingClientRect').mockReturnValue({
    top: 102,
    bottom: 502,
    left: 0,
    right: 880,
    width: 880,
    height: 400,
    x: 0,
    y: 102,
    toJSON: () => {},
  });

  vi.spyOn(bodyThead, 'getBoundingClientRect').mockReturnValue({
    top: 102,
    bottom: 146,
    left: 0,
    right: 880,
    width: 880,
    height: 44,
    x: 0,
    y: 102,
    toJSON: () => {},
  });

  const colWidths = [90, 140, 150, 180, 160, 160];
  bodyThs.forEach((th, idx) => {
    vi.spyOn(th, 'getBoundingClientRect').mockReturnValue({
      top: 102,
      bottom: 146,
      left: 0,
      right: colWidths[idx],
      width: colWidths[idx],
      height: 44,
      x: 0,
      y: 102,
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
  expect(shell.style.getPropertyValue('--block-header-height')).toBe('54px');
  expect(shell.style.getPropertyValue('--format-thead-height')).toBe('44px');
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
