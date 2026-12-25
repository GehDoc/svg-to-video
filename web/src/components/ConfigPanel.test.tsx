// @vitest-environment jsdom
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from '@testing-library/react';
import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { ConfigPanel } from './ConfigPanel';
import * as discoverFormats from '../utils/discoverFormats';
import { inputFormatRegistry, type InputSource } from '@shared/inputFormats';

beforeEach(() => {
  vi.mocked(discoverFormats.getFormatById).mockReset();
  vi.mocked(discoverFormats.discoverFormats).mockReset();
  vi.mocked(discoverFormats.discoverFormats).mockResolvedValue([]);
});

afterEach(cleanup);

const SVG_SOURCE: InputSource = {
  formatId: 'svg',
  data: '<svg></svg>',
  fileName: 'animation.svg',
};

vi.mock('../utils/discoverFormats', () => ({
  getFormatById: vi.fn(),
  discoverFormats: vi.fn().mockResolvedValue([]),
}));

const defaultProps = {
  inputSource: null,
  onInputSourceChange: vi.fn(),
  fileName: 'animation.webm',
  onFileNameChange: vi.fn(),
  duration: 5,
  onDurationChange: vi.fn(),
  hold: 0,
  onHoldChange: vi.fn(),
  fps: 60,
  onFpsChange: vi.fn(),
  preset: 'original' as const,
  onPresetChange: vi.fn(),
  scale: 1,
  onScaleChange: vi.fn(),
  backgroundColor: '#ffffff',
  onBackgroundColorChange: vi.fn(),
  format: 'webm' as const,
  onFormatChange: vi.fn(),
  quality: 'high' as const,
  onQualityChange: vi.fn(),
  isTransparent: false,
  onIsTransparentChange: vi.fn(),
  captureMethod: 'optimal' as const,
  onCaptureMethodChange: vi.fn(),
  isDragging: false,
  onIsDraggingChange: vi.fn(),
  state: { isRendering: false, status: 'Idle', progress: 0 },
  onStartRender: vi.fn(),
  validationError: null,
  originalDim: { width: 0, height: 0, isDimensionsDetected: false },
  renderedUrl: null,
  metadata: { title: '', comment: '' },
  onMetadataChange: vi.fn(),
};

test('ConfigPanel: GIF with transparent background enables background color selector', async () => {
  vi.mocked(discoverFormats.discoverFormats).mockResolvedValue([
    {
      id: 'gif',
      label: 'GIF',
      extension: '.gif',
      mimeType: 'image/gif',
      supportsAlpha: true,
      supportsMetadata: false,
      supportsLoop: true,
      needsColorKeying: true,
      isSupported: true,
    },
  ]);

  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="gif"
        isTransparent={true}
      />
    );
  });

  const bgColorInput = screen.getByLabelText(/Background color hex code/i);
  expect(bgColorInput).not.toBeDisabled();
  expect(screen.getByLabelText(/Edge Matte Color/i)).not.toBeDisabled();
  expect(
    screen.getByText(/semi-transparent pixels blend against this color/i)
  ).toBeInTheDocument();
  expect(
    screen.getByText(/semi-transparent pixels blend against this color/i)
      .textContent
  ).not.toMatch(/\bgif\b/i);
});

test('ConfigPanel dependency: MP4 disables transparency toggle', async () => {
  vi.mocked(discoverFormats.discoverFormats).mockResolvedValue([
    {
      id: 'mp4',
      label: 'MP4',
      extension: '.mp4',
      mimeType: 'video/mp4',
      supportsAlpha: false,
      supportsMetadata: true,
      supportsLoop: false,
      needsColorKeying: false,
      isSupported: true,
    },
  ]);
  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="mp4"
        isTransparent={false}
      />
    );
  });

  const checkbox = screen.getByLabelText(/Transparent Background/i);
  expect(checkbox).toBeDisabled();
});

