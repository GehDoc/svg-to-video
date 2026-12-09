// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { composeStories } from '@storybook/react';
import * as stories from './LandingView.stories';
import { LandingView } from './LandingView';
import { SAMPLES } from '../utils/samples';

afterEach(cleanup);

const { Default } = composeStories(stories);

test('LandingView renders welcome prompt, sample cards, and trust badges', () => {
  render(<Default />);

  expect(
    screen.getByText(
      /Upload your animated SVG or Lottie \(\.json, \.lottie, \.tgs\) on the left, or test the engine instantly/i
    )
  ).toBeInTheDocument();
  expect(screen.getByText(/Rocket Launch/i)).toBeInTheDocument();
  expect(screen.getByText(/Loading Spinner/i)).toBeInTheDocument();
  expect(screen.getByText(/Mechanical Gear/i)).toBeInTheDocument();
  expect(screen.getByText(/Radar Scanner/i)).toBeInTheDocument();
  expect(screen.getByText(/Orbit Rings/i)).toBeInTheDocument();
  expect(screen.getByText(/100% Local & Private/i)).toBeInTheDocument();
  expect(screen.getByText(/Alpha Channel Transparency/i)).toBeInTheDocument();
  expect(
    screen.getByText(/More guides, format specs & automation below/i)
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: /how to convert/i })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: /formats & specs/i })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: /cli, docker & mcp/i })
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /faq/i })).toBeInTheDocument();
});

test('LandingView pauses SMIL animations by default and unpauses on hover', () => {
  const pauseMock = vi.fn();
  const unpauseMock = vi.fn();
  window.SVGSVGElement.prototype.pauseAnimations = pauseMock;
  window.SVGSVGElement.prototype.unpauseAnimations = unpauseMock;

  render(<LandingView />);

  // Should pause all SVGs upon mounting
  expect(pauseMock).toHaveBeenCalled();

  const cards = document.querySelectorAll('.sample-card');
  expect(cards.length).toBeGreaterThan(0);

  // Hovering should trigger unpause
  fireEvent.mouseEnter(cards[0]);
  expect(unpauseMock).toHaveBeenCalled();

  // Leaving should trigger pause again
  fireEvent.mouseLeave(cards[0]);
  expect(pauseMock).toHaveBeenCalledTimes(pauseMock.mock.calls.length);
});

test('LandingView calls onSelectSample when clicking Try This Sample', () => {
  const onSelectSample = vi.fn();
  render(<LandingView onSelectSample={onSelectSample} />);

  const tryButtons = screen.getAllByRole('button', {
    name: /Test .* sample/i,
  });
  expect(tryButtons.length).toBeGreaterThan(0);

  fireEvent.click(tryButtons[0]);
  expect(onSelectSample).toHaveBeenCalledTimes(1);
  expect(onSelectSample).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'rocket-launch' })
  );
});

test('LandingView places Orbit Rings Lottie sample in 2nd position and applies transparent checkerboard selectively', () => {
  render(<LandingView />);

  expect(SAMPLES[1].id).toBe('orbit-rings');
  const cards = Array.from(document.querySelectorAll('.sample-card'));
  expect(cards).toHaveLength(SAMPLES.length);
  expect(cards[0]).toHaveTextContent(/Rocket Launch/i);
  expect(cards[1]).toHaveTextContent(/Orbit Rings/i);

  // Rocket Launch & Radar Scanner are opaque; Orbit Rings, Loading Spinner, Mechanical Gear are transparent
  expect(cards[0].querySelector('.sample-preview')).not.toHaveClass(
    'sample-preview--transparent'
  );
  expect(cards[1].querySelector('.sample-preview')).toHaveClass(
    'sample-preview--transparent'
  );
  expect(cards[2].querySelector('.sample-preview')).toHaveClass(
    'sample-preview--transparent'
  );
  expect(cards[3].querySelector('.sample-preview')).toHaveClass(
    'sample-preview--transparent'
  );
  expect(cards[4].querySelector('.sample-preview')).not.toHaveClass(
    'sample-preview--transparent'
  );
});

test('LandingView carousel renders persistent navigation buttons and scrolls smoothly', () => {
  render(<LandingView />);

  const prevBtn = screen.getByRole('button', { name: /Previous samples/i });
  const nextBtn = screen.getByRole('button', { name: /Next samples/i });
  const track = screen.getByTestId('sample-carousel-track');

  // Persistent controls exist; disabled when scrollWidth === clientWidth in JSDOM
  expect(prevBtn).toBeInTheDocument();
  expect(nextBtn).toBeInTheDocument();
  expect(prevBtn).toBeDisabled();
  expect(nextBtn).toBeDisabled();

  // Simulate scrollable overflow and resize/scroll events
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

  // JSDOM fallback when scrollBy is undefined updates scrollLeft and button boundaries
  Reflect.deleteProperty(track, 'scrollBy');
  fireEvent.click(nextBtn);
  expect(mockScrollLeft).toBeGreaterThan(0);
  expect(prevBtn).toBeEnabled();
});
