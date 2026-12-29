import { describe, expect, it } from 'vitest';
import { CATALOG_CSS } from './catalog-html';
import { columnsOf } from './storefront-blocks';

describe('Products per row of the Products block (1.31)', () => {
  it('writes the chosen count for computers and at most three for tablets', () => {
    expect(columnsOf('5')).toEqual({ '--shop-cols': '5', '--shop-cols-t': '3' });
    expect(columnsOf('2')).toEqual({ '--shop-cols': '2', '--shop-cols-t': '2' });
  });

  it('leaves the theme’s columns for «as the theme» and anything else', () => {
    for (const value of ['auto', '', undefined, '1', '7', '4.5', 'x'])
      expect(columnsOf(value)).toBeNull();
  });

  it('lays the grid out by them, two per row on phones', () => {
    expect(CATALOG_CSS).toContain(
      '.shop-products--cols .shop-grid{grid-template-columns:repeat(2,minmax(0,1fr))}',
    );
    expect(CATALOG_CSS).toContain('repeat(var(--shop-cols,4),minmax(0,1fr))');
  });
});
