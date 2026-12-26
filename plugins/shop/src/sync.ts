import type {
  EntryEvent,
  PluginContext,
  PluginEntry,
  PluginTransaction,
} from '@cleitext/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { copyProduct } from './products';
import { products } from './schema';
import { groupTranslations, joinGroup } from './translations';

/** Content type and taxonomies of the shop. */
export const PRODUCT = 'product';
export const CATEGORY = 'product-category';
export const BRAND = 'brand';

type Source = Pick<EntryEvent, 'id' | 'locale' | 'title' | 'slug' | 'status'> & {
  terms?: Record<string, string[]> | undefined;
  featuredMediaId?: string | null | undefined;
  /** Plugin API 1.74. */
  position?: number | undefined;
  excerpt?: string | null | undefined;
};

/** A short description as plain text, for the cards. */
export function plainExcerpt(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

const KEPT = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'a',
  'img',
]);

/** Whether two short descriptions say the same, whatever their formatting. */
export function sameText(a: string, b: string): boolean {
  const words = (v: string) =>
    v
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&#0?39;|&#8217;|&rsquo;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, '');
  return words(a) === words(b);
}

/**
 * A short description's HTML with only simple formatting (paragraphs,
 * headings, bold, lists, links), as themes such as Shopkeeper print it on
 * the cards (Cleishop 1.17.1). Other tags keep their text; attributes go,
 * but a link's address over http(s) or on the site. Pictures (small icons, as
 * WooCommerce's short descriptions have) keep their address over http(s) or
 * on the site, alt text, size and loading (Cleishop 1.29.1).
 */
