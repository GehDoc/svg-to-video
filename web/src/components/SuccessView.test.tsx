// @vitest-environment jsdom
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { test, expect, afterEach, beforeEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { SuccessView } from './SuccessView';
import pkg from '../../package.json';

const trackMock = vi.fn();

const renderWithProviders = (ui: React.ReactElement) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
      },
    },
  });
  client.setQueryData(['github-repo-stars'], 100);
  const result = render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>
  );
  return {
    ...result,
    rerenderWithProviders: (nextUi: React.ReactElement) =>
      result.rerender(
        <QueryClientProvider client={client}>{nextUi}</QueryClientProvider>
      ),
  };
};

beforeEach(() => {
  trackMock.mockClear();
  vi.stubGlobal('umami', { track: trackMock });
});

afterEach(cleanup);

test('SuccessView renders MP4 success state correctly', () => {
  renderWithProviders(
    <SuccessView
      fileName="test.mp4"
      fileSize="1.2 MB"
      renderedUrl="blob:test"
      mimeType="video/mp4"
      inputFormat="svg"
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  expect(screen.getByText(/Render Complete/i)).toBeInTheDocument();
  expect(screen.getByText(/test.mp4/i)).toBeInTheDocument();
  expect(screen.getByTestId('video-preview')).toBeInTheDocument();
  expect(document.querySelector('.success-support .star-button')).toHaveClass(
    'is-celebrating'
  );
  expect(
    document.querySelector('.success-support .success-sponsor-btn')
  ).toHaveClass('is-celebrating');
});

test('SuccessView video preview respects loop setting', () => {
  const { rerenderWithProviders } = renderWithProviders(
    <SuccessView
      fileName="test.mp4"
      fileSize="1.2 MB"
      renderedUrl="blob:test"
      mimeType="video/mp4"
      inputFormat="svg"
      loop={false}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  const video = screen.getByTestId('video-preview') as HTMLVideoElement;
  expect(video.loop).toBe(false);

  rerenderWithProviders(
    <SuccessView
      fileName="test.mp4"
      fileSize="1.2 MB"
      renderedUrl="blob:test"
      mimeType="video/mp4"
      inputFormat="svg"
      loop={true}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );
  expect(video.loop).toBe(true);
});

test('SuccessView handles copy action', async () => {
  const onCopyOverride = vi.fn().mockResolvedValue(true);

  renderWithProviders(
    <SuccessView
      fileName="test.mp4"
      fileSize="1.2 MB"
      renderedUrl="blob:test"
      mimeType="video/mp4"
      format="mp4"
      inputFormat="svg"
      isTransparent={false}
      onDownload={vi.fn()}
      onBack={vi.fn()}
      onCopyOverride={onCopyOverride}
    />
  );

  const copyBtn = screen.getByRole('button', { name: /Copy Data URL/i });
  fireEvent.click(copyBtn);

  expect(onCopyOverride).toHaveBeenCalled();
  await waitFor(() =>
    expect(trackMock).toHaveBeenCalledWith('copy-data-url', {
      success: true,
      format: 'mp4',
      inputFormat: 'svg',
      isTransparent: false,
      version: pkg.version,
    })
  );

  // Verify success class is applied
  await waitFor(() => expect(copyBtn).toHaveClass('copy-button--success'));
  // Verify success icon is present
  expect(copyBtn.querySelector('.icon-success')).toBeInTheDocument();
});

test('SuccessView renders GitHub Star and Sponsor links and tracks clicks', () => {
  renderWithProviders(
    <SuccessView
      fileName="test.mp4"
      fileSize="1.2 MB"
      renderedUrl="blob:test"
      mimeType="video/mp4"
      inputFormat="svg"
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  expect(screen.getByText(/Enjoying SVG to Video\?/i)).toBeInTheDocument();

  const starLink = screen.getByRole('link', {
    name: /Star/i,
  });
  expect(starLink).toHaveAttribute(
    'href',
    'https://github.com/GehDoc/svg-to-video'
  );
  expect(starLink).toHaveClass('is-celebrating');

  fireEvent.click(starLink);
  expect(trackMock).toHaveBeenCalledWith('click-star', {
    location: 'success-view',
    version: pkg.version,
  });

  const sponsorLink = screen.getByRole('link', {
    name: /Sponsor me on GitHub/i,
  });
  expect(sponsorLink).toHaveAttribute(
    'href',
    'https://github.com/sponsors/GehDoc'
  );

  fireEvent.click(sponsorLink);
  expect(trackMock).toHaveBeenCalledWith('click-sponsor', {
    location: 'success-view',
    version: pkg.version,
  });
});

test('SuccessView applies checkerboard class when isTransparent is true', () => {
  const { container, rerenderWithProviders } = renderWithProviders(
    <SuccessView
      fileName="test.png"
      fileSize="100 KB"
      renderedUrl="blob:test.png"
      mimeType="image/png"
      inputFormat="svg"
      isTransparent={true}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  const preview = container.querySelector('.success-preview');
  expect(preview).toHaveClass('success-preview--transparent');

  rerenderWithProviders(
    <SuccessView
      fileName="test.png"
      fileSize="100 KB"
      renderedUrl="blob:test.png"
      mimeType="image/png"
      inputFormat="svg"
      isTransparent={false}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );
  expect(preview).not.toHaveClass('success-preview--transparent');
});

test('SuccessView renders img tag for png/gif (image/ MIME types)', () => {
  const { rerenderWithProviders } = renderWithProviders(
    <SuccessView
      fileName="test.png"
      fileSize="100 KB"
      renderedUrl="blob:test.png"
      mimeType="image/png"
      inputFormat="svg"
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );
  expect(screen.getByRole('img')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:test.png');
  expect(screen.queryByTestId('video-preview')).not.toBeInTheDocument();

  rerenderWithProviders(
    <SuccessView
      fileName="test.gif"
      fileSize="100 KB"
      renderedUrl="blob:test.gif"
      mimeType="image/gif"
      inputFormat="svg"
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );
  expect(screen.getByRole('img')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:test.gif');
  expect(screen.queryByTestId('video-preview')).not.toBeInTheDocument();
});

test('SuccessView shows browser preview fallback notice on video error and resets on new URL', () => {
  const { container, rerenderWithProviders } = renderWithProviders(
    <SuccessView
      fileName="animation.mov"
      fileSize="1.5 MB"
      renderedUrl="blob:mov-1"
      mimeType="video/quicktime"
      format="mov"
      inputFormat="svg"
      isTransparent={true}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  const preview = container.querySelector('.success-preview');
  expect(preview).toHaveClass('success-preview--transparent');

  fireEvent.error(screen.getByTestId('video-preview'));

  const fallback = screen.getByRole('status');
  expect(fallback).toHaveTextContent(
    /Browser preview is unavailable for this video format/i
  );
  expect(fallback).toHaveTextContent(/animation\.mov/i);
  expect(screen.queryByTestId('video-preview')).not.toBeInTheDocument();
  expect(preview).toHaveClass('success-preview--transparent');

  rerenderWithProviders(
    <SuccessView
      fileName="animation.webm"
      fileSize="1.1 MB"
      renderedUrl="blob:webm-2"
      mimeType="video/webm"
      format="webm"
      inputFormat="svg"
      isTransparent={true}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByTestId('video-preview')).toBeInTheDocument();
  expect(preview).toHaveClass('success-preview--transparent');
});
