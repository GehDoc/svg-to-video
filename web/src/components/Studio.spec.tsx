// @vitest-environment jsdom
import {
  render,
  cleanup,
  waitFor,
  screen,
  fireEvent,
  within,
} from '@testing-library/react';
import { test, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { Studio } from './Studio';
import { Providers } from './Providers';
import { QueryClient } from '@tanstack/react-query';
import lottieWarningsFixture from '@fixtures/lottie-warnings.json?raw';
import smilBasicSvg from '@fixtures/smil-basic.svg?raw';

const createHermeticQueryClient = () => {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
      },
    },
  });
  client.setQueryData(['github-repo-stars'], 100);
  return client;
};

vi.mock('./SvgRenderer', () => ({
  default: ({
    inputSource,
    width,
    height,
  }: {
    inputSource?: { formatId: string; data: string | ArrayBuffer } | null;
    width: number;
    height: number;
  }) => (
    <div data-testid="mock-svg-renderer">
      {typeof inputSource?.data === 'string' ? inputSource.data : ''} {width}x
      {height}
    </div>
  ),
}));

afterEach(cleanup);

test('Studio triggers preview on SvgRenderer when svgContent is set via upload', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  // Mock file upload
  const file = new File(['<svg><rect /></svg>'], 'test.svg', {
    type: 'image/svg+xml',
  });
  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload/i
  );

  fireEvent.change(input, { target: { files: [file] } });

  // Wait for the debounced effect and verify the mock renderer has the content
  await waitFor(
    () => {
      const renderer = screen.getByTestId('mock-svg-renderer');
      expect(renderer).toHaveTextContent('<svg><rect /></svg>');
      expect(renderer).toHaveTextContent('1280x720'); // Default for unknown dimensions
      const viewport = document.querySelector(
        '.monitor-viewport'
      ) as HTMLElement;
      expect(viewport?.style.getPropertyValue('--monitor-bg')).toBe('#ffffff');
    },
    { timeout: 1500 }
  );
});

test('Studio updates preview when backgroundColor changes', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  // 1. Initial SVG set via upload
  const file = new File(['<svg />'], 'test.svg', { type: 'image/svg+xml' });
  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload/i
  );
  fireEvent.change(input, { target: { files: [file] } });

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent(
      '<svg />'
    );
  });

  // 2. Change Background Color
  const colorInput = screen.getByLabelText(/Background color hex code/i);
  fireEvent.change(colorInput, { target: { value: '#ff0000' } });

  // Wait for debounce and verify color update
  await waitFor(
    () => {
      const viewport = document.querySelector(
        '.monitor-viewport'
      ) as HTMLElement;
      expect(viewport?.style.getPropertyValue('--monitor-bg')).toBe('#ff0000');
    },
    { timeout: 1500 }
  );
});

test('Studio automatically updates duration when animated SVG is uploaded', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  // Upload an animated SVG with 3s duration
  const file = new File([smilBasicSvg], 'animated.svg', {
    type: 'image/svg+xml',
  });
  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload/i
  );

  fireEvent.change(input, { target: { files: [file] } });

  // Verify that the duration input field is updated to 3
  await waitFor(
    () => {
      const durationInput = screen.getByLabelText(
        /Dur\. \(s\)/i
      ) as HTMLInputElement;
      expect(durationInput.value).toBe('3');
    },
    { timeout: 1500 }
  );
});

test('Studio applies sample target capture settings and preserves defined capture duration', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  // Click on "Test Rocket Launch sample" button
  const rocketCard = screen
    .getByRole('heading', { name: 'Rocket Launch' })
    .closest('.sample-card')!;
  if (!(rocketCard instanceof HTMLElement)) {
    throw new Error(`Missing card for "Rocket Launch" sample`);
  }
  const rocketBtn = within(rocketCard).getByRole('button', {
    name: /Try This Sample/i,
  });
  fireEvent.click(rocketBtn);

  await waitFor(() => {
    // Intrinsic rocket animation is 5s, but sample capture duration is 10s
    const durationInput = screen.getByLabelText(
      /Dur\. \(s\)/i
    ) as HTMLInputElement;
    expect(durationInput.value).toBe('10');

    // FPS should be set to 30
    const fpsInput = screen.getByLabelText(/FPS/i) as HTMLInputElement;
    expect(fpsInput.value).toBe('30');

    // Resolution preset should be preserved/applied
    const resolutionSelect = screen.getByLabelText(
      /Resolution/i
    ) as HTMLSelectElement;
    expect(resolutionSelect.value).toBe('original');
  });
});