test('ConfigPanel dependency: WebM enables transparency toggle', async () => {
  vi.mocked(discoverFormats.discoverFormats).mockResolvedValue([
    {
      id: 'webm',
      label: 'WebM',
      extension: '.webm',
      mimeType: 'video/webm',
      supportsAlpha: true,
      supportsMetadata: true,
      supportsLoop: false,
      needsColorKeying: false,
      isSupported: true,
    },
  ]);
  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="webm"
        isTransparent={false}
      />
    );
  });

  const checkbox = screen.getByLabelText(/Transparent Background/i);
  expect(checkbox).not.toBeDisabled();
});

test('ConfigPanel: displays validation error and disables export button', async () => {
  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        validationError="Format not supported"
      />
    );
  });

  expect(screen.getByText('Format not supported')).toBeInTheDocument();
  const exportButton = screen.getByRole('button', { name: /Export WebM/i });
  expect(exportButton).toBeDisabled();
});

test('ConfigPanel: duration input handles empty/invalid values by calling onDurationChange with 0', async () => {
  const onDurationChange = vi.fn();
  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        onDurationChange={onDurationChange}
      />
    );
  });

  const durationInput = screen.getByLabelText(/Dur. \(s\)/i);

  fireEvent.change(durationInput, { target: { value: '' } });
  expect(onDurationChange).toHaveBeenCalledWith(0);
});

test('ConfigPanel: displays calculated target resolution when inputSource and detected dimensions are provided', async () => {
  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        originalDim={{ width: 1920, height: 1080, isDimensionsDetected: true }}
        targetDim={{ width: 1920, height: 1080 }}
      />
    );
  });

  expect(
    screen.getByText(/Target resolution: 1920 x 1080 px/i)
  ).toBeInTheDocument();
});

test('ConfigPanel: displays Capture Method helper text for Optimal and High Fidelity', async () => {
  let rerenderFn: (ui: React.ReactNode) => void;
  await act(async () => {
    const { rerender } = render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        captureMethod="optimal"
      />
    );
    rerenderFn = rerender;
  });

  expect(
    screen.getByText(/Optimal \(Fast\): Bakes key animation properties/i)
  ).toBeInTheDocument();

  await act(async () => {
    rerenderFn(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        captureMethod="high-fidelity"
      />
    );
  });

  expect(
    screen.getByText(/High Fidelity \(Slow\): Bakes all computed SVG/i)
  ).toBeInTheDocument();
});

test('ConfigPanel renders Browse Samples button and triggers onOpenSamples', async () => {
  const onOpenSamples = vi.fn();
  await act(async () => {
    render(<ConfigPanel {...defaultProps} onOpenSamples={onOpenSamples} />);
  });

  const browseBtn = screen.getByRole('button', {
    name: /browse sample animations/i,
  });
  expect(browseBtn).toBeInTheDocument();

  fireEvent.click(browseBtn);
  expect(onOpenSamples).toHaveBeenCalledTimes(1);
});

test('ConfigPanel renders Clear SVG button, disabled when inputSource is absent and enabled when present', async () => {
  const onClearSvg = vi.fn();

  // 1. Without inputSource: button is present but disabled
  const { rerender } = render(
    <ConfigPanel {...defaultProps} inputSource={null} onClearSvg={onClearSvg} />
  );
  const clearBtn = screen.getByRole('button', {
    name: /clear active animation and return to home screen/i,
  });
  expect(clearBtn).toBeInTheDocument();
  expect(clearBtn).toBeDisabled();

  // 2. With inputSource: button is enabled and actionable
  rerender(
    <ConfigPanel
      {...defaultProps}
      inputSource={SVG_SOURCE}
      onClearSvg={onClearSvg}
    />
  );
  expect(clearBtn).not.toBeDisabled();

  fireEvent.click(clearBtn);
  expect(onClearSvg).toHaveBeenCalledTimes(1);
});

