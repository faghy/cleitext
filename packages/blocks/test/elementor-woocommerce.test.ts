/**
 * Elementor Pro's WooCommerce widgets → Fresco Pro's shop elements holding
 * Cleishop's blocks.
 */
import { describe, expect, it } from 'vitest';
import { elementorToFresco, type ElementorContext } from '../src/elementor.js';

const TERMS: Record<number, { taxonomy: string; slug: string }> = {
  12: { taxonomy: 'product-category', slug: 'shoes' },
  13: { taxonomy: 'product-category', slug: 'bags' },
  20: { taxonomy: 'brand', slug: 'acme' },
};
const SKUS: Record<number, string> = { 101: 'A-1', 102: 'B-2' };

const widget = (widgetType: string, settings: Record<string, unknown>) => {
  const warnings: string[] = [];
  const context: ElementorContext = {
    mediaRef: () => undefined,
    warn: (m) => warnings.push(m),
    term: (_taxonomy, id) => TERMS[id],
    productSku: (id) => SKUS[id],
  };
  const blocks = elementorToFresco(
    JSON.stringify([{ id: 'x', elType: 'widget', widgetType, settings, elements: [] }]),
    context,
  )!;
  return { blocks: blocks[0]?.children ?? [], warnings };
};
const one = (widgetType: string, settings: Record<string, unknown> = {}) => {
  const { blocks, warnings } = widget(widgetType, settings);
  return { block: blocks[0]!, warnings };
};

describe('WooCommerce widgets', () => {
  it('maps the Products widget to a product grid of chosen products by their codes', () => {
    const { block, warnings } = one('woocommerce-products', {
      query_post_type: 'by_id',
      query_posts_ids: ['101', '102', '103'],
      columns: '3',
      columns_mobile: '1',
      rows: '2',
    });
    expect(block.type).toBe('fresco-pro/shop-products');
    expect(block.attrs.columns).toBe(3);
    expect(block.attrs['columns@mobile']).toBe(1);
    expect(block.children![0]!.type).toBe('shop/products');
    expect(block.children![0]!.attrs).toMatchObject({ show: 'latest', skus: 'A-1, B-2', limit: 6 });
    expect(warnings.join(' ')).toMatch(/product code/);
  });

  it('keeps categories, brands, sale and popularity of the Products query', () => {
    const grid = one('woocommerce-products', {
      query_post_type: 'sale',
      query_include: ['terms'],
      query_include_term_ids: ['12', '20'],
    }).block.children![0]!.attrs;
    expect(grid).toMatchObject({ show: 'sale', category: 'shoes', brand: 'acme', limit: 16 });
    expect(
      one('woocommerce-products', { query_orderby: 'popularity' }).block.children![0]!.attrs.show,
    ).toBe('popular');
    const { warnings } = one('woocommerce-products', { query_orderby: 'price' });
    expect(warnings.join(' ')).toMatch(/ordered by "price"/);
  });

  it('shows the current query in archive templates as the archive listing', () => {
    expect(one('woocommerce-products', { query_post_type: 'current_query' }).block.type).toBe(
      'fresco-pro/archive-posts',
    );
    const archive = one('woocommerce-archive-products', { columns: '4' }).block;
    expect(archive.type).toBe('fresco-pro/archive-posts');
    expect(archive.attrs.columns).toBe(4);
    expect(one('wc-archive-products').block.type).toBe('fresco-pro/archive-posts');
  });

  it('maps the menu cart to the mini cart with its icon and count', () => {
    const { block } = one('woocommerce-menu-cart', {
      icon: 'bag-light',
      hide_empty_indicator: 'yes',
      items_indicator_background_color: '#ff0000',
    });
    expect(block.type).toBe('fresco-pro/mini-cart');
    expect(block.attrs).toMatchObject({
      icon: { set: 'solid', name: 'bag-shopping' },
      hide_empty: true,
      count_bg: '#ff0000',
    });
  });

  it('maps the single product widgets to product elements looking their product up', () => {
    const title = one('woocommerce-product-title', { header_size: 'h2', align: 'center' }).block;
    expect(title.type).toBe('fresco-pro/product-title');
    expect(title.attrs).toMatchObject({ __product: true, tag: 'h2', align: 'center' });
    for (const [widgetType, element] of [
      ['woocommerce-product-images', 'fresco-pro/product-images'],
      ['woocommerce-product-price', 'fresco-pro/product-price'],
      ['woocommerce-product-short-description', 'fresco-pro/product-short-description'],
      ['woocommerce-product-meta', 'fresco-pro/product-meta'],
      ['woocommerce-product-rating', 'fresco-pro/product-rating'],
      ['woocommerce-product-stock', 'fresco-pro/product-stock'],
      ['woocommerce-product-additional-information', 'fresco-pro/product-additional-information'],
    ]) {
      const block = one(widgetType!).block;
      expect(block.type).toBe(element);
      expect(block.attrs.__product).toBe(true);
    }
    const buy = one('woocommerce-product-add-to-cart', { show_quantity: '', layout: 'stacked' });
    expect(buy.block.type).toBe('fresco-pro/product-add-to-cart');
    expect(buy.block.attrs).toMatchObject({ show_quantity: false, layout: 'stacked' });
    expect(buy.block.children![0]!.type).toBe('shop/buy-box');
    expect(one('woocommerce-product-content').block.type).toBe('cleitext/entry-content');
    expect(one('woocommerce-breadcrumb').block.type).toBe('fresco-pro/breadcrumbs');
  });

  it('builds the data tabs, related products and upsells with Cleishop blocks', () => {
    const tabs = one('woocommerce-product-data-tabs').block;
    expect(tabs.children!.map((c) => c.type)).toEqual([
      'cleitext/entry-content',
      'fresco-pro/product-additional-information',
      'shop/reviews',
    ]);
    const related = one('woocommerce-product-related', { posts_per_page: '3', columns: '3' });
    expect(related.block.type).toBe('fresco-pro/product-related');
    expect(related.block.attrs.columns).toBe(3);
    expect(related.block.children![0]).toMatchObject({ type: 'shop/related', attrs: { limit: 3 } });
    const upsell = one('woocommerce-product-upsell', { columns: '4' });
    expect(upsell.block.type).toBe('fresco-pro/product-related');
    expect(upsell.warnings.join(' ')).toMatch(/upsells/);
  });

  it('maps a custom add to cart button to the buy box of its product', () => {
    const block = one('wc-add-to-cart', { product_id: '101' }).block;
    expect(block.type).toBe('fresco/block');
    expect(block.children![0]).toMatchObject({ type: 'shop/buy-box', attrs: { sku: 'A-1' } });
  });

  it('leaves out what has no counterpart with a note, keeping the rest of the page', () => {
    const categories = widget('wc-categories', { number: 4 });
    expect(categories.blocks).toEqual([]);
    expect(categories.warnings.join(' ')).toMatch(/category grids/);
    const odd = widget('woocommerce-something-new', { title: 'Hello' });
    expect(odd.blocks).toEqual([]);
    expect(odd.warnings.join(' ')).toMatch(/woocommerce-something-new/);
  });
});