test('Studio resets state and returns to landing view when clicking header home button', async () => {
  const trackMock = vi.fn();
  (window as unknown as { umami?: { track: typeof trackMock } }).umami = {
    track: trackMock,
  };

  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  // 1. Initially LandingView is shown
  expect(
    screen.getByText(
      /Upload your animated SVG or Lottie \(\.json, \.lottie, \.tgs\) on the left/i
    )
  ).toBeInTheDocument();

  // 2. Select a sample to transition to RenderingView
  const firstSampleBtn = screen.getAllByRole('button', {
    name: /Try This Sample/i,
  })[0];
  fireEvent.click(firstSampleBtn);

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toBeInTheDocument();
  });
  expect(
    screen.queryByText(
      /Upload your animated SVG or Lottie \(\.json, \.lottie, \.tgs\) on the left/i
    )
  ).not.toBeInTheDocument();

  // 3. Click the header home button
  const homeBtn = screen.getByRole('button', { name: /svg to video/i });
  fireEvent.click(homeBtn);

  // 4. Verify landing view is restored and mock renderer is gone
  await waitFor(() => {
    expect(
      screen.getByText(
        /Upload your animated SVG or Lottie \(\.json, \.lottie, \.tgs\) on the left/i
      )
    ).toBeInTheDocument();
  });
  expect(screen.queryByTestId('mock-svg-renderer')).not.toBeInTheDocument();

  // 5. Verify telemetry
  expect(trackMock).toHaveBeenCalledWith(
    'click-home',
    expect.objectContaining({
      location: 'header',
    })
  );
});

test('Studio resets state and returns to landing view when clicking Clear SVG in config panel', async () => {
  const trackMock = vi.fn();
  (window as unknown as { umami?: { track: typeof trackMock } }).umami = {
    track: trackMock,
  };

  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  // Clear button is initially present but disabled
  const initialClearBtn = screen.getByRole('button', {
    name: /clear active animation and return to home screen/i,
  });
  expect(initialClearBtn).toBeDisabled();

  // Select sample
  const firstSampleBtn = screen.getAllByRole('button', {
    name: /Try This Sample/i,
  })[0];
  fireEvent.click(firstSampleBtn);

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toBeInTheDocument();
  });

  // Click Clear button
  const clearBtn = screen.getByRole('button', {
    name: /clear active animation and return to home screen/i,
  });
  fireEvent.click(clearBtn);

  await waitFor(() => {
    expect(
      screen.getByText(
        /Upload your animated SVG or Lottie \(\.json, \.lottie, \.tgs\) on the left/i
      )
    ).toBeInTheDocument();
  });
  expect(screen.queryByTestId('mock-svg-renderer')).not.toBeInTheDocument();

  // Verify telemetry
  expect(trackMock).toHaveBeenCalledWith(
    'click-home',
    expect.objectContaining({
      location: 'config-source',
    })
  );
});

test('Studio opens SampleModal via Browse Samples and loads selected sample', async () => {
  const trackMock = vi.fn();
  (window as unknown as { umami?: { track: typeof trackMock } }).umami = {
    track: trackMock,
  };

  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  // 1. Click Browse Samples button in ConfigPanel
  const browseBtn = screen.getByRole('button', {
    name: /browse sample animations/i,
  });
  fireEvent.click(browseBtn);

  // 2. Verify modal opened and open-samples event tracked
  const dialog = screen.getByRole('dialog', { name: /sample animations/i });
  expect(dialog).toBeInTheDocument();
  expect(trackMock).toHaveBeenCalledWith(
    'open-samples',
    expect.objectContaining({
      location: 'config-source',
    })
  );

  // 3. Select a sample from within the modal
  const firstSampleBtn = within(dialog).getAllByRole('button', {
    name: /Try This Sample/i,
  })[0];
  fireEvent.click(firstSampleBtn);

  // 4. Verify modal closed and sample loaded into preview
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('mock-svg-renderer')).toBeInTheDocument();
  });
});