test('ConfigPanel renders Loop Animation toggle for formats supporting loop', async () => {
  const onLoopChange = vi.fn();
  vi.mocked(discoverFormats.getFormatById).mockReturnValue({
    id: 'gif',
    label: 'GIF',
    extension: '.gif',
    mimeType: 'image/gif',
    supportsMetadata: true,
    supportsLoop: true,
    needsColorKeying: true,
  });

  render(
    <ConfigPanel
      {...defaultProps}
      inputSource={SVG_SOURCE}
      format="gif"
      loop={true}
      onLoopChange={onLoopChange}
    />
  );

  const loopCheckbox = screen.getByRole('checkbox', {
    name: /loop animation/i,
  });
  expect(loopCheckbox).toBeInTheDocument();
  expect(loopCheckbox).toBeChecked();

  fireEvent.click(loopCheckbox);
  expect(onLoopChange).toHaveBeenCalledWith(false);
});

test('ConfigPanel renders disabled Loop Animation toggle for formats without loop support', async () => {
  vi.mocked(discoverFormats.getFormatById).mockReturnValue({
    id: 'mp4',
    label: 'MP4',
    extension: '.mp4',
    mimeType: 'video/mp4',
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
  });

  render(
    <ConfigPanel
      {...defaultProps}
      inputSource={SVG_SOURCE}
      format="mp4"
      loop={true}
      onLoopChange={vi.fn()}
    />
  );

  const loopCheckbox = screen.getByRole('checkbox', {
    name: /loop animation/i,
  });
  expect(loopCheckbox).toBeInTheDocument();
  expect(loopCheckbox).toBeDisabled();
});

test('ConfigPanel renders duration reset button when detectedDuration differs from duration', async () => {
  const onDurationChange = vi.fn();

  render(
    <ConfigPanel
      {...defaultProps}
      inputSource={SVG_SOURCE}
      duration={10}
      detectedDuration={3.5}
      onDurationChange={onDurationChange}
    />
  );

  const resetBtn = screen.getByRole('button', { name: /reset/i });
  expect(resetBtn).toBeInTheDocument();

  fireEvent.click(resetBtn);
  expect(onDurationChange).toHaveBeenCalledWith(3.5);
});

test('ConfigPanel renders warning indicator and border when duration exceeds 5 minutes (300s)', async () => {
  const { rerender } = render(
    <ConfigPanel
      {...defaultProps}
      inputSource={SVG_SOURCE}
      duration={200}
      detectedDuration={200}
    />
  );

  expect(screen.queryByText(/long duration/i)).not.toBeInTheDocument();
  const durationInput = screen.getByLabelText(/Dur\. \(s\)/i);
  expect(durationInput).not.toHaveClass('input-warning');

  rerender(
    <ConfigPanel
      {...defaultProps}
      inputSource={SVG_SOURCE}
      duration={350}
      detectedDuration={350}
    />
  );

  expect(screen.getByText(/long duration/i)).toBeInTheDocument();
  expect(durationInput).toHaveClass('input-warning');

  rerender(
    <ConfigPanel
      {...defaultProps}
      inputSource={SVG_SOURCE}
      duration={10}
      detectedDuration={350}
    />
  );

  expect(screen.queryByText(/long duration/i)).not.toBeInTheDocument();
  expect(durationInput).not.toHaveClass('input-warning');
});

test('ConfigPanel disables Capture Method when active input format has supportsCaptureMethod=false', () => {
  const spy = vi.spyOn(inputFormatRegistry, 'get').mockReturnValue({
    capability: {
      id: 'lottie-json',
      label: 'Lottie',
      extensions: ['.json'],
      mimeTypes: ['application/json'],
      isBinary: false,
      supportsCaptureMethod: false,
      supportsLivePreview: true,
      hasNativeFps: true,
    },
    canHandle: () => true,
    getBaseName: (name) => name.replace(/\.json$/i, ''),
    validate: () => ({ valid: true }),
    probe: () => ({
      width: 512,
      height: 512,
      isDimensionsDetected: true,
      hasAnimation: true,
      aspectRatio: 'square',
    }),
  });

  try {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={{ formatId: 'lottie-json', data: '{}' }}
      />
    );

    const captureSelect = screen.getByLabelText(/Capture Method/i);
    expect(captureSelect).toBeDisabled();
    expect(
      screen.getByText(/Capture Method only applies to SVG inputs/i)
    ).toBeInTheDocument();
  } finally {
    spy.mockRestore();
  }
});

