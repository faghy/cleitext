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

type Part = keyof typeof AUTO_PARTS;
const AUTO_IDS = new Set<string>(Object.values(AUTO_PARTS));

/**
 * Which part a block stands for: Cleishop's own blocks, and page builders'
 * product widgets by their usual names (`…/product-images`,
 * `…/product-add-to-cart`, `…/product-related`…).
 */
function partOf(block: CxdBlock): Part | null {
  const type = block.type;
  // Cleishop's parts added to this very page are not a layout of their own.
  if (AUTO_IDS.has(block.id)) return null;
  switch (type) {
    case 'shop/breadcrumbs':
      return 'breadcrumbs';
    case 'shop/summary':
    case 'shop/buy-box':
    case 'shop/gallery':
      return 'summary';
    case 'shop/reviews':
      return 'reviews';
    case 'shop/related':
      return 'related';
  }
  const name = type.slice(type.indexOf('/') + 1);
  if (/^product-(images|gallery|add-to-cart|buy-box|price|summary)$/.test(name)) return 'summary';
  if (/^product-(data-tabs|reviews)$/.test(name)) return 'reviews';
  if (/^(product-related|related-products|product-upsells)$/.test(name)) return 'related';
  return null;
}

/** The parts the blocks already show (nested blocks too). */
export function partsIn(blocks: readonly CxdBlock[] | undefined): Set<Part> {
  const found = new Set<Part>();
  const walk = (list: readonly CxdBlock[]) => {
    for (const block of list) {
      const part = partOf(block);
      if (part) found.add(part);
      if (block.children?.length) walk(block.children);
    }
  };
  walk(blocks ?? []);
  return found;
}

const part = (name: Part): CxdBlock => ({
  id: AUTO_PARTS[name],
  type: `shop/${name}`,
  v: 1,
  attrs: {},
});

/**
 * A product's blocks with Cleishop's parts around them, as shops show
 * them (pictures and buy box first, then the description, reviews and
 * related products), but only those its content does not show already.
 */
export function withProductParts(blocks: CxdBlock[]): CxdBlock[] {
  const shown = partsIn(blocks);
  // A layout of its own (pictures and buy box placed in the content): no parts at all.
  if (shown.has('summary')) return blocks;
  const add = (name: Part) => (shown.has(name) ? [] : [part(name)]);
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
 * product itself; unchanged (the same array) otherwise.
 */
export function withoutProductParts(
  blocks: CxdBlock[],
  template: { blocks?: CxdBlock[] } | undefined,
): CxdBlock[] {
  if (!template || !partsIn(template.blocks).has('summary')) return blocks;
  if (!blocks.some((b) => AUTO_IDS.has(b.id))) return blocks;
  return blocks.filter((b) => !AUTO_IDS.has(b.id));
}
