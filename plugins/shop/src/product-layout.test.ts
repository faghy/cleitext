import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '@cleitext/plugin-sdk';
import { partsIn, withoutProductParts, withProductParts } from './product-layout';

const b = (type: string, children?: CxdBlock[], id = type): CxdBlock => ({
  id,
  type,
  v: 1,
  attrs: {},
  ...(children ? { children } : {}),
});
const ids = (blocks: CxdBlock[]) => blocks.map((x) => x.id);

describe('product pages', () => {
  it('get the path, summary, reviews and related products around the description', () => {
    expect(ids(withProductParts([b('core/paragraph')]))).toEqual([
      'shop-breadcrumbs',
      'shop-summary',
      'core/paragraph',
      'shop-reviews',
      'shop-related',
    ]);
  });

  it('laid out in their own content get none of them', () => {
    const own = [b('fresco/container', [b('shop/buy-box'), b('core/paragraph')])];
    expect(withProductParts(own)).toEqual(own);
  });

  it('keep the parts their content does not show', () => {
    expect(ids(withProductParts([b('core/paragraph'), b('shop/related')]))).toEqual([
      'shop-breadcrumbs',
      'shop-summary',
      'core/paragraph',
      'shop/related',
      'shop-reviews',
    ]);
  });
});

describe('theme builder templates', () => {
  const page = withProductParts([b('core/paragraph')]);

  it('laying the product out leave only the description', () => {
    const template = {
      blocks: [
        b('fresco/container', [
          b('fresco-pro/product-images'),
          b('fresco-pro/product-add-to-cart', [b('shop/buy-box')]),
          b('fresco-pro/post-content'),
        ]),
      ],
    };
    expect(ids(withoutProductParts(page, template))).toEqual(['core/paragraph']);
  });

  it('with Cleishop blocks of their own count too', () => {
    expect(ids(withoutProductParts(page, { blocks: [b('shop/summary')] }))).toEqual([
      'core/paragraph',
    ]);
  });

  it('showing only the content keep the parts', () => {
    const template = { blocks: [b('fresco/container', [b('fresco-pro/post-content')])] };
    expect(withoutProductParts(page, template)).toBe(page);
    expect(withoutProductParts(page, undefined)).toBe(page);
  });

  it("do not count the page's own parts", () => {
    expect(partsIn(page).size).toBe(0);
    expect([...partsIn([b('x/product-related'), b('y/product-data-tabs')])].sort()).toEqual([
      'related',
      'reviews',
    ]);
  });
});
