// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { bannerHtml } from './banner';
import { withDefaults } from './config';

function banner() {
  const cfg = withDefaults(null);
  return bannerHtml(
    { ...cfg, banner: { ...cfg.banner, enabled: true, categories: ['statistics'] } },
    'it',
    { privacy: '/privacy' },
    '1',
  );
}

/** The banner in the page, then its script run. */
function show() {
  const html = banner();
  document.body.innerHTML = html.replace(/<script>[\s\S]*?<\/script>/g, '');
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(code!)();
  return document.getElementById('cx-consent')!;
}

const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!;
afterEach(() => {
  Object.defineProperty(document, 'cookie', cookie);
  document.cookie = 'cx_consent=; Max-Age=0; Path=/';
  document.body.innerHTML = '';
});

describe('the banner without cookies (issue #77)', () => {
  it('shows where a choice can be kept', () => {
    expect(show().hidden).toBe(false);
  });

  it('stays hidden where cookies are refused, as in the Customize preview', () => {
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get() {
        throw new DOMException('The document is sandboxed', 'SecurityError');
      },
      set() {
        throw new DOMException('The document is sandboxed', 'SecurityError');
      },
    });
    expect(show().hidden).toBe(true);
  });
});
