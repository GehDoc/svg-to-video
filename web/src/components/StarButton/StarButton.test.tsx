// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { StarButton } from './StarButton';
import * as starHook from '../../hooks/useGitHubRepoStars';

const renderWithClient = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  const result = render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
  return {
    ...result,
    rerenderWithClient: (nextUi: React.ReactElement) =>
      result.rerender(
        <QueryClientProvider client={queryClient}>{nextUi}</QueryClientProvider>
      ),
  };
};

describe('StarButton', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders star button with star count when available', () => {
    vi.spyOn(starHook, 'useGitHubRepoStars').mockReturnValue({
      stars: 128,
      isLoading: false,
      isError: false,
    });

    renderWithClient(<StarButton />);

    const link = screen.getByRole('link', {
      name: /Star svg-to-video on GitHub \(128 stars\)/i,
    });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute(
      'href',
      'https://github.com/GehDoc/svg-to-video'
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText('Star')).toBeInTheDocument();
    expect(screen.getByText('128')).toBeInTheDocument();
  });

  it('renders fallback accessible name when stars are null', () => {
    vi.spyOn(starHook, 'useGitHubRepoStars').mockReturnValue({
      stars: null,
      isLoading: false,
      isError: false,
    });

    renderWithClient(<StarButton />);

    const link = screen.getByRole('link', {
      name: /^Star svg-to-video on GitHub$/i,
    });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('aria-label', 'Star svg-to-video on GitHub');
  });

  it('formats large star count with k suffix', () => {
    vi.spyOn(starHook, 'useGitHubRepoStars').mockReturnValue({
      stars: 2400,
      isLoading: false,
      isError: false,
    });

    renderWithClient(<StarButton />);

    expect(screen.getByText('2.4k')).toBeInTheDocument();
  });

  it('renders fallback badge without count when showCount is false', () => {
    vi.spyOn(starHook, 'useGitHubRepoStars').mockReturnValue({
      stars: 42,
      isLoading: false,
      isError: false,
    });

    renderWithClient(<StarButton showCount={false} />);

    expect(screen.queryByText('42')).not.toBeInTheDocument();
  });

  it('triggers onClick and tracking when clicked', () => {
    vi.spyOn(starHook, 'useGitHubRepoStars').mockReturnValue({
      stars: 10,
      isLoading: false,
      isError: false,
    });

    const onClickMock = vi.fn();
    renderWithClient(<StarButton onClick={onClickMock} />);

    const link = screen.getByRole('link', {
      name: /Star svg-to-video on GitHub/i,
    });
    fireEvent.click(link);

    expect(onClickMock).toHaveBeenCalledTimes(1);
  });

  it('applies celebrating class when celebrate is true', () => {
    vi.spyOn(starHook, 'useGitHubRepoStars').mockReturnValue({
      stars: 10,
      isLoading: false,
      isError: false,
    });

    const { rerenderWithClient } = renderWithClient(
      <StarButton celebrate={false} />
    );
    const link = screen.getByRole('link', {
      name: /Star svg-to-video on GitHub/i,
    });
    expect(link).not.toHaveClass('is-celebrating');

    rerenderWithClient(<StarButton celebrate={true} />);
    expect(
      screen.getByRole('link', { name: /Star svg-to-video on GitHub/i })
    ).toHaveClass('is-celebrating');
  });
});
