// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { FormatSelector } from './FormatSelector';
import type { DiscoveredVideoFormat } from '../../utils/discoverFormats';

describe('FormatSelector', () => {
  afterEach(() => {
    cleanup();
  });
  const mockFormats: DiscoveredVideoFormat[] = [
    {
      id: 'webm',
      label: 'WebM',
      supportsAlpha: true,
      supportsMetadata: true,
      supportsLoop: false,
      extension: '.webm',
      mimeType: 'video/webm',
      needsColorKeying: false,
      isSupported: true,
    },
    {
      id: 'mp4',
      label: 'MP4',
      supportsAlpha: false,
      supportsMetadata: true,
      supportsLoop: false,
      extension: '.mp4',
      mimeType: 'video/mp4',
      needsColorKeying: false,
      isSupported: true,
    },
    {
      id: 'apng',
      label: 'aPNG',
      supportsAlpha: true,
      supportsMetadata: false,
      supportsLoop: true,
      extension: '.png',
      mimeType: 'image/png',
      needsColorKeying: false,
      isSupported: true,
    },
    {
      id: 'gif',
      label: 'GIF',
      supportsAlpha: true,
      supportsMetadata: false,
      supportsLoop: true,
      extension: '.gif',
      mimeType: 'image/gif',
      needsColorKeying: true,
      isSupported: true,
    },
    {
      id: 'mov',
      label: 'MOV',
      supportsAlpha: false,
      supportsMetadata: true,
      supportsLoop: false,
      extension: '.mov',
      mimeType: 'video/quicktime',
      needsColorKeying: false,
      isSupported: true,
    },
  ];

  it('should render options grouped by alpha support', () => {
    render(
      <FormatSelector formats={mockFormats} value="mp4" onChange={vi.fn()} />
    );

    const groups = screen.getAllByRole('group');
    expect(groups.length).toBe(2);
    expect(groups[0].getAttribute('label')).toBe('Supports Alpha');
    expect(groups[1].getAttribute('label')).toBe('Standard');

    // Check individual options in groups
    const alphaOptions = Array.from(groups[0].querySelectorAll('option')).map(
      (o) => o.value
    );
    expect(alphaOptions).toContain('webm');
    expect(alphaOptions).toContain('apng');
    expect(alphaOptions).toContain('gif');

    const standardOptions = Array.from(
      groups[1].querySelectorAll('option')
    ).map((o) => o.value);
    expect(standardOptions).toContain('mp4');
    expect(standardOptions).toContain('mov');
  });

  it('should call onChange when selection changes', () => {
    const handleChange = vi.fn();
    render(
      <FormatSelector
        formats={mockFormats}
        value="mp4"
        onChange={handleChange}
      />
    );

    const select = screen.getByLabelText('Output Format') as HTMLSelectElement;

    fireEvent.change(select, { target: { value: 'webm' } });

    expect(handleChange).toHaveBeenCalledWith('webm');
  });

  it('should disable unsupported options and show hint text below selector', () => {
    const formatsWithUnsupported: DiscoveredVideoFormat[] = [
      {
        id: 'webm',
        label: 'WebM',
        supportsAlpha: true,
        supportsMetadata: true,
        supportsLoop: false,
        extension: '.webm',
        mimeType: 'video/webm',
        needsColorKeying: false,
        isSupported: true,
      },
      {
        id: 'mp4',
        label: 'MP4',
        supportsAlpha: false,
        supportsMetadata: true,
        supportsLoop: false,
        extension: '.mp4',
        mimeType: 'video/mp4',
        needsColorKeying: false,
        isSupported: false,
      },
    ];

    render(
      <FormatSelector
        formats={formatsWithUnsupported}
        value="webm"
        onChange={vi.fn()}
      />
    );

    const webmOption = screen.getByRole('option', {
      name: 'WebM',
    }) as HTMLOptionElement;
    const mp4Option = screen.getByRole('option', {
      name: 'MP4',
    }) as HTMLOptionElement;

    expect(webmOption.disabled).toBe(false);
    expect(mp4Option.disabled).toBe(true);
    expect(
      screen.getByText(
        'Some formats are disabled because they are not supported by your browser.'
      )
    ).toBeInTheDocument();
  });
});
