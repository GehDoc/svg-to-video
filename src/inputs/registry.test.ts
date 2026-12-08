import { describe, it } from 'node:test';
import assert from 'node:assert';
import { gzipSync, strToU8, zipSync } from 'fflate';
import {
  CLIInputStrategyRegistry,
  cliInputStrategyRegistry,
  detectCliInputProvider,
  LottieCLIStrategy,
  SvgCLIStrategy,
  type CLIRendererStrategy,
} from './index.js';

describe('CLIInputStrategyRegistry', () => {
  it('registers default SvgCLIStrategy and LottieCLIStrategy', () => {
    const svgStrategy = cliInputStrategyRegistry.get('svg');
    assert.ok(svgStrategy instanceof SvgCLIStrategy);
    assert.strictEqual(svgStrategy.formatId, 'svg');

    const lottieStrategy = cliInputStrategyRegistry.get('lottie-json');
    assert.ok(lottieStrategy instanceof LottieCLIStrategy);
    assert.strictEqual(lottieStrategy.formatId, 'lottie-json');

    const dotLottieStrategy = cliInputStrategyRegistry.get('dotlottie');
    assert.ok(dotLottieStrategy instanceof LottieCLIStrategy);
    assert.strictEqual(dotLottieStrategy.formatId, 'dotlottie');

    const tgsStrategy = cliInputStrategyRegistry.get('tgs');
    assert.ok(tgsStrategy instanceof LottieCLIStrategy);
    assert.strictEqual(tgsStrategy.formatId, 'tgs');
  });

  it('resolves strategies case-insensitively and handles missing ids', () => {
    assert.ok(cliInputStrategyRegistry.get(' SVG ') instanceof SvgCLIStrategy);
    assert.strictEqual(cliInputStrategyRegistry.get(''), undefined);
    assert.strictEqual(cliInputStrategyRegistry.get('unknown'), undefined);
  });

  it('supports fluent registration and rejects empty formatId', () => {
    const registry = new CLIInputStrategyRegistry();
    const custom: CLIRendererStrategy = {
      formatId: 'lottie-json',
      setupPage: async () => {},
      seekFrame: async () => {},
    };
    assert.strictEqual(registry.register(custom), registry);
    assert.strictEqual(registry.get('lottie-json'), custom);

    assert.throws(
      () =>
        registry.register({
          formatId: '  ',
          setupPage: async () => {},
          seekFrame: async () => {},
        }),
      /must not be empty/i
    );
  });

  it('SvgCLIStrategy rejects binary InputSource payloads in setupPage', async () => {
    const strategy = new SvgCLIStrategy();
    await assert.rejects(
      () =>
        strategy.setupPage(
          {} as never,
          { formatId: 'svg', data: new Uint8Array([1, 2, 3]) },
          { width: 100, height: 100, transparent: false }
        ),
      /requires UTF-8 string SVG content/i
    );
  });

  it('detectCliInputProvider detects by extension first and falls back safely for unknown extensions', () => {
    const byExt = detectCliInputProvider(
      'broken.svg',
      Buffer.from('not-xml', 'utf-8')
    );
    assert.strictEqual(byExt?.capability.id, 'svg');

    const byContent = detectCliInputProvider(
      'inline-no-ext',
      Buffer.from('<svg width="10" height="10"></svg>', 'utf-8')
    );
    assert.strictEqual(byContent?.capability.id, 'svg');

    const byJsonExt = detectCliInputProvider(
      'sample.json',
      Buffer.from('{}', 'utf-8')
    );
    assert.strictEqual(byJsonExt?.capability.id, 'lottie-json');

    const byLottieContent = detectCliInputProvider(
      'inline-no-ext',
      Buffer.from(
        '{"v":"5.7.4","fr":30,"ip":0,"op":30,"w":100,"h":100,"layers":[]}',
        'utf-8'
      )
    );
    assert.strictEqual(byLottieContent?.capability.id, 'lottie-json');

    const binaryUnknown = detectCliInputProvider(
      'archive.bin',
      Buffer.from([0x1f, 0x8b, 0x08, 0x00])
    );
    assert.strictEqual(binaryUnknown, undefined);

    const lottiePayload =
      '{"v":"5.7.4","fr":30,"ip":0,"op":30,"w":100,"h":100,"layers":[]}';
    const byGzipMagic = detectCliInputProvider(
      'sticker-no-ext',
      Buffer.from(gzipSync(strToU8(lottiePayload)))
    );
    assert.strictEqual(byGzipMagic?.capability.id, 'tgs');

    const byZipMagic = detectCliInputProvider(
      'bundle-no-ext',
      Buffer.from(
        zipSync({
          'manifest.json': strToU8(
            JSON.stringify({ animations: [{ id: 'anim' }] })
          ),
          'animations/anim.json': strToU8(lottiePayload),
        })
      )
    );
    assert.strictEqual(byZipMagic?.capability.id, 'dotlottie');
  });
});
