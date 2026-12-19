import { describe, expect, it } from 'vitest';
import {
  chatMessages,
  cleanAnswer,
  fallbackFor,
  guessLanguage,
  NO_ANSWER,
  searchText,
  systemPrompt,
  type Turn,
  wholeEnding,
} from './answer';

const passage = {
  sourceId: '1',
  title: 'Orari',
  url: '/orari',
  locale: 'it',
  text: 'Chiusi il lunedì.',
};
const setup = { siteName: 'Trattoria del Faro', locale: 'it', notes: 'Consegne solo a Portofaro.' };

describe('the instructions', () => {
  it('limit the AI to the site’s texts and notes, and say it is an AI', () => {
    const prompt = systemPrompt(setup, [passage]);
    expect(prompt).toContain('Trattoria del Faro');
    expect(prompt).toContain('You are an AI');
    expect(prompt).toContain('ONLY');
    expect(prompt).toContain(NO_ANSWER);
    expect(prompt).toContain('URL: /orari');
    expect(prompt).toContain('Consegne solo a Portofaro.');
    expect(systemPrompt(setup, [])).toContain('none found');
  });

  it('send the last turns and the question', () => {
    const history: Turn[] = Array.from({ length: 14 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'visitor',
      text: `t${i}`,
      at: '',
    }));
    const messages = chatMessages(setup, [passage], history, 'E la domenica?');
    expect(messages[0]!.role).toBe('system');
    expect(messages).toHaveLength(1 + 10 + 1);
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'E la domenica?' });
  });

  it('search follow-ups with the question before', () => {
    const history: Turn[] = [{ role: 'visitor', text: 'Siete aperti a pranzo?', at: '' }];
    expect(searchText(history, 'e domenica?')).toBe('e domenica? Siete aperti a pranzo?');
    expect(searchText(history, 'Quanto costa il menù degustazione di pesce?')).toBe(
      'Quanto costa il menù degustazione di pesce?',
    );
  });
});

describe('the answers shown', () => {
  it('turn the marker or an empty answer into “contact the site”', () => {
    expect(cleanAnswer(NO_ANSWER, [passage], 'it')).toEqual({
      text: fallbackFor('it'),
      sources: [],
      unanswered: true,
    });
    expect(cleanAnswer('', [passage], 'en').text).toBe(
      'I don’t have this answer: please contact the site.',
    );
    expect(fallbackFor('pt')).toBe(fallbackFor('en'));
  });

  it('keep links to the pages found, and only those', () => {
    const answer = cleanAnswer(
      'Il lunedì siamo chiusi, vedi [Orari](/orari) o [questo](https://evil.example). <img src=x>',
      [passage],
      'it',
    );
    expect(answer.text).toBe('Il lunedì siamo chiusi, vedi [Orari](/orari) o questo.');
    expect(answer.sources).toEqual([{ title: 'Orari', url: '/orari' }]);
    expect(answer.unanswered).toBe(false);
  });

  it('guess the visitor’s language', () => {
    expect(guessLanguage('Siete aperti il lunedì? non lo trovo')).toBe('it');
    expect(guessLanguage('When are you open on Monday?')).toBe('en');
    expect(guessLanguage('ok')).toBeNull();
  });
});

describe('an answer cut short', () => {
  it('ends at its last whole sentence, never inside a link', () => {
    expect(wholeEnding('Prima frase. Seconda frase.\n\nC’è [Click to Chat](/it/plugin/s')).toBe(
      'Prima frase. Seconda frase.',
    );
    expect(wholeEnding('Vedi [Orari](/orari).')).toBe('Vedi [Orari](/orari).');
    expect(
      wholeEnding('Una frase intera. E poi una frase lunga che si interrompe a metà del'),
    ).toBe('Una frase intera.');
    // A whole answer without a final period stays as it is.
    expect(wholeEnding('Ciao. Sì, siamo aperti', false)).toBe('Ciao. Sì, siamo aperti');
  });
});
