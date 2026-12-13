// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { composeStories } from '@storybook/react';
import * as stories from './LandingView.stories';
import { LandingView } from './LandingView';
import { SAMPLES } from '../utils/samples';
import { FORMAT_CAPABILITIES } from '../../../shared/formatCapabilities';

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
  expect(screen.getByText(/transparent MOV via CLI\/MCP/i)).toBeInTheDocument();
  expect(screen.getByText(/QuickTime \/ H\.264/i)).toBeInTheDocument();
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
    name: /Try This Sample/i,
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

test('LandingView renders Carousel controls around sample cards', () => {
  render(<LandingView />);

  expect(
    screen.getByRole('button', { name: /Previous samples/i })
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /Next samples/i })
  ).toBeInTheDocument();
  expect(screen.getByTestId('sample-carousel-track')).toBeInTheDocument();
});

test('LandingView renders all supported export formats from FORMAT_CAPABILITIES', () => {
  render(<LandingView />);

  const formatsRegion = screen.getByRole('region', {
    name: /Supported Export Formats/i,
  });
  const pills = formatsRegion.querySelectorAll('.format-pill');
  const expectedCapabilities = Object.values(FORMAT_CAPABILITIES);
  expect(pills).toHaveLength(expectedCapabilities.length);

  for (const cap of expectedCapabilities) {
    const pill = formatsRegion.querySelector(`.pill-${cap.id}`);
    expect(pill).toBeInTheDocument();
    expect(pill).toHaveTextContent(new RegExp(cap.label, 'i'));
  }
});
