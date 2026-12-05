import type { PluginContext } from '@cleitext/plugin-sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProductCard } from './catalog-query';
import { registerStorefrontBlocks, relatedLimit } from './storefront-blocks';

/** The related products block (1.27): how many it shows is an attribute, 4 by default. */

const queries: { perPage: number; ids?: string[]; categoryId?: string | null }[] = [];

const card = (n: number): ProductCard => ({
  id: `p${n}`,
  title: `Product ${n}`,
  slug: `product-${n}`,
  kind: 'simple',
  imageUrl: null,
  excerpt: '',
  price: '10',
  priceMax: '10',
  regularPrice: '10',
  onSale: false,
  stockStatus: 'instock',
  rating: 0,
  ratingCount: 0,
  featured: false,
});

vi.mock('./catalog-query', () => ({
  queryCatalog: async (_tx: unknown, query: (typeof queries)[number]) => {
    queries.push(query);
    // The product itself (p0) comes first, then as many others as asked for.
    const cards = Array.from({ length: 30 }, (_, n) => card(n)).slice(0, query.perPage);
    return { cards, total: 30 };
  },
}));
vi.mock('./catalog-routes', () => ({ productUrls: async () => new Map() }));

interface Block {
  type: string;
  attributes: { name: string; default?: unknown; min?: number; max?: number }[];
  load(attrs: Record<string, unknown>, context: unknown): Promise<{ cards: ProductCard[] } | null>;
}

function related(row: { upsellIds: string[]; categoryIds: string[] }): Block {
  const blocks: Block[] = [];
  const noop = () => undefined;
  const ctx = {
    blocks: { register: (block: Block) => void blocks.push(block) },
    assets: { enqueue: noop },
    routes: { public: noop },
    hooks: { filter: noop },
    terms: { find: async () => [] },
    settings: { get: async () => ({}) },
    db: {
      transaction: async (_site: string, fn: (tx: unknown) => unknown) =>
        fn({ select: () => ({ from: () => ({ where: async () => [row] }) }) }),
    },
  } as unknown as PluginContext;
  registerStorefrontBlocks(
    ctx,
    async () => ({ currency: 'EUR' }),
    async () => ({}) as never,
  );
  return blocks.find((b) => b.type === 'shop/related')!;
}

const context = {
  siteId: 'site',
  locale: 'en',
  entry: { id: 'p0' },
  page: { site: { home: '/' } },
  tag: () => undefined,
};

beforeEach(() => void (queries.length = 0));

describe('related products', () => {
  it('has a "How many" attribute, 4 by default, 1 to 12', () => {
    const block = related({ upsellIds: [], categoryIds: ['c'] });
    expect(block.attributes).toEqual([
      expect.objectContaining({ name: 'limit', default: 4, min: 1, max: 12 }),
    ]);
    expect(relatedLimit(undefined)).toBe(4);
    expect(relatedLimit('')).toBe(4);
    expect(relatedLimit(0)).toBe(4);
    expect(relatedLimit('7')).toBe(7);
    expect(relatedLimit(40)).toBe(12);
  });

  it('shows as many as chosen, the product itself left out', async () => {
    const block = related({ upsellIds: [], categoryIds: ['c'] });
    const four = await block.load({}, context);
    expect(four!.cards.map((c) => c.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
    const eight = await block.load({ limit: 8 }, context);
    expect(eight!.cards).toHaveLength(8);
    expect(eight!.cards.some((c) => c.id === 'p0')).toBe(false);
    expect(queries.map((q) => q.perPage)).toEqual([5, 9]);
  });

  it('asks for enough up-sells too', async () => {
    const block = related({ upsellIds: ['p1', 'p2'], categoryIds: [] });
    const data = await block.load({ limit: 10 }, context);
    expect(queries[0]).toMatchObject({ ids: ['p1', 'p2'], perPage: 11 });
    expect(data!.cards).toHaveLength(10);
  });
});
