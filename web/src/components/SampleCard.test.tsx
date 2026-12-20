// @vitest-environment jsdom
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { test, expect, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { SampleCard } from './SampleCard';
import type { SamplePreset } from '../utils/samples';
import lottieMinimalFixture from '@fixtures/lottie-minimal.json?raw';

const mockLottieAnim = {
  goToAndStop: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
  destroy: vi.fn(),
};

vi.mock('lottie-web/build/player/lottie_light_canvas', () => ({
  default: {
    loadAnimation: vi.fn(() => mockLottieAnim),
  },
}));

afterEach(cleanup);

const mockSample: SamplePreset = {
  id: 'test-sample',
  name: 'Test Animation',
  description: 'A test animated SVG description',
  category: 'Test',
  format: 'smil',
  duration: 3,
  fps: 30,
  isTransparent: true,
  formatId: 'svg',
  data: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" /></svg>',
};

test('SampleCard renders sample name, format tag, description, and preview', () => {
  render(<SampleCard sample={mockSample} />);

  expect(screen.getByText('Test Animation')).toBeInTheDocument();
  expect(screen.getByText('SMIL')).toBeInTheDocument();
  expect(
    screen.getByText('A test animated SVG description')
  ).toBeInTheDocument();

  const preview = document.querySelector('.sample-preview');
  expect(preview).toBeInTheDocument();
  expect(preview).toHaveClass('sample-preview--transparent');
  expect(preview?.querySelector('svg')).toBeInTheDocument();
});

test('SampleCard omits transparent checkerboard class when sample.isTransparent is false', () => {
  render(<SampleCard sample={{ ...mockSample, isTransparent: false }} />);

  const preview = document.querySelector('.sample-preview');
  expect(preview).toBeInTheDocument();
  expect(preview).not.toHaveClass('sample-preview--transparent');
});

test('SampleCard triggers onSelectSample when clicking Try This Sample button', () => {
  const onSelectSample = vi.fn();
  render(<SampleCard sample={mockSample} onSelectSample={onSelectSample} />);

  const button = screen.getByRole('button', {
    name: /Try This Sample/i,
  });
  fireEvent.click(button);

  expect(onSelectSample).toHaveBeenCalledTimes(1);
  expect(onSelectSample).toHaveBeenCalledWith(mockSample);
});

test('SampleCard pauses SVG on mount, unpauses on hover/focus, and pauses on leave/blur', () => {
  const pauseMock = vi.fn();
  const unpauseMock = vi.fn();
  window.SVGSVGElement.prototype.pauseAnimations = pauseMock;
  window.SVGSVGElement.prototype.unpauseAnimations = unpauseMock;

  render(<SampleCard sample={mockSample} />);

  // Should pause on mount
  expect(pauseMock).toHaveBeenCalledTimes(1);
  expect(unpauseMock).not.toHaveBeenCalled();

  const card = document.querySelector('.sample-card')!;
  expect(card).toBeInTheDocument();

  // Hover starts animations
  fireEvent.mouseEnter(card);
  expect(unpauseMock).toHaveBeenCalledTimes(1);

  // Leaving stops animations
  fireEvent.mouseLeave(card);
  expect(pauseMock).toHaveBeenCalledTimes(2);

  // Focus starts animations
  fireEvent.focus(card);
  expect(unpauseMock).toHaveBeenCalledTimes(2);

  // Blur stops animations
  fireEvent.blur(card);
  expect(pauseMock).toHaveBeenCalledTimes(3);
});

test('SampleCard gracefully handles missing or throwing pauseAnimations methods', () => {
  // SVG element without pauseAnimations / unpauseAnimations
  Reflect.deleteProperty(window.SVGSVGElement.prototype, 'pauseAnimations');
  Reflect.deleteProperty(window.SVGSVGElement.prototype, 'unpauseAnimations');

  expect(() => {
    const { unmount } = render(<SampleCard sample={mockSample} />);
    const card = document.querySelector('.sample-card')!;
    fireEvent.mouseEnter(card);
    fireEvent.mouseLeave(card);
    unmount();
  }).not.toThrow();
});

test('SampleCard pauses Lottie on mount at frame 0, resumes via play() on hover, and pauses in place on leave', async () => {
  vi.clearAllMocks();
  const mockCtx = {
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  const getContextSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(mockCtx);

  const lottieSample: SamplePreset = {
    id: 'lottie-sample',
    name: 'Orbit Rings',
    description: 'Lottie test sample',
    category: 'Geometric',
    format: 'lottie',
    duration: 3,
    fps: 30,
    isTransparent: true,
    formatId: 'lottie-json',
    data: JSON.stringify({
      ...(JSON.parse(lottieMinimalFixture) as Record<string, unknown>),
      op: 90,
      w: 200,
      h: 200,
    }),
  };

  try {
    const { unmount } = render(<SampleCard sample={lottieSample} />);
    expect(document.querySelector('.sample-preview')).toHaveClass(
      'sample-preview--transparent'
    );
    await waitFor(() =>
      expect(mockLottieAnim.goToAndStop).toHaveBeenCalledWith(0, true)
    );

    const card = document.querySelector('.sample-card')!;
    fireEvent.mouseEnter(card);
    expect(mockLottieAnim.play).toHaveBeenCalledTimes(1);

    fireEvent.mouseLeave(card);
    expect(mockLottieAnim.pause).toHaveBeenCalledTimes(1);
    // Must pause at current frame without resetting to frame 0
    expect(mockLottieAnim.goToAndStop).toHaveBeenCalledTimes(1);

    fireEvent.mouseEnter(card);
    expect(mockLottieAnim.play).toHaveBeenCalledTimes(2);

    fireEvent.blur(card);
    expect(mockLottieAnim.pause).toHaveBeenCalledTimes(2);

    fireEvent.focus(card);
    expect(mockLottieAnim.play).toHaveBeenCalledTimes(3);

    unmount();
    expect(mockLottieAnim.destroy).toHaveBeenCalledTimes(1);
  } finally {
    getContextSpy.mockRestore();
  }
});
