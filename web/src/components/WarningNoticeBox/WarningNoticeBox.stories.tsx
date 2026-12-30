import type { Meta, StoryObj } from '@storybook/react-vite';
import { WarningNoticeBox } from './WarningNoticeBox';

const meta: Meta<typeof WarningNoticeBox> = {
  title: 'Components/WarningNoticeBox',
  component: WarningNoticeBox,
  tags: ['autodocs'],
};

export default meta;
type Story = StoryObj<typeof WarningNoticeBox>;

export const SourceNotices: Story = {
  args: {
    title: 'Capture notices',
    role: 'status',
    ariaLabel: 'Capture notices',
    variant: 'source',
    warnings: [
      {
        id: 'source-0',
        message: 'SVG uses deprecated <animateColor>, which may not animate.',
      },
    ],
  },
};

export const PerformanceWarnings: Story = {
  args: {
    title: 'Performance warnings',
    role: 'status',
    ariaLabel: 'Performance warnings',
    variant: 'render',
    warnings: [
      {
        id: 'long-duration',
        message:
          'Total timeline (350s) exceeds 5 minutes (300s). Browser export may take significant time.',
      },
      {
        id: 'heavy-workload',
        message:
          'Heavy browser workload (3840x2160, 10500 frames). Consider switching Resolution to 1080p or 720p.',
      },
    ],
  },
};

export const ProgressOverlayNotes: Story = {
  args: {
    title: 'Active warnings',
    role: 'note',
    ariaLabel: 'Active render warnings',
    variant: 'progress',
    warnings: PerformanceWarnings.args?.warnings ?? [],
  },
};

export const Empty: Story = {
  args: {
    title: 'Performance warnings',
    role: 'status',
    ariaLabel: 'Performance warnings',
    variant: 'render',
    warnings: [],
  },
};
