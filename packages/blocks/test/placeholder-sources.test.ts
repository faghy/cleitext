import { describe, expect, it } from 'vitest';
import { isPlaceholderAddress, withoutPlaceholderSources } from '../src/index.js';

describe('placeholders left for addresses', () => {
  it('tells a bare word from a real address', () => {
    for (const value of ['INSERISCI_URL_FOTO_1', 'FOTO-QUI', 'xxx']) {
      expect(isPlaceholderAddress(value), value).toBe(true);
    }
    for (const value of [
      'foto.jpg',
      './a',
      '/media/x.png',
      'https://x.it/a',
      'data:image/png;base64,AA',
      '#top',
      '',
      ' ',
    ]) {
      expect(isPlaceholderAddress(value), value).toBe(false);
    }
  });

  it('does not let the browser fetch them, and keeps real pictures', () => {
    const html =
      '<img src="INSERISCI_URL_FOTO_1" alt="Justin"><img src=\'/media/a.jpg\' alt="A">' +
      '<img src=TAZZA_2 srcset="FOTO_1 1x, FOTO_2 2x"><video poster="POSTER_QUI"></video>' +
      '<div style="background-image:url(\'INSERISCI_SFONDO\')"></div><div style="background:url(/media/b.jpg)"></div>';
    const out = withoutPlaceholderSources(html);
    expect(out).toContain('<img data-placeholder-src="INSERISCI_URL_FOTO_1" alt="Justin">');
    expect(out).toContain('<img src=\'/media/a.jpg\' alt="A">');
    expect(out).toContain('data-placeholder-src="TAZZA_2"');
    expect(out).toContain('data-placeholder-srcset="FOTO_1 1x, FOTO_2 2x"');
    expect(out).toContain('<video data-placeholder-poster="POSTER_QUI">');
    expect(out).toContain('background-image:none');
    expect(out).toContain('background:url(/media/b.jpg)');
    expect(out).not.toMatch(/\ssrc=["']?INSERISCI/);
  });

  it('leaves HTML without placeholders as it is', () => {
    const html = '<p>Testo</p><img src="https://example.com/a.webp" srcset="/a.jpg 1x, /b.jpg 2x">';
    expect(withoutPlaceholderSources(html)).toBe(html);
  });
});
