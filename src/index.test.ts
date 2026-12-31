import { describe, test } from 'node:test';
import assert from 'node:assert';
import { getFrameFilename } from './index.js';

describe('getFrameFilename', () => {
  test('zero-pads frame numbers across padWidth boundaries', () => {
    assert.strictEqual(getFrameFilename(1, 1), '1.png');
    assert.strictEqual(getFrameFilename(3, 1), '3.png');
    assert.strictEqual(getFrameFilename(1, 2), '01.png');
    assert.strictEqual(getFrameFilename(1, 3), '001.png');
    assert.strictEqual(getFrameFilename(7, 3), '007.png');
    assert.strictEqual(getFrameFilename(12, 3), '012.png');
    assert.strictEqual(getFrameFilename(100, 3), '100.png');
    assert.strictEqual(getFrameFilename(7, 4), '0007.png');
  });

  test('does not truncate frame numbers exceeding padWidth', () => {
    assert.strictEqual(getFrameFilename(1000, 3), '1000.png');
  });
});
