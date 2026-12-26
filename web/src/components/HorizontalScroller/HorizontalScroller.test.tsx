// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { HorizontalScroller } from './HorizontalScroller';

afterEach(cleanup);

test('HorizontalScroller renders persistent disabled arrow buttons when content fits without overflow', () => {
  render(
    <HorizontalScroller
      ariaLabel="Short scroller"
      prevLabel="Scroll prev"
      nextLabel="Scroll next"
    >
      <div>Short content</div>
    </HorizontalScroller>
  );

  expect(screen.getByText('Short content')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Scroll prev' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Scroll next' })).toBeDisabled();
});

test('HorizontalScroller enables directional arrows based on scroll boundaries', () => {
  const { container } = render(
    <HorizontalScroller
      ariaLabel="Wide scroller"
      prevLabel="Scroll prev"
      nextLabel="Scroll next"
    >
      <div>Wide content</div>
    </HorizontalScroller>
  );

  const track = container.querySelector(
    '.horizontal-scroller__track'
  ) as HTMLElement;
  const prevBtn = screen.getByRole('button', { name: 'Scroll prev' });
  const nextBtn = screen.getByRole('button', { name: 'Scroll next' });

  let mockScrollLeft = 0;
  Object.defineProperty(track, 'clientWidth', {
    configurable: true,
    value: 300,
  });
  Object.defineProperty(track, 'scrollWidth', {
    configurable: true,
    value: 600,
  });
  Object.defineProperty(track, 'scrollLeft', {
    configurable: true,
    get: () => mockScrollLeft,
    set: (val: number) => {
      mockScrollLeft = val;
    },
  });

  fireEvent(window, new Event('resize'));
  expect(prevBtn).toBeDisabled();
  expect(nextBtn).toBeEnabled();

  const scrollByMock = vi.fn(({ left }: { left?: number }) => {
    mockScrollLeft = Math.min(300, Math.max(0, mockScrollLeft + (left ?? 0)));
    fireEvent.scroll(track);
  });
  Object.defineProperty(track, 'scrollBy', {
    configurable: true,
    value: scrollByMock,
  });

  fireEvent.click(nextBtn);
  expect(scrollByMock).toHaveBeenCalledTimes(1);
  expect(prevBtn).toBeEnabled();

  mockScrollLeft = 300;
  fireEvent.scroll(track);
  expect(nextBtn).toBeDisabled();
  expect(prevBtn).toBeEnabled();
});
