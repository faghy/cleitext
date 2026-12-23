import { __, _x, setLocaleData } from '@wordpress/i18n';
import { afterAll, describe, expect, it } from 'vitest';
import { loadEditorLanguage } from '../src/locale';

describe('the block editor in the admin user’s language', () => {
  afterAll(() => setLocaleData({ '': {} }));

  it('stays in English for English, and for languages it has no translation for', async () => {
    await loadEditorLanguage('en');
    await loadEditorLanguage('xx');
    expect(__('Add block')).toBe('Add block');
  });

  it('has WordPress’s Italian for the interface and for block names', async () => {
    await loadEditorLanguage('it-IT');
    expect(__('Add block')).toBe('Aggiungi blocco');
    expect(_x('Paragraph', 'block title')).toBe('Paragrafo');
    expect(_x('Text', 'block category')).toBe('Testo');
    // Cleitext's own texts, on top of WordPress's.
    expect(__('Save as pattern')).toBe('Salva come pattern');
    expect(__('Redo')).toBe('Ripeti');
  });
});
