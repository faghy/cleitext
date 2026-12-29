import type { PluginContext, PluginTransaction, RouteRequest } from '@cleitext/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';
import { prefetchLinePrices, priceCart, type CartLine } from './cart';
import { applyCoupons, couponInputSchema, type Coupon } from './coupons';
import {
  CreditRedeemError,
  linePricer,
  paymentCredits,
  type CreditQuote,
  type PaymentCreditsService,
} from './extensions';
import { stripeClient } from './gateways';
import {
  creditsOf,
  dueOf,
  gatewayRefundable,
  maskCode,
  placeWithCredits,
  sameCredits,
} from './payment-credits';
import { FREE_PAYMENT, nothingToPay, placedPayment } from './orders';
import { paymentsSchema } from './payments';
import { quote, type QuoteSettings } from './quote';
import { carts, orders, products } from './schema';
import { registerStorefront, type StoreSettings } from './storefront';
import { translator } from './strings';
import { computeTotals } from './totals';

/** Payment credits (1.30), e.g. gift cards: a way to pay, never a discount. */

const t = translator('en');

/** A drizzle query's answer: awaitable, with the builder's methods returning itself. */
const rows = (found: unknown[]) => {
  const query = Promise.resolve(found) as Promise<unknown[]> & Record<string, unknown>;
  for (const name of ['where', 'orderBy', 'limit', 'for', 'returning', 'onConflictDoUpdate'])
    query[name] = () => query;
  return query;
};

const line = (key: string, unitPrice: string, extra: Partial<CartLine> = {}): CartLine => ({
  key,
  ref: '',
  productId: key,
  variationId: null,
  quantity: 1,
  title: key,
  slug: key,
  locale: 'en',
  attributes: [],
  sku: '',
  imageUrl: null,
  unitPrice,
  regularPrice: unitPrice,
  onSale: false,
  taxStatus: 'taxable',
  taxClass: '',
  shippingClass: '',
  categoryIds: [],
  manageStock: false,
  stock: null,
  backorders: 'no',
  soldIndividually: false,
  weight: 0,
  virtual: true,
  purchaseNote: '',
  ...extra,
});

/** A gift-card add-on with balances by code, in cents: `quote` answers the most each can pay. */
function giftCards(balances: Record<string, number>, changes: Partial<PaymentCreditsService> = {}) {
  const service: PaymentCreditsService = {
    check: vi.fn(async (_s, { code }) =>
      code in balances
        ? { ok: true as const, code, label: 'Gift card', balance: balances[code]! }
        : null,
    ),
    quote: vi.fn(async (_s, { codes }) =>
      codes.map((code: string) => ({ code, label: 'Gift card', amount: balances[code] ?? 0 })),
    ),
    redeem: vi.fn(async () => {}),
    release: vi.fn(async () => {}),
    ...changes,
  };
  return service;
}

const settingsWith = (answers: CreditQuote[] | null): QuoteSettings => ({
  pricesIncludeTax: true,
  taxesEnabled: true,
  cod: {
    enabled: false,
    fee: '0',
    title: 'Cash on delivery',
    taxable: false,
    shippingMethods: [],
    virtual: false,
  },
  ...(answers ? { credits: { answers } } : {}),
});

/** Virtual lines, no coupons, a 22% rate: the quote only reads the rates. */
const taxTx = {
  select: () => ({
    from: () =>
      rows([
        { country: '', province: '', taxClass: '', rate: '22', name: 'VAT', translations: {} },
      ]),
  }),
} as unknown as PluginTransaction;

const gc = (code: string, amount: number, extra: Partial<CreditQuote> = {}): CreditQuote => ({
  code,
  label: 'Gift card',
  amount,
  ...extra,
});

