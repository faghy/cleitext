/**
 * Elementor Pro's WooCommerce widgets → Fresco Pro's shop elements, which
 * show Cleishop's products (the products themselves are imported apart, as
 * Cleishop's `product` entries): the product grid, the menu cart, the parts
 * of a single product template (title, images, price, add to cart,
 * descriptions, meta, data tabs, rating, stock, related and upsells) and
 * of a product archive template. Where Cleishop has the block (product
 * grid, buy box, reviews, related, cart, checkout) the element holds it as
 * its child, as Fresco Pro creates them. Widgets without a counterpart are
 * left out with a note, never breaking the page.
 */
import type { CxdBlock } from '../cxd.js';
import type { Converter, ElementorNode } from './convert.js';
import { color, copy, num, size, str, yes, type Settings } from './values.js';

/** Product widgets look their product up before rendering (Fresco Pro's `PRODUCT_MARK`). */
const PRODUCT_MARK = '__product';

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'span', 'p']);

/** Elementor's text alignments (`align`, `text_align`) → Fresco's, per device. */
function align(out: Settings, src: Settings, from = 'align'): void {
  copy(out, src, from, 'align', (v) =>
    ['left', 'center', 'right', 'justify'].includes(str(v)) ? str(v) : undefined,
  );
}

/** Columns of a grid, per device. */
const columns = (out: Settings, src: Settings, from = 'columns') =>
  copy(out, src, from, 'columns', (v) => {
    const n = num(v);
    return n !== null && n >= 1 ? Math.min(6, Math.round(n)) : undefined;
  });

/** Elementor's cart icons (`cart-light`, `bag-solid`…) → Font Awesome's solid ones. */
function cartIcon(c: Converter, src: Settings): Settings {
  const name = str(src.icon);
  if (name === 'custom') {
    const own = c.icon(src.menu_icon_svg);
    if (own) return own;
  }
  if (name.startsWith('bag')) return { set: 'solid', name: 'bag-shopping' };
  if (name.startsWith('basket')) return { set: 'solid', name: 'basket-shopping' };
  return { set: 'solid', name: 'cart-shopping' };
}

/** The query of a Products widget → Cleishop's product grid (`shop/products`). */
function productQuery(c: Converter, src: Settings, prefix: string): Settings {
  const attrs: Settings = { show: 'latest' };
  const type = str(src[`${prefix}_post_type`]) || 'product';
  if (type === 'sale') attrs.show = 'sale';
  else if (type === 'featured') attrs.show = 'featured';
  else if (type === 'by_id') {
    const ids = Array.isArray(src[`${prefix}_posts_ids`])
      ? (src[`${prefix}_posts_ids`] as unknown[])
      : str(src[`${prefix}_posts_ids`]).split(',');
    const wanted = ids.map(num).filter((n): n is number => n !== null);
    const skus = wanted.map((id) => c.ctx.productSku?.(id)).filter((s): s is string => !!s);
    if (skus.length) attrs.skus = skus.join(', ');
    if (skus.length < wanted.length)
      c.note(
        'product grids of chosen products show only those with a product code (SKU); without any, the latest products',
      );
  }
  const orderBy = str(src[`${prefix}_orderby`]);
  if (attrs.show === 'latest' && orderBy === 'popularity') attrs.show = 'popular';
  else if (attrs.show === 'latest' && orderBy === 'rating') attrs.show = 'rated';
  else if (orderBy && orderBy !== 'date' && type !== 'by_id')
    c.note(`product grids ordered by "${orderBy}" show the latest products first`);
  // Categories and brands (Elementor's "Include: Term").
  const include = src[`${prefix}_include`];
  const termIds = Array.isArray(src[`${prefix}_include_term_ids`])
    ? (src[`${prefix}_include_term_ids`] as unknown[])
    : [];
  if (!Array.isArray(include) || include.includes('terms')) {
    const terms = termIds
      .map((id) => (num(id) !== null ? c.ctx.term?.('', num(id)!) : undefined))
      .filter((t): t is { taxonomy: string; slug: string } => Boolean(t));
    const category = terms.find((t) => t.taxonomy === 'product-category');
    const brand = terms.find((t) => t.taxonomy === 'brand');
    if (category) attrs.category = category.slug;
    if (brand) attrs.brand = brand.slug;
    if (terms.length > (category ? 1 : 0) + (brand ? 1 : 0) || terms.length < termIds.length)
      c.note(
        'product grids of several categories, or of tags, show the products of the first category only',
      );
  }
  const exclude = src[`${prefix}_exclude`];
  if (Array.isArray(exclude) && exclude.some((e) => e === 'manual_selection' || e === 'terms'))
    c.note('products excluded from product grids show again');
  return attrs;
}