test('ConfigPanel derives output fileName via provider.getBaseName on file upload', () => {
  const onInputSourceChange = vi.fn();
  const originalFileReader = globalThis.FileReader;

  class MockFileReader {
    result: string | ArrayBuffer | null = null;
    onload: ((event: ProgressEvent<FileReader>) => void) | null = null;
    readAsText() {
      this.result = '<svg width="10" height="10"></svg>';
      this.onload?.({
        target: { result: this.result },
      } as ProgressEvent<FileReader>);
    }
  }

  vi.mocked(discoverFormats.getFormatById).mockReturnValue({
    id: 'webm',
    label: 'WebM',
    extension: '.webm',
    mimeType: 'video/webm',
    supportsMetadata: true,
    supportsLoop: false,
    needsColorKeying: false,
  });

  vi.stubGlobal('FileReader', MockFileReader);
  try {
    render(
      <ConfigPanel
        {...defaultProps}
        onInputSourceChange={onInputSourceChange}
      />
    );

    const fileInput = document.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const file = new File(
      ['<svg width="10" height="10"></svg>'],
      'My.Hero.SVG',
      { type: 'image/svg+xml' }
    );
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(onInputSourceChange).toHaveBeenCalledWith(
      {
        formatId: 'svg',
        data: '<svg width="10" height="10"></svg>',
        fileName: 'My.Hero.SVG',
      },
      'My.Hero.webm',
      'file-picker'
    );
  } finally {
    vi.stubGlobal('FileReader', originalFileReader);
  }
});

test('ConfigPanel disables transparency, resets isTransparent, and shows uniform hint when discovered format lacks alpha support', async () => {
  const onIsTransparentChange = vi.fn();
  vi.mocked(discoverFormats.discoverFormats).mockResolvedValue([
    {
      id: 'mov',
      label: 'MOV',
      extension: '.mov',
      mimeType: 'video/quicktime',
      supportsAlpha: false,
      supportsMetadata: true,
      supportsLoop: false,
      needsColorKeying: false,
      isSupported: true,
    },
  ]);

  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="mov"
        isTransparent={true}
        onIsTransparentChange={onIsTransparentChange}
      />
    );
  });

  expect(screen.getByLabelText(/Transparent Background/i)).toBeDisabled();
  expect(onIsTransparentChange).toHaveBeenCalledWith(false);
  expect(
    screen.getByText(
      /Transparency only supported for formats with alpha channel support\./i
    )
  ).toBeInTheDocument();
});

test('ConfigPanel resets transparency when user switches to discovered opaque format without re-probing', async () => {
  const onFormatChange = vi.fn();
  const onFileNameChange = vi.fn();
  const onIsTransparentChange = vi.fn();
  vi.mocked(discoverFormats.discoverFormats).mockResolvedValue([
    {
      id: 'webm',
      label: 'WebM',
      extension: '.webm',
      mimeType: 'video/webm',
      supportsAlpha: true,
      supportsMetadata: true,
      supportsLoop: false,
      needsColorKeying: false,
      isSupported: true,
    },
    {
      id: 'mov',
      label: 'MOV',
      extension: '.mov',
      mimeType: 'video/quicktime',
      supportsAlpha: false,
      supportsMetadata: true,
      supportsLoop: false,
      needsColorKeying: false,
      isSupported: true,
    },
  ]);

  let rerender!: ReturnType<typeof render>['rerender'];
  await act(async () => {
    ({ rerender } = render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="webm"
        isTransparent={true}
        onFormatChange={onFormatChange}
        onFileNameChange={onFileNameChange}
        onIsTransparentChange={onIsTransparentChange}
      />
    ));
  });

  fireEvent.change(screen.getByLabelText('Output Format'), {
    target: { value: 'mov' },
  });

  expect(onFormatChange).toHaveBeenCalledWith('mov');
  expect(onFileNameChange).toHaveBeenCalledWith('animation.mov');
  expect(onIsTransparentChange).toHaveBeenCalledWith(false);

  // Simulate Studio passing fresh inline callbacks at unchanged resolution
  await act(async () => {
    rerender(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="mov"
        isTransparent={false}
        onFormatChange={(f) => onFormatChange(f)}
        onFileNameChange={(name) => onFileNameChange(name)}
        onIsTransparentChange={(t) => onIsTransparentChange(t)}
      />
    );
  });

  expect(discoverFormats.discoverFormats).toHaveBeenCalledTimes(1);
});

