import { textIn } from './texts';
import { createHash, randomBytes } from 'node:crypto';
import type { PluginTransaction } from '@cleitext/plugin-sdk';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { currentPrice, isOnSale } from './pricing';
import {
  attributes,
  attributeValues,
  carts,
  productAttributes,
  products,
  variations,
  type CartItem,
  type ProductRow,
  type VariationRow,
} from './schema';

/** A visitor's cart: the token in the `shop_cart` cookie, its items, their prices now. */

export const CART_COOKIE = 'shop_cart';
export const CART_DAYS = 30;
const MAX_ITEMS = 100;
const MAX_QUANTITY = 9999;

export const newToken = () => randomBytes(24).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function loadCart(
  tx: PluginTransaction,
  token: string | undefined,
): Promise<CartItem[]> {
  if (!token || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return [];
  const [row] = await tx
    .select({ items: carts.items })
    .from(carts)
    .where(eq(carts.tokenHash, tokenHash(token)));
  return row?.items ?? [];
}

export async function saveCart(
  tx: PluginTransaction,
  siteId: string,
  token: string,
  items: CartItem[],
  userId: string | null,
): Promise<void> {
  const values = { items: items.slice(0, MAX_ITEMS), userId, updatedAt: new Date() };
  await tx
    .insert(carts)
    .values({ siteId, tokenHash: tokenHash(token), ...values })
    .onConflictDoUpdate({ target: [carts.siteId, carts.tokenHash], set: values });
}

/** The coupon codes on a cart. */
export async function loadCoupons(
  tx: PluginTransaction,
  token: string | undefined,
): Promise<string[]> {
  if (!token || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return [];
  const [row] = await tx
    .select({ coupons: carts.coupons })
    .from(carts)
    .where(eq(carts.tokenHash, tokenHash(token)));
  return row?.coupons ?? [];
}

export async function saveCoupons(
  tx: PluginTransaction,
  siteId: string,
  token: string,
  codes: string[],
  userId: string | null,
): Promise<void> {
  const values = { coupons: codes.slice(0, 20), userId, updatedAt: new Date() };
  await tx
    .insert(carts)
    .values({ siteId, tokenHash: tokenHash(token), items: [], ...values })
    .onConflictDoUpdate({ target: [carts.siteId, carts.tokenHash], set: values });
}

/**
 * A signed-in customer with an empty cart here gets the cart they left on
 * another device (or before signing in elsewhere): it moves to this token.
 */
export async function adoptCart(
  tx: PluginTransaction,
  siteId: string,
  token: string | undefined,
  userId: string,
): Promise<{ token: string; items: CartItem[] } | null> {
  const [other] = await tx
    .select()
    .from(carts)
    .where(
      and(
        eq(carts.userId, userId),
        token ? ne(carts.tokenHash, tokenHash(token)) : undefined,
        sql`jsonb_array_length(${carts.items}) > 0`,
      ),
    )
    .orderBy(desc(carts.updatedAt))
    .limit(1);
  if (!other) return null;
  const next = token && /^[A-Za-z0-9_-]{20,64}$/.test(token) ? token : newToken();
  await saveCart(tx, siteId, next, other.items, userId);
  await saveCoupons(tx, siteId, next, other.coupons, userId);
  await tx.delete(carts).where(eq(carts.id, other.id));
  return { token: next, items: other.items };
}

/** Adds an item, or more of one already there; one only for products sold individually. */
export function addItem(items: CartItem[], item: CartItem, soldIndividually: boolean): CartItem[] {
  const index = items.findIndex((i) => itemKey(i) === itemKey(item));
  if (index < 0)
    return [
      ...items,
      { ...item, quantity: soldIndividually ? 1 : Math.min(item.quantity, MAX_QUANTITY) },
    ];
  return items.map((existing, i) =>
    i === index
      ? {
          ...existing,
          quantity: soldIndividually
            ? 1
            : Math.min(existing.quantity + item.quantity, MAX_QUANTITY),
        }
      : existing,
  );
}

export const itemKey = (item: Pick<CartItem, 'product' | 'variation' | 'ref' | 'chosen'>) =>
  `${item.product}:${item.variation ?? ''}${item.ref ? `:${item.ref}` : ''}${chosenKey(item.chosen)}`;

/** Lines with other «any value» choices are other lines (1.29.1). */
const chosenKey = (chosen: Record<string, string> | undefined) => {
  const pairs = Object.entries(chosen ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return pairs.length ? `:${pairs.map(([k, v]) => `${k}=${v}`).join('&')}` : '';
};

/**
 * The key of a product's own attribute: the slug of its name, as the buy box
 * names its fields. Keys that are slugs already stay as they are (1.29.1).
 */
export function attributeSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A variation's values by attribute slug: imports before 1.29.1 keyed them by name. */
export function variationValues(values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) out[attributeSlug(key) || key] = value;
  return out;
}

/** A line's `ref` (1.22): letters, digits, `_` and `-`, at most 64; '' when it is not one. */
export const lineRef = (raw: unknown): string =>
  typeof raw === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : '';

export interface CartLine {
  key: string;
  /** What a plugin's link said the line is for (1.22); '' for most lines. */
  ref: string;
  productId: string;
  variationId: string | null;
  quantity: number;
  title: string;
  slug: string;
  locale: string;
  attributes: { name: string; value: string }[];
  sku: string;
  /** The product's short description (1.25), shown under the name in cart and checkout. */
  excerpt?: string;
  imageUrl: string | null;
  unitPrice: string;
  regularPrice: string;
  onSale: boolean;
  taxStatus: 'taxable' | 'shipping' | 'none';
  taxClass: string;
  shippingClass: string;
  categoryIds: string[];
  manageStock: boolean;
  stock: number | null;
  backorders: 'no' | 'notify' | 'yes';
  soldIndividually: boolean;
  weight: number;
  virtual: boolean;
  purchaseNote: string;
}

/** Why an item cannot be bought as it is; null when it can. */
export type LineProblem = 'gone' | 'stock';

/**
 * The items with what they cost now and whether they can be bought: the
 * product published, a price, enough stock (unless backorders are allowed).
 * Items that cannot be bought at all are dropped (`dropped`); those with too
 * little stock are lowered to what is left (`lowered`).
 */
export async function priceCart(
  tx: PluginTransaction,
  items: CartItem[],
  /** The language of the page: attribute names are shown in it. */
  locale = 'en',
  now = new Date(),
): Promise<{ lines: CartLine[]; items: CartItem[]; dropped: string[]; lowered: string[] }> {
  if (items.length === 0) return { lines: [], items: [], dropped: [], lowered: [] };
  const productRows = await tx
    .select()
    .from(products)
    .where(inArray(products.entryId, [...new Set(items.map((i) => i.product))]));
  const variationIds = items.flatMap((i) => (i.variation ? [i.variation] : []));
  const variationRows = variationIds.length
    ? await tx.select().from(variations).where(inArray(variations.id, variationIds))
    : [];
  const names = await attributeNames(
    tx,
    productRows.map((p) => p.entryId),
    locale,
  );
  const byProduct = new Map(productRows.map((p) => [p.entryId, p]));
  const byVariation = new Map(variationRows.map((v) => [v.id, v]));

  const lines: CartLine[] = [];
  const kept: CartItem[] = [];
  const dropped: string[] = [];
  const lowered: string[] = [];
  for (const item of items) {
    const product = byProduct.get(item.product);
    const variation = item.variation ? byVariation.get(item.variation) : undefined;
    const line = product ? lineOf(product, variation ?? null, item, names, now) : null;
    if (!line || (item.variation && !variation) || (product?.kind === 'variable' && !variation)) {
      dropped.push(product?.title ?? item.product);
      continue;
    }
    if (line.manageStock && line.backorders === 'no' && line.quantity > (line.stock ?? 0)) {
      if ((line.stock ?? 0) <= 0) {
        dropped.push(line.title);
        continue;
      }
      line.quantity = line.stock!;
      lowered.push(line.title);
    }
    lines.push(line);
    kept.push({ ...item, quantity: line.quantity });
  }
  return { lines, items: kept, dropped, lowered };
}

function lineOf(
  product: ProductRow,
  variation: VariationRow | null,
  item: CartItem,
  names: AttributeNames,
  now: Date,
): CartLine | null {
  if (product.status !== 'published') return null;
  if (variation && (!variation.enabled || variation.productId !== product.entryId)) return null;
  const priced = variation ?? product;
  const unitPrice = currentPrice(priced, now);
  if (unitPrice === null) return null;
  const stockOwner = variation ?? product;
  const quantity = product.soldIndividually
    ? 1
    : Math.max(1, Math.min(item.quantity, MAX_QUANTITY));
  return {
    key: itemKey(item),
    ref: lineRef(item.ref),
    productId: product.entryId,
    variationId: variation?.id ?? null,
    quantity,
    title: product.title,
    slug: product.slug,
    locale: product.locale,
    attributes: variation
      ? describe(
          { ...variationValues(variation.attributes), ...openChoices(variation, item.chosen) },
          product.entryId,
          names,
        )
      : [],
    sku: variation?.sku || product.sku,
    excerpt: product.excerpt,
    imageUrl: variation?.imageUrl ?? product.imageUrl,
    unitPrice,
    regularPrice: priced.regularPrice ?? unitPrice,
    onSale: isOnSale(priced, now),
    taxStatus: product.taxStatus,
    taxClass: product.taxClass,
    shippingClass: product.shippingClass,
    categoryIds: product.categoryIds,
    manageStock: stockOwner.manageStock,
    stock: stockOwner.stock,
    backorders: stockOwner.backorders,
    soldIndividually: product.soldIndividually,
    weight: Number(variation?.weight ?? product.weight ?? 0),
    virtual: product.virtual,
    purchaseNote: product.purchaseNote,
  };
}

/** Names of attributes and values, to show "Colour: Red" for a variation. */
type AttributeNames = Map<string, { name: string; values: Map<string, string> }>;

async function attributeNames(
  tx: PluginTransaction,
  productIds: string[],
  locale: string,
): Promise<AttributeNames> {
  const names: AttributeNames = new Map();
  if (productIds.length === 0) return names;
  const own = await tx
    .select()
    .from(productAttributes)
    .where(inArray(productAttributes.productId, productIds));
  const shared = await tx.select().from(attributes);
  const values = shared.length ? await tx.select().from(attributeValues) : [];
  for (const attribute of shared) {
    names.set(attribute.slug, {
      name: textIn(attribute.translations, locale, 'name', attribute.name),
      values: new Map(
        values
          .filter((v) => v.attributeId === attribute.id)
          .map((v) => [v.slug, textIn(v.translations, locale, 'name', v.name)]),
      ),
    });
  }
  for (const row of own.filter((a) => !a.attributeId)) {
    const key = row.name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    names.set(`${row.productId}:${key}`, {
      name: textIn(row.translations, locale, 'name', row.name),
      values: new Map(
        row.values.map((v) => [v, textIn(row.translations, locale, `value:${v}`, v)]),
      ),
    });
  }
  return names;
}

/**
 * The values chosen for the attributes a variation leaves open («any value»):
 * each must be one of the product's; `null` when one is missing (1.29.1).
 */
export async function openAttributeChoices(
  tx: PluginTransaction,
  productId: string,
  variation: VariationRow,
  chosen: Record<string, string>,
): Promise<Record<string, string> | null> {
  const values = variationValues(variation.attributes);
  const rows = (
    await tx.select().from(productAttributes).where(eq(productAttributes.productId, productId))
  ).filter((row) => row.variation);
  const shared = rows.some((row) => row.attributeId) ? await tx.select().from(attributes) : [];
  const out: Record<string, string> = {};
  for (const row of rows) {
    const key = row.attributeId
      ? (shared.find((a) => a.id === row.attributeId)?.slug ?? '')
      : attributeSlug(row.name);
    if (!key || values[key]) continue;
    const value = chosen[key] ?? '';
    if (!row.values.includes(value)) return null;
    out[key] = value;
  }
  return out;
}

/** The customer's choices for the attributes the variation leaves open. */
function openChoices(variation: VariationRow, chosen: Record<string, string> | undefined) {
  const values = variationValues(variation.attributes);
  return Object.fromEntries(
    Object.entries(chosen ?? {}).filter(([key, value]) => value && !values[key]),
  );
}

function describe(values: Record<string, string>, productId: string, names: AttributeNames) {
  return Object.entries(values).map(([key, value]) => {
    const attribute = names.get(`${productId}:${key}`) ?? names.get(key);
    return { name: attribute?.name ?? key, value: attribute?.values.get(value) ?? value };
  });
}

/** The variation of a product matching the chosen values ("" in a variation means any value). */
export async function findVariation(
  tx: PluginTransaction,
  productId: string,
  chosen: Record<string, string>,
): Promise<VariationRow | null> {
  const rows = await tx
    .select()
    .from(variations)
    .where(and(eq(variations.productId, productId), eq(variations.enabled, true)));
  return (
    rows
      .sort((a, b) => a.position - b.position)
      .find((v) =>
        Object.entries(variationValues(v.attributes)).every(
          ([key, value]) => value === '' || chosen[attributeSlug(key) || key] === value,
        ),
      ) ?? null
  );
}
