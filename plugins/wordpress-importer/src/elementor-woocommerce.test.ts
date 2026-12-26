/**
 * Elementor Pro + WooCommerce: single product and product archive templates
 * with their conditions, and the shop widgets, for Cleishop and Fresco Pro.
 */
import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '@cleitext/blocks';
import { convertConditions, type ConditionContext } from './elementor-site';
import { REPORT_IT, translateReportText } from './report-i18n';
import { wxrToDocument } from './wxr';

function php(value: unknown): string {
  if (typeof value === 'string') return `s:${Buffer.byteLength(value, 'utf8')}:"${value}";`;
  const entries = (value as unknown[]).map((v, i) => [i, v] as const);
  return `a:${entries.length}:{${entries.map(([k, v]) => `i:${k};${php(v)}`).join('')}}`;
}

describe('WooCommerce conditions', () => {
  const notes: string[] = [];
  const ctx: ConditionContext = {
    note: (m) => notes.push(m),
    entryRef: (id) => (id === 101 ? 'post:101' : undefined),
    term: (taxonomy, id) =>
      id === 12 && (taxonomy === 'product_cat' || taxonomy === '')
        ? { taxonomy: 'product-category', slug: 'shoes' }
        : undefined,
    taxonomySlug: (t) =>
      t === 'product_cat' ? 'product-category' : t === 'product_brand' ? 'brand' : undefined,
    typeSlug: (t) => (t === 'product' ? 'product' : undefined),
  };

  it('maps product and product archive conditions to Cleishop’s type and taxonomies', () => {
    expect(
      convertConditions(
        [
          'include/product',
          'include/product/101',
          'include/product/product/101',
          'include/product/in_product_cat/12',
          'exclude/product/product_by_author/3',
          'include/product_archive',
          'include/product_archive/product_cat/12',
          'include/product_archive/product_cat',
          'include/singular/product',
          'include/archive/product_archive',
          'include/woocommerce',
        ],
        ctx,
      ),
    ).toEqual([
      { mode: 'include', rule: 'type:product' },
      { mode: 'include', rule: { $entry: 'post:101', prefix: 'entry:' } },
      { mode: 'include', rule: { $entry: 'post:101', prefix: 'entry:' } },
      { mode: 'include', rule: 'in-term:product-category:shoes' },
      { mode: 'include', rule: 'archive-type:product' },
      { mode: 'include', rule: 'term:product-category:shoes' },
      { mode: 'include', rule: 'taxonomy:product-category' },
      { mode: 'include', rule: 'type:product' },
      { mode: 'include', rule: 'archive-type:product' },
      { mode: 'include', rule: 'type:product' },
      { mode: 'include', rule: 'archive-type:product' },
    ]);
    expect(notes.join(' ')).toContain('product/product_by_author');
  });

  it('keeps a shop page template off the category and brand pages', () => {
    expect(convertConditions(['include/product_archive/shop_page'], ctx)).toEqual([
      { mode: 'include', rule: 'archive-type:product' },
      { mode: 'exclude', rule: 'taxonomy:product-category' },
      { mode: 'exclude', rule: 'taxonomy:brand' },
    ]);
    // With the category archives too: no exclusions.
    expect(
      convertConditions(
        ['include/product_archive/shop_page', 'include/product_archive/product_cat/12'],
        ctx,
      ),
    ).toEqual([
      { mode: 'include', rule: 'archive-type:product' },
      { mode: 'include', rule: 'term:product-category:shoes' },
    ]);
  });

  it('reports product searches and tags, which have no counterpart', () => {
    const local: string[] = [];
    const rules = convertConditions(
      ['include/product_archive/product_search', 'include/product_archive/product_tag/7'],
      { ...ctx, note: (m) => local.push(m) },
    );
    expect(rules).toEqual([]);
    expect(local).toHaveLength(2);
  });
});

// ---- A WooCommerce shop built with Elementor Pro, as WordPress exports it ---------------------

const meta = (key: string, value: string) =>
  `<wp:postmeta><wp:meta_key>${key}</wp:meta_key><wp:meta_value><![CDATA[${value}]]></wp:meta_value></wp:postmeta>`;
const item = (fields: {
  id: number;
  title: string;
  type: string;
  metas?: string;
  extra?: string;
}) =>
  `<item><title>${fields.title}</title><dc:creator>ann</dc:creator>
<wp:post_id>${fields.id}</wp:post_id><wp:post_date_gmt>2026-01-01 10:00:00</wp:post_date_gmt><wp:post_name>p${fields.id}</wp:post_name>
<wp:post_type>${fields.type}</wp:post_type><wp:status>publish</wp:status><content:encoded><![CDATA[]]></content:encoded>${fields.metas ?? ''}${fields.extra ?? ''}</item>`;
const builder = (elements: unknown[]) =>
  meta('_elementor_edit_mode', 'builder') + meta('_elementor_data', JSON.stringify(elements));
const widget = (widgetType: string, settings: Record<string, unknown> = {}) => ({
  id: widgetType.slice(-7),
  elType: 'widget',
  widgetType,
  settings,
});
const template = (
  id: number,
  title: string,
  type: string,
  conditions: string[],
  widgets: unknown[],
) =>
  item({
    id,
    title,
    type: 'elementor_library',
    metas:
      meta('_elementor_template_type', type) +
      meta('_elementor_conditions', php(conditions)) +
      builder([{ id: `c${id}`, elType: 'container', settings: {}, elements: widgets }]),
  });