describe('payment credits in the quote', () => {
  const input = {
    lines: [line('a', '61.00'), line('b', '12.20')],
    codes: [],
    to: { country: 'IT', province: '', postcode: '' },
    shipping: false,
  };

  it('pay part of the total, totals and taxes untouched', async () => {
    const without = await quote(taxTx, settingsWith(null), input);
    const quoted = await quote(taxTx, settingsWith([gc('GC1234', 2000)]), {
      ...input,
      creditCodes: ['GC1234'],
    });
    expect(quoted.totals).toEqual(without.totals);
    expect(quoted.totals.total).toBe(7320);
    expect(quoted.totals.taxTotal).toBe(without.totals.taxTotal);
    expect(quoted.credits).toEqual([{ code: 'GC1234', label: 'Gift card', amount: 2000 }]);
    expect(quoted.due).toBe(5320);
    expect(without.credits).toEqual([]);
    expect(without.due).toBe(7320);
  });

  it('never pay more than the total, nor the lines that are gift cards themselves', async () => {
    const all = await quote(taxTx, settingsWith([gc('BIG', 100_000)]), {
      ...input,
      creditCodes: ['BIG'],
    });
    expect(all.credits[0]!.amount).toBe(7320);
    expect(all.due).toBe(0);
    const card = await quote(taxTx, settingsWith([gc('BIG', 100_000)]), {
      ...input,
      lines: [line('a', '61.00'), line('card', '50.00', { noCredits: true })],
      creditCodes: ['BIG'],
    });
    expect(card.totals.total).toBe(11_100);
    expect(card.credits[0]!.amount).toBe(6100);
    expect(card.due).toBe(5000);
  });

  it('pay one code after the other, the shipping only with codes that may', () => {
    // 100.00 in all, 10.00 of it shipping.
    expect(creditsOf(['A', 'B'], [gc('A', 3000), gc('B', 9000)], 10_000, 1000).credits).toEqual([
      { code: 'A', label: 'Gift card', amount: 3000 },
      { code: 'B', label: 'Gift card', amount: 7000 },
    ]);
    expect(
      creditsOf(['A'], [gc('A', 50_000, { shipping: false })], 10_000, 1000).credits[0]!.amount,
    ).toBe(9000);
    expect(
      creditsOf(['A', 'B'], [gc('A', 5000), gc('B', 50_000, { shipping: false })], 10_000, 1000)
        .credits,
    ).toMatchObject([{ amount: 5000 }, { amount: 4000 }]);
    // Only the codes asked, whatever the add-on answers.
    expect(creditsOf(['A'], [gc('Z', 500)], 10_000).credits).toEqual([]);
  });

  it('drop a code the add-on refuses now, with its message', async () => {
    const quoted = await quote(taxTx, settingsWith([gc('OLD1', 0, { message: 'Expired.' })]), {
      ...input,
      creditCodes: ['OLD1'],
    });
    expect(quoted.credits).toEqual([]);
    expect(quoted.creditsRejected).toEqual([{ code: 'OLD1', message: 'Expired.' }]);
    expect(quoted.due).toBe(7320);
  });

  it('are no credits when the add-on fails, never a broken cart', async () => {
    const { ctx } = fakeContext({
      services: {
        'shop.payment-credits': [
          {
            plugin: 'gift',
            service: {
              ...giftCards({}),
              quote: async () => {
                throw new Error('down');
              },
            },
          },
        ],
      },
    });
    const service = await paymentCredits(ctx, 'site');
    expect(await service!.quote('site', { codes: ['X'], currency: 'EUR', locale: 'en' })).toEqual(
      [],
    );
  });
});

