import type { Meta, StoryObj } from '@storybook/react-vite';
import { RenderingView } from './RenderingView';
import { createRef } from 'react';
import renderingViewSampleSvg from '@fixtures/rendering-view-sample.svg?raw';

const meta: Meta<typeof RenderingView> = {
  title: 'Components/RenderingView',
  component: RenderingView,
  args: {
    state: {
      isRendering: false,
      status: 'Ready to Export',
      progress: 0,
      meta: undefined,
    },
    inputSource: {
      formatId: 'svg',
      fileName: 'sample.svg',
      data: renderingViewSampleSvg,
    },
    originalDim: { width: 500, height: 500 },
    targetDim: { width: 1000, height: 1000 },
    backgroundColor: '#ffffff',
    isTransparent: false,
    onCancel: () => console.log('Cancel'),
    onClearError: () => console.log('Clear Error'),
    warnings: [],
  },
  render: (args) => {
    const rendererRef =
      createRef<
        React.ComponentRef<typeof RenderingView> extends never ? never : unknown
      >();
    return <RenderingView {...args} rendererRef={rendererRef} />;
  },
};

export default meta;
type Story = StoryObj<typeof RenderingView>;

export const Rendering: Story = {
  args: {
    state: {
      isRendering: true,
      status: 'Processing...',
      progress: 45,
      meta: {
        originalSize: '500x500',
        finalSize: '1920x1080',
        codec: 'h264',
        eta: 12,
      },
    },
  },
};

export const IdleWithSvg: Story = {
  args: {
    state: {
      isRendering: false,
      status: 'Ready to Export',
      progress: 0,
      meta: undefined,
    },
    originalDim: { width: 500, height: 500 },
    targetDim: { width: 1000, height: 1000 },
  },
};

export const ErrorState: Story = {
  args: {
    state: {
      isRendering: false,
      status: 'Error: Failed to render',
      progress: 0,
      meta: undefined,
    },
  },
};
