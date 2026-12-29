import type { PluginTransaction } from '@cleitext/plugin-sdk';
import { textIn } from './texts';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { CartLine } from './cart';
import {
  applyCoupons,
  couponProblem,
  type Coupon,
  type CouponLine,
  type CouponProblem,
} from './coupons';
import {
  couponUses,
  coupons as couponsTable,
  shippingMethods,
  shippingZones,
  taxRates,
  type CouponRow,
} from './schema';
import { rateFor, zoneFor, type Destination, type Rate } from './shipping';
import { ratesFor, type TaxRateInput } from './taxes';
import { TaxServiceError, type CreditQuote, type TaxQuote, type TaxRequest } from './extensions';
import { creditsOf, type AppliedCredit } from './payment-credits';
import { computeTotals, type TaxOverride, type Totals, type TotalsInput } from './totals';

/**
 * A cart priced in full: coupons checked and applied, the shipping rates for
 * the address, taxes for it, the cash-on-delivery fee. The cart page, the
 * checkout and the order all use it, so they agree to the cent.
 */

export interface QuoteSettings {
  pricesIncludeTax: boolean;
  taxesEnabled: boolean;
  /** Cash on delivery: its fee as entered, when the customer pays that way. */
  cod: {
    enabled: boolean;
    fee: string;
    title: string;
    taxable: boolean;
    /** Shipping methods it is offered with (empty: all), and for virtual-only carts. */
    shippingMethods: string[];
    virtual: boolean;
  };
  /** A tax service (`shop.taxes`, 1.16) working out the taxes instead of the rates. */
  taxService?: { find: () => Promise<TaxQuote | null>; siteId: string; currency: string } | null;
  /**
   * What the payment-credits add-on (`shop.payment-credits`, 1.30) said the
   * cart's codes can pay at most, asked before the transaction: the quote
   * never calls an add-on that may use its own database.
   */
  credits?: { answers: CreditQuote[] } | null;
}

export interface QuoteInput {
  lines: CartLine[];
  codes: string[];
  /** Where it goes (taxes depend on it): the shop's country until the customer says. */
  to: Destination;
  /** Price the shipping rates: at checkout, not on the cart page. */
  shipping: boolean;
  rateId?: string;
  payment?: string;
  /** Known at checkout: for the coupons' email and per-customer limits. */
  customer?: { email: string; userId: string | null };
  now?: Date;
  /** The customer's language: names of shipping methods and taxes are shown in it. */
  locale?: string;
  /** The full address, at checkout (a tax service needs the street and city). */
  address?: { line1: string; line2: string; city: string };
  /** At checkout the taxes are what the order charges; elsewhere an estimate. */
  stage?: 'cart' | 'checkout';
  /** Payment-credit codes on the cart (1.30), e.g. gift cards. */
  creditCodes?: string[];
}

export interface Quote {
  totals: Totals;
  needsShipping: boolean;
  /** The shop has shipping methods: without any, nothing is charged nor chosen. */
  shippingSetUp: boolean;
  /** The rates for the address (none without one). */
  rates: Rate[];
  rate: Rate | null;
  coupons: { coupon: Coupon; discount: number }[];
  rejected: { code: string; problem: CouponProblem | 'unknown' }[];
  /** The tax service could not answer (1.16): no order without its taxes. */
  taxError?: string;
  /**
   * What payment credits pay of the total (1.30), in cents: not discounts,
   * the totals and taxes above are the same with or without them.
   */
  credits: AppliedCredit[];
  /** Codes the add-on refused now, with its message: dropped from the cart. */
  creditsRejected: { code: string; message: string }[];
  /** What is left to pay: the total less the credits, never below 0. */
  due: number;
}

/**
 * The countries the shop ships to (1.18.1): those of the zones with an
 * enabled method, the shop's own country first; null when it ships
 * everywhere ("everywhere else" has a method) or shipping is not set up.
 */
export async function shippingCountries(tx: PluginTransaction): Promise<string[] | null> {
  const methods = await tx
    .select({ zoneId: shippingMethods.zoneId })
    .from(shippingMethods)
    .where(eq(shippingMethods.enabled, true));
  if (!methods.length || methods.some((m) => m.zoneId === null)) return null;
  const used = new Set(methods.map((m) => m.zoneId));
  const zones = await tx.select().from(shippingZones);
  const countries = new Set(
    zones.filter((z) => used.has(z.id)).flatMap((z) => z.regions.map((r) => r.country)),
  );
  return countries.size ? [...countries] : null;
}

export function couponOf(row: CouponRow): Coupon {
  const settings = row.settings as Partial<Coupon>;
  return {
    description: '',
    freeShipping: false,
    minSpend: '',
    maxSpend: '',
    individualUse: false,
    excludeSaleItems: false,
    productIds: [],
    excludedProductIds: [],
    categoryIds: [],
    excludedCategoryIds: [],
    emails: [],
    usageLimitPerUser: null,
    limitItems: null,
    ...settings,
    id: row.id,
    code: row.code,
    kind: row.kind,
    amount: row.amount,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    usageLimit: row.usageLimit,
    usageCount: row.usageCount,
  };
}