describe('orders paid with credits', () => {
  it('cost nothing to pay when the credits take it all: paid now, no gateway', () => {
    const paid = placedPayment(
      { total: 5000, due: 0 },
      { id: FREE_PAYMENT, title: 'No payment needed' },
      [{ virtual: true }],
      t,
    );
    expect(paid.payment).toEqual({ method: FREE_PAYMENT, title: 'Paid with a gift card' });
    expect(paid.status).toBe('completed');
    expect(paid.paidAt).toBeInstanceOf(Date);
    expect(
      placedPayment({ total: 5000, due: 0 }, { id: FREE_PAYMENT, title: '' }, [], translator('it'))
        .payment.title,
    ).toBe('Pagato con buono regalo');
    // A 100% coupon stays «No payment needed».
    expect(
      placedPayment({ total: 0, due: 0 }, { id: FREE_PAYMENT, title: '' }, [], t).payment.title,
    ).toBe('No payment needed');
    const totals = computeTotals({
      lines: [{ key: 'a', unitPrice: '10.00', quantity: 1, taxStatus: 'none', taxClass: '' }],
      pricesIncludeTax: true,
      rates: {},
    });
    expect(nothingToPay(totals)).toBe(false);
    expect(nothingToPay(totals, 1000)).toBe(true);
  });

  it('charge the gateway only what is left', () => {
    const partial = placedPayment(
      { total: 5000, due: 3000 },
      { id: 'stripe', title: 'Card' },
      [{ virtual: false }],
      t,
    );
    expect(partial).toEqual({ payment: { method: 'stripe', title: 'Card' }, status: 'pending' });
    expect(dueOf({ total: '50.00', creditsTotal: '20.00' })).toBe('30.00');
    expect(dueOf({ total: '50.00', creditsTotal: '80.00' })).toBe('0.00');
    expect(dueOf({ total: '50.00' })).toBe('50.00');
  });

  it('send Stripe only what is left, with an idempotency key for that amount', async () => {
    const sent: { body?: string; headers?: Record<string, string> }[] = [];
    const stripe = stripeClient(async (request) => {
      sent.push(request);
      return { status: 200, type: 'application/json', text: '{"id":"pi_1","client_secret":"s"}' };
    }, 'sk_test');
    await stripe.createIntent(
      {
        id: 'o1',
        number: 1,
        total: '50.00',
        creditsTotal: '20.00',
        currency: 'EUR',
        email: 'a@b.it',
        locale: 'en',
      },
      'Order 1',
    );
    expect(sent[0]!.body).toContain('amount=3000');
    expect(sent[0]!.headers!['idempotency-key']).toBe('intent-o1-3000');
  });

  const plan = (amount: number) => ({
    credits: [{ code: 'GC1', label: '', amount }],
    number: 8,
    email: 'a@b.it',
    currency: 'EUR',
    locale: 'en',
  });
  const isPlaced = (result: string | null) => result === 'placed';

  it('are refused when the add-on cannot spend a balance: nothing placed', async () => {
    const { ctx } = fakeContext({
      services: {
        'shop.payment-credits': [
          {
            plugin: 'gift',
            service: giftCards(
              {},
              {
                redeem: async () => {
                  throw new Error('gift.redeem: The balance of ····AB12 is no longer enough.');
                },
              },
            ),
          },
        ],
      },
    });
    const service = await paymentCredits(ctx, 'site');
    const place = vi.fn(async () => 'placed');
    const refused = placeWithCredits(service, 'site', plan(500), place, isPlaced);
    await expect(refused).rejects.toBeInstanceOf(CreditRedeemError);
    await expect(refused).rejects.toThrow('The balance of ····AB12 is no longer enough.');
    expect(place).not.toHaveBeenCalled();
  });

  it('give the credits back when the order is not placed after them', async () => {
    const service = giftCards({});
    let orderId = '';
    await expect(
      placeWithCredits(
        service,
        'site',
        plan(700),
        async (id) => {
          orderId = id;
          throw new Error('Not enough stock');
        },
        isPlaced,
      ),
    ).rejects.toThrow('Not enough stock');
    expect(service.redeem).toHaveBeenCalledWith('site', {
      orderId,
      number: 8,
      email: 'a@b.it',
      currency: 'EUR',
      locale: 'en',
      credits: [{ code: 'GC1', amount: 700 }],
    });
    expect(service.release).toHaveBeenCalledWith('site', { orderId });
    // Products changed (no order, no error): given back too.
    const changed = giftCards({});
    expect(await placeWithCredits(changed, 'site', plan(700), async () => null, isPlaced)).toBe(
      null,
    );
    expect(changed.release).toHaveBeenCalledTimes(1);
    // Placed: nothing given back. Without credits: the add-on is not called.
    const kept = giftCards({});
    await placeWithCredits(kept, 'site', plan(700), async () => 'placed', isPlaced);
    expect(kept.release).not.toHaveBeenCalled();
    const none = giftCards({});
    await placeWithCredits(none, 'site', plan(0), async () => 'placed', isPlaced);
    await placeWithCredits(none, 'site', null, async () => 'placed', isPlaced);
    expect(none.redeem).not.toHaveBeenCalled();
  });

  it('are spent as planned', () => {
    const a = [{ code: 'GC1', label: 'x', amount: 700 }];
    expect(sameCredits(a, [{ code: 'gc1', label: 'y', amount: 700 }])).toBe(true);
    expect(sameCredits(a, [{ code: 'GC1', label: 'x', amount: 600 }])).toBe(false);
    expect(sameCredits([], [{ code: 'GC1', label: 'x', amount: 0 }])).toBe(true);
  });

  it('refund through the gateway at most what it took', () => {
    const order = { total: '100.00', creditsTotal: '30.00' };
    expect(gatewayRefundable(order, 0)).toBe(7000);
    expect(gatewayRefundable(order, 5000)).toBe(2000);
    expect(gatewayRefundable(order, 9000)).toBe(0);
    expect(gatewayRefundable({ total: '100.00', creditsTotal: '0' }, 0)).toBe(10_000);
  });

  it('show codes masked', () => {
    expect(maskCode('GIFT-ABCD-1234')).toBe('····1234');
    expect(maskCode('AB1')).toBe('AB1');
  });
});

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const product = {
  entryId: PRODUCT_ID,
  status: 'published',
  kind: 'simple',
  title: 'Gift card',
  slug: 'gift-card',
  locale: 'en',
  sku: '',
  excerpt: '',
  imageUrl: null,
  regularPrice: '10.0000',
  salePrice: null,
  saleFrom: null,
  saleTo: null,
  taxStatus: 'none',
  taxClass: '',
  shippingClass: '',
  categoryIds: [],
  manageStock: false,
  stock: null,
  backorders: 'no',
  soldIndividually: false,
  weight: null,
  virtual: true,
  purchaseNote: '',
};
const CARD_KEY = `${PRODUCT_ID}::gc-0f3a`;
const cardItem = { product: PRODUCT_ID, variation: null, quantity: 1, ref: 'gc-0f3a' };
const plainItem = { product: PRODUCT_ID, variation: null, quantity: 1 };

