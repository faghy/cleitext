import type {
  PluginContext,
  PluginTransaction,
  RouteRequest,
  RouteResponse,
} from '@cleitext/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { noteIn, termsIn } from './localized';
import {
  checkAddress,
  checkInvoice,
  normalizeAddress,
  type Address,
  type Invoice,
  COUNTRIES,
} from './address';
import { productTags } from './buy-box';
import {
  adoptCart,
  addItem,
  CART_COOKIE,
  CART_DAYS,
  findVariation,
  openAttributeChoices,
  itemKey,
  loadCart,
  loadCoupons,
  loadCreditCodes,
  newToken,
  prefetchLinePrices,
  priceCart,
  saveCart,
  saveCoupons,
  saveCreditCodes,
  type CartLine,
  type PrefetchedPrices,
} from './cart';
import { cartJson, readQuantity, removeItem, setQuantity, type CartJson } from './cart-api';
import {
  LINK_HEADERS,
  LINK_LIMIT,
  sharedLimiter,
  linkRefusal,
  readCartLink,
  type CartLink,
} from './cart-link';
import type { CouponProblem } from './coupons';
import { conversions } from './conversions';
import {
  CouponError,
  FREE_PAYMENT,
  nextOrderNumber,
  nothingToPay,
  orderByNumber,
  placedPayment,
  placeOrder,
  StockError,
} from './orders';
import {
  cartPage,
  checkoutPage,
  emptyAddress,
  EU_COUNTRIES,
  moneyFormatter,
  receivedPage,
  type CheckoutValues,
  type Money,
  type PageUrls,
  type PaymentOption,
} from './pages';
import { customerOf, saveCustomer } from './account';
import type { PaymentInstructions } from './pages';
import {
  availablePayments,
  localizePayments,
  type PaymentContext,
  type PaymentId,
  type Payments,
} from './payments';
import { couponOf, quote, shippingCountries, type Quote, type QuoteInput } from './quote';
import { coupons, products, type CartItem, type OrderRow } from './schema';
import type { Destination } from './shipping';
import { escape } from './html';
import { registerExpress } from './express';
import { expressAt, stripeOnPage } from './payments';
import {
  expressElement,
  minorOfCents,
  STRIPE_SCRIPT,
  stripeElement,
  stripeLocale,
} from './stripe-element';
import { NEWSLETTER_FIELD, newsletterCheckbox, newsletterSubscribe } from './newsletter-optin';
import {
  CreditRedeemError,
  linePricer,
  type CreditQuote,
  type TaxQuote,
  orderSections,
  paymentCredits,
  sectionsHtml,
  taxService,
} from './extensions';
import { maskCode, placeWithCredits, sameCredits } from './payment-credits';
import { translator, type Translate } from './strings';

/** What the add-ons said of a cart, asked outside the shop's transactions (1.30). */
export interface AddOnAnswers {
  prices: PrefetchedPrices;
  credits: CreditQuote[];
  /** The tax service of `shop.taxes` (1.16), looked up before. */
  taxes: TaxQuote | null;
}

/** The checkout's id for the site's bot protection (`ctx.forms`, plugin API 1.38). */
const CHECKOUT_FORM = 'shop/checkout';
/** How long the checkout waits for what follows an order before answering (1.26.1). */
const AFTER_PLACED_WAIT_MS = 3_000;

/** What the storefront needs from the shop's settings. */
export interface StoreSettings {
  currency: string;
  pricesIncludeTax: boolean;
  phoneRequired: boolean;
  termsUrl: string;
  /** The terms page in other languages, one per line: `en https://…` (1.25). */
  termsUrls?: string;
  /** Text under the ways to pay at checkout (1.20); `[en]` lines start a language's text (1.25). */
  checkoutNote?: string;
  /** Cart and checkout show the SKU under the name (1.25); else the short description. */
  showSku?: boolean;
  /** Where the shop is: taxes until the customer gives an address. */
  baseCountry: string;
  /** The cart shows the shipping methods for a country and postcode (1.15). */
  shippingInCart?: boolean;
  taxesEnabled: boolean;
  /** Ways to pay (Shop → Payments). */
  payments: Payments;
  /** Online ways to pay whose keys are set. */
  ready: Partial<Record<PaymentId, boolean>>;
}

const DEFAULT_TITLES: Record<PaymentId, string> = {
  bacs: 'Bank transfer',
  cod: 'Cash on delivery',
  stripe: 'Credit or debit card',
  paypal: 'PayPal',
};

/** The store's settings with the texts of the ways to pay in a language. */
export const inLanguage = <
  S extends Pick<StoreSettings, 'payments'> &
    Partial<Pick<StoreSettings, 'termsUrl' | 'termsUrls' | 'checkoutNote'>>,
>(
  store: S,
  locale: string,
): S => ({
  ...store,
  payments: localizePayments(store.payments, locale),
  // The note and the terms page in the customer's language (1.25).
  ...(store.checkoutNote ? { checkoutNote: noteIn(store.checkoutNote, locale) } : {}),
  ...(store.termsUrl ? { termsUrl: termsIn(store.termsUrl, store.termsUrls ?? '', locale) } : {}),
});

/** The default name of a way to pay, in the customer's language. */
export const paymentTitle = (store: Pick<StoreSettings, 'payments'>, id: PaymentId, t: Translate) =>
  store.payments[id].title || t(DEFAULT_TITLES[id]);

/** What an order's page and emails tell the customer about paying. */
export function paymentInstructions(
  store: Pick<StoreSettings, 'payments'>,
  order: { paymentMethod: string; status: string },
): PaymentInstructions | null {
  if (order.paymentMethod === 'bacs') {
    const awaited = ['on-hold', 'pending'].includes(order.status);
    const { instructions, accounts } = store.payments.bacs;
    return awaited ? { method: 'bacs', instructions, accounts } : null;
  }
  if (order.paymentMethod === 'cod' && ['processing', 'on-hold'].includes(order.status))
    return { method: 'cod', instructions: store.payments.cod.instructions, accounts: [] };
  return null;
}

