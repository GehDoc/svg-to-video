import type { Meta, StoryObj } from '@storybook/react-vite';
import seoData from '../../generated/seoDocumentation.json';
import { FormatComparisonTable } from './FormatComparisonTable';

const meta: Meta<typeof FormatComparisonTable> = {
  title: 'Components/FormatComparisonTable',
  component: FormatComparisonTable,
  parameters: {
    layout: 'padded',
  },
};

export default meta;
type Story = StoryObj<typeof FormatComparisonTable>;

export const Default: Story = {
  args: {
    items: seoData.formatComparisons,
  },
};
