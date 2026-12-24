import { describe, expect, it } from 'vitest';
import { fixDocument, fixText } from '../src/content/fix-entities.js';

describe('entry:fix-entities', () => {
  it('decodes references ending in ; once', () => {
    expect(fixText('sempre pi&ugrave; spesso, l&rsquo;anno &#039;x&#039; 10&euro;')).toBe(
      "sempre più spesso, l’anno 'x' 10€",
    );
    expect(fixText('A &amp;ugrave; B')).toBe('A &ugrave; B');
    expect(fixText('R&D, a&b, &copy senza punto e virgola')).toBe(
      'R&D, a&b, &copy senza punto e virgola',
    );
  });

  it('fixes text, captions and alt texts, not code nor HTML blocks', () => {
    const doc = {
      schema: 1,
      blocks: [
        {
          id: 'a',
          type: 'core/paragraph',
          v: 1,
          attrs: {},
          content: [
            { text: 'pi&ugrave; ' },
            { type: 'link', href: '/a?x=1&y=2', children: [{ text: 'caff&egrave;' }] },
          ],
        },
        {
          id: 'b',
          type: 'core/image',
          v: 1,
          attrs: {
            url: '/a.jpg?a=1&amp;b',
            alt: 'citt&agrave;',
            caption: [{ text: '&laquo;x&raquo;' }],
          },
        },
        { id: 'c', type: 'core/code', v: 1, attrs: {}, content: [{ text: '&lt;p&gt;' }] },
        { id: 'd', type: 'core/html', v: 1, attrs: { html: '&nbsp;' } },
        {
          id: 'e',
          type: 'core/group',
          v: 1,
          attrs: {},
          children: [
            { id: 'f', type: 'core/heading', v: 1, attrs: {}, content: [{ text: 'l&rsquo;' }] },
          ],
        },
      ],
    };
    const fixed = fixDocument(doc) as typeof doc;
    expect(fixed).not.toBe(doc);
    expect(fixed.blocks[0]!.content).toEqual([
      { text: 'più ' },
      { type: 'link', href: '/a?x=1&y=2', children: [{ text: 'caffè' }] },
    ]);
    expect(fixed.blocks[1]!.attrs).toEqual({
      url: '/a.jpg?a=1&amp;b',
      alt: 'città',
      caption: [{ text: '«x»' }],
    });
    expect(fixed.blocks[2]).toBe(doc.blocks[2]);
    expect(fixed.blocks[3]).toBe(doc.blocks[3]);
    expect(JSON.stringify(fixed.blocks[4])).toContain('l’');
  });

  it('returns the same document when nothing changes', () => {
    const doc = {
      schema: 1,
      blocks: [{ id: 'a', type: 'core/paragraph', v: 1, attrs: {}, content: [{ text: 'più' }] }],
    };
    expect(fixDocument(doc)).toBe(doc);
  });
});