const text = (body: Record<string, unknown>, name: string, max = 200) => {
  const value = body[name];
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** What the customer reads when a coupon does not apply. */
export function couponMessage(
  t: Translate,
  code: string,
  problem: CouponProblem | 'unknown',
): string {
  const messages: Record<CouponProblem | 'unknown', string> = {
    unknown: 'Coupon “{code}” does not exist.',
    expired: 'Coupon “{code}” has expired.',
    used_up: 'Coupon “{code}” has been used up.',
    used_up_by_you: 'You have already used coupon “{code}”.',
    min_spend: 'Coupon “{code}” needs a larger order.',
    max_spend: 'Coupon “{code}” is for smaller orders.',
    not_applicable: 'Coupon “{code}” does not apply to the products in your cart.',
    email: 'Coupon “{code}” is not valid for your email address.',
    individual: 'Coupon “{code}” cannot be used together with other coupons.',
    already: 'Coupon “{code}” is already applied.',
  };
  return t(messages[problem], { code });
}

/** The language prefix of a public address: `/it` for `/it/cart`, '' for the default language. */
const prefixOf = (request: RouteRequest) =>
  request.locale && request.path.startsWith(`/${request.locale}/`) ? `/${request.locale}` : '';

function withQuery(path: string, params: Record<string, string>): string {
  const [base, query = ''] = path.split('?');
  const search = new URLSearchParams(query);
  for (const [k, v] of Object.entries(params)) search.set(k, v);
  return `${base}?${search}`;
}

export function registerStorefront(
  ctx: PluginContext,
  settings: (siteId: string) => Promise<StoreSettings>,
  /** After an order is placed: its emails. Failures are logged, the order stays. */
  onPlaced: (siteId: string, orderId: string, origin: string) => Promise<void> = async () => {},
  /** Online payments: the provider's page where the customer pays a pending order. */
  online?: {
    start: (siteId: string, origin: string, prefix: string, order: OrderRow) => Promise<string>;
    /** Stripe's PaymentIntent of an order, paid on the site (Payment Element, express buttons). */
    intent?: (
      siteId: string,
      origin: string,
      prefix: string,
      order: OrderRow,
    ) => Promise<{ clientSecret: string; returnUrl: string }>;
  },
): void {
  const cookieOf = (token: string) => ({
    name: CART_COOKIE,
    value: token,
    maxAge: CART_DAYS * 86_400,
  });

  /**
   * Where the cart's shipping is worked out for, and the method chosen
   * (1.15): `country|postcode|rate`, also the checkout's starting point.
   */
  const SHIP_COOKIE = 'shop_ship';
  const shipOf = (request: RouteRequest) => {
    const [country = '', postcode = '', rate = ''] = (request.cookies[SHIP_COOKIE] ?? '').split(
      '|',
    );
    return {
      country: (COUNTRIES as readonly string[]).includes(country) ? country : '',
      postcode: /^[A-Za-z0-9 -]{1,20}$/.test(postcode) ? postcode : '',
      rate: /^[\w:.-]{1,100}$/.test(rate) ? rate : '',
    };
  };

  const urlsFor = async (request: RouteRequest, lines: CartLine[]): Promise<PageUrls> => {
    const prefix = prefixOf(request);
    const entries = lines.length
      ? await ctx.content.find(request.siteId, { ids: lines.map((l) => l.productId), limit: 200 })
      : [];
    const urls = new Map(entries.map((e) => [e.id, e.url]));
    return {
      cart: `${prefix}/cart`,
      checkout: `${prefix}/checkout`,
      shop: `${prefix}/`,
      product: (line) => urls.get(line.productId) ?? `${prefix}/`,
    };
  };

  /** The ways to pay this cart, as the checkout lists them. */
  const payments = (
    values: StoreSettings,
    t: Translate,
    money: Money,
    cart: PaymentContext,
  ): PaymentOption[] =>
    availablePayments(values.payments, cart).map((id) => ({
      id,
      title: paymentTitle(values, id, t),
      description: [
        values.payments[id].description,
        id === 'cod' && Number(values.payments.cod.fee) > 0
          ? t('Surcharge: {amount}.', { amount: money.of(values.payments.cod.fee) })
          : '',
      ]
        .filter(Boolean)
        .join(' '),
    }));

  /**
   * What the add-ons say of a cart (1.30): line prices (`shop.line-prices`)
   * and the most each payment-credit code can pay (`shop.payment-credits`).
   * Asked outside any transaction of the shop's, always: the add-ons use
   * their own database, and a connection taken inside a transaction on the
   * same pool can exhaust it. The transaction then uses these answers.
   */
  const askAddOns = async (
    request: RouteRequest,
    store: Pick<StoreSettings, 'currency'>,
    items: CartItem[],
    creditCodes: string[],
  ): Promise<AddOnAnswers> => {
    const pricer = await linePricer(ctx, request.siteId, {
      currency: store.currency,
      locale: request.locale,
    });
    const prices = await prefetchLinePrices(pricer, items);
    const service = creditCodes.length ? await paymentCredits(ctx, request.siteId) : null;
    const credits = service
      ? await service.quote(request.siteId, {
          codes: creditCodes,
          currency: store.currency,
          locale: request.locale,
        })
      : [];
    // The tax service (shop.taxes) found here too: it is called in the transaction.
    return { prices, credits, taxes: await taxService(ctx, request.siteId) };
  };

  /**
   * The cart's lines priced now, with the add-ons' answers asked before
   * (`askAddOns`), or `'items'` where only what the cart keeps matters.
   */
  const priceFor = (
    tx: PluginTransaction,
    items: CartItem[],
    request: RouteRequest,
    prices: PrefetchedPrices | 'items',
  ) => priceCart(tx, items, request.locale, undefined, prices);

  /** Cents the payment credits pay of a quote (1.30). */
  const credited = (quoted: Quote) => quoted.credits.reduce((sum, c) => sum + c.amount, 0);

  const base = (store: StoreSettings): Destination => ({
    country: store.baseCountry,
    province: '',
    postcode: '',
  });

  /**
   * The cart priced now, with its coupons, shipping and taxes; items that
   * changed are written back, and coupons that no longer apply dropped
   * (only on the cart page: at checkout the customer is told).
   */
  const currentCart = async (
    request: RouteRequest,
    store: StoreSettings,
    t: Translate,
    options: Partial<Omit<QuoteInput, 'lines' | 'codes'>> = {},
  ) => {
    // What the cart holds first; signed in with an empty cart: the one left on another device.
    const held = await ctx.db.transaction(request.siteId, async (tx) => {
      let token = request.cookies[CART_COOKIE];
      let items = await loadCart(tx, token);
      let adopted: string | null = null;
      if (items.length === 0 && request.user) {
        const found = await adoptCart(tx, request.siteId, token, request.user.id);
        if (found) {
          ({ token, items } = found);
          adopted = found.token;
        }
      }
      return { token, items, adopted, creditCodes: await loadCreditCodes(tx, token) };
    });
    const { token } = held;
    // Then the add-ons, outside the shop's transactions (1.30).
    const answers = await askAddOns(request, store, held.items, held.creditCodes);
    return ctx.db.transaction(request.siteId, async (tx) => {
      const priced = await priceFor(tx, await loadCart(tx, token), request, answers.prices);
      const codes = await loadCoupons(tx, token);
      const creditCodes = await loadCreditCodes(tx, token);
      const quoted = await quote(tx, quoteSettings(store, t, request.siteId, answers), {
        locale: request.locale,
        lines: priced.lines,
        codes,
        creditCodes,
        to: options.to ?? base(store),
        shipping: options.shipping ?? false,
        ...options,
      });
      if (token && (priced.dropped.length || priced.lowered.length))
        await saveCart(tx, request.siteId, token, priced.items, request.user?.id ?? null);
      if (token && quoted.rejected.length && !options.customer)
        await saveCoupons(
          tx,
          request.siteId,
          token,
          codes.filter((c) => !quoted.rejected.some((r) => r.code === c)),
          request.user?.id ?? null,
        );
      if (token && quoted.creditsRejected.length && !options.customer)
        await saveCreditCodes(
          tx,
          request.siteId,
          token,
          creditCodes.filter((c) => !quoted.creditsRejected.some((r) => r.code === c)),
          request.user?.id ?? null,
        );
      return { token, ...priced, quote: quoted, cookie: held.adopted };
    });
  };

  const quoteSettings = (
    store: StoreSettings,
    t: Translate,
    siteId?: string,
    /**
     * The add-ons looked up and asked before the transaction (1.30): the tax
     * service, what the cart's payment-credit codes can pay at most.
     */
    answers?: Pick<AddOnAnswers, 'credits' | 'taxes'>,
  ) => ({
    // An add-on's tax service (shop.taxes, 1.16), found before the transaction.
    ...(siteId && answers
      ? {
          taxService: {
            find: async () => answers.taxes,
            siteId,
            currency: store.currency,
          },
        }
      : {}),
    ...(answers ? { credits: { answers: answers.credits } } : {}),
    pricesIncludeTax: store.pricesIncludeTax,
    taxesEnabled: store.taxesEnabled,
    cod: {
      enabled: store.payments.cod.enabled,
      fee: store.payments.cod.fee || '0',
      taxable: store.payments.cod.feeTaxable,
      title: paymentTitle(store, 'cod', t),
      shippingMethods: store.payments.cod.shippingMethods,
      virtual: store.payments.cod.virtual,
    },
  });

  const couponViews = (quoted: Quote) =>
    quoted.coupons.map((c) => ({ code: c.coupon.code, discount: c.discount }));

  /** The quote's payment credits and what is left to pay, for the pages (1.30). */
  const creditViews = (quoted: Quote) =>
    quoted.credits.length
      ? {
          credits: quoted.credits.map((c) => ({ code: c.code, label: c.label, amount: c.amount })),
          due: quoted.due,
        }
      : {};

  // ---- Cart ------------------------------------------------------------------------

  /** The shop's country and the countries it ships to, for the address lists (1.18.1). */
  const countriesOf = async (siteId: string, base: string) => ({
    base,
    allowed: await ctx.db.transaction(siteId, (tx) => shippingCountries(tx)),
  });

  /** The cart page's content for a request: its lines, totals, notices and markup. */
  const cartView = async (request: RouteRequest) => {
    const t = translator(request.locale);
    const values = inLanguage(await settings(request.siteId), request.locale);
    // The shipping methods for where the customer said (or the shop's country), when shown here.
    const ship = shipOf(request);
    const to: Destination = {
      country: ship.country || values.baseCountry,
      province: '',
      postcode: ship.postcode,
    };
    const cart = await currentCart(
      request,
      values,
      t,
      values.shippingInCart !== false
        ? { to, shipping: true, ...(ship.rate ? { rateId: ship.rate } : {}) }
        : {},
    );
    const notices: { kind: 'ok' | 'error'; text: string }[] = [];
    if (request.query.added)
      notices.push({
        kind: 'ok',
        text: t('Added to your cart: {name}.', { name: request.query.added.slice(0, 200) }),
      });
    if (request.query.updated) notices.push({ kind: 'ok', text: t('Cart updated.') });
    if (request.query.error)
      notices.push({ kind: 'error', text: request.query.error.slice(0, 300) });
    if (request.query.coupon)
      notices.push({
        kind: 'ok',
        text: t('Coupon applied: {code}.', { code: request.query.coupon.slice(0, 60) }),
      });
    if (request.query.credit)
      notices.push({
        kind: 'ok',
        text: t('Code applied: {code}.', { code: maskCode(request.query.credit.slice(0, 60)) }),
      });
    for (const r of cart.quote.rejected)
      notices.push({ kind: 'error', text: couponMessage(t, r.code, r.problem) });
    for (const r of cart.quote.creditsRejected) notices.push({ kind: 'error', text: r.message });
    if (cart.quote.taxError)
      notices.push({
        kind: 'error',
        text: t('The taxes could not be worked out right now: they are not in the total yet.'),
      });
    for (const name of [...cart.dropped, ...cart.lowered])
      notices.push({
        kind: 'error',
        text: t('Sorry, “{name}” is not available in that quantity any more.', { name }),
      });
    const money = moneyFormatter(request.locale, values.currency);
    const urls = await urlsFor(request, cart.lines);
    const countries = await countriesOf(request.siteId, values.baseCountry);
    // Nothing to pay (a 100% coupon, 1.26): no wallet buttons, the checkout places it.
    const express =
      expressAt(values.payments, values.ready, 'cart') &&
      !nothingToPay(cart.quote.totals, credited(cart.quote))
        ? expressElement(
            { url: `${prefixOf(request)}/checkout/express`, place: 'cart' },
            ctx.assets.url(STRIPE_SCRIPT),
            t,
          )
        : '';
    return {
      t,
      cart,
      values,
      notices,
      money,
      urls,
      html: () =>
        cartPage({
          lines: cart.lines,
          totals: cart.quote.totals,
          t,
          money,
          urls,
          includeTax: values.pricesIncludeTax,
          notices,
          coupons: couponViews(cart.quote),
          ...creditViews(cart.quote),
          needsShipping: cart.quote.shippingSetUp,
          showSku: values.showSku === true,
          ...(express ? { express } : {}),
          ...(values.shippingInCart !== false && cart.quote.shippingSetUp
            ? {
                shippingCalc: {
                  rates: cart.quote.rates.map((r) => ({
                    id: r.id,
                    title: r.title,
                    cost: r.cost,
                    ...(r.note ? { note: r.note } : {}),
                  })),
                  rate: cart.quote.rate?.id ?? null,
                  country: to.country,
                  postcode: to.postcode,
                  locale: request.locale,
                  countries,
                },
              }
            : {}),
        }),
    };
  };

  /** Add-to-cart links (`cart-link.ts`): one per visitor and a while. */
  const linkAllowed = sharedLimiter('cart-link', LINK_LIMIT.max, LINK_LIMIT.windowMs);

  /**
   * Adds a simple product to the visitor's own cart from a link, then goes
   * to the cart or back to the product. See `cart-link.ts` for the limits.
   */
  const openCartLink = async (request: RouteRequest, link: CartLink): Promise<RouteResponse> => {
    const t = translator(request.locale);
    const prefix = prefixOf(request);
    const to = (location: string, extra: Partial<RouteResponse> = {}): RouteResponse => ({
      status: 303,
      ...extra,
      headers: { ...LINK_HEADERS, location },
    });
    if (linkRefusal(request.method, request.headers)) return to(`${prefix}/cart`);
    if (!linkAllowed(`${request.siteId}|${request.ip}`))
      return {
        status: 429,
        headers: { ...LINK_HEADERS, 'retry-after': '600' },
        page: {
          title: t('Cart'),
          html: `<p class="shop-notice shop-notice--error">${escape(
            t('Too many requests: try again later.'),
          )}</p><p><a href="${prefix}/cart">${escape(t('Cart'))}</a></p>`,
        },
      };
    const productUrl = async () => {
      const [entry] = await ctx.content.find(request.siteId, { ids: [link.productId], limit: 1 });
      return entry?.url ?? `${prefix}/cart`;
    };
    const token = request.cookies[CART_COOKIE] || newToken();
    const outcome = await ctx.db.transaction(request.siteId, async (tx) => {
      const [product] = await tx
        .select()
        .from(products)
        .where(eq(products.entryId, link.productId));
      if (!product || product.status !== 'published')
        return { error: t('This product cannot be bought now.') };
      // Options (variations) are chosen on the product page.
      if (product.kind !== 'simple') return { choose: true as const };
      const items = addItem(
        await loadCart(tx, token),
        {
          product: product.entryId,
          variation: null,
          quantity: link.quantity,
          ...(link.ref ? { ref: link.ref } : {}),
        },
        product.soldIndividually,
      );
      const priced = await priceFor(tx, items, request, 'items');
      const line = priced.lines.find(
        (l) => l.key === itemKey({ product: product.entryId, variation: null, ref: link.ref }),
      );
      if (!line)
        return {
          error: t('Sorry, “{name}” is not available in that quantity any more.', {
            name: product.title,
          }),
        };
      await saveCart(tx, request.siteId, token, priced.items, request.user?.id ?? null);
      return { name: line.title, lowered: priced.lowered.includes(line.title) };
    });
    if ('choose' in outcome) return to(await productUrl());
    if ('error' in outcome) return to(withQuery(`${prefix}/cart`, { error: outcome.error! }));
    const cookies = [cookieOf(token)];
    if (link.to === 'product') return to(await productUrl(), { cookies });
    return to(
      outcome.lowered ? `${prefix}/cart` : withQuery(`${prefix}/cart`, { added: outcome.name! }),
      { cookies },
    );
  };

  /** `/cart/add?product=<id>&quantity=1&to=product`: see `cart-link.ts`. */
  ctx.routes.public({
    method: 'GET',
    path: '/cart/add',
    handler(request) {
      const link = readCartLink(request.query);
      if (!link)
        return Promise.resolve({
          status: 303,
          headers: { ...LINK_HEADERS, location: `${prefixOf(request)}/cart` },
        });
      return openCartLink(request, link);
    },
  });

  ctx.routes.public({
    method: 'GET',
    path: '/cart',
    async handler(request) {
      // WooCommerce's links, e.g. from imported pages: `/cart/?add-to-cart=<id>`.
      if (request.query['add-to-cart'] !== undefined) {
        const link = readCartLink({ ...request.query, product: undefined });
        if (link) return openCartLink(request, link);
      }
      const { t, cart, html } = await cartView(request);
      return {
        ...(cart.cookie ? { cookies: [cookieOf(cart.cookie)] } : {}),
        page: { title: t('Cart'), html: html() },
      };
    },
  });

  /** The cart as JSON (see `CartJson`), with the page's markup when `?html=1`. */
  const cartData = async (request: RouteRequest): Promise<RouteResponse> => {
    const view = await cartView(request);
    const body: CartJson = cartJson({
      lines: view.cart.lines,
      totals: view.cart.quote.totals,
      coupons: couponViews(view.cart.quote),
      ...creditViews(view.cart.quote),
      currency: view.values.currency,
      includeTax: view.values.pricesIncludeTax,
      money: view.money,
      notices: view.notices,
      urls: view.urls,
    });
    if (request.query.html === '1') body.html = view.html();
    return {
      body,
      headers: { 'cache-control': 'private, no-store' },
      ...(view.cart.cookie ? { cookies: [cookieOf(view.cart.cookie)] } : {}),
    };
  };

  /** The visitor's cart, for page builders and scripts (never cached). */
  ctx.routes.public({ method: 'GET', path: '/cart/data', handler: cartData });

  /** How many items the cart holds, for the cart link on cached pages. */
  ctx.routes.public({
    method: 'GET',
    path: '/cart/count',
    async handler(request) {
      const t = translator(request.locale);
      const token = request.cookies[CART_COOKIE];
      const items = token
        ? await ctx.db.transaction(request.siteId, (tx) => loadCart(tx, token))
        : [];
      const count = items.reduce((sum, item) => sum + item.quantity, 0);
      return {
        body: { count, label: t('Cart: {n} items', { n: count }) },
        headers: { 'cache-control': 'private, no-store' },
      };
    },
  });

  ctx.routes.public({
    method: 'POST',
    path: '/cart/add',
    async handler(request) {
      const t = translator(request.locale);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const productId = text(body, 'product', 40);
      const quantity = Math.max(
        1,
        Math.min(9999, Math.floor(Number(text(body, 'quantity', 6) || 1)) || 1),
      );
      const prefix = prefixOf(request);
      const chosen = Object.fromEntries(
        Object.entries(body)
          .filter(([k, v]) => k.startsWith('attribute_') && typeof v === 'string')
          .map(([k, v]) => [k.slice('attribute_'.length), String(v)]),
      );
      const token = request.cookies[CART_COOKIE] || newToken();
      const outcome = await ctx.db.transaction(request.siteId, async (tx) => {
        const [product] = /^[0-9a-f-]{36}$/i.test(productId)
          ? await tx.select().from(products).where(eq(products.entryId, productId))
          : [];
        if (!product || product.status !== 'published')
          return { error: t('This product cannot be bought now.') };
        const variation =
          product.kind === 'variable' ? await findVariation(tx, product.entryId, chosen) : null;
        if (product.kind === 'variable' && !variation)
          return { error: t('This combination is not available.') };
        // «Any value» attributes: what the customer chose goes with the line (1.29.1).
        const open = variation
          ? await openAttributeChoices(tx, product.entryId, variation, chosen)
          : {};
        if (!open) return { error: t('This combination is not available.') };
        const item = {
          product: product.entryId,
          variation: variation?.id ?? null,
          quantity,
          ...(Object.keys(open).length ? { chosen: open } : {}),
        };
        const items = addItem(await loadCart(tx, token), item, product.soldIndividually);
        const priced = await priceFor(tx, items, request, 'items');
        const line = priced.lines.find((l) => l.key === itemKey(item));
        if (!line) return { error: t('This product cannot be bought now.') };
        await saveCart(tx, request.siteId, token, priced.items, request.user?.id ?? null);
        return { name: line.title, lowered: priced.lowered.includes(line.title) };
      });
      if ('error' in outcome)
        return {
          status: 303,
          headers: { location: withQuery(`${prefix}/cart`, { error: outcome.error! }) },
        };
      return {
        status: 303,
        cookies: [cookieOf(token)],
        headers: {
          location: outcome.lowered
            ? `${prefix}/cart`
            : withQuery(`${prefix}/cart`, { added: outcome.name }),
        },
      };
    },
  });

  ctx.routes.public({
    method: 'POST',
    path: '/cart/update',
    async handler(request) {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const prefix = prefixOf(request);
      const token = request.cookies[CART_COOKIE];
      if (token) {
        await ctx.db.transaction(request.siteId, async (tx) => {
          const remove = text(body, 'remove', 100);
          const items = (await loadCart(tx, token))
            .map((item) => {
              const raw = body[`qty_${itemKey(item)}`];
              const quantity = typeof raw === 'string' ? Math.floor(Number(raw)) : item.quantity;
              return {
                ...item,
                quantity: Number.isFinite(quantity) ? Math.min(quantity, 9999) : item.quantity,
              };
            })
            .filter((item) => item.quantity > 0 && itemKey(item) !== remove);
          const priced = await priceFor(tx, items, request, 'items');
          await saveCart(tx, request.siteId, token, priced.items, request.user?.id ?? null);
        });
      }
      return { status: 303, headers: { location: `${prefix}/cart?updated=1` } };
    },
  });

  /**
   * Changes an item's quantity (0 removes it) or removes it, with the cart
   * page's rules, and answers with the cart as JSON (`/cart/data`). Same-origin
   * requests only, as every public form. JSON or form bodies: `key`, `quantity`.
   */
  const changeItem = async (
    request: RouteRequest,
    change: (items: CartItem[], key: string, body: Record<string, unknown>) => CartItem[] | null,
  ): Promise<RouteResponse> => {
    const t = translator(request.locale);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const key = text(body, 'key', 100);
    const token = request.cookies[CART_COOKIE];
    const changed = token
      ? await ctx.db.transaction(request.siteId, async (tx) => {
          const next = change(await loadCart(tx, token), key, body);
          if (!next) return false;
          const priced = await priceFor(tx, next, request, 'items');
          await saveCart(tx, request.siteId, token, priced.items, request.user?.id ?? null);
          return true;
        })
      : false;
    if (!changed)
      return {
        status: 404,
        body: { error: t('This product is not in your cart.') },
        headers: { 'cache-control': 'private, no-store' },
      };
    return cartData({ ...request, query: {} });
  };

  ctx.routes.public({
    method: 'POST',
    path: '/cart/item',
    async handler(request) {
      const body = (request.body ?? {}) as Record<string, unknown>;
      if (readQuantity(body.quantity) === null) {
        const t = translator(request.locale);
        return {
          status: 400,
          body: { error: t('Enter a quantity.') },
          headers: { 'cache-control': 'private, no-store' },
        };
      }
      return changeItem(request, (items, key, b) =>
        setQuantity(items, key, readQuantity(b.quantity)!),
      );
    },
  });

  ctx.routes.public({
    method: 'POST',
    path: '/cart/item/remove',
    handler: (request) => changeItem(request, (items, key) => removeItem(items, key)),
  });

  // The cart's shipping box: where to, and the method chosen (kept for the checkout).
  ctx.routes.public({
    method: 'POST',
    path: '/cart/shipping',
    async handler(request) {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const before = shipOf(request);
      const country = text(body, 'country', 2).toUpperCase();
      const postcode = text(body, 'postcode', 20).trim();
      const rate = text(body, 'rate', 100);
      const value = [
        (COUNTRIES as readonly string[]).includes(country) ? country : before.country,
        /^[A-Za-z0-9 -]{0,20}$/.test(postcode) ? postcode : before.postcode,
        /^[\w:.-]{0,100}$/.test(rate) ? rate : before.rate,
      ].join('|');
      return {
        status: 303,
        cookies: [{ name: SHIP_COOKIE, value, maxAge: CART_DAYS * 86_400 }],
        headers: { location: `${prefixOf(request)}/cart` },
      };
    },
  });

  ctx.routes.public({
    method: 'POST',
    path: '/cart/coupon',
    async handler(request) {
      const t = translator(request.locale);
      const store = inLanguage(await settings(request.siteId), request.locale);
      const body = (request.body ?? {}) as Record<string, unknown>;
      const prefix = prefixOf(request);
      const token = request.cookies[CART_COOKIE] || newToken();
      const remove = text(body, 'remove', 60).toLowerCase();
      // As typed: a payment-credit add-on's codes may tell capitals apart (1.30).
      const typed = text(body, 'code', 60);
      const code = typed.toLowerCase();
      const back = (params: Record<string, string>) => ({
        status: 303,
        cookies: [cookieOf(token)],
        headers: { location: withQuery(`${prefix}/cart`, params) },
      });
      if (!remove && !code) return back({ error: t('Enter a coupon code.') });
      const userId = request.user?.id ?? null;
      const sameCode = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
      /**
       * Not a coupon of the shop's: the payment-credits add-on's code, e.g. a
       * gift card (1.30), when it says so; null leaves it to the coupons.
       */
      const asCredit = async (): Promise<{ error: string } | { credit: string } | null> => {
        const service = await paymentCredits(ctx, request.siteId);
        if (!service) return null;
        const checked = await service.check(request.siteId, {
          code: typed,
          ip: request.ip,
          currency: store.currency,
          locale: request.locale,
        });
        if (!checked) return null;
        if (!checked.ok) return { error: checked.message || t('This code cannot be used now.') };
        const credit = checked.code || typed;
        return ctx.db.transaction(request.siteId, async (tx) => {
          const credits = await loadCreditCodes(tx, token);
          if (credits.some((c) => sameCode(c, credit)))
            return { error: t('Code “{code}” is already applied.', { code: maskCode(credit) }) };
          await saveCreditCodes(tx, request.siteId, token, [...credits, credit], userId);
          return { credit };
        });
      };
      // The add-ons' line prices (some lines take no coupons), asked before the
      // transactions that use them (1.30).
      const prices = remove
        ? null
        : (
            await askAddOns(
              request,
              store,
              await ctx.db.transaction(request.siteId, (tx) => loadCart(tx, token)),
              [],
            )
          ).prices;
      /** Adds the coupon (or says why not) with the cart's prices now. */
      const applyCoupon = async (
        tx: PluginTransaction,
        codes: string[],
        row: typeof coupons.$inferSelect | undefined,
      ): Promise<{ error: string } | { applied: string }> => {
        // A coupon for individual use replaces the others (WooCommerce does the same).
        const next = row && couponOf(row).individualUse ? [code] : [...codes, code];
        const priced = await priceFor(tx, await loadCart(tx, token), request, prices ?? 'items');
        const quoted = await quote(tx, quoteSettings(store, t), {
          locale: request.locale,
          lines: priced.lines,
          codes: next,
          to: base(store),
          shipping: false,
        });
        const problem = quoted.rejected.find((r) => r.code === code);
        if (problem) return { error: couponMessage(t, code, problem.problem) };
        await saveCoupons(
          tx,
          request.siteId,
          token,
          next.filter((c) => !quoted.rejected.some((r) => r.code === c)),
          userId,
        );
        return { applied: code };
      };
      const outcome = await ctx.db.transaction(request.siteId, async (tx) => {
        const codes = await loadCoupons(tx, token);
        if (remove) {
          await saveCoupons(
            tx,
            request.siteId,
            token,
            codes.filter((c) => c !== remove),
            userId,
          );
          // A payment credit's code goes the same way (1.30).
          const credits = await loadCreditCodes(tx, token);
          if (credits.some((c) => sameCode(c, remove)))
            await saveCreditCodes(
              tx,
              request.siteId,
              token,
              credits.filter((c) => !sameCode(c, remove)),
              userId,
            );
          return { removed: true };
        }
        if (codes.includes(code)) return { error: couponMessage(t, code, 'already') };
        const [row] = await tx
          .select()
          .from(coupons)
          .where(and(eq(coupons.code, code), eq(coupons.enabled, true)));
        // No coupon with the code: perhaps a payment credit's, asked after this transaction.
        if (!row) return { notCoupon: true as const };
        return applyCoupon(tx, codes, row);
      });
      if ('notCoupon' in outcome) {
        const credit = await asCredit();
        if (credit && 'error' in credit) return back({ error: credit.error });
        // Only the code's last characters in the address (it may be kept in histories, logs).
        if (credit) return back({ credit: maskCode(credit.credit) });
        // Nobody knows the code: the coupons' own answer («does not exist»).
        const unknown = await ctx.db.transaction(request.siteId, async (tx) =>
          applyCoupon(tx, await loadCoupons(tx, token), undefined),
        );
        if ('error' in unknown) return back({ error: unknown.error! });
        return back({ coupon: unknown.applied! });
      }
      if ('error' in outcome) return back({ error: outcome.error! });
      if ('applied' in outcome) return back({ coupon: outcome.applied! });
      return back({ updated: '1' });
    },
  });

  // ---- Checkout ----------------------------------------------------------------------

  const readValues = (body: Record<string, unknown>): CheckoutValues => {
    const address = (prefix: string): Address => ({
      firstName: text(body, `${prefix}.firstName`, 100),
      lastName: text(body, `${prefix}.lastName`, 100),
      company: text(body, `${prefix}.company`, 150),
      address1: text(body, `${prefix}.address1`, 200),
      address2: text(body, `${prefix}.address2`, 200),
      city: text(body, `${prefix}.city`, 100),
      postcode: text(body, `${prefix}.postcode`, 20),
      province: text(body, `${prefix}.province`, 100),
      country: text(body, `${prefix}.country`, 2).toUpperCase() || 'IT',
      phone: text(body, `${prefix}.phone`, 30),
    });
    const invoice: Invoice = {
      taxCode: text(body, 'invoice.taxCode', 20).toUpperCase(),
      vatNumber: text(body, 'invoice.vatNumber', 20).toUpperCase(),
      sdi: text(body, 'invoice.sdi', 7).toUpperCase(),
      pec: text(body, 'invoice.pec', 200),
    };
    return {
      email: text(body, 'email', 200),
      billing: address('billing'),
      shipping: address('shipping'),
      differentShipping: text(body, 'differentShipping', 1) === '1',
      wantsInvoice: Object.values(invoice).some(Boolean),
      invoice,
      note: text(body, 'note', 2000),
      payment: text(body, 'payment', 40),
      rate: text(body, 'rate', 40),
      terms: text(body, 'terms', 1) === '1',
      digitalConsent: text(body, 'digitalConsent', 1) === '1',
      newsletter: text(body, NEWSLETTER_FIELD, 1) === '1',
    };
  };

  /** Where the order goes: the shipping address, or the billing one. */
  /** The street and city of where the order goes, for a tax service. */
  const addressLineOf = (values: CheckoutValues) => {
    const address = values.differentShipping ? values.shipping : values.billing;
    return { line1: address.address1, line2: address.address2, city: address.city };
  };

  const destinationOf = (values: CheckoutValues, store: StoreSettings): Destination => {
    const address = values.differentShipping ? values.shipping : values.billing;
    return {
      country: address.country || store.baseCountry,
      province: address.province,
      postcode: address.postcode,
    };
  };

  /** The checkout's markup for a request; `empty` when the cart is (the cart page instead). */
  const checkoutView = async (
    request: RouteRequest,
    values: CheckoutValues,
    errors: Record<string, string>,
    notice?: string,
  ) => {
    const t = translator(request.locale);
    const store = inLanguage(await settings(request.siteId), request.locale);
    const money = moneyFormatter(request.locale, store.currency);
    const cart = await currentCart(request, store, t, {
      to: destinationOf(values, store),
      address: addressLineOf(values),
      stage: 'checkout',
      shipping: true,
      rateId: values.rate,
      payment: values.payment,
    });
    const prefix = prefixOf(request);
    if (cart.lines.length === 0) return { empty: true as const, prefix };
    // Nothing to pay (1.26): no ways to pay; a surcharge of one chosen before is left out.
    const free = nothingToPay(cart.quote.totals, credited(cart.quote));
    if (free && cart.quote.totals.fees.length > 0)
      return checkoutView(request, { ...values, payment: '' }, errors, notice);
    // The tax service did not answer: said before the customer fills in everything.
    if (cart.quote.taxError && !notice) notice = cart.quote.taxError;
    // The site's bot protection, when a plugin gives one (e.g. Captcha).
    const challenge =
      (await ctx.forms
        ?.challenge({
          siteId: request.siteId,
          form: CHECKOUT_FORM,
          locale: request.locale,
          signedIn: request.user !== null,
        })
        .catch(() => '')) ?? '';
    // "Subscribe me to the newsletter", when the NewLetter plugin offers it.
    const newsletter = await newsletterCheckbox({
      siteId: request.siteId,
      locale: request.locale,
      source: 'shop',
    });
    // Stripe on the page (cards, and the express buttons), when the shop chose it.
    const script = ctx.assets.url(STRIPE_SCRIPT);
    const stripe = {
      element:
        !free && stripeOnPage(store.payments, store.ready)
          ? stripeElement(
              {
                key: store.payments.stripe.publishableKey,
                locale: stripeLocale(request.locale),
                currency: store.currency.toLowerCase(),
                // What the card pays: the total less the payment credits (1.30).
                amount: minorOfCents(cart.quote.due, store.currency),
              },
              script,
              t,
            )
          : '',
      express:
        !free && expressAt(store.payments, store.ready, 'checkout')
          ? expressElement({ url: `${prefix}/checkout/express`, place: 'checkout' }, script, t)
          : '',
    };
    return {
      empty: false as const,
      prefix,
      cookie: cart.cookie,
      status: Object.keys(errors).length || notice ? 422 : 200,
      title: t('Checkout'),
      html: checkoutPage({
        values: { ...values, rate: cart.quote.rate?.id ?? '' },
        errors,
        lines: cart.lines,
        totals: cart.quote.totals,
        coupons: couponViews(cart.quote),
        ...creditViews(cart.quote),
        needsShipping: cart.quote.needsShipping,
        shippingSetUp: cart.quote.shippingSetUp,
        rates: cart.quote.rates.map((r) => ({
          id: r.id,
          title: r.title,
          cost: r.cost,
          ...(r.note ? { note: r.note } : {}),
        })),
        rate: cart.quote.rate?.id ?? null,
        ...(request.user
          ? {}
          : {
              loginUrl: `${prefix}/account/login?redirect=${encodeURIComponent(`${prefix}/checkout`)}`,
            }),
        t,
        money,
        urls: await urlsFor(request, cart.lines),
        locale: request.locale,
        includeTax: store.pricesIncludeTax,
        payments: free
          ? []
          : payments(store, t, money, {
              needsShipping: cart.quote.needsShipping,
              rateId: cart.quote.rate?.id ?? null,
              ready: store.ready,
            }),
        ...(free ? { free: true } : {}),
        termsUrl: store.termsUrl,
        ...(store.checkoutNote ? { checkoutNote: store.checkoutNote } : {}),
        showSku: store.showSku === true,
        phoneRequired: store.phoneRequired,
        countries: await countriesOf(request.siteId, store.baseCountry),
        ...(notice ? { notice } : {}),
        ...(challenge ? { challenge } : {}),
        ...(newsletter ? { newsletter } : {}),
        ...(stripe.element || stripe.express ? { stripe } : {}),
      }),
    };
  };

  const renderCheckout = async (
    request: RouteRequest,
    values: CheckoutValues,
    errors: Record<string, string>,
    notice?: string,
  ): Promise<RouteResponse> => {
    const view = await checkoutView(request, values, errors, notice);
    if (view.empty) return { status: 303, headers: { location: `${view.prefix}/cart` } };
    return {
      ...(view.cookie ? { cookies: [cookieOf(view.cookie)] } : {}),
      status: view.status,
      page: { title: view.title, html: view.html },
    };
  };

  /** The checkout's first values: a customer with an account finds their latest addresses. */
  const initialValues = async (request: RouteRequest): Promise<CheckoutValues> => {
    const customer = request.user
      ? await ctx.db.transaction(request.siteId, (tx) => customerOf(tx, request.user!.id))
      : null;
    // A new customer starts from where the cart's shipping was worked out for.
    const ship = shipOf(request);
    const store = await settings(request.siteId);
    const billing = customer?.billing ?? {
      // The shop's own country (1.18.1), as WooCommerce's default customer location.
      ...emptyAddress(store.baseCountry),
      ...(ship.country ? { country: ship.country } : {}),
      ...(ship.postcode ? { postcode: ship.postcode } : {}),
    };
    const shipping = customer?.shipping ?? billing;
    const invoice = customer?.invoice ?? { taxCode: '', vatNumber: '', sdi: '', pec: '' };
    return {
      email: customer?.email ?? '',
      billing,
      shipping,
      differentShipping: JSON.stringify(shipping) !== JSON.stringify(billing),
      wantsInvoice: Object.values(invoice).some(Boolean),
      invoice,
      note: '',
      payment: '',
      rate: ship.rate,
      terms: false,
      digitalConsent: false,
    };
  };

  ctx.routes.public({
    method: 'GET',
    path: '/checkout',
    handler: async (request) => renderCheckout(request, await initialValues(request), {}),
  });

  /**
   * The checkout's markup for the checkout block (pages are cached, carts are
   * not): `{ empty, html, cartUrl, checkoutUrl }`; with an empty cart, the
   * cart page's markup. The form posts to the checkout page as usual.
   */
  ctx.routes.public({
    method: 'GET',
    path: '/checkout/data',
    async handler(request) {
      const view = await checkoutView(request, await initialValues(request), {});
      const urls = { cartUrl: `${view.prefix}/cart`, checkoutUrl: `${view.prefix}/checkout` };
      const headers = { 'cache-control': 'private, no-store' };
      if (view.empty) {
        const cart = await cartView(request);
        return { body: { empty: true, html: cart.html(), ...urls }, headers };
      }
      return {
        body: { empty: false, html: view.html, ...urls },
        headers,
        ...(view.cookie ? { cookies: [cookieOf(view.cookie)] } : {}),
      };
    },
  });

  /**
   * Places the order of the visitor's cart (or of the items of a "buy now"),
   * with the prices, coupons, shipping and taxes of now. The answers that are
   * not an order tell the customer what to look at again: `null` when
   * products changed.
   */
  const placeFrom = async (
    request: RouteRequest,
    store: StoreSettings,
    t: Translate,
    values: CheckoutValues,
    method: { id: PaymentId | typeof FREE_PAYMENT; title: string },
    source: { cart: string | undefined } | { items: CartItem[] },
  ) => {
    const billing = normalizeAddress(values.billing);
    const shipping = values.differentShipping ? normalizeAddress(values.shipping) : billing;
    const token = 'cart' in source ? source.cart : undefined;
    // What the cart holds, then the add-ons' answers (line prices, what the
    // credits can pay), outside any transaction of the shop's (1.30).
    const held = await ctx.db.transaction(request.siteId, async (tx) => ({
      items: 'items' in source ? source.items : await loadCart(tx, token),
      creditCodes: 'cart' in source ? await loadCreditCodes(tx, token) : [],
    }));
    const answers = await askAddOns(request, store, held.items, held.creditCodes);

    /** The cart priced and checked in a transaction: what to place, or why not. */
    const prepare = async (tx: PluginTransaction) => {
      const items = 'items' in source ? source.items : await loadCart(tx, token);
      const priced = await priceFor(tx, items, request, answers.prices);
      // Prices or stock changed since the page was shown (or lines the add-ons were
      // not asked about, 1.30): the customer looks again.
      if (
        priced.lines.length === 0 ||
        priced.dropped.length ||
        priced.lowered.length ||
        priced.stale.length
      ) {
        if (token)
          await saveCart(tx, request.siteId, token, priced.items, request.user?.id ?? null);
        return null;
      }
      const quoted = await quote(tx, quoteSettings(store, t, request.siteId, answers), {
        locale: request.locale,
        lines: priced.lines,
        codes: 'cart' in source ? await loadCoupons(tx, token) : [],
        creditCodes: 'cart' in source ? await loadCreditCodes(tx, token) : [],
        to: destinationOf(values, store),
        address: addressLineOf(values),
        stage: 'checkout',
        shipping: true,
        rateId: values.rate,
        payment: method.id,
        customer: { email: values.email, userId: request.user?.id ?? null },
      });
      // The tax service did not answer: no order with taxes missing.
      if (quoted.taxError)
        return {
          problem:
            quoted.taxError ||
            t('The taxes of this order could not be worked out: please try again in a moment.'),
        };
      const rejected = quoted.rejected[0];
      if (rejected) return { problem: couponMessage(t, rejected.code, rejected.problem) };
      // A payment credit the add-on refuses now (used up, expired…): the customer is told.
      const refused = quoted.creditsRejected[0];
      if (refused) return { problem: refused.message };
      // Nothing to pay (a 100% coupon, 1.26, or payment credits covering it all, 1.30):
      // no way to pay, no gateway, paid now.
      const free = quoted.due <= 0;
      if (!free && method.id === FREE_PAYMENT) return { problem: t('Choose a way to pay.') };
      const allowed = availablePayments(store.payments, {
        needsShipping: quoted.needsShipping,
        rateId: quoted.rate?.id ?? null,
        ready: store.ready,
      });
      if (!free && !allowed.includes(method.id as PaymentId))
        return {
          problem: t('This way to pay is not available for this order: choose another.'),
        };
      // The rates depend on the address: a rate not offered for it is chosen again.
      if (quoted.shippingSetUp && quoted.rate?.id !== values.rate)
        return { rate: quoted.rates.length ? 'Choose a shipping method.' : 'No shipping' };
      return { priced, quoted };
    };
    const isReady = (
      prepared: Awaited<ReturnType<typeof prepare>>,
    ): prepared is { priced: Awaited<ReturnType<typeof priceFor>>; quoted: Quote } =>
      prepared !== null && 'quoted' in prepared;

    // Payment credits (1.30): checked first in a transaction that saves no order, then
    // spent by the add-on outside any transaction, then the order is placed in its own;
    // when it is not placed after all, the add-on gives them back (`placeWithCredits`).
    let plan: Parameters<typeof placeWithCredits>[2] = null;
    if (held.creditCodes.length) {
      const first = await ctx.db.transaction(request.siteId, (tx) => prepare(tx));
      if (!isReady(first)) return first;
      const spending = first.quoted.credits.filter((c) => c.amount > 0);
      if (spending.length)
        plan = {
          credits: spending,
          // The order's number now, for the add-on's records: an order that then
          // fails leaves a gap in the numbers, which is acceptable.
          number: await ctx.db.transaction(request.siteId, (tx) =>
            nextOrderNumber(tx, request.siteId),
          ),
          email: values.email.toLowerCase(),
          currency: store.currency,
          locale: request.locale,
        };
    }
    const creditService = plan ? await paymentCredits(ctx, request.siteId) : null;
    try {
      return await placeWithCredits(
        creditService,
        request.siteId,
        plan,
        (orderId) =>
          ctx.db.transaction(request.siteId, async (tx) => {
            const ready = await prepare(tx);
            if (!isReady(ready)) return ready;
            const { priced, quoted } = ready;
            // The credits are those spent; else the customer looks again (they are given back).
            if (!sameCredits(quoted.credits, plan?.credits ?? []))
              return {
                problem: t(
                  'The credit of a code could not be used: check your cart and try again.',
                ),
              };
            const order = await placeOrder(tx, request.siteId, {
              id: orderId,
              ...(plan ? { number: plan.number, credits: plan.credits } : {}),
              locale: request.locale,
              currency: store.currency,
              pricesIncludeTax: store.pricesIncludeTax,
              lines: priced.lines,
              totals: quoted.totals,
              shippingRate: quoted.rate ? { id: quoted.rate.id, title: quoted.rate.title } : null,
              coupons: quoted.coupons.map((c) => ({
                id: c.coupon.id,
                code: c.coupon.code,
                discount: c.discount,
              })),
              email: values.email.toLowerCase(),
              billing,
              shipping,
              invoice: values.wantsInvoice ? values.invoice : null,
              customerNote: values.note,
              customerId: request.user?.id ?? null,
              ...placedPayment(
                { total: quoted.totals.total, due: quoted.due },
                method,
                priced.lines,
                t,
              ),
              ip: request.ip,
              userAgent: request.headers['user-agent'] ?? '',
              ...(request.referrals ? { referrals: request.referrals } : {}),
            });
            if ('cart' in source) {
              await saveCart(tx, request.siteId, token!, [], request.user?.id ?? null);
              await saveCoupons(tx, request.siteId, token!, [], request.user?.id ?? null);
              await saveCreditCodes(tx, request.siteId, token!, [], request.user?.id ?? null);
            }
            if (request.user)
              await saveCustomer(tx, request.siteId, request.user.id, {
                email: values.email.toLowerCase(),
                billing,
                shipping,
                invoice: values.wantsInvoice ? values.invoice : null,
              });
            return { order, products: priced.lines.map((l) => l.productId) };
          }),
        (result) => result !== null && 'order' in result,
      );
    } catch (error) {
      if (error instanceof CreditRedeemError)
        return {
          problem:
            error.message ||
            t('The credit of a code could not be used: check your cart and try again.'),
        };
      throw error;
    }
  };

  /** After an order is placed: stock pages, emails, hooks, conversions, newsletter. */
  /**
   * What follows a placed order (emails, add-ons' hooks such as Store's
   * licenses, conversions, newsletter), waited for at most AFTER_PLACED_WAIT_MS
   * (1.26.1): a slow mail server must not run the checkout past the route's
   * time limit (5 s) and show the customer an error for an order that went
   * through. What is left finishes in the background.
   */
  const afterPlaced = async (
    request: RouteRequest,
    values: CheckoutValues,
    placed: { order: OrderRow; products: string[] },
  ) => {
    await ctx.cache.invalidate(request.siteId, productTags(placed.products));
    const work = afterPlacedWork(request, values, placed).catch((error: unknown) =>
      ctx.log.error('What follows an order did not complete', {
        order: placed.order.number,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, AFTER_PLACED_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
  };

  const afterPlacedWork = async (
    request: RouteRequest,
    values: CheckoutValues,
    placed: { order: OrderRow; products: string[] },
  ) => {
    try {
      await onPlaced(request.siteId, placed.order.id, request.origin);
    } catch (error) {
      ctx.log.error('The emails of an order could not be sent', {
        order: placed.order.number,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await ctx.hooks.emit(
      'shop.order.created',
      { orderId: placed.order.id, number: placed.order.number },
      { siteId: request.siteId },
    );
    // A free order is paid when placed (1.26): add-ons hear it as an order paid online
    // (Store makes its licenses, Invoices its invoice).
    if (placed.order.paymentMethod === FREE_PAYMENT)
      await ctx.hooks.emit(
        'shop.order.status',
        {
          orderId: placed.order.id,
          number: placed.order.number,
          from: 'pending',
          to: placed.order.status,
        },
        { siteId: request.siteId },
      );
    // Cash on delivery is paid at once: a conversion (plugin API 1.58).
    await conversions(ctx).changed(request.siteId, placed.order.id, null, placed.order.status);
    // The customer ticked "Subscribe me to the newsletter" (opt-in, never by default).
    if (values.newsletter)
      await newsletterSubscribe({
        siteId: request.siteId,
        source: 'shop',
        email: values.email.toLowerCase(),
        ...(values.billing.firstName ? { firstName: values.billing.firstName } : {}),
        ...(values.billing.lastName ? { lastName: values.billing.lastName } : {}),
        locale: request.locale,
        ip: request.ip,
      });
  };

  /**
   * The checkout posted by the Payment Element's script (`stripeOnPage=1`):
   * the same answers as JSON. The page again becomes its markup (`html`),
   * a redirect its address (`redirect`); a placed order the PaymentIntent
   * to confirm (`clientSecret`, `returnUrl`).
   */
  const asJson = (response: RouteResponse): RouteResponse => {
    const headers = { 'cache-control': 'private, no-store' };
    const cookies = response.cookies ? { cookies: response.cookies } : {};
    if (response.page)
      return { status: 200, headers, ...cookies, body: { html: response.page.html } };
    if (response.status === 303)
      return { status: 200, headers, ...cookies, body: { redirect: response.headers?.location } };
    return response;
  };

  const checkout = async (request: RouteRequest): Promise<RouteResponse> => {
    const t = translator(request.locale);
    const store = inLanguage(await settings(request.siteId), request.locale);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const values = readValues(body);
    const onPage = text(body, 'stripeOnPage', 1) === '1';
    // "Update shipping and totals": the page again with the new address.
    if (text(body, 'refresh', 1) === '1') return renderCheckout(request, values, {});
    const errors: Record<string, string> = {};
    if (!EMAIL_RE.test(values.email)) errors.email = 'Not a valid email address';
    for (const [key, message] of Object.entries(
      checkAddress(values.billing, { phoneRequired: store.phoneRequired }),
    ))
      errors[`billing.${key}`] = message!;
    if (values.differentShipping)
      for (const [key, message] of Object.entries(
        checkAddress(values.shipping, { phoneRequired: false }),
      ))
        errors[`shipping.${key}`] = message!;
    for (const [key, message] of Object.entries(checkInvoice(values.invoice)))
      errors[`invoice.${key}`] = message!;
    // The cart as it is now, shipping included: whether there is anything to pay (1.26).
    const cart = await currentCart(request, store, t, {
      to: destinationOf(values, store),
      shipping: true,
      rateId: values.rate,
      payment: FREE_PAYMENT,
    });
    const free = cart.lines.length > 0 && nothingToPay(cart.quote.totals, credited(cart.quote));
    // Switched on now; whether it suits this cart is checked with its shipping, below.
    const enabled = store.payments.order.filter((id) => store.payments[id].enabled);
    const chosen =
      enabled.find((id) => id === values.payment) ??
      (enabled.length === 1 ? enabled[0] : undefined);
    const method = free
      ? { id: FREE_PAYMENT, title: t('No payment needed') }
      : chosen
        ? { id: chosen, title: paymentTitle(store, chosen, t) }
        : undefined;
    if (!method) errors.payment = 'Choose a way to pay.';
    if (store.termsUrl && !values.terms) errors.terms = 'Accept the terms to place the order.';
    // Digital products only, in the EU: the customer asks for them now, losing the withdrawal (1.25).
    if (!values.digitalConsent && EU_COUNTRIES.has(store.baseCountry)) {
      const { lines } = cart;
      if (lines.length > 0 && lines.every((line) => line.virtual))
        errors.digitalConsent = 'Confirm that you want the digital products now.';
    }
    if (Object.keys(errors).length > 0)
      return renderCheckout(request, values, errors, t('Please correct the fields marked below.'));

    // The site's bot protection (Captcha plugin), when there is one.
    const verdict = await ctx.forms?.verify({
      siteId: request.siteId,
      form: CHECKOUT_FORM,
      locale: request.locale,
      fields: body,
      ip: request.ip,
      host: (request.headers.host ?? '').replace(/:\d+$/, ''),
      signedIn: request.user !== null,
    });
    if (verdict && !verdict.ok)
      return renderCheckout(
        request,
        values,
        {},
        verdict.message ?? t('The spam check did not pass: please try again.'),
      );

    const prefix = prefixOf(request);
    try {
      const placed = await placeFrom(request, store, t, values, method!, {
        cart: request.cookies[CART_COOKIE],
      });
      if (placed && 'problem' in placed) return renderCheckout(request, values, {}, placed.problem);
      if (placed && 'rate' in placed)
        return renderCheckout(
          request,
          values,
          placed.rate === 'No shipping' ? {} : { rate: placed.rate! },
          placed.rate === 'No shipping'
            ? t('We do not ship to this address: check it, or write to us.')
            : t('Please choose how to ship your order.'),
        );
      if (!placed)
        return {
          status: 303,
          headers: {
            location: withQuery(`${prefix}/cart`, {
              error: t('Some products changed: check your cart.'),
            }),
          },
        };
      await afterPlaced(request, values, placed);
      // Online payments: on to the provider's page, or the card in the Payment Element.
      if (placed.order.status === 'pending' && online) {
        const pay = `${prefix}/checkout/pay/${placed.order.number}?key=${encodeURIComponent(placed.order.key)}`;
        try {
          if (onPage && placed.order.paymentMethod === 'stripe' && online.intent) {
            const intent = await online.intent(
              request.siteId,
              request.origin,
              prefix,
              placed.order,
            );
            return { headers: { 'cache-control': 'private, no-store' }, body: intent };
          }
          const url = await online.start(request.siteId, request.origin, prefix, placed.order);
          return { status: 303, headers: { location: url } };
        } catch (error) {
          ctx.log.error('An online payment could not start', {
            order: placed.order.number,
            error: error instanceof Error ? error.message : String(error),
          });
          return { status: 303, headers: { location: `${pay}&error=1` } };
        }
      }
      return {
        status: 303,
        headers: {
          location: `${prefix}/order-received/${placed.order.number}?key=${placed.order.key}`,
        },
      };
    } catch (error) {
      if (error instanceof CouponError)
        return renderCheckout(request, values, {}, couponMessage(t, error.code, 'used_up'));
      if (error instanceof StockError)
        return {
          status: 303,
          headers: {
            location: withQuery(`${prefix}/cart`, {
              error: t('Sorry, “{name}” is not available in that quantity any more.', {
                name: error.productName,
              }),
            }),
          },
        };
      throw error;
    }
  };

  ctx.routes.public({
    method: 'POST',
    path: '/checkout',
    async handler(request) {
      const response = await checkout(request);
      const body = (request.body ?? {}) as Record<string, unknown>;
      return text(body, 'stripeOnPage', 1) === '1' ? asJson(response) : response;
    },
  });

  // Apple Pay, Google Pay and Link: orders placed from the wallet's sheet.
  if (online?.intent)
    registerExpress(ctx, {
      settings: async (siteId, locale) => inLanguage(await settings(siteId), locale),
      quoteSettings,
      ask: askAddOns,
      destination: base,
      placeFrom,
      afterPlaced,
      intent: online.intent,
    });

  ctx.routes.public({
    method: 'GET',
    path: '/order-received/:number',
    async handler(request) {
      const t = translator(request.locale);
      const number = Number(request.params.number);
      const found = Number.isSafeInteger(number)
        ? await ctx.db.transaction(request.siteId, (tx) => orderByNumber(tx, number))
        : null;
      // The key in the address proves it is the customer's order.
      if (!found || found.order.key !== request.query.key)
        return {
          status: 404,
          page: { title: t('Order received'), html: `<p>${t('This order does not exist.')}</p>` },
        };
      const store = inLanguage(await settings(request.siteId), request.locale);
      // Add-ons' sections (e.g. license keys), shop.order-sections (1.23).
      const sections = await orderSections(ctx, request.siteId, {
        orderId: found.order.id,
        place: 'page',
        locale: found.order.locale,
      });
      return {
        page: {
          title: t('Order received'),
          html:
            sectionsHtml(sections, escape) +
            receivedPage({
              order: found.order,
              items: found.items,
              t: translator(found.order.locale),
              locale: found.order.locale,
              payment: paymentInstructions(store, found.order),
              ...(['pending', 'failed'].includes(found.order.status) &&
              ['stripe', 'paypal'].includes(found.order.paymentMethod)
                ? {
                    unpaid: {
                      payUrl: `${prefixOf(request)}/checkout/pay/${found.order.number}?key=${encodeURIComponent(found.order.key)}`,
                    },
                  }
                : {}),
            }),
        },
      };
    },
  });
}
