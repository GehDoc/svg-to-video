import { test, describe } from 'node:test';
import assert from 'node:assert';
import { validateOptions, validateTotalFrames } from './validateOptions.js';

describe('validateOptions', () => {
  test('should throw error when scale is set without resolution original', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 2,
          resolution: '1080p',
          transparent: false,
          bgColor: '#ffffff',
        }),
      /--scale can only be used with --resolution original/
    );
  });

  test('should throw error when resolution dimension exceeds maximum limit of 7680px', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: '10000x1080',
          transparent: false,
          bgColor: '#ffffff',
        }),
      /Custom resolution dimensions must not exceed 7680 pixels/
    );
  });

  test('should throw error when transparent is set for format without alpha support', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: true,
          bgColor: '#ffffff',
          format: 'mp4',
        }),
      /Format "mp4" does not support transparency/
    );
  });

  test('should enforce transparent and bgColor constraints based on format needsColorKeying', () => {
    // GIF has needsColorKeying: true, so transparent + custom bgColor is allowed
    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: true,
        bgColor: '#000000',
        format: 'gif',
      })
    );

    // webm has needsColorKeying: false, so transparent + custom bgColor throws
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: true,
          bgColor: '#000000',
          format: 'webm',
        }),
      /--transparent and --bg-color cannot be used together for format "webm"/
    );

    // apng has needsColorKeying: false, so transparent + custom bgColor throws
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: true,
          bgColor: '#000000',
          format: 'apng',
        }),
      /--transparent and --bg-color cannot be used together for format "apng"/
    );

    // webp has needsColorKeying: false, so transparent + custom bgColor throws
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: true,
          bgColor: '#000000',
          format: 'webp',
        }),
      /--transparent and --bg-color cannot be used together for format "webp"/
    );

    // Transparent format without bgColor passes
    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: true,
      })
    );

    // webm with explicit #ffffff bgColor also throws because webm does not need color keying
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: true,
          bgColor: '#ffffff',
          format: 'webm',
        }),
      /--transparent and --bg-color cannot be used together for format "webm"/
    );

    // GIF with translucent hex bgColor throws (color-keyed matte requires opaque RGB hex)
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: true,
          bgColor: '#ff000080',
          format: 'gif',
        }),
      /Translucent background color "#ff000080" cannot be used with transparent format "gif"/
    );

    // Non-hex CSS colors are rejected
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          bgColor: 'rgb(255, 0, 0)',
          format: 'mp4',
        }),
      /Invalid background color "rgb\(255, 0, 0\)"\. Expected a hex color/
    );

    // Translucent hex is allowed for opaque backgrounds
    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: false,
        bgColor: '#ff000080',
        format: 'mp4',
      })
    );
  });

  test('should throw error when invalid format is provided', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          bgColor: '#ffffff',
          format: 'avi',
        }),
      /Invalid format "avi"\. Supported formats are:/
    );
  });

  test('should throw error when resolution string is invalid or contains non-positive numbers', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'invalid_res',
          transparent: false,
          bgColor: '#ffffff',
        }),
      /Invalid resolution option "invalid_res"/
    );

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: '0x1080',
          transparent: false,
          bgColor: '#ffffff',
        }),
      /Custom resolution dimensions must be positive numbers/
    );
  });

  test('should pass with valid formatted resolution strings', () => {
    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: '1080x1920',
        transparent: false,
        bgColor: '#ffffff',
      })
    );

    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: '1080x1080',
        transparent: false,
        bgColor: '#ffffff',
      })
    );
  });

  test('should throw error when crf is out of bounds or NaN', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          bgColor: '#ffffff',
          crf: -1,
        }),
      /CRF value must be a number between 0 and 63/
    );

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          bgColor: '#ffffff',
          crf: 64,
        }),
      /CRF value must be a number between 0 and 63/
    );
  });

  test('should throw error when quality is out of bounds or NaN', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          bgColor: '#ffffff',
          quality: 0,
        }),
      /Quality value must be a number between 1 and 100/
    );

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          bgColor: '#ffffff',
          quality: 101,
        }),
      /Quality value must be a number between 1 and 100/
    );
  });

  test('should throw error when bitrate is invalid', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          bgColor: '#ffffff',
          bitrate: 'invalid_bitrate',
        }),
      /Invalid bitrate format/
    );
  });

  test('should pass with valid options', () => {
    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: '1080p',
        transparent: false,
        bgColor: '#ffffff',
        format: 'gif',
        crf: 20,
        bitrate: '5M',
        quality: 80,
      })
    );
  });

  test('should validate loop parameter', () => {
    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          loop: -2,
        }),
      /Loop count must be an integer between -1 and 65535/
    );

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          loop: NaN,
        }),
      /Loop count must be an integer between -1 and 65535/
    );

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          loop: 1.5,
        }),
      /Loop count must be an integer between -1 and 65535/
    );

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          loop: 70000,
        }),
      /Loop count must be an integer between -1 and 65535/
    );

    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: false,
        loop: 65535,
      })
    );

    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: false,
        loop: 0,
      })
    );

    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: false,
        loop: -1,
      })
    );

    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: false,
        loop: 1,
      })
    );

    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: false,
        noLoop: true,
      })
    );
  });

  test('should reject out-of-range scale and excessive duration', () => {
    for (const badScale of [0, -1, 5, Infinity, NaN]) {
      assert.throws(
        () =>
          validateOptions({
            scale: badScale,
            resolution: 'original',
            transparent: false,
          }),
        /Scale factor must be a positive finite number/
      );
    }

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          duration: 3601,
        }),
      /Duration must be a positive finite number/
    );

    for (const badFps of [0, -1, 241, Infinity, NaN]) {
      assert.throws(
        () =>
          validateOptions({
            fps: badFps,
            scale: 1,
            resolution: 'original',
            transparent: false,
          }),
        /FPS must be a finite number between 1 and 240/
      );
    }

    for (const badHold of [-0.1, 3601, Infinity, NaN]) {
      assert.throws(
        () =>
          validateOptions({
            hold: badHold,
            scale: 1,
            resolution: 'original',
            transparent: false,
          }),
        /Hold duration must be a finite non-negative number <= 3600 seconds/
      );
    }

    assert.deepStrictEqual(validateTotalFrames(60, 2, 1), {
      totalFrames: 120,
      totalHoldFrames: 60,
    });
    assert.deepStrictEqual(validateTotalFrames(10, 0.25), {
      totalFrames: 3,
      totalHoldFrames: 0,
    });
    assert.deepStrictEqual(validateTotalFrames(24, 0.01), {
      totalFrames: 1,
      totalHoldFrames: 0,
    });
    assert.deepStrictEqual(validateTotalFrames(30, 0.15, 0.05), {
      totalFrames: 5,
      totalHoldFrames: 2,
    });
    assert.deepStrictEqual(validateTotalFrames(240, 900, 0), {
      totalFrames: 216_000,
      totalHoldFrames: 0,
    });
    assert.throws(
      () => validateTotalFrames(240, 900, 0.01),
      /Total frame count \(216003\) exceeds maximum supported limit \(216000\)/
    );
    assert.throws(
      () => validateTotalFrames(240, 1000),
      /Total frame count \(240000\) exceeds maximum supported limit \(216000\)/
    );
  });

  test('should validate allowScripts type and reject allowScripts when MCP_HOSTED is enabled', () => {
    assert.doesNotThrow(() =>
      validateOptions({
        scale: 1,
        resolution: 'original',
        transparent: false,
        allowScripts: true,
      })
    );

    assert.throws(
      () =>
        validateOptions({
          scale: 1,
          resolution: 'original',
          transparent: false,
          allowScripts: 'true' as unknown as boolean,
        }),
      /allowScripts must be a boolean/
    );

    const prevHosted = process.env.MCP_HOSTED;
    process.env.MCP_HOSTED = ' TRUE ';
    try {
      assert.throws(
        () =>
          validateOptions({
            scale: 1,
            resolution: 'original',
            transparent: false,
            allowScripts: true,
          }),
        /--allow-scripts is forbidden when MCP_HOSTED/
      );
    } finally {
      if (prevHosted === undefined) {
        delete process.env.MCP_HOSTED;
      } else {
        process.env.MCP_HOSTED = prevHosted;
      }
    }
  });
});
