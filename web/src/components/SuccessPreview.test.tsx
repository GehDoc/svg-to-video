// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { test, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { SuccessPreview } from './SuccessPreview';

afterEach(cleanup);

test('SuccessPreview renders image for image mime types and checkerboard when transparent', () => {
  const { container } = render(
    <SuccessPreview
      fileName="animation.webp"
      renderedUrl="blob:test.webp"
      mimeType="image/webp"
      isTransparent={true}
    />
  );

  expect(container.querySelector('.success-preview')).toHaveClass(
    'success-preview--transparent'
  );
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:test.webp');
  expect(screen.queryByTestId('video-preview')).not.toBeInTheDocument();
});

test('SuccessPreview shows fallback notice on video error and resets on new URL', () => {
  const { container, rerender } = render(
    <SuccessPreview
      fileName="animation.mov"
      renderedUrl="blob:mov-1"
      mimeType="video/quicktime"
      isTransparent={false}
      loop={false}
    />
  );

  const preview = container.querySelector('.success-preview');
  expect(preview).not.toHaveClass('success-preview--transparent');

  const video = screen.getByTestId('video-preview') as HTMLVideoElement;
  expect(video).toHaveAttribute('src', 'blob:mov-1');
  expect(video.loop).toBe(false);

  fireEvent.error(video);
  expect(screen.getByRole('status')).toHaveTextContent(/animation\.mov/i);
  expect(screen.queryByTestId('video-preview')).not.toBeInTheDocument();

  rerender(
    <SuccessPreview
      fileName="animation.webm"
      renderedUrl="blob:webm-2"
      mimeType="video/webm"
      isTransparent={true}
    />
  );

  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  const nextVideo = screen.getByTestId('video-preview') as HTMLVideoElement;
  expect(nextVideo).toHaveAttribute('src', 'blob:webm-2');
  expect(nextVideo.loop).toBe(true);
  expect(preview).toHaveClass('success-preview--transparent');
});
