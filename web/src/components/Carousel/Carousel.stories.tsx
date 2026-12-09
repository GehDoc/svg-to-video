import type { Meta, StoryObj } from '@storybook/react-vite';
import { Carousel } from './Carousel';
import './Carousel.stories.scss';

const meta: Meta<typeof Carousel> = {
  title: 'Components/Carousel',
  component: Carousel,
};

export default meta;
type Story = StoryObj<typeof Carousel>;

export const Default: Story = {
  render: () => (
    <div className="carousel-story-container">
      <Carousel
        ariaLabel="Sample card carousel"
        prevLabel="Previous items"
        nextLabel="Next items"
      >
        <div className="carousel-story-card">Card 1</div>
        <div className="carousel-story-card">Card 2</div>
        <div className="carousel-story-card">Card 3</div>
        <div className="carousel-story-card">Card 4</div>
        <div className="carousel-story-card">Card 5</div>
        <div className="carousel-story-card">Card 6</div>
      </Carousel>
    </div>
  ),
};