describe('line prices (shop.line-prices)', () => {
  const tx = {
    select: () => ({ from: (table: unknown) => rows(table === products ? [product] : []) }),
  } as unknown as PluginTransaction;

  it('price lines with a ref, mark any line, from answers asked before', async () => {
    const prices = vi.fn(async () => ({
      [CARD_KEY]: { price: 20_000, noCoupons: true, noCredits: true, name: 'Gift card €200' },
      [`${PRODUCT_ID}:`]: { price: 1, noCredits: true },
    }));
    const { ctx } = fakeContext({
      services: { 'shop.line-prices': [{ plugin: 'gift', service: { prices } }] },
    });
    const pricer = await linePricer(ctx, 'site', { currency: 'EUR', locale: 'en' });
    const asked = await prefetchLinePrices(pricer, [cardItem, plainItem]);
    expect(prices).toHaveBeenCalledTimes(1);
    const priced = await priceCart(tx, [cardItem, plainItem], 'en', new Date(), asked);
    const [card, plain] = priced.lines;
    expect(card).toMatchObject({
      unitPrice: '200.00',
      title: 'Gift card €200',
      noCoupons: true,
      noCredits: true,
    });
    // A line without a ref may be marked, never priced, by the add-on.
    expect(plain).toMatchObject({ unitPrice: '10.0000', title: 'Gift card', noCredits: true });
    expect(plain!.noCoupons).toBeUndefined();
  });

  it('never charge the product’s own price for a line the add-ons were not asked about', async () => {
    const prices = vi.fn(async () => ({}));
    const { ctx } = fakeContext({
      services: { 'shop.line-prices': [{ plugin: 'gift', service: { prices } }] },
    });
    const asked = await prefetchLinePrices(
      await linePricer(ctx, 'site', { currency: 'EUR', locale: 'en' }),
      [plainItem],
    );
    const priced = await priceCart(tx, [plainItem, cardItem], 'en', new Date(), asked);
    expect(priced.lines.map((l) => l.key)).toEqual([`${PRODUCT_ID}:`]);
    expect(priced.stale).toEqual([CARD_KEY]);
    expect(priced.items).toHaveLength(2);
    // No add-on giving prices: lines with a ref keep the product's price, as before 1.30.
    const none = await prefetchLinePrices(null, []);
    expect((await priceCart(tx, [cardItem], 'en', new Date(), none)).lines[0]!.unitPrice).toBe(
      '10.0000',
    );
    // Only the items: nothing asked, lines with a ref kept.
    expect((await priceCart(tx, [cardItem], 'en', new Date(), 'items')).items).toHaveLength(1);
  });

  it('keep coupons off lines marked noCoupons', () => {
    const coupon = {
      ...couponInputSchema.parse({ code: 'ten', kind: 'percent', amount: '10' }),
      id: 'c',
      usageCount: 0,
    } as Coupon;
    const applied = applyCoupons(
      [coupon],
      [
        { key: 'a', productId: 'a', categoryIds: [], onSale: false, unitPrice: 1000, quantity: 1 },
        {
          key: 'card',
          productId: 'b',
          categoryIds: [],
          onSale: false,
          unitPrice: 5000,
          quantity: 1,
          noCoupons: true,
        },
      ],
    );
    expect(applied.discounts).toEqual({ a: 100 });
  });
});

