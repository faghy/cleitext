import { describe, expect, it } from 'vitest';
import { BROWSER_LANGUAGE_SCRIPT, chooseHome, withBrowserLanguage } from './browser-language';

const alternates = [
  { hreflang: 'en', href: 'https://cleitext.com/' },
  { hreflang: 'it', href: 'https://cleitext.com/it' },
  { hreflang: 'x-default', href: 'https://cleitext.com/' },
];

describe('the home page in the visitor’s language', () => {
  it('opens the home of the first browser language the site has', () => {
    expect(chooseHome(alternates, 'https://cleitext.com/', ['it-IT', 'en'])).toBe(
      'https://cleitext.com/it',
    );
    expect(chooseHome(alternates, 'https://cleitext.com/', ['de-DE', 'it'])).toBe(
      'https://cleitext.com/it',
    );
  });

  it('stays for the main language, unknown languages and other pages', () => {
    expect(chooseHome(alternates, 'https://cleitext.com/', ['en-GB', 'it'])).toBeNull();
    expect(chooseHome(alternates, 'https://cleitext.com/', ['de-DE'])).toBeNull();
    expect(chooseHome(alternates, 'https://cleitext.com/it', ['it-IT'])).toBeNull();
    expect(chooseHome([], 'https://cleitext.com/', ['it'])).toBeNull();
  });

  it('puts the script in the head once', () => {
    const html = withBrowserLanguage('<html><head><title>x</title></head><body></body></html>');
    expect(html).toContain('<script data-ml-lang>');
    expect(html.indexOf('data-ml-lang')).toBeLessThan(html.indexOf('</head>'));
    expect(withBrowserLanguage(html)).toBe(html);
  });

  it('is a script that runs in a page', () => {
    const replaced: string[] = [];
    const page = {
      document: {
        referrer: '',
        querySelectorAll: () =>
          alternates.map((a) => ({ getAttribute: () => a.hreflang, href: a.href })),
      },
      location: {
        origin: 'https://cleitext.com',
        pathname: '/',
        host: 'cleitext.com',
        replace: (url: string) => replaced.push(url),
      },
      navigator: { languages: ['it-IT'] },
      window: { sessionStorage: { getItem: () => null, setItem: () => {} } },
    };
    new Function('document', 'location', 'navigator', 'window', BROWSER_LANGUAGE_SCRIPT)(
      page.document,
      page.location,
      page.navigator,
      page.window,
    );
    expect(replaced).toEqual(['https://cleitext.com/it']);
  });
});
