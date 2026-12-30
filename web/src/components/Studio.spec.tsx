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
import { makeSafariDiscoveredFormats, makeTestFile } from '../test/fixtures';
import * as discoverFormatsModule from '../utils/discoverFormats';
import lottieWarningsFixture from '@fixtures/lottie-warnings.json?raw';
import smilBasicSvg from '@fixtures/smil-basic.svg?raw';

vi.mock('../utils/discoverFormats', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../utils/discoverFormats')>();
  return {
    ...actual,
    discoverFormats: vi.fn((res) => actual.discoverFormats(res)),
  };
});

const TEST_SVG_RECT = '<svg><rect /></svg>';
const TEST_SVG_CIRCLE = '<svg><circle /></svg>';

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

function renderStudio() {
  return render(
    <Providers queryClient={createHermeticQueryClient()}>
      <Studio />
    </Providers>
  );
}

function uploadStudioFile(
  content: string = TEST_SVG_RECT,
  fileName = 'test.svg',
  type = 'image/svg+xml'
) {
  const file = makeTestFile(content, fileName, type);
  const input = screen.getByLabelText(
    /Drop SVG or Lottie here or click to upload|Change Animation/i
  );
  fireEvent.change(input, { target: { files: [file] } });
  return input;
}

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

afterEach(async () => {
  cleanup();
  const actual = await vi.importActual<
    typeof import('../utils/discoverFormats')
  >('../utils/discoverFormats');
  vi.mocked(discoverFormatsModule.discoverFormats).mockImplementation((res) =>
    actual.discoverFormats(res)
  );
});

test('Studio triggers preview on SvgRenderer when svgContent is set via upload', async () => {
  renderStudio();
  uploadStudioFile(TEST_SVG_RECT, 'test.svg');

  // Wait for the debounced effect and verify the mock renderer has the content
  await waitFor(
    () => {
      const renderer = screen.getByTestId('mock-svg-renderer');
      expect(renderer).toHaveTextContent(TEST_SVG_RECT);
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
  renderStudio();

  // 1. Initial SVG set via upload
  uploadStudioFile(TEST_SVG_RECT, 'test.svg');

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent(
      TEST_SVG_RECT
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
  renderStudio();
  uploadStudioFile(smilBasicSvg, 'animated.svg');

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
  renderStudio();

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

  renderStudio();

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

  renderStudio();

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

  renderStudio();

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
  renderStudio();
  uploadStudioFile(TEST_SVG_RECT, 'valid.svg');

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent(
      TEST_SVG_RECT
    );
  });

  uploadStudioFile('<div>not an svg</div>', 'broken.svg');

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
    TEST_SVG_RECT
  );
});

test('Studio surfaces above-the-fold alert when uploading a non-Lottie JSON file on LandingView', async () => {
  renderStudio();
  uploadStudioFile(
    '{"name":"not-lottie","version":"1.0.0"}',
    'package.json',
    'application/json'
  );

  await waitFor(() => {
    expect(screen.getByRole('alert')).toHaveTextContent(/Invalid Lottie JSON/i);
  });

  fireEvent.click(screen.getByRole('button', { name: /Close/i }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Studio surfaces LottieInputProvider validation warnings in Section 5 without disabling export', async () => {
  renderStudio();
  uploadStudioFile(
    lottieWarningsFixture,
    'lottie-warnings.json',
    'application/json'
  );

  await waitFor(() => {
    const notice = screen.getByRole('status', { name: 'Warnings' });
    expect(notice.closest('#studio-warnings')).toHaveTextContent('5. Warnings');
    expect(notice).toHaveTextContent(/expressions/i);
    expect(notice).toHaveTextContent(/3D layers/i);
    expect(notice).toHaveTextContent(/Audio layers/i);
  });

  expect(
    screen.getByRole('button', { name: /View 3 warnings/i })
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Export WEBM/i })).toBeEnabled();
});

