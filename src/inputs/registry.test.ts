import { describe, it } from 'node:test';
import assert from 'node:assert';
import { gzipSync, strToU8, zipSync } from 'fflate';
import { readTextFixture } from '../../tests/helpers/fixtures.js';
import {
  CLIInputStrategyRegistry,
  cliInputStrategyRegistry,
  detectCliInputProvider,
  LottieCLIStrategy,
  SvgCLIStrategy,
  type CLIRendererStrategy,
} from './index.js';
import { stripUntrustedSvgScripts } from './SvgCLIStrategy.js';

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

  it('SvgCLIStrategy rejects binary InputSource payloads and invalid dimensions in setupPage', async () => {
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
    await assert.rejects(
      () =>
        strategy.setupPage(
          {} as never,
          { formatId: 'svg', data: '<svg width="10" height="10"/>' },
          { width: 0, height: 100, transparent: false }
        ),
      /below minimum/i
    );
  });

  it('SvgCLIStrategy intercepts external requests and applies bgColor via style.setProperty without CSS interpolation', async () => {
    const strategy = new SvgCLIStrategy();
    const handlers: Record<string, (req: unknown) => void> = {};
    const styleCalls: unknown[] = [];
    const evalCalls: Array<{ fn: string; args: unknown[] }> = [];
    const mockPage = {
      setRequestInterception: async () => {},
      on: (event: string, cb: (req: unknown) => void) => {
        handlers[event] = cb;
      },
      setContent: async () => {},
      evaluate: async (
        fn: (...a: unknown[]) => unknown,
        ...args: unknown[]
      ) => {
        evalCalls.push({ fn: fn.toString(), args });
        if (args.length === 0) return true;
        return undefined;
      },
      addStyleTag: async (opts: unknown) => {
        styleCalls.push(opts);
      },
    };

    await strategy.setupPage(
      mockPage as never,
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      { width: 100, height: 100, transparent: false, bgColor: '#0000ff' }
    );

    assert.ok(typeof handlers.request === 'function');
    const reqActions: string[] = [];
    handlers.request({
      isInterceptResolutionHandled: () => false,
      url: () => 'https://169.254.169.254/latest/meta-data/',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      url: () => 'data:image/png;base64,AAAA',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    assert.deepStrictEqual(reqActions, ['abort:blockedbyclient', 'continue']);
    const injectedCss = styleCalls
      .map((s) => (s as { content?: string }).content ?? '')
      .join('\n');
    assert.match(injectedCss, /html,\s*body\s*\{[^}]*height:\s*100%/i);
    assert.match(injectedCss, /html,\s*body\s*\{[^}]*overflow:\s*hidden/i);
    assert.match(injectedCss, /body\s*>\s*svg,\s*:root\s*>\s*svg\s*\{/i);
    assert.strictEqual(/(^|[;\n}])\s*\*\s*\{/m.test(injectedCss), false);
    assert.strictEqual(/(^|[;\n}])\s*svg\s*\{/m.test(injectedCss), false);
    assert.strictEqual(
      styleCalls.some((s) => JSON.stringify(s).includes('#0000ff')),
      false
    );
    assert.ok(evalCalls.some((c) => c.args[0] === '#0000ff'));
  });

  it('LottieCLIStrategy rejects invalid viewport dimensions in setupPage', async () => {
    const strategy = new LottieCLIStrategy('lottie-json');
    await assert.rejects(
      () =>
        strategy.setupPage(
          {} as never,
          {
            formatId: 'lottie-json',
            data: '{"fr":30,"ip":0,"op":30,"w":100,"h":100,"layers":[]}',
          },
          { width: 0, height: 100, transparent: false }
        ),
      /below minimum/i
    );
  });

  it('LottieCLIStrategy enables request interception before setContent and aborts external URLs', async () => {
    const strategy = new LottieCLIStrategy('lottie-json');
    const lottieFixture = readTextFixture('lottie-dot.json');
    const callOrder: string[] = [];
    const handlers: Record<string, (req: unknown) => void> = {};

    const mockPage = {
      on: (event: string, cb: (req: unknown) => void) => {
        callOrder.push(`on:${event}`);
        handlers[event] = cb;
      },
      setRequestInterception: async (enabled: boolean) => {
        callOrder.push(`setRequestInterception:${enabled}`);
      },
      setContent: async () => {
        callOrder.push('setContent');
      },
      addScriptTag: async () => {
        callOrder.push('addScriptTag');
      },
      evaluate: async () => {
        callOrder.push('evaluate');
      },
    };

    await strategy.setupPage(
      mockPage as never,
      { formatId: 'lottie-json', data: lottieFixture },
      { width: 200, height: 200, transparent: true }
    );

    const onIdx = callOrder.indexOf('on:request');
    const interceptIdx = callOrder.indexOf('setRequestInterception:true');
    const contentIdx = callOrder.indexOf('setContent');
    assert.ok(onIdx >= 0 && interceptIdx > onIdx && contentIdx > interceptIdx);

    const reqActions: string[] = [];
    handlers.request({
      isInterceptResolutionHandled: () => false,
      url: () => 'https://169.254.169.254/latest/meta-data/',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      url: () => 'about:blank',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      url: () => 'data:image/png;base64,AAAA',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    assert.deepStrictEqual(reqActions, [
      'abort:blockedbyclient',
      'continue',
      'continue',
    ]);
  });

  it('LottieCLIStrategy.captureFrame decodes direct PNG data URLs and validates PNG headers', async () => {
    const strategy = new LottieCLIStrategy('lottie-json');
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const validPage = {
      evaluate: async () =>
        `data:image/png;base64,${validPng.toString('base64')}`,
    };
    const captured = await strategy.captureFrame(validPage as never);
    assert.deepStrictEqual(captured, validPng);

    await assert.rejects(
      () =>
        strategy.captureFrame({
          evaluate: async () => 'data:image/jpeg;base64,AAAA',
        } as never),
      /invalid PNG data/i
    );

    await assert.rejects(
      () =>
        strategy.captureFrame({
          evaluate: async () =>
            `data:image/png;base64,${Buffer.from('not-a-png').toString('base64')}`,
        } as never),
      /corrupt PNG bytes/i
    );
  });

  it('SvgCLIStrategy registers request listener before setRequestInterception, injects CSP, and neutralizes case/foreignObject/SMIL/URI script vectors when stripScripts is enabled', async () => {
    const strategy = new SvgCLIStrategy();
    const callOrder: string[] = [];
    let loadedContent = '';
    const requestDecisions: string[] = [];
    const handlers: Record<string, (req: unknown) => void> = {};
    const mockPage = {
      on: (event: string, cb: (req: unknown) => void) => {
        callOrder.push(`on:${event}`);
        handlers[event] = cb;
      },
      setRequestInterception: async (enabled: boolean) => {
        callOrder.push(`setRequestInterception:${enabled}`);
      },
      setContent: async (content: string) => {
        callOrder.push('setContent');
        loadedContent = content;
      },
      evaluate: async (...args: unknown[]) => {
        if (args.length === 1) return true;
        return undefined;
      },
      addStyleTag: async () => {},
    };

    await strategy.setupPage(
      mockPage as never,
      {
        formatId: 'svg',
        data: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" onload="while(true){}"><SCRIPT>while(true){}</SCRIPT><foreignObject><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;script&gt;while(true){}&lt;/script&gt;"></iframe></foreignObject><set attributeName="href" to="javascript:alert(1)"/><a href="&#9;&#10; javascript:alert(1)"><rect width="5" height="5"/></a></svg>',
      },
      { width: 100, height: 100, transparent: true, stripScripts: true }
    );

    const onIdx = callOrder.indexOf('on:request');
    const interceptIdx = callOrder.indexOf('setRequestInterception:true');
    assert.ok(onIdx >= 0 && interceptIdx > onIdx);
    assert.match(loadedContent, /http-equiv="Content-Security-Policy"/i);
    assert.match(loadedContent, /script-src 'none'/i);
    assert.doesNotMatch(loadedContent, /<script/i);
    assert.doesNotMatch(loadedContent, /<foreignObject/i);
    assert.doesNotMatch(loadedContent, /<iframe/i);
    assert.doesNotMatch(loadedContent, /onload=/i);
    assert.doesNotMatch(loadedContent, /javascript:/i);

    handlers.request({
      isInterceptResolutionHandled: () => false,
      url: () => 'data:image/svg+xml;base64,PHN2Zy8+',
      continue: async () => requestDecisions.push('continue'),
      abort: async (reason: string) => requestDecisions.push(`abort:${reason}`),
    });
    assert.deepStrictEqual(requestDecisions, ['abort:blockedbyclient']);

    await assert.rejects(
      () => stripUntrustedSvgScripts('<not-svg><script/></not-svg>'),
      /Invalid SVG document/i
    );
  });

  it('LottieCLIStrategy.seekFrame skips requestAnimationFrame only when directCapture is enabled', async () => {
    const strategy = new LottieCLIStrategy('lottie-json');
    let evalDirectCapture: boolean | undefined;
    const mockPage = {
      evaluate: async (fn: (ms: number) => Promise<void>, timeMs: number) => {
        const fnSrc = fn.toString();
        assert.strictEqual(timeMs, 100);
        assert.match(fnSrc, /if\s*\(!state\.directCapture\)/);
        evalDirectCapture = fnSrc.includes('requestAnimationFrame');
      },
    };
    await strategy.seekFrame(mockPage as never, 100);
    assert.strictEqual(evalDirectCapture, true);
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
