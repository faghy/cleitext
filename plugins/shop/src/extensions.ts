/**
 * Cleishop's extension points (plugin API 1.73): what add-ons give to
 * Cleishop's own emails and pages. Each one is optional, and a failing
 * add-on never stops an email or a page: it is left out and logged.
 *
 * - `shop.email-attachments`: `attachments(siteId, { orderId, email })` →
 *   files attached to an order email (e.g. the invoice in PDF).
 * - `shop.order-documents`: `documents(siteId, { orderId, audience })` →
 *   links shown with the order, to the customer (`customer`, in their
 *   account) or in the admin (`admin`), e.g. «Invoice (PDF)».
 * - `shop.order-sections` (1.23): `sections(siteId, { orderId, place, email, locale })`
 *   → sections shown to the customer with the order: in its emails (`email`,
 *   with the email's id), on the order-received page (`page`) and in their
 *   account (`account`), e.g. the license keys bought. Each section has a
 *   title, HTML (inline styles, for emails) and the same as plain text.
 * - `shop.payment-credits` (1.30): codes that pay for an order, e.g. gift
 *   cards; see `PaymentCreditsService` below. Not discounts: the order's
 *   taxes and total stay as they are, the credits pay part or all of it.
 * - `shop.line-prices` (1.30): the unit price of cart lines a plugin's link
 *   put there with a `ref` (e.g. a gift card of the amount chosen); see
 *   `LinePricesService` below.
 */
import type { MailAttachment, PluginContext } from '@cleitext/plugin-sdk';

export interface OrderDocument {
  label: string;
  url: string;
}

export async function emailAttachments(
  ctx: PluginContext,
  siteId: string,
  input: { orderId: string; email: string },
): Promise<MailAttachment[]> {
  const out: MailAttachment[] = [];
  for (const { plugin, service } of (await ctx.services?.all(siteId, 'shop.email-attachments')) ??
    []) {
    try {
      const files =
        (await (
          service.attachments as (s: string, i: typeof input) => Promise<MailAttachment[] | null>
        )(siteId, input)) ?? [];
      out.push(...files.filter((f) => f && typeof f.filename === 'string'));
    } catch (error) {
      ctx.log.warn(`shop.email-attachments of ${plugin}: ${String(error)}`);
    }
  }
  return out.slice(0, 10);
}

export interface OrderSection {
  title: string;
  html: string;
  text: string;
}

export async function orderSections(
  ctx: PluginContext,
  siteId: string,
  input: {
    orderId: string;
    place: 'email' | 'page' | 'account';
    email?: string;
    locale: string;
  },
): Promise<OrderSection[]> {
  const out: OrderSection[] = [];
  for (const { plugin, service } of (await ctx.services?.all(siteId, 'shop.order-sections')) ??
    []) {
    try {
      const sections =
        (await (service.sections as (s: string, i: typeof input) => Promise<OrderSection[] | null>)(
          siteId,
          input,
        )) ?? [];
      out.push(
        ...sections.filter(
          (s) =>
            s &&
            typeof s.title === 'string' &&
            typeof s.html === 'string' &&
            typeof s.text === 'string',
        ),
      );
    } catch (error) {
      ctx.log.warn(`shop.order-sections of ${plugin}: ${String(error)}`);
    }
  }
  return out.slice(0, 10);
}

/** Sections as HTML for the pages (the add-on's own markup, under a heading). */
export const sectionsHtml = (sections: OrderSection[], escape: (s: string) => string) =>
  sections
    .map(
      (s) => `<section class="shop-order-section"><h2>${escape(s.title)}</h2>${s.html}</section>`,
    )
    .join('');

export async function orderDocuments(
  ctx: PluginContext,
  siteId: string,
  input: { orderId: string; audience: 'customer' | 'admin' },
): Promise<OrderDocument[]> {
  const out: OrderDocument[] = [];
  for (const { service } of (await ctx.services?.all(siteId, 'shop.order-documents')) ?? []) {
    try {
      const links =
        (await (
          service.documents as (s: string, i: typeof input) => Promise<OrderDocument[] | null>
        )(siteId, input)) ?? [];
      out.push(
        ...links.filter(
          (l) =>
            l &&
            typeof l.label === 'string' &&
            typeof l.url === 'string' &&
            /^(\/|https?:\/\/)/.test(l.url),
        ),
      );
    } catch {
      // A failing add-on leaves its links out.
    }
  }
  return out;
}

/**
 * `shop.taxes` (1.16): a service that works out the taxes of a cart or an
 * order instead of the shop's rates, e.g. AvaTax. `quote` answers null when
 * it does not handle the address (the rates apply), and throws when it
 * cannot answer now: the checkout then refuses the order, it never charges
 * no tax by mistake.
 */
