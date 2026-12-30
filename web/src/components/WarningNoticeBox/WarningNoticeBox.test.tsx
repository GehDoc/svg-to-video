// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react';
import { test, expect, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { composeStories } from '@storybook/react';
import * as stories from './WarningNoticeBox.stories';

afterEach(cleanup);

const { SourceNotices, PerformanceWarnings, ProgressOverlayNotes, Empty } =
  composeStories(stories);

test('WarningNoticeBox renders nothing when warnings list is empty', () => {
  const { container } = render(<Empty />);
  expect(container).toBeEmptyDOMElement();
});

test('WarningNoticeBox renders keyboard-focusable live status box for ConfigPanel warnings', () => {
  render(<SourceNotices />);
  const box = screen.getByRole('status', { name: 'Capture notices' });
  expect(box).toHaveAttribute('tabindex', '0');
  expect(box).toHaveClass('warning-notice-box--source', 'source-warnings');
  expect(box).toHaveTextContent('Capture notices');
  expect(box).toHaveTextContent('animateColor');

  cleanup();
  render(<PerformanceWarnings />);
  const perfBox = screen.getByRole('status', { name: 'Performance warnings' });
  expect(perfBox).toHaveClass('warning-notice-box--render', 'render-warnings');
  expect(perfBox.querySelectorAll('li')).toHaveLength(2);
});

test('WarningNoticeBox renders non-live note region for ProgressOverlay active warnings', () => {
  render(<ProgressOverlayNotes />);
  const note = screen.getByRole('note', { name: 'Active render warnings' });
  expect(note).toHaveAttribute('tabindex', '0');
  expect(note).toHaveClass('warning-notice-box--progress', 'progress-warnings');
  expect(note).toHaveTextContent('Active warnings');
});