describe('add-ons are never called inside the shop’s transactions', () => {
  const store: StoreSettings = {
    currency: 'EUR',
    pricesIncludeTax: true,
    phoneRequired: false,
    termsUrl: '',
    baseCountry: 'US',
    taxesEnabled: false,
    payments: paymentsSchema.parse({ bacs: { enabled: true } }),
    ready: {},
  };
  const request = (method: string, path: string, body: Record<string, string> = {}) =>
    ({
      siteId: 'site',
      method,
      path,
      locale: 'en',
      origin: 'https://shop.test',
      ip: '10.0.0.1',
      cookies: { shop_cart: 'a'.repeat(32) },
      headers: {},
      query: {},
      params: {},
      user: null,
      body,
    }) as unknown as RouteRequest;

  /** A shop with a €200 gift card in the cart and, maybe, a gift card paying for it. */
  const shop = (balances: Record<string, number>, changes: Partial<PaymentCreditsService> = {}) => {
    const credits = giftCards(balances, changes);
    const prices = vi.fn(async (_s: string, { lines }: { lines: { key: string }[] }) =>
      Object.fromEntries(
        lines
          .filter((l) => l.key === CARD_KEY)
          .map((l) => [l.key, { price: 20_000, noCoupons: true, noCredits: true }]),
      ),
    );
    const fake = fakeContext({
      services: {
        'shop.payment-credits': [{ plugin: 'gift', service: credits }],
        'shop.line-prices': [{ plugin: 'gift', service: { prices } }],
      },
      cart: { items: [cardItem, plainItem], codes: Object.keys(balances) },
    });
    registerStorefront(fake.ctx, async () => store);
    return { ...fake, credits, prices };
  };

  it('on the cart page and its JSON', async () => {
    const { routes, credits, prices } = shop({ 'GIFT-AB12': 500 });
    const page = (await routes.get('GET /cart')!(request('GET', '/cart'))) as {
      page: { html: string };
    };
    expect(page.page.html).toContain('$200.00'.replace('$', '€'));
    expect(page.page.html).toContain('····AB12');
    expect(prices).toHaveBeenCalled();
    expect(credits.quote).toHaveBeenCalled();
    const data = (await routes.get('GET /cart/data')!(request('GET', '/cart/data'))) as {
      body: { totals: { total: number }; credits: { code: string; amount: number }[]; due: number };
    };
    // The gift card bought is not paid with a gift card: the €5 pays the €10 line.
    expect(data.body.totals.total).toBe(210);
    expect(data.body.credits).toEqual([
      { code: '····AB12', label: 'Gift card', amount: 5, formatted: '€5.00' },
    ]);
    expect(data.body.due).toBe(205);
  });

  it('in the coupon field, with the code masked in the address', async () => {
    const { routes, credits, saved } = shop({});
    const service = credits as unknown as { check: ReturnType<typeof vi.fn> };
    service.check.mockImplementation(async () => ({
      ok: true,
      code: 'BD96-FQLB-Q272-8GV2',
      label: 'Gift card',
      balance: 3000,
    }));
    const applied = (await routes.get('POST /cart/coupon')!(
      request('POST', '/cart/coupon', { code: 'BD96-FQLB-Q272-8GV2' }),
    )) as { headers: Record<string, string> };
    expect(credits.check).toHaveBeenCalledWith('site', {
      code: 'BD96-FQLB-Q272-8GV2',
      ip: '10.0.0.1',
      currency: 'EUR',
      locale: 'en',
    });
    expect(saved.at(-1)).toMatchObject({ creditCodes: ['BD96-FQLB-Q272-8GV2'] });
    expect(decodeURIComponent(applied.headers.location!)).toBe('/cart?credit=····8GV2');

    // Unknown to the add-on too: the coupons' own answer.
    service.check.mockImplementation(async () => null);
    const unknown = (await routes.get('POST /cart/coupon')!(
      request('POST', '/cart/coupon', { code: 'nope' }),
    )) as { headers: Record<string, string> };
    expect(decodeURIComponent(unknown.headers.location!.replace(/\+/g, ' '))).toContain(
      'Coupon “nope” does not exist.',
    );
  });

  const checkoutBody = {
    email: 'ada@example.com',
    'billing.firstName': 'Ada',
    'billing.lastName': 'Lovelace',
    'billing.address1': '1 Main St',
    'billing.city': 'Springfield',
    'billing.postcode': '12345',
    'billing.country': 'US',
    'billing.province': 'IL',
  };

  it('at checkout: credits spent outside, then the order placed, paid with them', async () => {
    const { routes, credits, inserted } = shop({ 'GIFT-AB12': 100_000 });
    // The gift card bought is not paid with a gift card: only the €10 line.
    const answer = (await routes.get('POST /checkout')!(
      request('POST', '/checkout', checkoutBody),
    )) as { status: number; headers: Record<string, string> };
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toContain('/order-received/');
    expect(credits.redeem).toHaveBeenCalledTimes(1);
    expect(vi.mocked(credits.redeem).mock.calls[0]![1]).toMatchObject({
      email: 'ada@example.com',
      currency: 'EUR',
      locale: 'en',
      credits: [{ code: 'GIFT-AB12', amount: 1000 }],
    });
    expect(credits.release).not.toHaveBeenCalled();
    const order = inserted.find((i) => i.table === orders)!.values;
    expect(order).toMatchObject({
      id: vi.mocked(credits.redeem).mock.calls[0]![1].orderId,
      number: vi.mocked(credits.redeem).mock.calls[0]![1].number,
      total: '210.00',
      creditsTotal: '10.00',
      paymentMethod: 'bacs',
    });
  });

  it('at checkout: refused when a balance is no longer enough, nothing placed', async () => {
    const { routes, credits, inserted } = shop(
      { 'GIFT-AB12': 500 },
      {
        redeem: async () => {
          throw new Error('The balance of ····AB12 is no longer enough.');
        },
      },
    );
    const answer = (await routes.get('POST /checkout')!(
      request('POST', '/checkout', { ...checkoutBody, payment: 'bacs' }),
    )) as { status: number; page?: { html: string } };
    expect(answer.status).toBe(422);
    expect(answer.page!.html).toContain('The balance of ····AB12 is no longer enough.');
    expect(inserted.some((i) => i.table === orders)).toBe(false);
    expect(credits.release).not.toHaveBeenCalled();
  });
});

