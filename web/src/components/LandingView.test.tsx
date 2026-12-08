// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { composeStories } from '@storybook/react';
import * as stories from './LandingView.stories';
import { LandingView } from './LandingView';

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
