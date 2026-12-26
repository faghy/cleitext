import { describe, expect, it } from 'vitest';
import { plainExcerpt, safeExcerpt } from './sync';

describe('short descriptions on cards', () => {
  it('keep simple formatting and safe links only', () => {
    expect(
      safeExcerpt(
        '<h2 class="x" onclick="a()">50 ml</h2><p style="color:red">Fresh <b>citrus</b><script>alert(1)</script></p><a href="javascript:x">bad</a> <a href="/shop">ok</a><img src=x onerror=y>',
      ),
    ).toBe(
      '<h2>50 ml</h2><p>Fresh <b>citrus</b></p><a>bad</a> <a href="/shop">ok</a><img src="x">',
    );
    expect(plainExcerpt('<h2>50 ml</h2><p>Fresh &amp; <b>citrus</b></p>')).toBe(
      '50 ml Fresh & citrus',
    );
  });
});

describe('pictures in short descriptions', () => {
  it('keep their address, alt text, size and loading', () => {
    expect(
      safeExcerpt(
        '<p><img class="icon" src="https://example.com/media/vegan.png" alt="Vegan &amp; bio" width="24" height="24" loading="lazy" style="x" onload="y()"> Vegan</p>',
      ),
    ).toBe(
      '<p><img src="https://example.com/media/vegan.png" alt="Vegan &amp; bio" width="24" height="24" loading="lazy"> Vegan</p>',
    );
    expect(safeExcerpt('<img src=\'/media/a.svg\' alt="A"></img>')).toBe(
      '<img src="/media/a.svg" alt="A">',
    );
    expect(safeExcerpt('<img src=icons/a.png width=16px height=16>')).toBe(
      '<img src="icons/a.png" height="16">',
    );
    expect(safeExcerpt('<img src="https://example.com/a.png?w=1&h=2">')).toBe(
      '<img src="https://example.com/a.png?w=1&amp;h=2">',
    );
  });

  it('with unsafe addresses or without one are left out', () => {
    for (const src of [
      'javascript:alert(1)',
      ' JavaScript:alert(1)',
      'data:image/png;base64,AAAA',
      'data:image/svg+xml,<svg onload=alert(1)>',
      'vbscript:x',
      '//evil.example.com/a.png',
      'javascript&#58;alert(1)',
      'java&#x09;script:alert(1)',
      'javascript&colon;alert(1)',
      '/\\evil.example.com/a.png',
      '',
    ])
      expect(safeExcerpt(`<p>a<img src="${src}" alt="x">b</p>`), src).toBe('<p>ab</p>');
    expect(safeExcerpt('<img alt="no address" onerror="x()">')).toBe('');
    expect(safeExcerpt('<img data-src="https://example.com/a.png">')).toBe('');
  });

  it('cannot break out of their attributes', () => {
    expect(safeExcerpt('<p>a<img src="/a.png" alt="1 > 0">b</p>')).toBe(
      '<p>a<img src="/a.png" alt="1 &gt; 0">b</p>',
    );
    // An unfinished tag stays text: it cannot swallow the markup after it.
    expect(safeExcerpt('<p>x</p><img src=/a.png onerror=alert(1) ')).toBe(
      '<p>x</p>&lt;img src=/a.png onerror=alert(1)',
    );
    expect(safeExcerpt('<img src="/a.png onerror=alert(1)//>')).toBe(
      '&lt;img src="/a.png onerror=alert(1)//>',
    );
    expect(safeExcerpt('<img src="/a.png" alt=\'"><script>x</script>\'>')).not.toMatch(
      /<script|"\s*>\s*</,
    );
    expect(safeExcerpt('<img src="/a.png" alt=\'a"b\' loading="soon">')).toBe(
      '<img src="/a.png" alt="a&quot;b">',
    );
  });
});
