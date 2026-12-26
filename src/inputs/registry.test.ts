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
import { mountSanitizedSvg } from '#shared/svgSecurity.js';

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

  it('SvgCLIStrategy enforces strict CSP, request ordering, navigation latch, and inert mounting while preserving bgColor via style.setProperty', async () => {
    const strategy = new SvgCLIStrategy();
    const callOrder: string[] = [];
    const handlers: Record<string, (req: unknown) => void> = {};
    const styleCalls: unknown[] = [];
    const contentCalls: string[] = [];
    const evalCalls: Array<{ fn: string; args: unknown[] }> = [];
    let duringSetContentAction: string | null = null;
    const mockPage = {
      on: (event: string, cb: (req: unknown) => void) => {
        callOrder.push(`on:${event}`);
        handlers[event] = cb;
      },
      setRequestInterception: async (enabled: boolean) => {
        callOrder.push(`setRequestInterception:${enabled}`);
      },
      setContent: async (html: string) => {
        callOrder.push('setContent');
        contentCalls.push(html);
        handlers.request?.({
          isInterceptResolutionHandled: () => false,
          isNavigationRequest: () => true,
          resourceType: () => 'document',
          url: () => 'about:blank',
          continue: async () => {
            duringSetContentAction = 'continue';
          },
          abort: async (reason: string) => {
            duringSetContentAction = `abort:${reason}`;
          },
        });
      },
      evaluate: async (
        fn: (...a: unknown[]) => unknown,
        ...args: unknown[]
      ) => {
        evalCalls.push({ fn: fn.toString(), args });
        if (args.length === 3 && args[0] === null) return true;
        return undefined;
      },
      addStyleTag: async (opts: unknown) => {
        styleCalls.push(opts);
      },
    };

    const rawSvg = '<svg width="10" height="10"><rect id="r"/></svg>';
    await strategy.setupPage(
      mockPage as never,
      { formatId: 'svg', data: rawSvg },
      { width: 100, height: 100, transparent: false, bgColor: '#0000ff' }
    );

    const onIdx = callOrder.indexOf('on:request');
    const interceptIdx = callOrder.indexOf('setRequestInterception:true');
    const contentIdx = callOrder.indexOf('setContent');
    assert.ok(onIdx >= 0 && interceptIdx > onIdx && contentIdx > interceptIdx);
    assert.strictEqual(duringSetContentAction, 'continue');

    assert.strictEqual(contentCalls.length, 1);
    assert.strictEqual(contentCalls[0].includes(rawSvg), false);
    assert.match(contentCalls[0], /http-equiv="Content-Security-Policy"/);
    assert.match(contentCalls[0], /script-src 'none'/);
    assert.match(contentCalls[0], /connect-src 'none'/);
    assert.match(contentCalls[0], /frame-src 'none'/);
    assert.match(contentCalls[0], /worker-src 'none'/);
    assert.match(contentCalls[0], /base-uri 'none'/);
    assert.match(contentCalls[0], /x-dns-prefetch-control/);
    assert.match(contentCalls[0], /no-referrer/);

    const mountCall = evalCalls.find((c) => c.args[0] === null);
    assert.ok(mountCall);
    assert.strictEqual(mountCall.fn.includes('__name'), false);
    assert.strictEqual(mountCall.args[1], rawSvg);
    assert.strictEqual(mountCall.args[2], false);
    assert.strictEqual(mountSanitizedSvg.toString().includes('__name'), false);
    const settleCall = evalCalls[evalCalls.length - 1];
    assert.strictEqual(settleCall.fn.includes('__name'), false);

    assert.ok(typeof handlers.request === 'function');
    const reqActions: string[] = [];
    handlers.request({
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => false,
      resourceType: () => 'xhr',
      url: () => 'https://169.254.169.254/latest/meta-data/',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => true,
      resourceType: () => 'document',
      url: () => 'about:blank',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => false,
      resourceType: () => 'script',
      url: () => 'data:image/png;base64,AAAA',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => false,
      resourceType: () => 'image',
      url: () => 'data:image/png;base64,AAAA',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => false,
      resourceType: () => 'image',
      url: () => 'data:image/svg+xml;base64,PHN2Zz4=',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => false,
      resourceType: () => 'font',
      url: () => 'data:font/ttf;base64,AAAA',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    assert.deepStrictEqual(reqActions, [
      'abort:blockedbyclient',
      'abort:blockedbyclient',
      'abort:blockedbyclient',
      'continue',
      'continue',
      'continue',
    ]);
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

  it('SvgCLIStrategy supports allowScripts opt-in locally, rejects it under MCP_HOSTED, and throws if root <svg> fails to mount', async () => {
    const strategy = new SvgCLIStrategy();
    const contentCalls: string[] = [];
    const evalArgs: unknown[][] = [];
    const makeMockPage = (mountReturn: boolean) => ({
      on: () => {},
      setRequestInterception: async () => {},
      setContent: async (html: string) => {
        contentCalls.push(html);
      },
      evaluate: async (_fn: unknown, ...args: unknown[]) => {
        evalArgs.push(args);
        if (args.length === 3 && args[0] === null) return mountReturn;
        return undefined;
      },
      addStyleTag: async () => {},
    });

    await strategy.setupPage(
      makeMockPage(true) as never,
      { formatId: 'svg', data: '<svg width="10" height="10"/>' },
      { width: 100, height: 100, transparent: false, allowScripts: true }
    );
    assert.match(contentCalls[0], /script-src 'unsafe-inline'/);
    assert.strictEqual(evalArgs[0][2], true);

    await assert.rejects(
      () =>
        strategy.setupPage(
          makeMockPage(false) as never,
          { formatId: 'svg', data: '<svg width="10" height="10"/>' },
          { width: 100, height: 100, transparent: false }
        ),
      /does not contain a root <svg> element/i
    );

    const prevHosted = process.env.MCP_HOSTED;
    process.env.MCP_HOSTED = 'true';
    try {
      await assert.rejects(
        () =>
          strategy.setupPage(
            makeMockPage(true) as never,
            { formatId: 'svg', data: '<svg width="10" height="10"/>' },
            { width: 100, height: 100, transparent: false, allowScripts: true }
          ),
        /forbidden when MCP_HOSTED/i
      );
    } finally {
      if (prevHosted === undefined) {
        delete process.env.MCP_HOSTED;
      } else {
        process.env.MCP_HOSTED = prevHosted;
      }
    }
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
    const contentCalls: string[] = [];
    let duringSetContentAction: string | null = null;

    const mockPage = {
      on: (event: string, cb: (req: unknown) => void) => {
        callOrder.push(`on:${event}`);
        handlers[event] = cb;
      },
      setRequestInterception: async (enabled: boolean) => {
        callOrder.push(`setRequestInterception:${enabled}`);
      },
      setContent: async (html: string) => {
        callOrder.push('setContent');
        contentCalls.push(html);
        handlers.request?.({
          isInterceptResolutionHandled: () => false,
          isNavigationRequest: () => true,
          resourceType: () => 'document',
          url: () => 'about:blank',
          continue: async () => {
            duringSetContentAction = 'continue';
          },
          abort: async (reason: string) => {
            duringSetContentAction = `abort:${reason}`;
          },
        });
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
    assert.strictEqual(duringSetContentAction, 'continue');
    assert.match(contentCalls[0], /frame-src 'none'/);
    assert.match(contentCalls[0], /worker-src 'none'/);

    const reqActions: string[] = [];
    handlers.request({
      isInterceptResolutionHandled: () => false,
      url: () => 'https://169.254.169.254/latest/meta-data/',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      isNavigationRequest: () => true,
      url: () => 'about:blank',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      resourceType: () => 'image',
      url: () => 'data:image/png;base64,AAAA',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    handlers.request({
      isInterceptResolutionHandled: () => false,
      resourceType: () => 'image',
      url: () => 'data:image/svg+xml;base64,PHN2Zz4=',
      continue: async () => reqActions.push('continue'),
      abort: async (reason: string) => reqActions.push(`abort:${reason}`),
    });
    assert.deepStrictEqual(reqActions, [
      'abort:blockedbyclient',
      'abort:blockedbyclient',
      'continue',
      'abort:blockedbyclient',
    ]);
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
