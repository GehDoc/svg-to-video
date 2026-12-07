import type { Meta, StoryObj } from '@storybook/react-vite';
import { Dropzone } from './Dropzone';
import type { InputSource } from '@shared/inputFormats';

const SAMPLE_SVG_SOURCE: InputSource = {
  formatId: 'svg',
  data: '<svg></svg>',
  fileName: 'sample.svg',
};

const meta: Meta<typeof Dropzone> = {
  title: 'Components/Dropzone',
  component: Dropzone,
};

export default meta;
type Story = StoryObj<typeof Dropzone>;

export const Default: Story = {
  args: {
    inputSource: null,
    isDragging: false,
  },
};

export const HasContent: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    isDragging: false,
  },
};

export const Disabled: Story = {
  args: {
    inputSource: null,
    disabled: true,
  },
};

export const DisabledWithContent: Story = {
  args: {
    inputSource: SAMPLE_SVG_SOURCE,
    disabled: true,
  },
};
