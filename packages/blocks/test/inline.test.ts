import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MARKS, cxdInlineSchema, type CxdInline } from '../src/cxd.js';
import {
  decodeAttribute,
  decodeEntities,
  htmlToInline,
  inlineToHtml,
  normalizeInline,
} from '../src/inline.js';
import { htmlToBlocks } from '../src/html-blocks.js';

describe('htmlToInline', () => {
  it('parses marks, nesting and line breaks', () => {
    expect(htmlToInline('Hello <strong>bold <em>both</em></strong><br>next')).toEqual([
      { text: 'Hello ' },
      { text: 'bold ', marks: ['bold'] },
      { text: 'both', marks: ['bold', 'italic'] },
      { text: '\nnext' },
    ]);
  });

  it('maps equivalent tags to the same mark', () => {
    expect(htmlToInline('<b>a</b><strong>b</strong><i>c</i><del>d</del>')).toEqual([
      { text: 'ab', marks: ['bold'] },
      { text: 'c', marks: ['italic'] },
      { text: 'd', marks: ['strike'] },
    ]);
  });

  it('keeps highlighted text (<mark>), without its attributes', () => {
    const nodes = htmlToInline('Dal <mark class="uagb-highlight" style="color:red">1974</mark>');
    expect(nodes).toEqual([{ text: 'Dal ' }, { text: '1974', marks: ['highlight'] }]);
    expect(inlineToHtml(nodes)).toBe('Dal <mark>1974</mark>');
  });

  it('keeps text colors and link colors, as WordPress writes them', () => {
    const nodes = htmlToInline(
      'A <mark style="background-color:rgba(0, 0, 0, 0);color:#c06e52" class="has-inline-color">red <b>bold</b></mark>' +
        ' <span style="color: var(--ast-global-color-1) !important">var</span>' +
        ' <a href="tel:+39" style="color:#4A4A4A;">call</a>' +
        ' <span style="color:url(javascript:x)">bad</span>',
    );
    expect(nodes).toEqual([
      { text: 'A ' },
      { text: 'red ', color: '#c06e52' },
      { text: 'bold', marks: ['bold'], color: '#c06e52' },
      { text: ' ' },
      { text: 'var', color: 'var(--ast-global-color-1)' },
      { text: ' ' },
      { type: 'link', href: 'tel:+39', color: '#4A4A4A', children: [{ text: 'call' }] },
      { text: ' bad' },
    ]);
  });

  it('writes colors for editors and reads them back unchanged', () => {
    const nodes = [
      { text: 'red', color: '#ff0000' },
      { type: 'link' as const, href: '/x', color: '#4A4A4A', children: [{ text: 'go' }] },
    ];
    const html = inlineToHtml(nodes);
    expect(html).toBe(
      '<mark style="background-color:rgba(0, 0, 0, 0);color:#ff0000" class="has-inline-color">red</mark>' +
        '<a href="/x"><mark style="background-color:rgba(0, 0, 0, 0);color:#4A4A4A" class="has-inline-color">go</mark></a>',
    );
    expect(htmlToInline(html)).toEqual(nodes);
  });

  it('parses links with safe attributes only', () => {
    expect(
      htmlToInline(
        '<a href="https://example.com/?a=1&amp;b=2" target="_blank" rel="noopener" onclick="x()">go <em>now</em></a>',
      ),
    ).toEqual([
      {
        type: 'link',
        href: 'https://example.com/?a=1&b=2',
        target: '_blank',
        rel: 'noopener',
        children: [{ text: 'go ' }, { text: 'now', marks: ['italic'] }],
      },
    ]);
  });

  it('drops dangerous links but keeps their text', () => {
    expect(htmlToInline('<a href="javascript:alert(1)">click</a>')).toEqual([{ text: 'click' }]);
    expect(htmlToInline('<a href=" JaVaScRiPt:x">x</a>')).toEqual([{ text: 'x' }]);
  });

  it('drops scripts, styles and comments with their content', () => {
    expect(htmlToInline('a<script>alert(1)</script>b<style>p{}</style>c<!-- note -->d')).toEqual([
      { text: 'abcd' },
    ]);
  });

  it('keeps the text of unknown tags and decodes entities', () => {
    expect(
      htmlToInline('<span class="x" style="color:red">1 &lt; 2 &amp;&nbsp;&#x1F600;</span>'),
    ).toEqual([{ text: '1 < 2 & 😀' }]);
  });

  it('survives malformed input', () => {
    expect(htmlToInline('<strong>open <em>never closed')).toEqual([
      { text: 'open ', marks: ['bold'] },
      { text: 'never closed', marks: ['bold', 'italic'] },
    ]);
    expect(htmlToInline('a < b > c')).toEqual([{ text: 'a < b > c' }]);
    expect(htmlToInline('</em>stray')).toEqual([{ text: 'stray' }]);
  });
});

