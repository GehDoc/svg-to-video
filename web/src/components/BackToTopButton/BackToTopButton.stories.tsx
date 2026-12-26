import type { Meta, StoryObj } from '@storybook/react-vite';
import { BackToTopButton } from './BackToTopButton';

const meta: Meta<typeof BackToTopButton> = {
  title: 'Components/BackToTopButton',
  component: BackToTopButton,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof BackToTopButton>;

export const Visible: Story = {
  args: {
    href: '#top',
    label: 'Back to top',
    revealWhen: { scrollY: -1 },
  },
  decorators: [
    (Story) => (
      <div style={{ minHeight: '180px', padding: '2rem' }}>
        <p>Scroll threshold satisfied — floating button shown bottom-right.</p>
        <Story />
      </div>
    ),
  ],
};
