// @vitest-environment jsdom
import { createRef } from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { RendererMonitor } from './RendererMonitor';
import type { AnimationRendererHandle } from '../types/renderer';

vi.mock('./SvgRenderer', () => ({
  default: ({
    inputSource,
  }: {
    inputSource?: { formatId: string; data: string | ArrayBuffer } | null;
  }) => (
    <div data-testid="mock-svg-renderer">
      {inputSource ? inputSource.formatId : 'empty'}
    </div>
  ),
}));

vi.mock('./LottieRenderer', () => ({
  default: ({
    inputSource,
  }: {
    inputSource?: { formatId: string; data: string | ArrayBuffer } | null;
  }) => (
    <div data-testid="mock-lottie-renderer">
      {inputSource ? inputSource.formatId : 'empty'}
    </div>
  ),
}));

afterEach(cleanup);

describe('RendererMonitor', () => {
  test('mounts SvgRenderer when inputSource is null or formatId is svg', () => {
    const ref = createRef<AnimationRendererHandle>();
    const { rerender } = render(
      <RendererMonitor rendererRef={ref} inputSource={null} />
    );
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent('empty');

    rerender(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'svg', data: '<svg />' }}
      />
    );
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent('svg');
  });

  test('mounts LottieRenderer when formatId is lottie-json', () => {
    const ref = createRef<AnimationRendererHandle>();
    render(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'lottie-json', data: '{}' }}
      />
    );
    expect(screen.getByTestId('mock-lottie-renderer')).toHaveTextContent(
      'lottie-json'
    );
  });

  test('renders unsupported fallback for unknown input formatId', () => {
    const ref = createRef<AnimationRendererHandle>();
    render(
      <RendererMonitor
        rendererRef={ref}
        inputSource={{ formatId: 'unknown-fmt', data: '{}' }}
      />
    );
    expect(screen.getByTestId('unsupported-renderer')).toHaveTextContent(
      'Unsupported input format: unknown-fmt'
    );
  });
});
