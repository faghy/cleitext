import { describe, expect, it } from 'vitest';
import { documentText, type CxdDocument } from '../src/index.js';

const doc = (blocks: CxdDocument['blocks']): CxdDocument => ({ schema: 1, blocks }) as CxdDocument;

describe('documentText and page builders (issue #79)', () => {
  it('reads the texts kept in the settings of builder elements', () => {
    const text = documentText(
      doc([
        {
          id: 'a',
          type: 'vitality/section',
          v: 2,
          attrs: { background_color: '#112233', padding: '30px', layout: 'boxed' },
          children: [
            {
              id: 'b',
              type: 'vitality/heading',
              v: 2,
              attrs: { heading: 'Fotografo di <em>montagne</em>', tag: 'h2', align: 'center' },
            },
            {
              id: 'c',
              type: 'vitality/textblock',
              v: 2,
              attrs: { content: '<p>Airone &amp; auto d&#39;epoca</p>', animation: 'fade-in' },
            },
            {
              id: 'd',
              type: 'vitality/slider',
              v: 2,
              attrs: {
                slides: [
                  { title: 'Alba sul lago', image: 'media:1', link: 'https://example.com/x' },
                  { caption: 'Tramonto', button_url: '/contatti' },
                ],
                speed: '5000',
                effect: 'slide',
              },
            },
          ],
        },
      ]),
    );
    expect(text.split('\n')).toEqual([
      'Fotografo di montagne',
      "Airone & auto d'epoca",
      'Alba sul lago',
      'Tramonto',
    ]);
  });

  it('leaves the blocks of the core to their content', () => {
    const text = documentText(
      doc([
        {
          id: 'p',
          type: 'core/paragraph',
          v: 1,
          attrs: { className: 'Intro text' },
          content: [{ text: 'Hello' }],
        } as never,
      ]),
    );
    expect(text).toBe('Hello');
  });
});