/**
 * A plugin context with add-ons' services, the routes registered and what
 * was saved. Its transactions are tracked: an add-on's service called while
 * one is open throws, as `CLEITEXT_DB_NESTING=error` does in the core.
 */
function fakeContext(options: {
  services: Record<string, { plugin: string; service: object }[]>;
  cart?: { items: unknown[]; codes: string[] };
}) {
  let open = 0;
  const outside = () => {
    if (open > 0) throw new Error('An add-on was called inside a transaction of the shop.');
  };
  const guarded = Object.fromEntries(
    Object.entries(options.services).map(([name, list]) => [
      name,
      list.map(({ plugin, service }) => ({
        plugin,
        service: Object.fromEntries(
          Object.entries(service).map(([key, value]) => [
            key,
            typeof value === 'function'
              ? (...args: unknown[]) => {
                  outside();
                  return (value as (...a: unknown[]) => unknown)(...args);
                }
              : value,
          ]),
        ),
      })),
    ]),
  );
  const routes = new Map<string, (request: RouteRequest) => Promise<unknown>>();
  const saved: Record<string, unknown>[] = [];
  const inserted: { table: unknown; values: Record<string, unknown> }[] = [];
  const cart = options.cart ?? { items: [], codes: [] };
  const tx = {
    select: () => ({
      from: (table: unknown) =>
        rows(
          table === carts
            ? [{ coupons: [], codes: cart.codes, items: cart.items }]
            : table === products
              ? [product]
              : [],
        ),
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === carts) saved.push(values);
        else inserted.push({ table, values });
        return rows([{ value: 7, key: 'order_k', status: 'on-hold', ...values }]);
      },
    }),
    update: () => ({ set: () => rows([]) }),
    delete: () => rows([]),
  };
  const ctx = {
    log: { warn: () => {}, error: () => {}, info: () => {} },
    services: {
      all: async (_siteId: string, name: string) => {
        outside();
        return guarded[name] ?? [];
      },
    },
    db: {
      transaction: async (_siteId: string, run: (t: unknown) => unknown) => {
        open++;
        try {
          return await run(tx);
        } finally {
          open--;
        }
      },
    },
    routes: {
      public: (route: { method: string; path: string; handler: (r: RouteRequest) => never }) =>
        routes.set(`${route.method} ${route.path}`, route.handler),
    },
    content: { find: async () => [] },
    cache: { invalidate: async () => {} },
    hooks: { emit: async () => {} },
    assets: { url: (path: string) => path },
  } as unknown as PluginContext;
  return { ctx, routes, saved, inserted };
}
