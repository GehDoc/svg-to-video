// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { Carousel } from './Carousel';

afterEach(cleanup);

test('Carousel renders children, keyboard-focusable region, and persistent disabled buttons when track does not overflow', () => {
  render(
    <Carousel
      ariaLabel="Featured samples"
      prevLabel="Previous cards"
      nextLabel="Next cards"
    >
      <div>Item 1</div>
      <div>Item 2</div>
    </Carousel>
  );

  expect(screen.getByText('Item 1')).toBeInTheDocument();
  expect(screen.getByText('Item 2')).toBeInTheDocument();

  const region = screen.getByRole('region', { name: 'Featured samples' });
  expect(region).toHaveAttribute('tabindex', '0');

  const prevBtn = screen.getByRole('button', { name: 'Previous cards' });
  const nextBtn = screen.getByRole('button', { name: 'Next cards' });
  expect(prevBtn).toBeDisabled();
  expect(nextBtn).toBeDisabled();
});

test('Carousel updates scroll boundaries, calls scrollBy, and falls back to scrollLeft in JSDOM', () => {
  render(
    <Carousel>
      <div>Item 1</div>
      <div>Item 2</div>
      <div>Item 3</div>
      <div>Item 4</div>
      <div>Item 5</div>
    </Carousel>
  );

  const prevBtn = screen.getByRole('button', { name: 'Previous items' });
  const nextBtn = screen.getByRole('button', { name: 'Next items' });
  const track = screen.getByTestId('carousel-track');

  let mockScrollLeft = 0;
  Object.defineProperty(track, 'clientWidth', {
    configurable: true,
    value: 800,
  });
  Object.defineProperty(track, 'scrollWidth', {
    configurable: true,
    value: 1020,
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

  // Verify scrollBy path when available
  const scrollByMock = vi.fn(({ left }: { left?: number }) => {
    mockScrollLeft += left ?? 0;
    fireEvent.scroll(track);
  });
  Object.defineProperty(track, 'scrollBy', {
    configurable: true,
    value: scrollByMock,
  });

  fireEvent.click(nextBtn);
  expect(scrollByMock).toHaveBeenCalledTimes(1);
  expect(mockScrollLeft).toBeGreaterThan(0);
  expect(prevBtn).toBeEnabled();

  fireEvent.click(prevBtn);
  expect(scrollByMock).toHaveBeenCalledTimes(2);

  // Verify JSDOM fallback when scrollBy is undefined
  Reflect.deleteProperty(track, 'scrollBy');
  mockScrollLeft = 0;
  fireEvent.scroll(track);
  expect(prevBtn).toBeDisabled();

  fireEvent.click(nextBtn);
  expect(mockScrollLeft).toBeGreaterThan(0);
  expect(prevBtn).toBeEnabled();
});

test('Carousel disconnects ResizeObserver on unmount', () => {
  const observeMock = vi.fn();
  const disconnectMock = vi.fn();
  const OriginalResizeObserver = globalThis.ResizeObserver;

  class MockResizeObserver {
    observe = observeMock;
    disconnect = disconnectMock;
    unobserve = vi.fn();
  }

  globalThis.ResizeObserver =
    MockResizeObserver as unknown as typeof ResizeObserver;

  try {
    const { unmount } = render(
      <Carousel>
        <div>Item 1</div>
      </Carousel>
    );
    expect(observeMock).toHaveBeenCalledTimes(1);

    unmount();
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  } finally {
    globalThis.ResizeObserver = OriginalResizeObserver;
  }
});
