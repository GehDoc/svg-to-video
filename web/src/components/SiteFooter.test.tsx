/**
 * @vitest-environment jsdom
 */
import { render, screen, fireEvent } from '@testing-library/react';
import { SiteFooter } from './SiteFooter';
import { expect, test, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';

test('SiteFooter renders brand, version, license, ecosystem links, and back to top', () => {
  const trackMock = vi.fn();
  vi.stubGlobal('umami', { track: trackMock });

  render(<SiteFooter />);

  expect(screen.getByText(/SVG to Video Studio/i)).toBeInTheDocument();
  expect(screen.getByText(/100% client-side rendering/i)).toBeInTheDocument();
  const licenseLink = screen.getByRole('link', { name: /MIT License/i });
  expect(licenseLink).toBeInTheDocument();
  expect(licenseLink).toHaveAttribute('target', '_blank');

  // Ecosystem links
  const githubLink = screen.getByRole('link', { name: /^GitHub$/i });
  expect(githubLink).toHaveAttribute('target', '_blank');
  fireEvent.click(githubLink);
  expect(trackMock).toHaveBeenCalledWith(
    'click-source-code',
    expect.anything()
  );

  expect(screen.getByRole('link', { name: /^npm$/i })).toHaveAttribute(
    'target',
    '_blank'
  );
  expect(screen.getByRole('link', { name: /^Docker Hub$/i })).toHaveAttribute(
    'target',
    '_blank'
  );
  expect(screen.getByRole('link', { name: /^MCP Registry$/i })).toHaveAttribute(
    'target',
    '_blank'
  );
  expect(
    screen.getByRole('link', { name: /^HuggingFace Space$/i })
  ).toHaveAttribute('target', '_blank');
  expect(
    screen.getByRole('link', { name: /^Glama\.ai MCP$/i })
  ).toHaveAttribute('target', '_blank');

  const bugLink = screen.getByRole('link', {
    name: /^Bug or Suggest Improvement$/i,
  });
  expect(bugLink).toHaveAttribute('target', '_blank');
  fireEvent.click(bugLink);
  expect(trackMock).toHaveBeenCalledWith(
    'click-issue-report',
    expect.anything()
  );

  expect(
    screen.getByRole('link', { name: /^Contributing Guide$/i })
  ).toHaveAttribute('target', '_blank');

  // Back to top
  expect(
    screen.getByRole('link', { name: /Back to top/i })
  ).toBeInTheDocument();
});
