import type { Meta, StoryObj } from '@storybook/react-vite';
import { HorizontalScroller } from './HorizontalScroller';

const meta: Meta<typeof HorizontalScroller> = {
  title: 'Components/HorizontalScroller',
  component: HorizontalScroller,
  parameters: {
    layout: 'padded',
  },
};

export default meta;
type Story = StoryObj<typeof HorizontalScroller>;

export const OverflowingTabs: Story = {
  render: () => (
    <div style={{ maxWidth: '320px' }}>
      <HorizontalScroller
        ariaLabel="Overflowing tabs"
        prevLabel="Scroll tabs left"
        nextLabel="Scroll tabs right"
      >
        <div style={{ display: 'flex', gap: '0.5rem', width: 'max-content' }}>
          <span>Tab One</span>
          <span>Tab Two</span>
          <span>Tab Three</span>
          <span>Tab Four</span>
          <span>Tab Five</span>
          <span>Tab Six</span>
        </div>
      </HorizontalScroller>
    </div>
  ),
};
