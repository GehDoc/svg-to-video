// @vitest-environment jsdom
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { ErrorView } from './ErrorView';

describe('ErrorView', () => {
  it('renders summary without technical detail when detail is omitted', () => {
    const onClose = vi.fn();
    const { container } = render(
      <ErrorView message="Error: Failed to load" onClose={onClose} />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Error: Failed to load'
    );
    expect(container.querySelector('.error-detail')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders secondary technical detail block when detail is provided and closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <ErrorView
        message="Error: Your browser's MP4 encoder failed."
        detail="NotSupportedError: The given encoding is not supported."
        onClose={onClose}
      />
    );

    expect(
      screen.getByText(
        'NotSupportedError: The given encoding is not supported.'
      )
    ).toHaveClass('error-detail');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