const couponLines = (lines: CartLine[]): CouponLine[] =>
  lines.map((l) => ({
    key: l.key,
    productId: l.productId,
    categoryIds: l.categoryIds,
    onSale: l.onSale,
    unitPrice: Math.round(Number(l.unitPrice) * 100),
    quantity: l.quantity,
    ...(l.noCoupons ? { noCoupons: true } : {}),
  }));

export async function quote(
  tx: PluginTransaction,
  settings: QuoteSettings,
  input: QuoteInput,
): Promise<Quote> {
  const lines = couponLines(input.lines);

  // Coupons, each checked against those accepted before it.
  const codes = [...new Set(input.codes.map((c) => c.toLowerCase()))];
  const rows = codes.length
    ? await tx
        .select()
        .from(couponsTable)
        .where(and(inArray(couponsTable.code, codes), eq(couponsTable.enabled, true)))
    : [];
  const accepted: Coupon[] = [];
  const rejected: Quote['rejected'] = [];
  for (const code of codes) {
    const row = rows.find((r) => r.code === code);
    if (!row) {
      rejected.push({ code, problem: 'unknown' });
      continue;
    }
    const coupon = couponOf(row);
    const usesByCustomer =
      input.customer && coupon.usageLimitPerUser !== null
        ? await usesBy(tx, coupon.id, input.customer)
        : undefined;
    const problem = couponProblem(coupon, {
      lines,
      applied: accepted,
      ...(input.customer ? { email: input.customer.email } : {}),
      ...(usesByCustomer !== undefined ? { usesByCustomer } : {}),
      ...(input.now ? { now: input.now } : {}),
    });
    if (problem) rejected.push({ code, problem });
    else accepted.push(coupon);
  }
  const applied = applyCoupons(accepted, lines);

  // Shipping, on what is left after the discounts.
  const shipped = input.lines.filter((l) => !l.virtual);
  const needsShipping = shipped.length > 0;
  let rates: Rate[] = [];
  const shippingSetUp =
    needsShipping &&
    (
      await tx
        .select({ id: shippingMethods.id })
        .from(shippingMethods)
        .where(eq(shippingMethods.enabled, true))
        .limit(1)
    ).length > 0;
  if (shippingSetUp && input.shipping) {
    const classes: Record<string, number> = {};
    for (const line of shipped)
      classes[line.shippingClass] = (classes[line.shippingClass] ?? 0) + line.quantity;
    const contents = lines.reduce(
      (sum, l) => sum + l.unitPrice * l.quantity - (applied.discounts[l.key] ?? 0),
      0,
    );
    const zones = await tx.select().from(shippingZones).orderBy(shippingZones.position);
    const zone = zoneFor(zones, input.to);
    const methods = await tx
      .select()
      .from(shippingMethods)
      .where(zone ? eq(shippingMethods.zoneId, zone.id) : isNull(shippingMethods.zoneId))
      .orderBy(shippingMethods.position);
    const pack = {
      contents,
      quantity: shipped.reduce((sum, l) => sum + l.quantity, 0),
      weight: shipped.reduce((sum, l) => sum + l.weight * l.quantity, 0),
      classes,
      freeShippingCoupon: applied.freeShipping,
    };
    const locale = input.locale ?? '';
    rates = methods.flatMap(
      (m) =>
        rateFor(m.id, { ...m, title: textIn(m.translations, locale, 'title', m.title) }, pack) ??
        [],
    );
  }
  const rate = rates.find((r) => r.id === input.rateId) ?? rates[0] ?? null;

  const taxRows: TaxRateInput[] = settings.taxesEnabled
    ? (await tx.select().from(taxRates)).map((r) => ({
        country: r.country,
        province: r.province,
        taxClass: r.taxClass as TaxRateInput['taxClass'],
        rate: Number(r.rate),
        name: textIn(r.translations, input.locale ?? '', 'name', r.name),
      }))
    : [];
  const totalsInput: TotalsInput = {
    lines: input.lines.map((l) => ({
      key: l.key,
      unitPrice: l.unitPrice,
      quantity: l.quantity,
      taxStatus: l.taxStatus,
      taxClass: l.taxClass,
    })),
    pricesIncludeTax: settings.pricesIncludeTax,
    rates: ratesFor(taxRows, input.to),
    shipping: rate ? { cost: (rate.cost / 100).toFixed(2), taxable: rate.taxable } : null,
    fees:
      input.payment === 'cod' &&
      settings.cod.enabled &&
      Number(settings.cod.fee) > 0 &&
      (needsShipping
        ? !settings.cod.shippingMethods.length ||
          (!!rate && settings.cod.shippingMethods.includes(rate.id))
        : settings.cod.virtual)
        ? [{ name: settings.cod.title, amount: settings.cod.fee, taxable: settings.cod.taxable }]
        : [],
    discounts: applied.discounts,
  };
  let totals = computeTotals(totalsInput);
  // A tax service's taxes instead of the rates, on the amounts after the discounts.
  let taxError: string | undefined;
  const service = settings.taxService ? await settings.taxService.find() : null;
  if (service) {
    try {
      const override = await serviceTaxes(service, settings, input, totalsInput, totals, rate);
      if (override) totals = computeTotals({ ...totalsInput, taxes: override });
    } catch (error) {
      if (!(error instanceof TaxServiceError)) throw error;
      taxError = error.message || 'The taxes could not be worked out.';
    }
  }
  // Payment credits (1.30), on the total with its taxes, less the lines they may not pay.
  const credited = creditsFor(settings, input, totals);
  const creditTotal = credited.credits.reduce((sum, c) => sum + c.amount, 0);
  return {
    ...(taxError ? { taxError } : {}),
    totals,
    credits: credited.credits,
    creditsRejected: credited.rejected,
    due: Math.max(0, totals.total - creditTotal),
    needsShipping,
    shippingSetUp,
    rates,
    rate,
    coupons: accepted.map((coupon) => ({ coupon, discount: applied.byCoupon[coupon.code] ?? 0 })),
    rejected,
  };
}

