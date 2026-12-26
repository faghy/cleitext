import type { PluginContext } from '@cleitext/plugin-sdk';
import { variationValues } from './cart';
import { saveProduct, saveProductSchema } from './products';
import { and, eq } from 'drizzle-orm';
import { products as shopProducts } from './schema';
import { BRAND, PRODUCT, safeExcerpt, syncProduct } from './sync';

/** An id of the new site; pictures that could not be downloaded keep their old reference. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/**
 * Products of a WooCommerce site, from the WordPress importer (its
 * `plugins.shop` data, plugin API 1.28): the entries exist already, here
 * their commercial data are saved. Entry references and pictures arrive
 * remapped: `entry` is the product's id, pictures are `{ id, url }` of the
 * new library.
 */
export function registerWooImport(ctx: PluginContext): void {
  ctx.hooks.filter('import.pluginData', async (result, { siteId, slug, data }) => {
    if (slug !== 'shop') return result;
    const products = (data as { products?: unknown } | null)?.products;
    if (!Array.isArray(products)) return result;
    const warnings: string[] = [...(result?.warnings ?? [])];
    // A product as the report names it: its title, language and code, not its id.
    const nameOf = async (id: string) => {
      const entry = await ctx.content.get(siteId, id).catch(() => null);
      return entry ? `"${entry.title}" (${entry.locale})` : id;
    };
    let saved = 0;
    for (const raw of products as Record<string, unknown>[]) {
      const id = isId(raw.entry) ? raw.entry : null;
      if (!id) continue; // Its entry was not imported (reported by the import).
      const product = { ...(raw.product as Record<string, unknown>) };
      product.gallery = (Array.isArray(product.gallery) ? product.gallery : [])
        .filter((g): g is { id: string; caption?: string } => isId(g?.id))
        .map((g) => ({ id: g.id, caption: g.caption ?? '' }));
      const related = (list: unknown) => (Array.isArray(list) ? list : []).filter(isId);
      product.upsellIds = related(raw.upsells);
      product.crossSellIds = related(raw.crossSells);
      const variations = Array.isArray(raw.variations)
        ? (raw.variations as Record<string, unknown>[]).map(({ image, ...v }) => ({
            ...v,
            // Keyed by the attribute's slug, as the buy box asks (1.29.1).
            ...(v.attributes && typeof v.attributes === 'object'
              ? { attributes: variationValues(v.attributes as Record<string, string>) }
              : {}),
            imageId: isId((image as { id?: unknown } | undefined)?.id)
              ? (image as { id: string }).id
              : null,
          }))
        : undefined;
      const parsed = saveProductSchema.safeParse({
        product,
        ...(Array.isArray(raw.attributes) ? { attributes: raw.attributes } : {}),
        ...(variations ? { variations } : {}),
      });
      if (!parsed.success) {
        warnings.push(
          `Cleishop: the data of product ${await nameOf(id)} were not valid (${parsed.error.issues[0]?.path.join('.') ?? ''}: ${parsed.error.issues[0]?.message ?? 'invalid'}).`,
        );
        continue;
      }
      try {
        // Its row in the shop, as when a product is opened for the first time.
        const entry = await ctx.content.get(siteId, id);
        if (!entry || entry.type !== PRODUCT) continue;
        await syncProduct(ctx, siteId, entry);
        await saveProduct(ctx, siteId, id, parsed.data);
        // The short description with its formatting (the entry's is plain text),
        // and WooCommerce's sales for best sellers (1.21).
        const extra: { excerpt?: string; importedSales?: number } = {};
        if (typeof raw.excerpt === 'string' && /</.test(raw.excerpt)) {
          const formatted = safeExcerpt(raw.excerpt);
          if (formatted.trim()) extra.excerpt = formatted;
        }
        const sales = Number(raw.totalSales);
        if (raw.totalSales != null && Number.isFinite(sales) && sales >= 0)
          extra.importedSales = Math.min(2_000_000_000, Math.floor(sales));
        if (Object.keys(extra).length)
          await ctx.db.transaction(siteId, (tx) =>
            tx
              .update(shopProducts)
              .set(extra)
              .where(and(eq(shopProducts.siteId, siteId), eq(shopProducts.entryId, id))),
          );
        saved++;
      } catch (error) {
        warnings.push(
          `Cleishop: product ${await nameOf(id)} not saved: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    warnings.push(`Cleishop: prices, codes, stock and pictures of ${saved} product(s) saved.`);
    // Brands' logos, from the media just imported (the brands are the import's terms).
    const brands = (data as { brands?: unknown } | null)?.brands;
    if (Array.isArray(brands) && brands.length && ctx.terms.updateFields) {
      const known = await ctx.terms.find(siteId, { taxonomy: BRAND, limit: 500 });
      let logos = 0;
      for (const raw of brands as { slug?: unknown; logo?: { id?: unknown } }[]) {
        const term = known.find((t) => t.slug === raw.slug);
        const media = raw.logo?.id;
        if (!term || !isId(media)) continue;
        await ctx.terms
          .updateFields(siteId, term.id, { logo: media })
          .then(() => logos++)
          .catch((error) =>
            warnings.push(
              `Cleishop: the logo of the brand "${term.name}" was not saved: ${String(error)}`,
            ),
          );
      }
      if (logos) warnings.push(`Cleishop: the logos of ${logos} brand(s) saved.`);
    }
    return { warnings };
  });
}
