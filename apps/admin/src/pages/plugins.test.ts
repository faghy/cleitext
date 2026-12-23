import { describe, expect, it } from 'vitest';
import type { PluginView } from '@cleitext/shared';
import { searchPlugins } from './plugins';

const plugin = (slug: string, name: string, description?: string, author?: string) =>
  ({ slug, name, description, author }) as unknown as PluginView;

const list = [
  plugin('vetta', 'Vetta SEO', 'Titoli e descrizioni per i motori di ricerca', 'Cleitext'),
  plugin('agenda', 'Agenda', 'Prenotazioni e appuntamenti'),
  plugin('spazho', 'Spazho', 'Il sito come un luogo in 3D: si può entrare e girare'),
];

describe('searchPlugins', () => {
  it('keeps every plugin for an empty search', () => {
    expect(searchPlugins(list, '  ')).toHaveLength(3);
  });
  it('matches the name, the slug and the description, in any case', () => {
    expect(searchPlugins(list, 'SEO').map((p) => p.slug)).toEqual(['vetta']);
    expect(searchPlugins(list, 'spazho').map((p) => p.slug)).toEqual(['spazho']);
    expect(searchPlugins(list, 'prenotazioni').map((p) => p.slug)).toEqual(['agenda']);
  });
  it('ignores accents and needs every word', () => {
    expect(searchPlugins(list, 'puo luogo').map((p) => p.slug)).toEqual(['spazho']);
    expect(searchPlugins(list, 'agenda seo')).toEqual([]);
  });
});