export function safeExcerpt(value: string | null | undefined): string {
  return (
    (value ?? '')
      .replace(/<(script|style|iframe|object|template)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      // Tags (quoted values may hold `>`); any other `<` is text, so nothing unfinished becomes a tag.
      .replace(
        /<\/?([a-z][a-z0-9]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>|</gi,
        (tag: string, name: string | undefined, attrs: string) => {
          if (!name) return '&lt;';
          const lower = name.toLowerCase();
          if (!KEPT.has(lower)) return '';
          if (lower === 'img') return tag.startsWith('</') ? '' : safeImage(attributesOf(attrs));
          if (tag.startsWith('</')) return `</${lower}>`;
          if (lower !== 'a') return `<${lower}>`;
          const href = attributesOf(attrs).get('href') ?? '';
          return /^(https?:\/\/|\/(?!\/))/i.test(href) && !hiddenCharacters(href)
            ? `<a href="${attribute(href)}">`
            : '<a>';
        },
      )
      .trim()
      .slice(0, 5_000)
  );
}

/** A tag's attributes, by lower-case name (the first of each). */
function attributesOf(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of text.matchAll(
    /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
  )) {
    const name = m[1]!.toLowerCase();
    if (!found.has(name)) found.set(name, m[2] ?? m[3] ?? m[4] ?? '');
  }
  return found;
}

/** Characters written as references (`&#58;`, `&colon;`) that could hide a scheme. */
const hiddenCharacters = (value: string) =>
  /&#|&[a-z][a-z0-9]*;/i.test(value.replace(/&amp;/gi, ''));

/** An attribute's value, escaped (an `&amp;` it has stays as it is). */
const attribute = (value: string) =>
  value
    .replace(/&(?!amp;)/gi, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * A picture with a safe address: over http(s), on the site (`/media/…`)
 * or relative to the page; never `javascript:`, `data:` or other schemes.
 * Only its alt text, size and loading go with it.
 */
function safeImage(attrs: Map<string, string>): string {
  const src = (attrs.get('src') ?? '').trim();
  const safe =
    /^(https?:\/\/[^\s/]|\/(?![/\\]))/i.test(src) || /^[\w.~-][^:]*$/.test(src.split(/[/?#]/)[0]!);
  if (!src || !safe || /[\s\\]/.test(src) || hiddenCharacters(src)) return '';
  let out = `<img src="${attribute(src)}"`;
  const alt = attrs.get('alt');
  if (alt !== undefined) out += ` alt="${attribute(alt)}"`;
  for (const size of ['width', 'height'] as const) {
    const v = attrs.get(size);
    if (v && /^\d{1,4}$/.test(v)) out += ` ${size}="${v}"`;
  }
  const loading = attrs.get('loading')?.toLowerCase();
  if (loading === 'lazy' || loading === 'eager') out += ` loading="${loading}"`;
  return `${out}>`;
}

/**
 * Keeps the shop's copy of a product entry (title, status, categories,
 * brand, image) in step with the entry, creating the product's row the
 * first time. Commercial data is left alone.
 */
export async function syncProduct(
  ctx: PluginContext,
  siteId: string,
  entry: Source,
  tx?: PluginTransaction,
): Promise<void> {
  const copy: Partial<typeof products.$inferInsert> = {
    locale: entry.locale,
    title: entry.title,
    slug: entry.slug,
    status: entry.status,
    updatedAt: new Date(),
  };
  if (typeof entry.position === 'number') copy.position = entry.position;
  // Kept as simple HTML: the cards show it as text, or as HTML when chosen.
  if (entry.excerpt !== undefined) copy.excerpt = safeExcerpt(entry.excerpt);
  // A formatted short description (imported from WooCommerce) stays while the
  // entry's plain one says the same (the entry's is plain text: pages use it as
  // their description).
  if (copy.excerpt && !/</.test(copy.excerpt)) {
    const read = (t: PluginTransaction) =>
      t
        .select({ excerpt: products.excerpt })
        .from(products)
        .where(and(eq(products.siteId, siteId), eq(products.entryId, entry.id)));
    const [current] = await (tx ? read(tx) : ctx.db.transaction(siteId, read));
    if (current && /</.test(current.excerpt) && sameText(current.excerpt, copy.excerpt))
      copy.excerpt = current.excerpt;
  }
  if (entry.terms) {
    copy.categoryIds = entry.terms[CATEGORY] ?? [];
    copy.brandId = entry.terms[BRAND]?.[0] ?? null;
  }
  if (entry.featuredMediaId !== undefined) {
    copy.imageId = entry.featuredMediaId;
    copy.imageUrl = entry.featuredMediaId
      ? ((await ctx.media.get(siteId, entry.featuredMediaId))?.url ?? null)
      : null;
  }
  const run = (t: PluginTransaction) =>
    t
      .insert(products)
      .values({ siteId, entryId: entry.id, ...copy })
      .onConflictDoUpdate({ target: [products.siteId, products.entryId], set: copy });
  await (tx ? run(tx) : ctx.db.transaction(siteId, run));
}

export async function forgetProduct(ctx: PluginContext, siteId: string, id: string) {
  await ctx.db.transaction(siteId, (tx) =>
    tx.delete(products).where(and(eq(products.siteId, siteId), eq(products.entryId, id))),
  );
}

/** Rows for products made before the shop was active on the site. */
export async function backfill(ctx: PluginContext, siteId: string): Promise<number> {
  const entries: PluginEntry[] = await ctx.content.find(siteId, {
    type: PRODUCT,
    status: 'any',
    limit: 200,
  });
  for (const entry of entries) await syncProduct(ctx, siteId, entry);
  await groupTranslations(
    ctx,
    siteId,
    entries.map((e) => e.id),
  );
  return entries.length;
}

/** The hooks that keep the copy up to date. */
export function watchEntries(ctx: PluginContext): void {
  const sync = ({ entry }: { entry: EntryEvent }) =>
    entry.type === PRODUCT ? syncProduct(ctx, entry.siteId, entry) : undefined;
  ctx.hooks.on('entry.created', sync);
  ctx.hooks.on('entry.saved', sync);
  ctx.hooks.on('entry.published', sync);
  ctx.hooks.on('entry.unpublished', sync);
  ctx.hooks.on('entry.trashed', sync);
  ctx.hooks.on('entry.deleted', ({ entry }) =>
    entry.type === PRODUCT ? forgetProduct(ctx, entry.siteId, entry.id) : undefined,
  );
  // A copy of a product: a translation shares the original's data, a duplicate gets a copy.
  ctx.hooks.on('entry.copied', async ({ entry, from }) => {
    if (entry.type !== PRODUCT) return;
    await syncProduct(ctx, entry.siteId, entry);
    await ctx.db.transaction(entry.siteId, (tx) =>
      entry.locale !== from.locale
        ? joinGroup(tx, from.id, entry.id)
        : copyProduct(tx, from.id, entry.id),
    );
  });
}