const shop = `<?xml version="1.0"?>
<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel><title>Shop</title><link>https://shop.example</link><wp:wxr_version>1.2</wp:wxr_version><wp:base_blog_url>https://shop.example</wp:base_blog_url>
<wp:author><wp:author_id>1</wp:author_id><wp:author_login>ann</wp:author_login><wp:author_email>ann@shop.example</wp:author_email></wp:author>
<wp:term><wp:term_id>12</wp:term_id><wp:term_taxonomy>product_cat</wp:term_taxonomy><wp:term_slug>shoes</wp:term_slug><wp:term_name>Shoes</wp:term_name></wp:term>
${item({ id: 101, title: 'Red shoe', type: 'product', metas: meta('_sku', 'RS-1') + meta('_regular_price', '50') + meta('_price', '50'), extra: '<category domain="product_cat" nicename="shoes"><![CDATA[Shoes]]></category>' })}
${item({ id: 102, title: 'Blue shoe', type: 'product', metas: meta('_regular_price', '40') + meta('_price', '40') })}
${template(
  201,
  'Product',
  'product',
  ['include/product', 'exclude/product/in_product_cat/12'],
  [
    widget('woocommerce-breadcrumb'),
    widget('woocommerce-product-title', { header_size: 'h1' }),
    widget('woocommerce-product-images'),
    widget('woocommerce-product-price'),
    widget('woocommerce-product-add-to-cart'),
    widget('woocommerce-product-data-tabs'),
    widget('woocommerce-product-related', { posts_per_page: '4' }),
  ],
)}
${template(
  202,
  'Shoes',
  'product-archive',
  ['include/product_archive/product_cat/12'],
  [widget('woocommerce-archive-products', { columns: '3' })],
)}
${template(
  203,
  'Shop',
  'product-archive',
  ['include/product_archive/shop_page'],
  [
    widget('wc-categories'),
    widget('woocommerce-products', { query_post_type: 'by_id', query_posts_ids: ['101', '102'] }),
  ],
)}
${template(204, 'Header', 'header', ['include/general'], [widget('woocommerce-menu-cart')])}
</channel></rss>`;

describe('An Elementor Pro shop in a WordPress export', () => {
  const { document, warnings } = wxrToDocument(shop, { locale: 'en' });
  const entry = (ref: string) => document.entries!.find((e) => e.ref === ref)!;
  const types = (ref: string) =>
    (entry(ref).document.blocks[0] as CxdBlock).children!.map((b) => b.type);

  it('imports the single product template with its conditions and widgets', () => {
    expect(entry('post:201').document.editor?.data).toEqual({
      template: {
        kind: 'product',
        conditions: [
          { mode: 'include', rule: 'type:product' },
          { mode: 'exclude', rule: 'in-term:product-category:shoes' },
        ],
      },
    });
    expect(types('post:201')).toEqual([
      'fresco-pro/breadcrumbs',
      'fresco-pro/product-title',
      'fresco-pro/product-images',
      'fresco-pro/product-price',
      'fresco-pro/product-add-to-cart',
      'fresco-pro/product-data-tabs',
      'fresco-pro/product-related',
    ]);
  });

  it('imports product archive templates for the categories and the shop page', () => {
    expect(entry('post:202').document.editor?.data).toEqual({
      template: {
        kind: 'archive',
        conditions: [{ mode: 'include', rule: 'term:product-category:shoes' }],
      },
    });
    expect(types('post:202')).toEqual(['fresco-pro/archive-posts']);
    expect(entry('post:203').document.editor?.data).toMatchObject({
      template: {
        kind: 'archive',
        conditions: [
          { mode: 'include', rule: 'archive-type:product' },
          { mode: 'exclude', rule: 'taxonomy:product-category' },
          { mode: 'exclude', rule: 'taxonomy:brand' },
        ],
      },
    });
    // The grid of chosen products, by their codes; the category grid left out with a note.
    const [grid] = (entry('post:203').document.blocks[0] as CxdBlock).children!;
    expect(grid!.type).toBe('fresco-pro/shop-products');
    expect(grid!.children![0]!.attrs).toMatchObject({ skus: 'RS-1' });
    const report = warnings.join('\n');
    expect(report).toContain('Template "Shop": ');
    expect(report).toMatch(/category grids/);
    expect(report).toMatch(/product code/);
  });

  it('reports in Italian too', () => {
    const it_ = (key: string, values: Record<string, string>) =>
      (REPORT_IT[key] ?? key).replace(/\{(\w+)\}/g, (m, name: string) => values[name] ?? m);
    const notes = wxrToDocument(
      shop.replace(
        '</channel>',
        `${template(
          205,
          'Notes',
          'section',
          [],
          [
            widget('woocommerce-products', {
              query_orderby: 'price',
              query_include_term_ids: ['12', '99'],
              query_exclude: ['current_post', 'manual_selection'],
              paginate: 'yes',
            }),
            widget('woocommerce-menu-cart', { items_indicator: 'none' }),
            widget('wc-add-to-cart', { product_id: '102' }),
            widget('woocommerce-product-upsell'),
            widget('woocommerce-my-account'),
            widget('woocommerce-notices'),
          ],
        )}</channel>`,
      ),
      { locale: 'it' },
    ).warnings;
    const lines = [...warnings, ...notes];
    expect(notes.join('\n')).toMatch(/ordered by "price".*account page/s);
    for (const line of lines) expect(translateReportText(line, it_), line).not.toBeNull();
  });

  it('turns the menu cart of the header into the mini cart', () => {
    expect(types('post:204')).toEqual(['fresco-pro/mini-cart']);
  });
});