test('ConfigPanel uses supplied discoveredFormats without invoking duplicate discovery', async () => {
  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="mov"
        isTransparent={false}
        discoveredFormats={[
          {
            id: 'mov',
            label: 'MOV',
            extension: '.mov',
            mimeType: 'video/quicktime',
            supportsAlpha: false,
            supportsMetadata: true,
            supportsLoop: false,
            needsColorKeying: false,
            isSupported: true,
          },
        ]}
      />
    );
  });

  expect(discoverFormats.discoverFormats).not.toHaveBeenCalled();
  expect(screen.getByLabelText(/Transparent Background/i)).toBeDisabled();
});

test('ConfigPanel displays non-blocking sourceWarnings in Source section without disabling Export', async () => {
  await act(async () => {
    render(
      <ConfigPanel
        {...defaultProps}
        inputSource={SVG_SOURCE}
        format="webm"
        sourceWarnings={[
          'SVG uses deprecated <animateColor>, which may not animate consistently.',
          'SMIL <animate attributeName="tableValues"> is not snapshotted.',
        ]}
        discoveredFormats={[
          {
            id: 'webm',
            label: 'WebM',
            extension: '.webm',
            mimeType: 'video/webm',
            supportsAlpha: true,
            supportsMetadata: true,
            supportsLoop: false,
            needsColorKeying: false,
            isSupported: true,
          },
        ]}
      />
    );
  });

  const notice = screen.getByRole('status');
  expect(notice).toHaveTextContent('Capture notices');
  expect(notice).toHaveTextContent('animateColor');
  expect(notice).toHaveTextContent('tableValues');
  expect(notice.closest('#studio-source')).not.toBeNull();
  expect(screen.getByRole('button', { name: /Export WEBM/i })).toBeEnabled();
});

test('ConfigPanel renders uniform Quality selector enabled across all formats and validates changes', async () => {
  const onQualityChange = vi.fn();

  for (const formatId of ['webm', 'mp4', 'webp', 'gif', 'apng']) {
    cleanup();
    onQualityChange.mockClear();
    await act(async () => {
      render(
        <ConfigPanel
          {...defaultProps}
          inputSource={SVG_SOURCE}
          format={formatId}
          quality="high"
          onQualityChange={onQualityChange}
          discoveredFormats={[
            {
              id: formatId,
              label: formatId.toUpperCase(),
              extension: `.${formatId}`,
              mimeType: 'application/octet-stream',
              supportsAlpha: formatId !== 'mp4',
              supportsMetadata: formatId !== 'gif',
              supportsLoop: ['webp', 'gif', 'apng'].includes(formatId),
              needsColorKeying: formatId === 'gif',
              isSupported: true,
            },
          ]}
        />
      );
    });

    const qualitySelect = screen.getByLabelText(
      /^Quality$/i
    ) as HTMLSelectElement;
    expect(qualitySelect).toBeEnabled();
    expect(qualitySelect.value).toBe('high');
    expect(Array.from(qualitySelect.options).map((o) => o.value)).toEqual([
      'low',
      'medium',
      'high',
      'very-high',
    ]);

    fireEvent.change(qualitySelect, { target: { value: 'very-high' } });
    expect(onQualityChange).toHaveBeenCalledWith('very-high');
  }

  // Disabled when no source is loaded
  cleanup();
  await act(async () => {
    render(<ConfigPanel {...defaultProps} inputSource={null} />);
  });
  expect(screen.getByLabelText(/^Quality$/i)).toBeDisabled();
});
