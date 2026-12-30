import type { Meta, StoryObj } from '@storybook/react-vite';
import type { InputSource } from '@shared/inputFormats';
import './ConfigPanel.stories.scss';
import { ConfigPanel } from './ConfigPanel';

const SAMPLE_SVG_SOURCE: InputSource = {
  formatId: 'svg',
  data: '<svg></svg>',
  fileName: 'animation.svg',
};

const meta: Meta<typeof ConfigPanel> = {
  title: 'Components/ConfigPanel',
  component: ConfigPanel,
  args: {
    inputSource: null,
    onInputSourceChange: (s) => console.log('Input source change', s.fileName),
    duration: 5,
    onDurationChange: (d) => console.log('Duration change', d),
    hold: 0,
    onHoldChange: (h) => console.log('Hold change', h),
    fps: 60,
    onFpsChange: (f) => console.log('FPS change', f),
    preset: 'original',
    onPresetChange: (p) => console.log('Preset change', p),
    scale: 1,
    onScaleChange: (s) => console.log('Scale change', s),
    backgroundColor: '#ffffff',
    onBackgroundColorChange: (c) => console.log('Background color change', c),
    format: 'webm',
    onFormatChange: (f) => console.log('Format change', f),
    quality: 'high',
    onQualityChange: (q) => console.log('Quality change', q),
    isTransparent: false,
    onIsTransparentChange: (t) => console.log('Is transparent change', t),
    captureMethod: 'optimal',
    onCaptureMethodChange: (m) => console.log('Capture method change', m),
    isDragging: false,
    onIsDraggingChange: (d) => console.log('Is dragging change', d),
    state: { isRendering: false, status: 'Idle', progress: 0 },
    onStartRender: () => console.log('Start render'),
    originalDim: { isDimensionsDetected: false },
    renderedUrl: null,
    metadata: { title: '', comment: '' },
    onMetadataChange: (m) => console.log('Metadata change', m),
    loop: true,
    onLoopChange: (l) => console.log('Loop change', l),
    detectedDuration: 5,
    warnings: [],
  },
  decorators: [
    (Story) => (
      <div className="story-wrapper">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithSvg: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
  },
};

export const TransparentEnabled: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'webm',
    isTransparent: true,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
  },
};

export const TransparentDisabled: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'mp4',
    isTransparent: false,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
  },
};

export const Rendering: Story = {
  args: {
    state: { isRendering: true, status: 'Processing...', progress: 45 },
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
  },
};

export const WithError: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    originalDim: { isDimensionsDetected: false },
  },
};

export const LoopSupportedAnimated: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'gif',
    loop: true,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
  },
};

export const LoopDisabledVideo: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    format: 'mp4',
    loop: true,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
  },
};

export const WithDurationWarning: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    duration: 350,
    detectedDuration: 350,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
    warnings: [
      {
        id: 'long-duration',
        message:
          'Total timeline (350s) exceeds 5 minutes (300s). Browser export may take significant time; consider shortening the timeline or using the CLI/Docker.',
      },
    ],
  },
};

export const WithCustomDuration: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    duration: 10,
    detectedDuration: 3.5,
    originalDim: { width: 1920, height: 1080, isDimensionsDetected: true },
    targetDim: { width: 1920, height: 1080 },
  },
};
