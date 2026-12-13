import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getProbeMetadata, ensureOutputDir } from '../../tests/helpers/e2e.js';
import {
  getTestOutputPath,
  exportStudioVideo,
  gotoIsolated,
} from './helpers/web-e2e.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const TEST_METADATA = {
  title: 'E2E Metadata Test',
  comment: 'This is a comment for E2E testing.',
};

// Ensure output dir for E2E verification
ensureOutputDir();

test.describe('Rendering Pipeline: Metadata Integrity', () => {
  test.describe('Supported Formats (MP4, WebM, WebP, aPNG, GIF)', () => {
    const supportedFormats = [
      { id: 'mp4', extension: '.mp4' },
      { id: 'webm', extension: '.webm' },
      { id: 'webp', extension: '.webp' },
      { id: 'apng', extension: '.png' },
      { id: 'gif', extension: '.gif' },
    ];

    for (const format of supportedFormats) {
      test(`should correctly embed and verify metadata for ${format.id.toUpperCase()}`, async ({
        page,
      }, testInfo) => {
        await gotoIsolated(page);

        const svgPath = path.resolve(
          __dirname,
          '../../tests/fixtures/demo-fixture.svg'
        );

        const download = await exportStudioVideo(page, svgPath, {
          format: format.id,
          title: TEST_METADATA.title,
          comment: TEST_METADATA.comment,
          duration: '0.2',
          fps: '10',
        });

        const suggestedName = download.suggestedFilename();
        expect(suggestedName).toBe(`demo-fixture${format.extension}`);

        const outputPath = getTestOutputPath(testInfo, suggestedName);
        await download.saveAs(outputPath);

        const metadata = getProbeMetadata(outputPath);

        // Helper to find a tag case-insensitively, with or without "TAG:" prefix

        const findTag = (tagName: string) => {
          const lowerTag = tagName.toLowerCase();
          for (const [key, value] of Object.entries(metadata)) {
            const cleanKey = key.replace(/^TAG:/, '').toLowerCase();
            if (cleanKey === lowerTag || cleanKey.endsWith('/' + lowerTag))
              return value;
          }
          return undefined;
        };

        const title = findTag('title');
        const comment = findTag('comment') || findTag('description');

        expect(
          title,
          `Title metadata missing or incorrect for ${format.id}`
        ).toBe(TEST_METADATA.title);

        expect(comment).toContain(TEST_METADATA.comment);
        expect(comment).toMatch(
          /Converted from SVG by svg-to-video v\d+\.\d+\.\d+ \(https:\/\/gehdoc\.github\.io\/svg-to-video\/\)/
        );
      });
    }
  });
});
