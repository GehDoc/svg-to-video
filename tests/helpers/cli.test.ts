import { describe, test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mergeMetadataComments } from '../../shared/metadata.js';
import { pkg } from '../../src/utils/packageInfo.js';
import {
  buildCliRenderArgs,
  cleanSuiteOutputDir,
  expectAttributionComment,
  getIsolatedCliPaths,
  getSuiteOutputDir,
} from './cli.js';

describe('CLI helper functions', () => {
  test('getIsolatedCliPaths supports extensionless legacy SVG names and explicit extensions', () => {
    const legacy = getIsolatedCliPaths(
      './out-dir-test/cli',
      'case-a',
      'loop-test',
      '.apng'
    );
    assert.ok(
      legacy.inputFile.endsWith(path.join('fixtures', 'loop-test.svg'))
    );
    assert.strictEqual(
      legacy.outDir,
      path.join('./out-dir-test/cli', 'case-a')
    );
    assert.strictEqual(
      legacy.outputFile,
      path.join('./out-dir-test/cli', 'case-a', 'loop-test.apng')
    );

    const lottie = getIsolatedCliPaths(
      './out-dir-test/cli-inputs',
      'lottie-mp4',
      'lottie-dot.json',
      '.mp4'
    );
    assert.ok(
      lottie.inputFile.endsWith(path.join('fixtures', 'lottie-dot.json'))
    );
    assert.strictEqual(
      lottie.outputFile,
      path.join('./out-dir-test/cli-inputs', 'lottie-mp4', 'lottie-dot.mp4')
    );
  });

  test('buildCliRenderArgs constructs deterministic CLI arguments', () => {
    assert.deepStrictEqual(
      buildCliRenderArgs('in.svg', 'out', {
        fps: '10',
        duration: '0.5',
        format: 'mp4',
        extraArgs: ['--quiet'],
        force: true,
      }),
      [
        'in.svg',
        '10',
        'out',
        '-d',
        '0.5',
        '--format',
        'mp4',
        '--quiet',
        '--force',
      ]
    );

    assert.deepStrictEqual(
      buildCliRenderArgs('in.svg', 'out', {
        fps: '6',
      }),
      ['in.svg', '6', 'out', '--force']
    );

    assert.deepStrictEqual(
      buildCliRenderArgs('in.svg', 'out', {
        fps: '6',
        force: true,
      }),
      ['in.svg', '6', 'out', '--force']
    );

    assert.deepStrictEqual(
      buildCliRenderArgs('in.svg', 'out', {
        fps: '6',
        force: false,
      }),
      ['in.svg', '6', 'out']
    );

    assert.deepStrictEqual(
      buildCliRenderArgs('in.svg', 'out', {
        fps: '6',
        force: false,
        extraArgs: ['-f'],
      }),
      ['in.svg', '6', 'out', '-f']
    );
  });

  test('expectAttributionComment normalizes container tag keys and user comment prefixes', () => {
    expectAttributionComment(
      {
        'TAG:COMMENT': mergeMetadataComments(
          'Test Comment',
          pkg.version,
          'SVG'
        ),
      },
      'SVG',
      'Test Comment'
    );
    expectAttributionComment(
      {
        'TAG:description': mergeMetadataComments(
          'aPNG Comment',
          pkg.version,
          'SVG'
        ),
      },
      'SVG',
      'aPNG Comment'
    );
    expectAttributionComment(
      {
        'TAG:comment': mergeMetadataComments(
          undefined,
          pkg.version,
          'Lottie JSON'
        ),
      },
      'Lottie JSON'
    );
    assert.throws(
      () =>
        expectAttributionComment(
          { 'TAG:comment': 'unrelated' },
          'SVG',
          'Missing'
        ),
      /AssertionError/
    );
  });

  test('getSuiteOutputDir and cleanSuiteOutputDir manage suite output directories cleanly', () => {
    assert.strictEqual(
      getSuiteOutputDir('cli-formats'),
      path.join('./out-dir-test', 'cli-formats')
    );

    const tmpSuite = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-helper-test-'));
    fs.writeFileSync(path.join(tmpSuite, 'artifact.txt'), 'ok');
    assert.strictEqual(fs.existsSync(tmpSuite), true);

    cleanSuiteOutputDir(tmpSuite);
    assert.strictEqual(fs.existsSync(tmpSuite), false);
    // Calling cleanSuiteOutputDir again on a non-existent dir is a safe no-op
    cleanSuiteOutputDir(tmpSuite);
  });
});