test('Studio preserves validation error when replacing a loaded source with invalid SVG', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  const validFile = new File(['<svg><rect /></svg>'], 'valid.svg', {
    type: 'image/svg+xml',
  });
  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload/i
  );
  fireEvent.change(input, { target: { files: [validFile] } });

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent(
      '<svg><rect /></svg>'
    );
  });

  const invalidFile = new File(['<div>not an svg</div>'], 'broken.svg', {
    type: 'image/svg+xml',
  });
  fireEvent.change(input, { target: { files: [invalidFile] } });

  await waitFor(() => {
    expect(screen.getByRole('alert')).toHaveTextContent(
      /root element must be <svg>/i
    );
  });

  // Give async format support effect a microtask turn and ensure error is not wiped
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByRole('alert')).toHaveTextContent(
    /root element must be <svg>/i
  );
  expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent(
    '<svg><rect /></svg>'
  );
});

test('Studio surfaces above-the-fold alert when uploading a non-Lottie JSON file on LandingView', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  const packageJsonFile = new File(
    ['{"name":"not-lottie","version":"1.0.0"}'],
    'package.json',
    { type: 'application/json' }
  );
  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload/i
  );
  fireEvent.change(input, { target: { files: [packageJsonFile] } });

  await waitFor(() => {
    expect(screen.getByRole('alert')).toHaveTextContent(/Invalid Lottie JSON/i);
  });

  fireEvent.click(screen.getByRole('button', { name: /Close/i }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Studio surfaces LottieInputProvider validation warnings in Capture notices without disabling export', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  const lottieFile = new File([lottieWarningsFixture], 'lottie-warnings.json', {
    type: 'application/json',
  });
  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload/i
  );
  fireEvent.change(input, { target: { files: [lottieFile] } });

  await waitFor(() => {
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('Capture notices');
    expect(notice).toHaveTextContent(/expressions/i);
    expect(notice).toHaveTextContent(/3D layers/i);
    expect(notice).toHaveTextContent(/Audio layers/i);
  });

  expect(screen.getByRole('button', { name: /Export WEBM/i })).toBeEnabled();
});

test('Studio persists selected quality across format switches and resets to high on Clear File', async () => {
  render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );

  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload/i
  );
  const svgFile = new File(['<svg><rect /></svg>'], 'anim.svg', {
    type: 'image/svg+xml',
  });
  fireEvent.change(input, { target: { files: [svgFile] } });

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toBeInTheDocument();
  });

  const qualitySelect = screen.getByLabelText(/^Quality$/i, {
    selector: 'select',
  }) as HTMLSelectElement;
  expect(qualitySelect.value).toBe('high');

  fireEvent.change(qualitySelect, { target: { value: 'low' } });
  expect(qualitySelect.value).toBe('low');

  // Switch format -> quality persists
  const formatSelect = screen.getByLabelText(/^Output Format$/i, {
    selector: 'select',
  }) as HTMLSelectElement;
  fireEvent.change(formatSelect, { target: { value: 'apng' } });
  expect(qualitySelect.value).toBe('low');

  // Load new source -> quality persists
  const nextFile = new File(['<svg><circle /></svg>'], 'next.svg', {
    type: 'image/svg+xml',
  });
  fireEvent.change(input, { target: { files: [nextFile] } });
  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent(
      '<svg><circle /></svg>'
    );
  });
  expect(qualitySelect.value).toBe('low');

  // Clear File -> resets quality atomically to high
  fireEvent.click(
    screen.getByRole('button', {
      name: /clear active animation and return to home screen/i,
    })
  );
  await waitFor(() => {
    expect(qualitySelect).toBeDisabled();
  });
  expect(qualitySelect.value).toBe('high');
});