export interface TaxRequest {
  /** `cart` (an estimate), `checkout` (what the order will charge). */
  stage: 'cart' | 'checkout';
  /** The customer's language, for the messages a service throws. */
  locale: string;
  currency: string;
  /** Amounts below include the tax (prices entered with taxes). */
  pricesIncludeTax: boolean;
  /** Where it goes; the cart may know only the country and postcode. */
  address: {
    line1: string;
    line2: string;
    city: string;
    region: string;
    postcode: string;
    country: string;
  };
  customer: { email: string; userId: string | null } | null;
  /** Amounts in cents, after the discounts, as entered. */
  lines: {
    key: string;
    productId: string;
    sku: string;
    name: string;
    quantity: number;
    amount: number;
    taxable: boolean;
    taxClass: string;
  }[];
  shipping: { amount: number; method: string } | null;
  fees: { name: string; amount: number }[];
}

export interface TaxAnswer {
  /** Tax in cents by line key. */
  lines: Record<string, number>;
  shipping: number;
  fees: number[];
  /** By jurisdiction, for the receipt and the order. */
  summary: { label: string; rate: number; amount: number }[];
}

export type TaxQuote = (siteId: string, request: TaxRequest) => Promise<TaxAnswer | null>;

/** The tax service of the site, when an add-on gives one. */
export async function taxService(ctx: PluginContext, siteId: string): Promise<TaxQuote | null> {
  for (const { plugin, service } of (await ctx.services?.all(siteId, 'shop.taxes')) ?? []) {
    if (typeof service.quote !== 'function') continue;
    const quote = service.quote as TaxQuote;
    return async (s, request) => {
      try {
        return await quote(s, request);
      } catch (error) {
        ctx.log.warn(`shop.taxes of ${plugin}: ${String(error)}`);
        // The service's own message (written for the customer), without the call's name.
        const message = (error instanceof Error ? error.message : String(error)).replace(
          /^[\w.-]+\.\w+:\s*/,
          '',
        );
        throw new TaxServiceError(message);
      }
    };
  }
  return null;
}

/** The tax service could not answer: no order is placed without its taxes. */
export class TaxServiceError extends Error {}

// ---- Payment credits (1.30) --------------------------------------------------------

/** What `check` answers for a code of the add-on's (amounts in cents). */
export type CreditCheck =
  { ok: true; code: string; label: string; balance: number } | { ok: false; message: string };

/**
 * What a code can pay at most (its usable balance), in cents: Cleishop
 * caps it to the order. `shipping: false` when the code may not pay the
 * shipping; `message` with 0 drops the code from the cart.
 */
export interface CreditQuote {
  code: string;
  label: string;
  amount: number;
  message?: string;
  shipping?: boolean;
}

/**
 * `shop.payment-credits` (1.30): an add-on whose codes pay for orders, e.g.
 * gift cards. The cart's coupon field asks it when no coupon has the code.
 * Amounts are in cents. The first add-on that gives one is used.
 *
 * - `check` answers null for a code that is not the add-on's; else whether
 *   it can be used, with a message in the customer's language when it cannot
 *   (expired, used up, blocked, too many attempts…).
 * - `quote` says the most each code can pay (`CreditQuote`); Cleishop pays
 *   with them one after the other, up to the total less the lines credits
 *   may not pay (and less the shipping for codes that may not pay it).
 * - `redeem` spends the amounts for an order, all or nothing; it throws when
 *   a balance is no longer enough, and the checkout refuses the order.
 * - `release` undoes a `redeem` when the order could not be saved after it.
 *
 * Giving the credit back when an order is cancelled, fails or is refunded is
 * the add-on's job: it hears `shop.order.status` and `shop.order.refunded`.
 *
 * Cleishop never calls these (nor `shop.line-prices`) while one of its own
 * transactions is open: the add-on may use its database freely.
 */
export interface PaymentCreditsService {
  check(
    siteId: string,
    input: { code: string; ip: string; currency: string; locale: string },
  ): Promise<CreditCheck | null>;
  quote(
    siteId: string,
    input: { codes: string[]; currency: string; locale: string },
  ): Promise<CreditQuote[]>;
  redeem(
    siteId: string,
    input: {
      orderId: string;
      number: number;
      email: string;
      currency: string;
      /** The customer's language (1.30): for the message thrown. */
      locale: string;
      credits: { code: string; amount: number }[];
    },
  ): Promise<void>;
  release(siteId: string, input: { orderId: string }): Promise<void>;
}

/** The add-on could not spend the credits: the checkout says so with this message. */
export class CreditRedeemError extends Error {}

/**
 * The site's payment-credits add-on, wrapped: a failing add-on is no credits
 * (`check` null, `quote` none) and never breaks a cart; `redeem` throws a
 * `CreditRedeemError` with the add-on's message for the customer.
 */
