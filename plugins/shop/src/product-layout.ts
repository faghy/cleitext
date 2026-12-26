/**
 * The parts Cleishop puts around a product's description (path, pictures
 * and buy box, reviews, related products), and when to leave them out: a
 * page that already lays the product out, in its own content or with a
 * theme builder's template (e.g. Fresco Pro's Single or Single product
 * template applied to products), shows them once, not twice.
 */
import type { CxdBlock } from '@cleitext/plugin-sdk';

/** Cleishop's automatic parts, by the id they get on the page. */
export const AUTO_PARTS = {
  breadcrumbs: 'shop-breadcrumbs',
  summary: 'shop-summary',
  reviews: 'shop-reviews',
  related: 'shop-related',
} as const;

/**
 * The buy box alone (price and "Add to cart"), added where a layout shows
 * the product's pictures but nothing to buy it with (shop 1.29.2): the
 * page never loses its price and button without a word.
 */
export const AUTO_BUY_BOX = 'shop-buy-box';

type Part = keyof typeof AUTO_PARTS;
/** What a block shows: the summary is pictures and buy box together. */
type Piece = Exclude<Part, 'summary'> | 'pictures' | 'buy';
const AUTO_IDS = new Set<string>([...Object.values(AUTO_PARTS), AUTO_BUY_BOX]);

/**
 * What a block stands for: Cleishop's own blocks, and page builders'
 * product widgets by their usual names (`…/product-images`,
 * `…/product-add-to-cart`, `…/product-related`…).
 */
function piecesOf(block: CxdBlock): Piece[] {
  const type = block.type;
  // Cleishop's parts added to this very page are not a layout of their own.
  if (AUTO_IDS.has(block.id)) return [];
  switch (type) {
    case 'shop/breadcrumbs':
      return ['breadcrumbs'];
    case 'shop/summary':
      return ['pictures', 'buy'];
    case 'shop/buy-box':
      return ['buy'];
    case 'shop/gallery':
      return ['pictures'];
    case 'shop/reviews':
      return ['reviews'];
    case 'shop/related':
      return ['related'];
  }
  const name = type.slice(type.indexOf('/') + 1);
  if (/^product-(images|gallery)$/.test(name)) return ['pictures'];
  if (/^product-summary$/.test(name)) return ['pictures', 'buy'];
  if (/^product-(add-to-cart|buy-box|price)$/.test(name)) return ['buy'];
  if (/^product-(data-tabs|reviews)$/.test(name)) return ['reviews'];
  if (/^(product-related|related-products|product-upsells)$/.test(name)) return ['related'];
  return [];
}

/** What the blocks already show (nested blocks too). */
export function partsIn(blocks: readonly CxdBlock[] | undefined): Set<Piece> {
  const found = new Set<Piece>();
  const walk = (list: readonly CxdBlock[]) => {
    for (const block of list) {
      for (const piece of piecesOf(block)) found.add(piece);
      if (block.children?.length) walk(block.children);
    }
  };
  walk(blocks ?? []);
  return found;
}

/** A layout of its own: the product's pictures or its buy box placed by hand. */
const laidOut = (shown: Set<Piece>) => shown.has('pictures') || shown.has('buy');

const part = (name: Part): CxdBlock => ({
  id: AUTO_PARTS[name],
  type: `shop/${name}`,
  v: 1,
  attrs: {},
});

const buyBox = (): CxdBlock => ({ id: AUTO_BUY_BOX, type: 'shop/buy-box', v: 1, attrs: {} });

/**
 * A product's blocks with Cleishop's parts around them, as shops show
 * them (pictures and buy box first, then the description, reviews and
 * related products), but only those its content does not show already.
 */
export function withProductParts(blocks: CxdBlock[]): CxdBlock[] {
  const shown = partsIn(blocks);
  if (laidOut(shown)) {
    // A layout of its own: no parts, but never a product without its buy box.
    if (shown.has('buy')) return blocks;
    const at = blocks.findIndex((b) => partsIn([b]).has('pictures'));
    return [...blocks.slice(0, at + 1), buyBox(), ...blocks.slice(at + 1)];
  }
  const add = (name: Part) => (shown.has(name as Piece) ? [] : [part(name)]);
  return [
    ...add('breadcrumbs'),
    ...add('summary'),
    ...blocks,
    ...add('reviews'),
    ...add('related'),
  ];
}

/**
 * The product's blocks without Cleishop's parts when the template laying
 * out the page (the `single` location of a theme builder) shows the
 * product itself; unchanged (the same array) otherwise. A template with
 * the pictures but nothing to buy with keeps the buy box (shop 1.29.2).
 */
export function withoutProductParts(
  blocks: CxdBlock[],
  template: { blocks?: CxdBlock[] } | undefined,
): CxdBlock[] {
  if (!template) return blocks;
  const shown = partsIn(template.blocks);
  if (!laidOut(shown)) return blocks;
  if (!blocks.some((b) => AUTO_IDS.has(b.id))) return blocks;
  const needsBuyBox = !shown.has('buy') && !partsIn(blocks).has('buy');
  let placed = false;
  const result: CxdBlock[] = [];
  for (const block of blocks) {
    if (!AUTO_IDS.has(block.id)) result.push(block);
    else if (
      needsBuyBox &&
      !placed &&
      (block.id === AUTO_PARTS.summary || block.id === AUTO_BUY_BOX)
    ) {
      result.push(block.id === AUTO_BUY_BOX ? block : buyBox());
      placed = true;
    }
  }
  return result;
}