/**
 * What the cart's payment-credit codes pay (1.30), from the most each can
 * pay (the add-on's answer, asked before): one after the other, up to the
 * total; lines that credits may not pay (a gift card bought, `noCredits`)
 * are left out of what they may cover, with their tax, and the shipping for
 * codes that may not pay it.
 */
function creditsFor(
  settings: QuoteSettings,
  input: QuoteInput,
  totals: Totals,
): { credits: AppliedCredit[]; rejected: { code: string; message: string }[] } {
  const codes = [...new Set(input.creditCodes ?? [])];
  if (!codes.length || !settings.credits) return { credits: [], rejected: [] };
  const excluded = new Set(input.lines.filter((l) => l.noCredits).map((l) => l.key));
  const notCovered = totals.lines
    .filter((l) => excluded.has(l.key))
    .reduce((sum, l) => sum + l.gross, 0);
  return creditsOf(
    codes,
    settings.credits.answers,
    Math.max(0, totals.total - notCovered),
    totals.shippingNet + totals.shippingTax,
  );
}

/** Orders of a customer with a coupon, by email or account. */
async function usesBy(
  tx: PluginTransaction,
  couponId: string,
  customer: { email: string; userId: string | null },
): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(couponUses)
    .where(
      and(
        eq(couponUses.couponId, couponId),
        customer.userId
          ? or(
              eq(couponUses.email, customer.email.toLowerCase()),
              eq(couponUses.userId, customer.userId),
            )
          : eq(couponUses.email, customer.email.toLowerCase()),
      ),
    );
  return row?.n ?? 0;
}

/** The taxes of a tax service for this cart, or null when it does not handle it. */
async function serviceTaxes(
  quoteTaxes: TaxQuote,
  settings: QuoteSettings,
  input: QuoteInput,
  totalsInput: TotalsInput,
  totals: Totals,
  rate: Rate | null,
): Promise<TaxOverride | null> {
  const service = settings.taxService!;
  const byKey = new Map(totals.lines.map((l) => [l.key, l]));
  const request: TaxRequest = {
    stage: input.stage ?? (input.customer ? 'checkout' : 'cart'),
    locale: input.locale ?? '',
    currency: service.currency,
    pricesIncludeTax: settings.pricesIncludeTax,
    address: {
      line1: input.address?.line1 ?? '',
      line2: input.address?.line2 ?? '',
      city: input.address?.city ?? '',
      region: input.to.province,
      postcode: input.to.postcode,
      country: input.to.country,
    },
    customer: input.customer ?? null,
    lines: input.lines.map((l) => {
      const line = byKey.get(l.key);
      return {
        key: l.key,
        productId: l.productId,
        sku: l.sku,
        name: l.title,
        quantity: l.quantity,
        // As entered (with the tax when prices include it), after the discount.
        amount: line ? line.gross - (settings.pricesIncludeTax ? 0 : line.tax) : 0,
        taxable: l.taxStatus === 'taxable',
        taxClass: l.taxClass,
      };
    }),
    shipping:
      totalsInput.shipping && rate
        ? { amount: Math.round(Number(totalsInput.shipping.cost) * 100), method: rate.title }
        : null,
    fees: (totalsInput.fees ?? []).map((f) => ({
      name: f.name,
      amount: Math.round(Number(f.amount) * 100),
    })),
  };
  const answer = await quoteTaxes(service.siteId, request);
  if (!answer) return null;
  return {
    lines: answer.lines ?? {},
    shipping: Number(answer.shipping) || 0,
    fees: Array.isArray(answer.fees) ? answer.fees.map((f) => Number(f) || 0) : [],
    summary: Array.isArray(answer.summary)
      ? answer.summary.map((t) => ({
          label: String(t.label ?? '').slice(0, 100),
          rate: Number(t.rate) || 0,
          amount: Number(t.amount) || 0,
        }))
      : [],
  };
}