export async function paymentCredits(
  ctx: PluginContext,
  siteId: string,
): Promise<PaymentCreditsService | null> {
  for (const { plugin, service } of (await ctx.services?.all(siteId, 'shop.payment-credits')) ??
    []) {
    const found = service as Partial<PaymentCreditsService>;
    if (
      typeof found.check !== 'function' ||
      typeof found.quote !== 'function' ||
      typeof found.redeem !== 'function' ||
      typeof found.release !== 'function'
    )
      continue;
    const warn = (call: string, error: unknown) =>
      ctx.log.warn(`shop.payment-credits ${call} of ${plugin}: ${String(error)}`);
    return {
      async check(s, input) {
        try {
          const answer = await found.check!(s, input);
          if (!answer || typeof answer !== 'object') return null;
          if (answer.ok === true)
            return {
              ok: true,
              code: String(answer.code || input.code).slice(0, 100),
              label: String(answer.label ?? '').slice(0, 100),
              balance: Math.max(0, Math.round(Number(answer.balance) || 0)),
            };
          return { ok: false, message: String(answer.message ?? '').slice(0, 300) };
        } catch (error) {
          warn('check', error);
          return null;
        }
      },
      async quote(s, input) {
        try {
          const answer = await found.quote!(s, input);
          return Array.isArray(answer) ? answer : [];
        } catch (error) {
          warn('quote', error);
          return [];
        }
      },
      async redeem(s, input) {
        try {
          await found.redeem!(s, input);
        } catch (error) {
          warn('redeem', error);
          throw new CreditRedeemError(
            (error instanceof Error ? error.message : String(error)).replace(
              /^[\w.-]+\.\w+:\s*/,
              '',
            ),
          );
        }
      },
      async release(s, input) {
        try {
          await found.release!(s, input);
        } catch (error) {
          warn('release', error);
        }
      },
    };
  }
  return null;
}

// ---- Line prices (1.30) ------------------------------------------------------------

/** A cart line a plugin's link put there with a `ref`, as `shop.line-prices` is asked. */
export interface LinePriceRequest {
  key: string;
  productId: string;
  variationId: string | null;
  ref: string;
  quantity: number;
}

/**
 * What an add-on says of one of those lines: its unit price in cents, as
 * prices are entered (with the tax when the shop's prices include it);
 * `noCoupons`: coupons do not discount it; `noCredits`: payment credits do
 * not pay it (a gift card is not bought with a gift card); `name` instead of
 * the product's.
 */
export interface LinePrice {
  price?: number;
  noCoupons?: boolean;
  noCredits?: boolean;
  name?: string;
}

/**
 * `shop.line-prices` (1.30): `prices(siteId, { lines, currency, locale })`
 * → `{ [key]: LinePrice }`. Asked for every line, only when an add-on gives
 * the service; a `price` counts only for lines with a `ref` (an add-on's own
 * line), the marks (`noCoupons`, `noCredits`) for any line. The first add-on that answers for a
 * line decides it; a failing add-on leaves the lines as they are.
 */
export type LinePricer = (lines: LinePriceRequest[]) => Promise<Record<string, LinePrice>>;

/**
 * The site's line pricer, or null when no add-on gives `shop.line-prices`.
 * Looked up and called outside the shop's transactions (see
 * `prefetchLinePrices` in cart.ts), its answers then used inside them.
 */
export async function linePricer(
  ctx: PluginContext,
  siteId: string,
  input: { currency: string; locale: string },
): Promise<LinePricer | null> {
  const services = ((await ctx.services?.all(siteId, 'shop.line-prices')) ?? []).filter(
    ({ service }) => typeof service.prices === 'function',
  );
  if (!services.length) return null;
  return async (lines) => {
    const out: Record<string, LinePrice> = {};
    if (!lines.length) return out;
    for (const { plugin, service } of services) {
      try {
        const answer =
          (await (
            service.prices as (
              s: string,
              i: { lines: LinePriceRequest[]; currency: string; locale: string },
            ) => Promise<Record<string, LinePrice> | null>
          )(siteId, { lines, currency: input.currency, locale: input.locale })) ?? {};
        for (const line of lines) {
          const found = answer[line.key];
          if (!found || typeof found !== 'object' || out[line.key]) continue;
          const price = Number(found.price);
          out[line.key] = {
            ...(found.price !== undefined && Number.isInteger(price) && price >= 0
              ? { price }
              : {}),
            ...(found.noCoupons ? { noCoupons: true } : {}),
            ...(found.noCredits ? { noCredits: true } : {}),
            ...(typeof found.name === 'string' && found.name.trim()
              ? { name: found.name.trim().slice(0, 200) }
              : {}),
          };
        }
      } catch (error) {
        ctx.log.warn(`shop.line-prices of ${plugin}: ${String(error)}`);
      }
    }
    return out;
  };
}
