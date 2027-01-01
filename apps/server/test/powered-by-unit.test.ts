import { describe, expect, it } from 'vitest';
import { poweredByLabel, withPoweredBy } from '../src/public/powered-by.js';

describe('the Cleitext signature', () => {
  it('speaks the page language, English otherwise', () => {
    expect(poweredByLabel('it-IT')).toBe('Vive su');
    expect(poweredByLabel('de')).toBe('Läuft mit');
    expect(poweredByLabel('ja')).toBe('Runs on');
  });

  it('goes before </body>, linking the Italian home for Italian pages', () => {
    const html = withPoweredBy('<html><body><main>x</main></body></html>', 'it');
    expect(html).toMatch(/<main>x<\/main><style>[^<]*<\/style><div class="cx-credit">/);
    expect(html).toContain('href="https://cleitext.com/it"');
    expect(html).toContain('<span>Vive su <strong>Cleitext</strong></span>');
    expect(html.endsWith('</div></body></html>')).toBe(true);
  });
});
