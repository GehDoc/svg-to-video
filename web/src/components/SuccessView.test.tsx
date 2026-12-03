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
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>
  );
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
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  expect(screen.getByText(/Render Complete/i)).toBeInTheDocument();
  expect(screen.getByText(/test.mp4/i)).toBeInTheDocument();
  expect(screen.getByTestId('video-preview')).toBeInTheDocument();
});

test('SuccessView video preview respects loop setting', () => {
  const { rerender } = renderWithProviders(
    <SuccessView
      fileName="test.mp4"
      fileSize="1.2 MB"
      renderedUrl="blob:test"
      mimeType="video/mp4"
      loop={false}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  const video = screen.getByTestId('video-preview') as HTMLVideoElement;
  expect(video.loop).toBe(false);

  rerender(
    <QueryClientProvider
      client={(() => {
        const c = new QueryClient();
        c.setQueryData(['github-repo-stars'], 100);
        return c;
      })()}
    >
      <SuccessView
        fileName="test.mp4"
        fileSize="1.2 MB"
        renderedUrl="blob:test"
        mimeType="video/mp4"
        loop={true}
        onDownload={vi.fn()}
        onBack={vi.fn()}
      />
    </QueryClientProvider>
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
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  expect(screen.getByText(/Enjoying SVG to Video\?/i)).toBeInTheDocument();

  const starLink = screen.getByRole('link', {
    name: /Star svg-to-video on GitHub/i,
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
  const { container, rerender } = renderWithProviders(
    <SuccessView
      fileName="test.png"
      fileSize="100 KB"
      renderedUrl="blob:test.png"
      mimeType="image/png"
      isTransparent={true}
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );

  const preview = container.querySelector('.success-preview');
  expect(preview).toHaveClass('success-preview--transparent');

  rerender(
    <QueryClientProvider
      client={(() => {
        const c = new QueryClient();
        c.setQueryData(['github-repo-stars'], 100);
        return c;
      })()}
    >
      <SuccessView
        fileName="test.png"
        fileSize="100 KB"
        renderedUrl="blob:test.png"
        mimeType="image/png"
        isTransparent={false}
        onDownload={vi.fn()}
        onBack={vi.fn()}
      />
    </QueryClientProvider>
  );
  expect(preview).not.toHaveClass('success-preview--transparent');
});

test('SuccessView renders img tag for png/gif (image/ MIME types)', () => {
  const { rerender } = renderWithProviders(
    <SuccessView
      fileName="test.png"
      fileSize="100 KB"
      renderedUrl="blob:test.png"
      mimeType="image/png"
      onDownload={vi.fn()}
      onBack={vi.fn()}
    />
  );
  expect(screen.getByRole('img')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:test.png');
  expect(screen.queryByTestId('video-preview')).not.toBeInTheDocument();

  rerender(
    <QueryClientProvider
      client={(() => {
        const c = new QueryClient();
        c.setQueryData(['github-repo-stars'], 100);
        return c;
      })()}
    >
      <SuccessView
        fileName="test.gif"
        fileSize="100 KB"
        renderedUrl="blob:test.gif"
        mimeType="image/gif"
        onDownload={vi.fn()}
        onBack={vi.fn()}
      />
    </QueryClientProvider>
  );
  expect(screen.getByRole('img')).toBeInTheDocument();
  expect(screen.getByRole('img')).toHaveAttribute('src', 'blob:test.gif');
  expect(screen.queryByTestId('video-preview')).not.toBeInTheDocument();
});