describe('inlineToHtml', () => {
  it('escapes text and attributes', () => {
    expect(
      inlineToHtml([
        { text: '<script>"&"', marks: ['bold'] },
        { type: 'link', href: 'https://x.test/?q="1"', children: [{ text: 'l' }] },
      ]),
    ).toBe(
      '<strong>&lt;script&gt;&quot;&amp;&quot;</strong><a href="https://x.test/?q=&quot;1&quot;">l</a>',
    );
  });
});

// ---- Property-based round trip --------------------------------------------

const textArb = fc.string({ unit: 'binary', minLength: 1, maxLength: 20 });
const marksArb = fc.subarray([...MARKS], { maxLength: 3 });
const runArb = fc
  .record({ text: textArb, marks: marksArb })
  .map(({ text, marks }) => (marks.length ? { text, marks } : { text }));
const hrefArb = fc.oneof(
  fc.webUrl(),
  fc.constantFrom('/about', '#top', 'mailto:a@example.com', '?page=2'),
);
const linkArb = fc
  .record({
    href: hrefArb,
    target: fc.option(fc.constant('_blank' as const), { nil: undefined }),
    rel: fc.option(fc.constantFrom('noopener', 'nofollow ugc'), { nil: undefined }),
    children: fc.array(runArb, { minLength: 1, maxLength: 3 }),
  })
  .map(({ target, rel, ...link }) => ({
    type: 'link' as const,
    ...link,
    ...(target ? { target } : {}),
    ...(rel ? { rel } : {}),
  }));
const inlineArb = fc.array(fc.oneof(runArb, linkArb), { maxLength: 8 });

describe('round trip (property)', () => {
  it('htmlToInline(inlineToHtml(x)) equals the normalized x', () => {
    fc.assert(
      fc.property(inlineArb, (nodes) => {
        const normalized = normalizeInline(nodes as CxdInline[]);
        expect(htmlToInline(inlineToHtml(normalized))).toEqual(normalized);
      }),
      { numRuns: 2_000 },
    );
  }, 60_000);

  it('always produces schema-valid nodes, whatever the HTML', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (html) => {
        for (const node of htmlToInline(html)) {
          expect(cxdInlineSchema.safeParse(node).success).toBe(true);
        }
      }),
      { numRuns: 2_000 },
    );
  }, 60_000);
});

describe('character references', () => {
  it('decodes the whole HTML5 table once (refs redazione24 import)', () => {
    expect(
      decodeEntities('sempre pi&ugrave; spesso, l&rsquo;anno &egrave; 10&euro; &ndash; &bull;'),
    ).toBe('sempre più spesso, l’anno è 10€ – •');
    expect(decodeEntities('&#039;a&#x27; &ldquo;b&rdquo; &eacute;&Agrave;')).toBe("'a' “b” éÀ");
    // Once: an escaped entity stays visible as written.
    expect(decodeEntities('&amp;ugrave; &amp;amp;')).toBe('&ugrave; &amp;');
    expect(decodeEntities('a & b &unknown; c')).toBe('a & b &unknown; c');
  });

  it('reads attributes as browsers do', () => {
    expect(decodeAttribute('/?a=1&copy=2&amp;b=&eacute;')).toBe('/?a=1&copy=2&b=é');
  });

  it('decodes text, links and alt texts', () => {
    expect(
      htmlToInline('pi&ugrave; <a href="/a?x=1&amp;y=&agrave;" title="t">l&rsquo;uno</a>'),
    ).toEqual([
      { text: 'più ' },
      { type: 'link', href: '/a?x=1&y=à', children: [{ text: 'l’uno' }] },
    ]);
    const [image] = htmlToBlocks('<img src="/a.jpg" alt="caff&egrave;">');
    expect(image?.attrs).toMatchObject({ alt: 'caffè' });
  });

  it('keeps the text of a link whose address is too long', () => {
    const href = `mailto:a@example.com?body=${'x'.repeat(2_400)}`;
    expect(htmlToInline(`<a href="${href}">scrivici</a>`)).toEqual([{ text: 'scrivici' }]);
  });
});
