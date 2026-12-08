import { describe, it, expect } from 'vitest';
import {
  createDefaultInputFormatRegistry,
  extractInputBaseName,
  inputFormatRegistry,
  InputFormatRegistry,
  SvgInputProvider,
  type InputCapability,
  type InputFormatProvider,
} from './index.js';

function createMockProvider(
  overrides: Partial<InputCapability> & { id: string },
  canHandleFn: InputFormatProvider['canHandle'] = () => true
): InputFormatProvider {
  const extensions = overrides.extensions ?? [`.${overrides.id}`];
  return {
    capability: {
      id: overrides.id,
      label: overrides.label ?? overrides.id.toUpperCase(),
      extensions,
      mimeTypes: overrides.mimeTypes ?? [`application/${overrides.id}`],
      isBinary: overrides.isBinary ?? false,
      supportsCaptureMethod: overrides.supportsCaptureMethod ?? false,
      supportsLivePreview: overrides.supportsLivePreview ?? true,
      hasNativeFps: overrides.hasNativeFps ?? false,
    },
    canHandle: canHandleFn,
    getBaseName: (fileName) => extractInputBaseName(fileName, extensions),
    validate: () => ({ valid: true }),
    probe: () => ({
      width: 100,
      height: 100,
      isDimensionsDetected: true,
      hasAnimation: false,
      aspectRatio: 'square',
    }),
  };
}

describe('InputFormatRegistry', () => {
  it('registers default SVG, Lottie JSON, dotLottie, and TGS providers in inputFormatRegistry', () => {
    const svg = inputFormatRegistry.get('svg');
    expect(svg).toBeInstanceOf(SvgInputProvider);
    expect(inputFormatRegistry.get('lottie-json')?.capability.id).toBe(
      'lottie-json'
    );
    expect(inputFormatRegistry.get('dotlottie')?.capability.id).toBe(
      'dotlottie'
    );
    expect(inputFormatRegistry.get('tgs')?.capability.id).toBe('tgs');
    expect(inputFormatRegistry.getAllCapabilities()).toHaveLength(4);
    expect(inputFormatRegistry.getSupportedExtensions()).toEqual([
      '.svg',
      '.json',
      '.lottie',
      '.tgs',
    ]);
  });

  it('supports fluent registration and overwrites existing provider with same id', () => {
    const registry = new InputFormatRegistry();
    const first = createMockProvider({ id: 'custom', label: 'First' });
    const second = createMockProvider({ id: 'CUSTOM', label: 'Second' });

    const returned = registry.register(first).register(second);
    expect(returned).toBe(registry);
    expect(registry.get('custom')?.capability.label).toBe('Second');
    expect(registry.getAll()).toHaveLength(1);
  });

  it('throws when registering a provider with an empty capability id', () => {
    const registry = new InputFormatRegistry();
    const invalid = createMockProvider({ id: '   ' });
    expect(() => registry.register(invalid)).toThrow(/must not be empty/i);
  });

  it('resolves providers by ID, extension (with or without dot), and MIME type', () => {
    const registry = createDefaultInputFormatRegistry();

    expect(registry.get(' SVG ')?.capability.id).toBe('svg');
    expect(registry.getByExtension('.svg')?.capability.id).toBe('svg');
    expect(registry.getByExtension('SVG')?.capability.id).toBe('svg');
    expect(
      registry.getByMimeType('image/svg+xml; charset=utf-8')?.capability.id
    ).toBe('svg');

    expect(registry.get('unknown')).toBeUndefined();
    expect(registry.getByExtension('')).toBeUndefined();
    expect(registry.getByMimeType('')).toBeUndefined();
  });

  it('detects provider by fileName/mimeType without contentSample', () => {
    const registry = createDefaultInputFormatRegistry();

    expect(
      registry.detect({ fileName: '/tmp/path/anim.SVG' })?.capability.id
    ).toBe('svg');
    expect(registry.detect({ mimeType: 'image/svg+xml' })?.capability.id).toBe(
      'svg'
    );
    expect(registry.detect({ fileName: 'readme.txt' })).toBeUndefined();
  });

  it('requires canHandle(meta) when contentSample is provided to avoid shared-extension collisions', () => {
    const registry = new InputFormatRegistry();
    const genericJson = createMockProvider(
      {
        id: 'other-json',
        extensions: ['.json'],
        mimeTypes: ['application/json'],
      },
      (meta) =>
        typeof meta.contentSample === 'string' &&
        meta.contentSample.includes('"other":true')
    );
    const lottieJson = createMockProvider(
      {
        id: 'lottie-json',
        extensions: ['.json'],
        mimeTypes: ['application/json'],
      },
      (meta) =>
        typeof meta.contentSample === 'string' &&
        meta.contentSample.includes('"layers"')
    );

    registry.register(genericJson).register(lottieJson);

    expect(
      registry.detect({
        fileName: 'animation.json',
        mimeType: 'application/json',
        contentSample: '{"v":"5.7.4","layers":[]}',
      })?.capability.id
    ).toBe('lottie-json');

    expect(
      registry.detect({
        fileName: 'package.json',
        mimeType: 'application/json',
        contentSample: '{"name":"pkg"}',
      })
    ).toBeUndefined();
  });

  it('falls back to content sniffing across all providers when extension and MIME are missing', () => {
    const registry = createDefaultInputFormatRegistry();
    const detectedSvg = registry.detect({
      contentSample:
        '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    });
    expect(detectedSvg?.capability.id).toBe('svg');

    const detectedLottie = registry.detect({
      contentSample:
        '{"v":"5.7.4","fr":30,"ip":0,"op":60,"w":200,"h":200,"layers":[]}',
    });
    expect(detectedLottie?.capability.id).toBe('lottie-json');
  });

  it('extracts base names with compound extension precedence and path normalization', () => {
    expect(
      extractInputBaseName('/tmp/dir/hero.tgs', ['.tgs', '.lottie.json'])
    ).toBe('hero');
    expect(
      extractInputBaseName('C:\\assets\\hero.lottie.json', ['.lottie.json'])
    ).toBe('hero');
    expect(extractInputBaseName('archive.tar.svg')).toBe('archive.tar');
    expect(extractInputBaseName('.hidden', ['.svg'])).toBe('.hidden');
  });
});
