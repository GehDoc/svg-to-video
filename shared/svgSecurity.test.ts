// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readTextFixture } from '../tests/helpers/fixtures.js';
import {
  buildSvgSandboxCsp,
  mountSanitizedSvg,
  SAFE_SVG_DATA_URI_RE,
} from './svgSecurity.js';

function isolateFn<T>(fn: T): T {
  return new Function(`'use strict'; return (${String(fn)})`)() as T;
}

describe('svgSecurity', () => {
  it('matches safe SVG data URIs only', () => {
    expect(
      SAFE_SVG_DATA_URI_RE.test('data:image/svg+xml;base64,PHN2Zz4=')
    ).toBe(true);
    expect(
      SAFE_SVG_DATA_URI_RE.test('data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E')
    ).toBe(true);
    expect(SAFE_SVG_DATA_URI_RE.test('data:text/html,<script>')).toBe(false);
    expect(SAFE_SVG_DATA_URI_RE.test('https://example.com/a.svg')).toBe(false);
  });

  it('builds strict default, nonce, and opt-in CSP directives', () => {
    const defaultCsp = buildSvgSandboxCsp();
    expect(defaultCsp).toContain("default-src 'none'");
    expect(defaultCsp).toContain("script-src 'none'");
    expect(defaultCsp).toContain('img-src data:');
    expect(defaultCsp).toContain("connect-src 'none'");
    expect(defaultCsp).toContain("object-src 'none'");
    expect(defaultCsp).toContain("frame-src 'none'");
    expect(defaultCsp).toContain("child-src 'none'");
    expect(defaultCsp).toContain("worker-src 'none'");
    expect(defaultCsp).toContain("media-src 'none'");
    expect(defaultCsp).toContain("manifest-src 'none'");
    expect(defaultCsp).toContain("base-uri 'none'");
    expect(defaultCsp).toContain("form-action 'none'");

    const nonceCsp = buildSvgSandboxCsp({
      scriptNonce: 'abc123DEF',
      allowBlobImages: true,
    });
    expect(nonceCsp).toContain("script-src 'nonce-abc123DEF'");
    expect(nonceCsp).toContain('img-src blob: data:');

    const scriptOptInCsp = buildSvgSandboxCsp({ allowScripts: true });
    expect(scriptOptInCsp).toContain("script-src 'unsafe-inline'");
    expect(scriptOptInCsp).toContain("connect-src 'none'");
  });

  it('rejects invalid nonces and conflicting allowScripts + scriptNonce', () => {
    expect(() =>
      buildSvgSandboxCsp({ allowScripts: true, scriptNonce: 'abc123' })
    ).toThrow(/cannot be combined/i);
    expect(() => buildSvgSandboxCsp({ scriptNonce: '' })).toThrow(/nonce/i);
    expect(() =>
      buildSvgSandboxCsp({ scriptNonce: null as unknown as string })
    ).toThrow(/nonce/i);
    expect(() =>
      buildSvgSandboxCsp({
        scriptNonce: { toString: () => 'abc' } as unknown as string,
      })
    ).toThrow(/nonce/i);
    expect(() =>
      buildSvgSandboxCsp({ scriptNonce: "abc'; script-src 'unsafe-inline" })
    ).toThrow(/nonce/i);
  });

  it('remains self-contained under strict-mode .toString() isolation', () => {
    const isolatedMount = isolateFn(mountSanitizedSvg);
    const container = document.createElement('div');
    const mounted = isolatedMount(
      container,
      '<svg width="40" height="40"><rect width="40" height="40" fill="red"/></svg>',
      false
    );
    expect(mounted).toBe(true);
    expect(container.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  });

  it('returns false and clears container when no <svg> element exists', () => {
    const container = document.createElement('div');
    container.innerHTML = '<span>stale</span>';
    expect(mountSanitizedSvg(container, '<div>not an svg</div>', false)).toBe(
      false
    );
    expect(container.childNodes.length).toBe(0);
  });

  it('strips DOCTYPE leakage, meta refresh, template, scripts, event handlers, SMIL on*/URI attacks, and unsafe URIs by default', () => {
    const container = document.createElement('div');
    const payload = readTextFixture('svg-sanitize-vectors.svg');

    const mounted = mountSanitizedSvg(container, payload, false);
    expect(mounted).toBe(true);
    expect(container.childNodes.length).toBe(1);
    const svg = container.firstElementChild!;
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.hasAttribute('onload')).toBe(false);
    expect(
      svg.querySelectorAll('script, meta, base, link, iframe, template').length
    ).toBe(0);
    expect(svg.querySelector('rect')?.hasAttribute('onclick')).toBe(false);

    const links = svg.querySelectorAll('a');
    expect(links[0].hasAttribute('xlink:href')).toBe(false);
    expect(links[0].hasAttribute('href')).toBe(false);
    expect(links[1].hasAttribute('href')).toBe(false);
    expect(links[2].getAttribute('href')).toBe('#safe-anchor');
    expect(svg.querySelector('image')?.getAttribute('href')).toBe(
      'data:image/png;base64,AAAA'
    );

    expect(svg.querySelectorAll('set').length).toBe(0);
    expect(svg.querySelectorAll('animate').length).toBe(1);
    expect(svg.querySelector('animate')?.getAttribute('attributeName')).toBe(
      'x'
    );
  });

  it('preserves and re-creates inline <script> (without src/href) when allowScripts is true while still stripping meta/base/frames and dangerous SMIL URIs', () => {
    const container = document.createElement('div');
    const payload = readTextFixture('svg-script-smil-optin.svg');

    const mounted = mountSanitizedSvg(container, payload, true);
    expect(mounted).toBe(true);
    const svg = container.firstElementChild!;
    expect(svg.getAttribute('onload')).toBe('window.ok=1');
    expect(svg.querySelectorAll('meta, set').length).toBe(0);
    const script = svg.querySelector('script');
    expect(script).not.toBeNull();
    expect(script?.hasAttribute('src')).toBe(false);
    expect(script?.hasAttribute('defer')).toBe(false);
    expect(script?.getAttribute('type')).toBe('text/javascript');
    expect(script?.textContent).toBe('window.__ran = true;');
  });
});
