import { describe, expect, it } from 'vitest';
import { documentText, KnowledgeIndex, passagesOf, plainText, words } from './knowledge';

const source = (id: string, title: string, text: string, locale = 'it') => ({
  id,
  title,
  url: `/${id}`,
  type: 'page',
  locale,
  text,
});

describe('what Sportel reads', () => {
  it('takes the text of any editor’s blocks, never addresses or styles', () => {
    const text = documentText({
      blocks: [
        {
          type: 'core/paragraph',
          content: [{ text: 'Aperti dal martedì ' }, { text: 'alla domenica.' }],
        },
        {
          type: 'fresco/root',
          attrs: {
            tree: {
              children: [
                {
                  settings: { title: 'Prenota un tavolo', url: 'https://x.it/p', color: '#ffffff' },
                },
                {
                  settings: { content: '<p>Chiusi il <b>lunedì</b>.</p>', className: 'big title' },
                },
                {
                  settings: {
                    size: 'large',
                    align: 'alignfull',
                    variant: 'center',
                    heading: 'Orari',
                  },
                },
              ],
            },
          },
        },
        {
          type: 'core/table',
          attrs: {
            body: [{ cells: [{ content: [{ text: 'Pizza' }] }, { content: [{ text: '8 €' }] }] }],
          },
        },
      ],
    });
    expect(text).toContain('Aperti dal martedì alla domenica.');
    expect(text).toContain('Prenota un tavolo');
    expect(text).toContain('Chiusi il lunedì .');
    expect(text).toContain('Pizza');
    expect(text).not.toContain('https://');
    expect(text).not.toContain('#ffffff');
    expect(text).not.toContain('big title');
    expect(text).toContain('Orari');
    expect(text).not.toMatch(/large|alignfull|center/);
  });

  it('makes HTML plain', () => {
    expect(plainText('<p>Uno&nbsp;&amp; due</p><script>x()</script><br>tre')).toBe(
      'Uno & due\ntre',
    );
  });

  it('cuts long texts into passages', () => {
    const long = Array.from(
      { length: 30 },
      (_, i) => `Frase numero ${i} sul pesce del giorno.`,
    ).join(' ');
    const passages = passagesOf(source('a', 'A', long), 300);
    expect(passages.length).toBeGreaterThan(3);
    expect(passages.every((p) => p.text.length <= 320)).toBe(true);
    expect(passagesOf(source('b', 'Vuota', ''))).toHaveLength(1);
  });

  it('folds accents, plurals and stop words', () => {
    expect(words('Quali sono gli orari del Ristorante? Città')).toEqual([
      'orar',
      'ristorant',
      'citt',
    ]);
  });
});

describe('finding the answer', () => {
  const index = new KnowledgeIndex([
    source(
      'orari',
      'Orari',
      'Siamo aperti dal martedì alla domenica, a pranzo e a cena. Chiusi il lunedì.',
    ),
    source(
      'menu',
      'Menù',
      'Antipasti di mare, linguine allo scoglio, pesce alla griglia, tiramisù.',
    ),
    source('contatti', 'Contatti', 'Molo di Levante 1, Portofaro. Prenotazioni al telefono.'),
    source(
      'hours',
      'Opening hours',
      'Open Tuesday to Sunday, lunch and dinner. Closed on Mondays.',
      'en',
    ),
  ]);

  it('ranks the page that answers first', () => {
    expect(index.search('Siete aperti lunedì?')[0]!.url).toBe('/orari');
    expect(index.search('avete il tiramisu')[0]!.url).toBe('/menu');
    expect(index.search('dove siete, qual è l’indirizzo del molo')[0]!.url).toBe('/contatti');
  });

  it('prefers the visitor’s language', () => {
    expect(index.search('Closed on Mondays?', 5, 'en')[0]!.url).toBe('/hours');
  });

  it('finds nothing for words the site does not have', () => {
    expect(index.search('parcheggio per camper')).toEqual([]);
    expect(index.search('?')).toEqual([]);
  });
});