/** Shared styles of product grids (Products, Related, Upsells). */
function gridStyle(c: Converter, out: Settings, src: Settings): void {
  copy(out, src, 'column_gap', 'gap', (v) => size(v, c));
  color(out, src, 'title_color', 'title_color');
  c.typography(out, src, 'title_typography', 'title_typography');
  color(out, src, 'price_color', 'price_color');
  c.typography(out, src, 'price_typography', 'price_typography');
  color(out, src, 'button_text_color', 'button_color');
  color(out, src, 'button_background_color', 'button_bg');
}

/** Single product widgets: their element, marked to have the product looked up. */
const productPart = (c: Converter, type: string, out: Settings, children?: CxdBlock[]) =>
  c.node(`fresco-pro/${type}`, { [PRODUCT_MARK]: true, ...out }, children);

/** Related products (or upsells: Cleishop shows a product's upsells first). */
function related(c: Converter, out: Settings, src: Settings, limitKey: string): CxdBlock {
  columns(out, src);
  gridStyle(c, out, src);
  const limit = num(src[limitKey]);
  const block: Settings = {};
  if (limit !== null && limit >= 1) block.limit = Math.min(12, Math.round(limit));
  return c.node('fresco-pro/product-related', out, [c.node('shop/related', block)]);
}

/**
 * A WooCommerce widget → Fresco Pro's elements; undefined when it is not a
 * WooCommerce widget, null when it is left out (with a note).
 */