test('Studio persists selected quality across format switches and resets to high on Clear File', async () => {
  renderStudio();
  uploadStudioFile(TEST_SVG_RECT, 'anim.svg');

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
  uploadStudioFile(TEST_SVG_CIRCLE, 'next.svg');
  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toHaveTextContent(
      TEST_SVG_CIRCLE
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

test('Studio auto-selects MP4 on Safari mount, preserves transparency on Loading Spinner fallback, and never flashes supportError', async () => {
  const safariFormats = makeSafariDiscoveredFormats();
  vi.mocked(discoverFormatsModule.discoverFormats).mockResolvedValue(
    safariFormats
  );

  renderStudio();

  const formatSelect = screen.getByLabelText(/^Output Format$/i, {
    selector: 'select',
  }) as HTMLSelectElement;

  // 1. Mount settles directly on MP4 with WebM disabled and no alert/error
  await waitFor(() => {
    expect(formatSelect.value).toBe('mp4');
    expect(screen.getByRole('button', { name: /Export MP4/i })).toBeDisabled();
  });
  expect(formatSelect.querySelector('option[value="webm"]')).toBeDisabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // 2. Loading transparent WebM sample ("Loading Spinner") falls back to aPNG while keeping transparency
  const spinnerCard = screen
    .getByRole('heading', { name: 'Loading Spinner' })
    .closest('.sample-card') as HTMLElement;
  fireEvent.click(
    within(spinnerCard).getByRole('button', { name: /Try This Sample/i })
  );

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toBeInTheDocument();
    expect(formatSelect.value).toBe('apng');
  });
  expect(screen.getByLabelText(/Transparent Background/i)).toBeChecked();
  expect(screen.getByRole('button', { name: /Export APNG/i })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // 3. Clear File returns to Safari default MP4 without transient error
  fireEvent.click(
    screen.getByRole('button', {
      name: /clear active animation and return to home screen/i,
    })
  );

  await waitFor(() => {
    expect(formatSelect.value).toBe('mp4');
    expect(screen.getByRole('button', { name: /Export MP4/i })).toBeDisabled();
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('Studio renders heavy-workload warnings only in Section 5 (not ProgressOverlay) and toggles with workload settings', async () => {
  renderStudio();
  uploadStudioFile(
    '<svg width="3840" height="2160" viewBox="0 0 3840 2160"><rect width="100" height="100" /></svg>',
    'heavy.svg'
  );

  await waitFor(() => {
    expect(screen.getByTestId('mock-svg-renderer')).toBeInTheDocument();
  });

  // Increase duration to trigger >1080p heavy-workload warning (10s * 24fps = 240 frames)
  const durationInput = screen.getByLabelText(/Dur\. \(s\)/i);
  fireEvent.change(durationInput, { target: { value: '10' } });

  await waitFor(() => {
    const statusBoxes = screen.getAllByRole('status');
    expect(statusBoxes).toHaveLength(1);
    expect(statusBoxes[0]).toHaveTextContent('3840x2160');
    expect(statusBoxes[0].closest('#studio-warnings')).toHaveTextContent(
      '5. Warnings'
    );
    expect(
      screen.getByRole('button', { name: /View 1 warning/i })
    ).toBeInTheDocument();
  });

  // Switching resolution to 1080p removes the heavy-workload warning and jump button
  fireEvent.change(screen.getByLabelText(/^Resolution$/i), {
    target: { value: '1080p' },
  });

  await waitFor(() => {
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /View \d+ warning/i })
    ).not.toBeInTheDocument();
  });
});

test('Studio scrolls #studio-monitor into view only when CSS --layout-mode is mobile, respecting prefers-reduced-motion', async () => {
  const originalMatchMedia = window.matchMedia;
  let reduceMotion = false;

  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches:
        query === '(prefers-reduced-motion: reduce)' ? reduceMotion : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }))
  );

  const monitorScrollSpy = vi.fn();

  try {
    renderStudio();
    uploadStudioFile(TEST_SVG_RECT, 'mobile.svg');

    await waitFor(() => {
      expect(screen.getByTestId('mock-svg-renderer')).toBeInTheDocument();
    });

    const monitorEl = document.getElementById('studio-monitor')!;
    monitorEl.scrollIntoView = monitorScrollSpy;

    const exportBtn = screen.getByRole('button', { name: /Export WEBM/i });
    await waitFor(() => expect(exportBtn).toBeEnabled());

    // 1. Desktop mode (--layout-mode: desktop) -> no scroll
    document.documentElement.style.setProperty('--layout-mode', 'desktop');
    fireEvent.click(exportBtn);
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    expect(monitorScrollSpy).not.toHaveBeenCalled();

    const closeBtn = screen.queryByRole('button', { name: /^Close$/i });
    if (closeBtn) fireEvent.click(closeBtn);
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Export WEBM/i })
      ).toBeEnabled();
    });

    // 2. Mobile mode (--layout-mode: mobile), default motion -> smooth scroll
    document.documentElement.style.setProperty('--layout-mode', 'mobile');
    reduceMotion = false;
    fireEvent.click(screen.getByRole('button', { name: /Export WEBM/i }));

    await waitFor(() => {
      expect(monitorScrollSpy).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'start',
      });
    });

    // Cancel or close error state, then re-test reduced motion -> auto scroll
    const cancelBtn = screen.queryByRole('button', {
      name: /Cancel render process/i,
    });
    if (cancelBtn && !cancelBtn.hasAttribute('disabled')) {
      fireEvent.click(cancelBtn);
    }
    const closeAfterRender = screen.queryByRole('button', { name: /^Close$/i });
    if (closeAfterRender) fireEvent.click(closeAfterRender);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Export WEBM/i })
      ).toBeEnabled();
    });

    monitorScrollSpy.mockClear();
    reduceMotion = true;
    fireEvent.click(screen.getByRole('button', { name: /Export WEBM/i }));

    await waitFor(() => {
      expect(monitorScrollSpy).toHaveBeenCalledWith({
        behavior: 'auto',
        block: 'start',
      });
    });
  } finally {
    document.documentElement.style.removeProperty('--layout-mode');
    vi.stubGlobal('matchMedia', originalMatchMedia);
  }
});
