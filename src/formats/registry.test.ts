import { test, describe } from 'node:test';
import assert from 'node:assert';
import { formatRegistry } from './registry.js';
import {
  MAX_CLI_GIF_GLOBAL_PALETTE_BYTES,
  shouldUseStreamingGifPalette,
} from './generators/GifFormatGenerator.js';
import { CLIFormatContext } from './types.js';

describe('CLIFormatRegistry', () => {
  const baseOptions: CLIFormatContext = {
    outputFileName: 'test-output.mp4',
    fps: 30,
    padWidth: 5,
    hold: 0,
    outDir: './out-dir-test',
    transparent: false,
    inputPattern: './out-dir-test/%05d.png',
    pkgVersion: '1.0.0',
    sourceLabel: 'SVG',
  };

  test('should retrieve format generators by id and extension', () => {
    assert.strictEqual(formatRegistry.get('mp4')?.id, 'mp4');
    assert.strictEqual(formatRegistry.get('.mp4')?.id, 'mp4');
    assert.strictEqual(formatRegistry.get('gif')?.id, 'gif');
    assert.strictEqual(formatRegistry.get('.gif')?.id, 'gif');
    assert.strictEqual(formatRegistry.get('apng')?.id, 'apng');
    assert.strictEqual(formatRegistry.get('.apng')?.id, 'apng');
    assert.strictEqual(formatRegistry.get('png')?.id, 'apng');
    assert.strictEqual(formatRegistry.get('.png')?.id, 'apng');
    assert.strictEqual(formatRegistry.get('webp')?.id, 'webp');
    assert.strictEqual(formatRegistry.get('.webp')?.id, 'webp');
  });

  test('should assert format support correctly', () => {
    assert.strictEqual(formatRegistry.isSupported('mp4'), true);
    assert.strictEqual(formatRegistry.isSupported('gif'), true);
    assert.strictEqual(formatRegistry.isSupported('webp'), true);
    assert.strictEqual(formatRegistry.isSupported('invalid_fmt'), false);
  });

  test('should expose needsColorKeying flag correctly for format generators', () => {
    assert.strictEqual(formatRegistry.get('gif')?.needsColorKeying, true);
    assert.strictEqual(formatRegistry.get('mp4')?.needsColorKeying, false);
    assert.strictEqual(formatRegistry.get('webm')?.needsColorKeying, false);
    assert.strictEqual(formatRegistry.get('apng')?.needsColorKeying, false);
    assert.strictEqual(formatRegistry.get('webp')?.needsColorKeying, false);
    assert.strictEqual(formatRegistry.get('mkv')?.needsColorKeying, false);
    assert.strictEqual(formatRegistry.get('mov')?.needsColorKeying, false);
  });

  test('should expose supportsLoop flag correctly for format generators', () => {
    assert.strictEqual(formatRegistry.get('gif')?.supportsLoop, true);
    assert.strictEqual(formatRegistry.get('apng')?.supportsLoop, true);
    assert.strictEqual(formatRegistry.get('webp')?.supportsLoop, true);
    assert.strictEqual(formatRegistry.get('mp4')?.supportsLoop, false);
    assert.strictEqual(formatRegistry.get('webm')?.supportsLoop, false);
    assert.strictEqual(formatRegistry.get('mkv')?.supportsLoop, false);
    assert.strictEqual(formatRegistry.get('mov')?.supportsLoop, false);
  });

  test('should resolve format and extension with default fallbacks', () => {
    const res1 = formatRegistry.resolveFormatAndExtension(undefined);
    assert.strictEqual(res1.format, 'webm');
    assert.strictEqual(res1.extension, '.webm');

    const res2 = formatRegistry.resolveFormatAndExtension('gif');
    assert.strictEqual(res2.format, 'gif');
    assert.strictEqual(res2.extension, '.gif');

    const res3 = formatRegistry.resolveFormatAndExtension('webp');
    assert.strictEqual(res3.format, 'webp');
    assert.strictEqual(res3.extension, '.webp');

    assert.throws(
      () => formatRegistry.resolveFormatAndExtension('invalid'),
      /Invalid format "invalid"/
    );
  });

  test('should build correct FFmpeg args for MP4', () => {
    const mp4Gen = formatRegistry.get('mp4')!;
    const args = mp4Gen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.mp4',
    });
    assert.ok(args.includes('-c:v'));
    assert.ok(args.includes('libx264'));
    assert.ok(args.includes('-crf'));
    assert.strictEqual(args[args.indexOf('-crf') + 1], '20');
    assert.ok(args[args.length - 1].includes('test.mp4'));
  });

  test('should build correct FFmpeg args for MP4 with custom CRF and bitrate', () => {
    const mp4Gen = formatRegistry.get('mp4')!;
    const args = mp4Gen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.mp4',
      crf: 18,
      bitrate: '5M',
    });
    assert.ok(args.includes('-c:v'));
    assert.ok(args.includes('libx264'));
    assert.ok(args.includes('-crf'));
    assert.strictEqual(args[args.indexOf('-crf') + 1], '18');
    assert.ok(args.includes('-b:v'));
    assert.strictEqual(args[args.indexOf('-b:v') + 1], '5M');
  });

  test('should omit -crf for MP4 when only bitrate is specified', () => {
    const mp4Gen = formatRegistry.get('mp4')!;
    const args = mp4Gen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.mp4',
      bitrate: '3M',
    });
    assert.ok(args.includes('-c:v'));
    assert.ok(args.includes('libx264'));
    assert.strictEqual(args.includes('-crf'), false);
    assert.ok(args.includes('-b:v'));
    assert.strictEqual(args[args.indexOf('-b:v') + 1], '3M');
  });

  test('should build correct FFmpeg args for WebM with CRF and Bitrate', () => {
    const webmGen = formatRegistry.get('webm')!;
    const args = webmGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.webm',
      crf: 24,
      bitrate: '2000k',
    });
    assert.ok(args.includes('-c:v'));
    assert.ok(args.includes('libvpx-vp9'));
    assert.strictEqual(args[args.indexOf('-row-mt') + 1], '1');
    assert.strictEqual(args.includes('-cpu-used'), false);
    assert.ok(args.includes('-crf'));
    assert.strictEqual(args[args.indexOf('-crf') + 1], '24');
    assert.ok(args.includes('-b:v'));
    assert.strictEqual(args[args.indexOf('-b:v') + 1], '2000k');
  });

  test('should build correct FFmpeg args for transparent MKV with VP9 row-mt and no hardcoded cpu-used', () => {
    const mkvGen = formatRegistry.get('mkv')!;
    const args = mkvGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.mkv',
      transparent: true,
    });
    assert.strictEqual(args[args.indexOf('-c:v') + 1], 'libvpx-vp9');
    assert.strictEqual(args[args.indexOf('-row-mt') + 1], '1');
    assert.strictEqual(args.includes('-cpu-used'), false);
    assert.strictEqual(args[args.indexOf('-pix_fmt') + 1], 'yuva420p');
  });

  test('should build correct FFmpeg args for WebM with CRF only (-b:v 0 for constant quality)', () => {
    const webmGen = formatRegistry.get('webm')!;
    const args = webmGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.webm',
      crf: 28,
    });
    assert.ok(args.includes('-c:v'));
    assert.ok(args.includes('libvpx-vp9'));
    assert.ok(args.includes('-crf'));
    assert.strictEqual(args[args.indexOf('-crf') + 1], '28');
    assert.ok(args.includes('-b:v'));
    assert.strictEqual(args[args.indexOf('-b:v') + 1], '0');
  });

  test('should build correct FFmpeg args for GIF with transparency and quality', () => {
    const gifGen = formatRegistry.get('gif')!;
    const args = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.gif',
      transparent: true,
      quality: 50,
    });
    assert.ok(args.includes('-filter_complex'));
    const filterIdx = args.indexOf('-filter_complex') + 1;
    assert.ok(args[filterIdx].includes('reserve_transparent=1:max_colors=128'));
    assert.ok(
      args[filterIdx].includes('paletteuse=dither=bayer:bayer_scale=3')
    );
  });

  test('should build correct FFmpeg args for aPNG with transparency and quality', () => {
    const apngGen = formatRegistry.get('apng')!;
    const args = apngGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.apng',
      transparent: true,
      quality: 90,
    });
    assert.ok(args.includes('-f'));
    assert.ok(args.includes('apng'));
    assert.ok(args.includes('-pix_fmt'));
    assert.ok(args.includes('rgba'));
    assert.ok(args.includes('-compression_level'));
    assert.strictEqual(args[args.indexOf('-compression_level') + 1], '8');
  });

  test('should include -f image2pipe when inputPattern is pipe:0', () => {
    const formats = ['mp4', 'webm', 'gif', 'apng', 'webp', 'mkv', 'mov'];
    for (const fmt of formats) {
      const gen = formatRegistry.get(fmt)!;
      const args = gen.buildFfmpegArgs({
        ...baseOptions,
        outputFileName: `test.${fmt}`,
        inputPattern: 'pipe:0',
      });
      assert.ok(args.includes('-f'), `Format ${fmt} missing -f`);
      const fIdx = args.indexOf('-f');
      assert.strictEqual(
        args[fIdx + 1],
        'image2pipe',
        `Format ${fmt} expected image2pipe after -f`
      );
      assert.ok(args.includes('pipe:0'), `Format ${fmt} missing pipe:0`);
    }
  });

  test('should build correct FFmpeg args for GIF with transparency, edge matting, and deterministic dithering', () => {
    const gifGen = formatRegistry.get('gif')!;
    const args = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.gif',
      transparent: true,
    });
    assert.ok(args.includes('-filter_complex'));
    const filterComplex = args[args.indexOf('-filter_complex') + 1];
    assert.ok(
      filterComplex.includes(
        'format=rgba,split=3[fg][bgsrc][asrc];[bgsrc]drawbox=t=fill:c=0xffffff@1:replace=1[bg];[asrc]alphaextract[alpha];[bg][fg]overlay=format=rgb[rgb];[rgb][alpha]alphamerge'
      )
    );
    assert.ok(filterComplex.includes('reserve_transparent=1'));
    assert.ok(filterComplex.includes('paletteuse=dither=bayer:bayer_scale=3'));
  });

  test('should normalize custom opaque hex bgColor for transparent GIF FFmpeg edge matting and reject translucent/invalid colors', () => {
    const gifGen = formatRegistry.get('gif')!;
    const args = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'custom.gif',
      transparent: true,
      bgColor: '#f00',
      hold: 1.5,
    });
    const filterComplex = args[args.indexOf('-filter_complex') + 1];
    assert.ok(
      filterComplex.includes(
        'drawbox=t=fill:c=0xff0000@1:replace=1[bg];[asrc]alphaextract[alpha];[bg][fg]overlay=format=rgb[rgb];[rgb][alpha]alphamerge,tpad=stop_mode=clone:stop_duration=1.5,split[a][b]'
      )
    );
    assert.throws(
      () =>
        gifGen.buildFfmpegArgs({
          ...baseOptions,
          outputFileName: 'bad-alpha.gif',
          transparent: true,
          bgColor: '#ff000080',
        }),
      /Translucent matte color/
    );
    assert.throws(
      () =>
        gifGen.buildFfmpegArgs({
          ...baseOptions,
          outputFileName: 'bad-color.gif',
          transparent: true,
          bgColor: 'rebeccapurple',
        }),
      /Invalid GIF edge matte hex color/
    );
  });

  test('should build correct FFmpeg args for GIF without transparency and deterministic dithering', () => {
    const gifGen = formatRegistry.get('gif')!;
    const args = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.gif',
      transparent: false,
      bgColor: '#11223380',
    });
    assert.ok(args.includes('-filter_complex'));
    const filterComplex = args[args.indexOf('-filter_complex') + 1];
    assert.strictEqual(filterComplex.includes('alphamerge'), false);
    assert.strictEqual(filterComplex.includes('drawbox'), false);
    assert.ok(filterComplex.includes('reserve_transparent=0'));
    assert.ok(filterComplex.includes('paletteuse=dither=bayer:bayer_scale=3'));
  });

  test('should switch GIF palettegen to streaming stats_mode=single when estimated raw frames exceed budget', () => {
    const gifGen = formatRegistry.get('gif')!;
    const withinBudgetOpts: CLIFormatContext = {
      ...baseOptions,
      outputFileName: 'small.gif',
      width: 500,
      height: 500,
      totalFrames: 60, // 500*500*4*60 = 60 MB <= 256 MiB
    };
    assert.strictEqual(shouldUseStreamingGifPalette(withinBudgetOpts), false);
    const smallArgs = gifGen.buildFfmpegArgs(withinBudgetOpts);
    const smallFilter = smallArgs[smallArgs.indexOf('-filter_complex') + 1];
    assert.strictEqual(smallFilter.includes('stats_mode=single'), false);
    assert.strictEqual(smallFilter.includes('new=1'), false);

    // 1920*1080*4*40 = ~331.7 MB > 256 MiB
    const overBudgetOpts: CLIFormatContext = {
      ...baseOptions,
      outputFileName: 'large.gif',
      width: 1920,
      height: 1080,
      totalFrames: 20,
      hold: 1, // +30 hold frames = 50 frames total (> 400 MB)
    };
    assert.ok(
      1920 * 1080 * 4 * 50 > MAX_CLI_GIF_GLOBAL_PALETTE_BYTES,
      'Test setup should exceed MAX_CLI_GIF_GLOBAL_PALETTE_BYTES'
    );
    assert.strictEqual(shouldUseStreamingGifPalette(overBudgetOpts), true);
    assert.strictEqual(gifGen.getWarnings?.(withinBudgetOpts).length, 0);
    const warnings = gifGen.getWarnings?.(overBudgetOpts) ?? [];
    assert.strictEqual(warnings.length, 1);
    assert.match(warnings[0], /256 MiB.*stats_mode=single/);
    const largeArgs = gifGen.buildFfmpegArgs(overBudgetOpts);
    const largeFilter = largeArgs[largeArgs.indexOf('-filter_complex') + 1];
    assert.ok(largeFilter.includes('stats_mode=single'));
    assert.ok(largeFilter.includes('new=1:dither=bayer:bayer_scale=3'));
  });

  test('should build correct FFmpeg args for aPNG with transparency', () => {
    const apngGen = formatRegistry.get('apng')!;
    const args = apngGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.apng',
      transparent: true,
    });
    assert.ok(args.includes('-f'));
    assert.ok(args.includes('apng'));
    assert.ok(args.includes('-pix_fmt'));
    assert.ok(args.includes('rgba'));
  });

  test('should build correct FFmpeg args for GIF with custom loop and noLoop options', () => {
    const gifGen = formatRegistry.get('gif')!;

    // Play once via noLoop
    const noLoopArgs = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.gif',
      noLoop: true,
    });
    assert.strictEqual(noLoopArgs[noLoopArgs.indexOf('-loop') + 1], '-1');

    // Play once via loop = 1
    const loop1Args = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.gif',
      loop: 1,
    });
    assert.strictEqual(loop1Args[loop1Args.indexOf('-loop') + 1], '-1');

    // Play once via loop = -1
    const loopNeg1Args = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.gif',
      loop: -1,
    });
    assert.strictEqual(loopNeg1Args[loopNeg1Args.indexOf('-loop') + 1], '-1');

    // Custom loop count = 4
    const customLoopArgs = gifGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.gif',
      loop: 4,
    });
    assert.strictEqual(
      customLoopArgs[customLoopArgs.indexOf('-loop') + 1],
      '4'
    );
  });

  test('should build correct FFmpeg args for aPNG with custom loop and noLoop options', () => {
    const apngGen = formatRegistry.get('apng')!;

    // Default infinite loop
    const defaultArgs = apngGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.png',
    });
    assert.strictEqual(defaultArgs[defaultArgs.indexOf('-plays') + 1], '0');

    // Play once via noLoop
    const noLoopArgs = apngGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.png',
      noLoop: true,
    });
    assert.strictEqual(noLoopArgs[noLoopArgs.indexOf('-plays') + 1], '1');

    // Play once via loop = 1
    const loop1Args = apngGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.png',
      loop: 1,
    });
    assert.strictEqual(loop1Args[loop1Args.indexOf('-plays') + 1], '1');

    // Play once via loop = -1
    const loopNeg1Args = apngGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.png',
      loop: -1,
    });
    assert.strictEqual(loopNeg1Args[loopNeg1Args.indexOf('-plays') + 1], '1');

    // Custom loop count = 4
    const customPlaysArgs = apngGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.png',
      loop: 4,
    });
    assert.strictEqual(
      customPlaysArgs[customPlaysArgs.indexOf('-plays') + 1],
      '4'
    );
  });

  test('should build correct FFmpeg args for WebP (lossy, lossless, transparency, and loop)', () => {
    const webpGen = formatRegistry.get('webp')!;

    const defaultTransparentArgs = webpGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.webp',
      transparent: true,
    });
    assert.ok(defaultTransparentArgs.includes('libwebp_anim'));
    assert.strictEqual(
      defaultTransparentArgs[defaultTransparentArgs.indexOf('-lossless') + 1],
      '0'
    );
    assert.strictEqual(
      defaultTransparentArgs[defaultTransparentArgs.indexOf('-quality') + 1],
      '85'
    );
    assert.strictEqual(
      defaultTransparentArgs[defaultTransparentArgs.indexOf('-pix_fmt') + 1],
      'yuva420p'
    );
    assert.strictEqual(
      defaultTransparentArgs[defaultTransparentArgs.indexOf('-loop') + 1],
      '0'
    );

    const losslessArgs = webpGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.webp',
      transparent: true,
      quality: 100,
      noLoop: true,
    });
    assert.strictEqual(
      losslessArgs[losslessArgs.indexOf('-lossless') + 1],
      '1'
    );
    assert.strictEqual(
      losslessArgs[losslessArgs.indexOf('-pix_fmt') + 1],
      'bgra'
    );
    assert.strictEqual(losslessArgs[losslessArgs.indexOf('-loop') + 1], '1');

    const opaqueCustomLoopArgs = webpGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.webp',
      transparent: false,
      quality: 75,
      loop: 3,
    });
    assert.strictEqual(
      opaqueCustomLoopArgs[opaqueCustomLoopArgs.indexOf('-pix_fmt') + 1],
      'yuv420p'
    );
    assert.strictEqual(
      opaqueCustomLoopArgs[opaqueCustomLoopArgs.indexOf('-quality') + 1],
      '75'
    );
    assert.strictEqual(
      opaqueCustomLoopArgs[opaqueCustomLoopArgs.indexOf('-loop') + 1],
      '3'
    );
  });

  test('should build correct FFmpeg args for MOV (ProRes 4444 transparent and libx264 opaque)', () => {
    const movGen = formatRegistry.get('mov')!;

    const transparentArgs = movGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.mov',
      transparent: true,
    });
    assert.strictEqual(
      transparentArgs[transparentArgs.indexOf('-c:v') + 1],
      'prores_ks'
    );
    assert.strictEqual(
      transparentArgs[transparentArgs.indexOf('-profile:v') + 1],
      '4444'
    );
    assert.strictEqual(
      transparentArgs[transparentArgs.indexOf('-pix_fmt') + 1],
      'yuva444p10le'
    );

    const opaqueArgs = movGen.buildFfmpegArgs({
      ...baseOptions,
      outputFileName: 'test.mov',
      transparent: false,
      crf: 18,
    });
    assert.strictEqual(opaqueArgs[opaqueArgs.indexOf('-c:v') + 1], 'libx264');
    assert.strictEqual(opaqueArgs[opaqueArgs.indexOf('-crf') + 1], '18');
    assert.strictEqual(
      opaqueArgs[opaqueArgs.indexOf('-pix_fmt') + 1],
      'yuv420p'
    );
  });
});