export function wooWidget(
  c: Converter,
  el: ElementorNode,
  src: Settings,
): CxdBlock[] | null | undefined {
  const type = el.widgetType ?? '';
  const out: Settings = {};
  switch (type) {
    // ---- Product grids --------------------------------------------------------------------
    case 'woocommerce-products': {
      const kind = str(src.query_post_type);
      if (kind === 'current_query') {
        // The shop's or a category's products: Cleishop's listing in an archive template.
        columns(out, src);
        return [c.node('fresco-pro/archive-posts', out)];
      }
      if (kind === 'related_products' || kind === 'upsells' || kind === 'cross_sells')
        return [related(c, out, src, 'posts_per_page')];
      const attrs = productQuery(c, src, 'query');
      const cols = num(src.columns) ?? 4;
      const rows = num(src.rows) ?? 4;
      attrs.limit = Math.max(1, Math.min(48, Math.round(cols * rows)));
      if (yes(src.paginate)) c.note('product grids show no pagination: their first page only');
      columns(out, src);
      gridStyle(c, out, src);
      color(out, src, 'onsale_text_background_color', 'badge_bg');
      return [c.node('fresco-pro/shop-products', out, [c.node('shop/products', attrs)])];
    }
    case 'wc-archive-products':
    case 'woocommerce-archive-products':
      columns(out, src);
      if (str(src.nothing_found_message)) out.empty = str(src.nothing_found_message);
      return [c.node('fresco-pro/archive-posts', out)];
    case 'wc-categories':
    case 'woocommerce-product-categories':
      c.note(
        "product category grids were left out: the shop's pages list their categories, or add links to them",
      );
      return null;

    // ---- Cart -----------------------------------------------------------------------------
    case 'woocommerce-menu-cart': {
      out.icon = cartIcon(c, src);
      out.hide_empty = yes(src.hide_empty_indicator);
      if (str(src.items_indicator) === 'none')
        c.note('menu carts without the number of items show it');
      copy(out, src, 'alignment', 'align', (v) =>
        ['left', 'center', 'right'].includes(str(v)) ? str(v) : undefined,
      );
      color(out, src, 'toggle_button_icon_color', 'icon_color', 'toggle_button_hover_icon_color');
      color(out, src, 'items_indicator_background_color', 'count_bg');
      color(out, src, 'items_indicator_text_color', 'count_color');
      copy(out, src, 'toggle_icon_size', 'icon_size', (v) => size(v, c), false);
      return [c.node('fresco-pro/mini-cart', out)];
    }
    case 'woocommerce-cart':
      return [c.node('fresco-pro/cart', out, [c.node('shop/cart', {})])];
    case 'woocommerce-checkout-page':
      return [c.node('fresco-pro/checkout', out, [c.node('shop/checkout', {})])];
    case 'wc-add-to-cart': {
      // A button for one product: Cleishop's buy box of that product, by its code.
      const id = num(src.product_id);
      const sku = id !== null ? c.ctx.productSku?.(id) : undefined;
      if (!sku) {
        c.note('add to cart buttons of products without a product code (SKU) were left out');
        return null;
      }
      return [c.node('fresco/block', {}, [c.node('shop/buy-box', { sku })])];
    }

    // ---- Single product -------------------------------------------------------------------
    case 'woocommerce-product-title':
      out.tag = HEADING_TAGS.has(str(src.header_size)) ? str(src.header_size) : 'h1';
      align(out, src);
      color(out, src, 'title_color', 'title_color');
      c.typography(out, src, 'typography', 'title_typography');
      return [productPart(c, 'product-title', out)];
    case 'woocommerce-product-images':
      if (src.sale_flag === '') out.sale_badge = false;
      copy(out, src, 'image_border_radius', 'image_radius', (v) => size(v, c), false);
      copy(out, src, 'spacing', 'spacing', (v) => size(v, c), false);
      copy(out, src, 'thumbs_spacing', 'thumbs_gap', (v) => size(v, c), false);
      return [productPart(c, 'product-images', out)];
    case 'woocommerce-product-price':
      align(out, src, 'text_align');
      color(out, src, 'price_color', 'color');
      c.typography(out, src, 'typography', 'typography');
      return [productPart(c, 'product-price', out)];
    case 'woocommerce-product-add-to-cart':
      if (src.show_quantity === '') out.show_quantity = false;
      if (str(src.layout) === 'stacked') out.layout = 'stacked';
      color(out, src, 'button_text_color', 'button_color', 'button_text_color_hover');
      color(out, src, 'button_bg_color', 'button_bg', 'button_bg_color_hover');
      if (!out.button_bg) color(out, src, 'button_background_color', 'button_bg');
      c.typography(out, src, 'button_typography', 'button_typo');
      copy(out, src, 'button_border_radius', 'button_radius', (v) => size(v, c), false);
      return [productPart(c, 'product-add-to-cart', out, [c.node('shop/buy-box', {})])];
    case 'woocommerce-product-short-description':
      align(out, src, 'text_align');
      color(out, src, 'text_color', 'text_color');
      c.typography(out, src, 'text_typography', 'text_typography');
      return [productPart(c, 'product-short-description', out)];
    case 'woocommerce-product-content':
      return [c.node('cleitext/entry-content', {})];
    case 'woocommerce-product-meta':
      if (str(src.view) === 'inline') out.view = 'inline';
      return [productPart(c, 'product-meta', out)];
    case 'woocommerce-product-data-tabs':
      return [
        c.node('fresco-pro/product-data-tabs', out, [
          c.node('cleitext/entry-content', {}),
          c.node('fresco-pro/product-additional-information', {
            [PRODUCT_MARK]: true,
            show_heading: false,
          }),
          c.node('shop/reviews', {}),
        ]),
      ];
    case 'woocommerce-product-additional-information':
      if (src.show_heading === '') out.show_heading = false;
      return [productPart(c, 'product-additional-information', out)];
    case 'woocommerce-product-rating':
      align(out, src, 'alignment');
      color(out, src, 'star_color', 'star_color');
      color(out, src, 'empty_star_color', 'empty_color');
      copy(out, src, 'star_size', 'star_size', (v) => size(v, c), false);
      return [productPart(c, 'product-rating', out)];
    case 'woocommerce-product-stock':
      color(out, src, 'in_stock_color', 'in_color');
      color(out, src, 'out_of_stock_color', 'out_color');
      return [productPart(c, 'product-stock', out)];
    case 'woocommerce-product-related':
      return [related(c, out, src, 'posts_per_page')];
    case 'woocommerce-product-upsell':
      c.note("upsells show Cleishop's related products, the product's upsells first");
      return [related(c, out, src, 'limit')];

    // ---- Account and notices -------------------------------------------------------------
    case 'woocommerce-my-account':
      c.note("the WooCommerce account page was left out: Cleitext's own account page replaces it");
      return null;
    case 'woocommerce-notices':
    case 'woocommerce-purchase-summary':
      c.note(`the WooCommerce widget "${type}" was left out: Cleishop shows it on its own pages`);
      return null;
    default:
      return undefined;
  }
}
