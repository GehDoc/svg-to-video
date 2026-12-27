// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import {
  buildScriptBundle,
  buildScriptInvocation,
  rawExpr,
} from './scriptBuilder';

describe('scriptBuilder', () => {
  test('serializes functions, rawExpr, primitives, and rejects arity or global name mismatches', () => {
    const sampleFn = (a: unknown, b: string, c: number) => [a, b, c];
    const invocation = buildScriptInvocation(sampleFn, [
      rawExpr('window.seekAnimations'),
      'https://example.test',
      4096,
    ]);
    expect(invocation).toContain(
      '(window.seekAnimations, "https://example.test", 4096);'
    );

    const bundle = buildScriptBundle({
      windowGlobals: { seekAnimations: (ms: number) => ms },
      entryFn: sampleFn,
      args: [rawExpr('window.seekAnimations'), 'origin', 100],
    });
    expect(bundle).toContain('window.seekAnimations = ');
    expect(bundle).toContain('(window.seekAnimations, "origin", 100);');

    expect(() =>
      buildScriptInvocation(sampleFn, [rawExpr('window.seekAnimations')])
    ).toThrow(/argument count mismatch/i);

    expect(() =>
      buildScriptBundle({
        windowGlobals: { 'bad-name': 1 },
        entryFn: (x: number) => x,
        args: [1],
      })
    ).toThrow(/Invalid window global identifier/i);
  });
});
