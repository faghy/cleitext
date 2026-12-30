import { createHmac, timingSafeEqual } from 'node:crypto';
import { dueOf } from './payment-credits';

/**
 * Stripe (Checkout, or PaymentIntents for the Payment Element on the site's
 * own checkout) and PayPal (Orders v2) for the shop: card data is typed on
 * the provider's pages or in Stripe's frames, so it never reaches the site.
 * Plain requests
 * through `send` (the plugin's `ctx.http.send`), so tests can answer for the
 * providers.
 */

export type Send = (request: {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}) => Promise<{ status: number; type: string; text: string }>;

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

/** Currencies without cents for the providers (amounts in units). */
const ZERO_DECIMAL = new Set(['JPY', 'KRW', 'VND', 'CLP', 'ISK', 'HUF', 'TWD', 'UGX']);

/** An amount as the providers' smallest unit: 12.50 EUR → 1250, 1200 JPY → 1200. */
export function minorUnits(amount: string | number, currency: string): number {
  const value = Number(amount);
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? Math.round(value) : Math.round(value * 100);
}

/** An amount as PayPal writes it: "12.50", or "1200" for currencies without cents. */
export function decimalAmount(amount: string | number, currency: string): string {
  const value = Number(amount);
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? String(Math.round(value)) : value.toFixed(2);
}

const json = (text: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** The order a payment is for, as the providers need it. */
export interface PaymentOrder {
  id: string;
  number: number;
  total: string;
  /** Paid by payment credits (1.30): the providers charge the total less this (`dueOf`). */
  creditsTotal?: string;
  currency: string;
  email: string;
  locale: string;
}

// ---- Stripe ----------------------------------------------------------------------------

const STRIPE = 'https://api.stripe.com/v1';

/** Form encoding with Stripe's brackets: `line_items[0][quantity]=1`. */
export function stripeForm(values: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(values).flatMap(([key, value]) => {
    const name = prefix ? `${prefix}[${key}]` : key;
    if (value === undefined || value === null) return [];
    if (typeof value === 'object') return stripeForm(value as Record<string, unknown>, name);
    return [`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`];
  });
}

export interface StripeSession {
  id: string;
  url: string | null;
  status: string;
  paymentStatus: string;
  paymentIntent: string | null;
  orderId: string | null;
  amount: number;
  currency: string;
}

export interface StripeIntent {
  id: string;
  status: string;
  clientSecret: string;
  orderId: string | null;
  amount: number;
  amountReceived: number;
  currency: string;
}

/** A Stripe payment method domain: where Apple Pay, Google Pay and Link may show. */
export interface StripeDomain {
  id: string;
  domain: string;
  enabled: boolean;
  applePay: string;
  googlePay: string;
  link: string;
  /** Why Apple Pay is not active, when Stripe says. */
  message: string | null;
}

export function stripeClient(send: Send, secretKey: string) {
  const call = async (
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    idempotency?: string,
  ) => {
    const res = await send({
      url: `${STRIPE}${path}`,
      method,
      headers: {
        authorization: `Bearer ${secretKey}`,
        ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotency ? { 'idempotency-key': idempotency } : {}),
      },
      ...(body ? { body: stripeForm(body).join('&') } : {}),
      timeoutMs: 20_000,
    });
    const data = json(res.text);
    if (res.status >= 400) {
      const error = data.error as { message?: string } | undefined;
      throw new GatewayError(`Stripe: ${error?.message ?? `HTTP ${res.status}`}`, res.status);
    }
    return data;
  };
  const session = (data: Record<string, unknown>): StripeSession => ({
    id: String(data.id ?? ''),
    url: typeof data.url === 'string' ? data.url : null,
    status: String(data.status ?? ''),
    paymentStatus: String(data.payment_status ?? ''),
    paymentIntent:
      typeof data.payment_intent === 'string'
        ? data.payment_intent
        : ((data.payment_intent as { id?: string } | null)?.id ?? null),
    orderId:
      (typeof data.client_reference_id === 'string' ? data.client_reference_id : null) ??
      (data.metadata as Record<string, string> | undefined)?.order_id ??
      null,
    amount: Number(data.amount_total ?? 0),
    currency: String(data.currency ?? '').toUpperCase(),
  });
  const intent = (data: Record<string, unknown>): StripeIntent => ({
    id: String(data.id ?? ''),
    status: String(data.status ?? ''),
    clientSecret: String(data.client_secret ?? ''),
    orderId: (data.metadata as Record<string, string> | undefined)?.order_id ?? null,
    amount: Number(data.amount ?? 0),
    amountReceived: Number(data.amount_received ?? 0),
    currency: String(data.currency ?? '').toUpperCase(),
  });
  const domain = (data: Record<string, unknown>): StripeDomain => {
    const status = (name: string) =>
      String((data[name] as { status?: string } | undefined)?.status ?? 'inactive');
    const apple = (data.apple_pay ?? {}) as { status_details?: { error_message?: string } };
    return {
      id: String(data.id ?? ''),
      domain: String(data.domain_name ?? ''),
      enabled: data.enabled !== false,
      applePay: status('apple_pay'),
      googlePay: status('google_pay'),
      link: status('link'),
      message: apple.status_details?.error_message ?? null,
    };
  };
  /** The site's domain as Stripe knows it, or null when it is not registered. */
  const findDomain = async (name: string): Promise<StripeDomain | null> => {
    const data = await call(
      'GET',
      `/payment_method_domains?domain_name=${encodeURIComponent(name)}&limit=1`,
    );
    const found = ((data.data as Record<string, unknown>[] | undefined) ?? [])[0];
    return found ? domain(found) : null;
  };
  return {
    /**
     * A PaymentIntent for what is left to pay of the order (`dueOf`, 1.30:
     * the total less its payment credits), paid with the Payment Element or
     * the express buttons on the site: the same one for the same order and
     * amount (Stripe's idempotency), so paying again reuses it.
     */
    async createIntent(order: PaymentOrder, description: string): Promise<StripeIntent> {
      const amount = minorUnits(dueOf(order), order.currency);
      return intent(
        await call(
          'POST',
          '/payment_intents',
          {
            amount,
            currency: order.currency.toLowerCase(),
            automatic_payment_methods: { enabled: true },
            description: description.slice(0, 1000),
            metadata: { order_id: order.id, order_number: order.number },
          },
          `intent-${order.id}-${amount}`,
        ),
      );
    },
    async getIntent(id: string): Promise<StripeIntent> {
      if (!/^pi_[A-Za-z0-9_]+$/.test(id)) throw new GatewayError('Stripe: not a payment');
      return intent(await call('GET', `/payment_intents/${id}`));
    },
    findDomain,
    /** Registers the domain for Apple Pay, Google Pay and Link, or checks it again. */
    async registerDomain(name: string): Promise<StripeDomain> {
      const found = await findDomain(name);
      if (!found)
        return domain(await call('POST', '/payment_method_domains', { domain_name: name }));
      return domain(await call('POST', `/payment_method_domains/${found.id}/validate`, {}));
    },
    /** A Checkout Session for the order's total; the customer goes to its `url`. */
    async createSession(
      order: PaymentOrder,
      urls: { success: string; cancel: string },
      title: string,
    ): Promise<StripeSession> {
      const locale = ['it', 'en', 'fr', 'de', 'es', 'nl', 'pt'].includes(order.locale.slice(0, 2))
        ? order.locale.slice(0, 2)
        : 'auto';
      return session(
        await call(
          'POST',
          '/checkout/sessions',
          {
            mode: 'payment',
            // Stripe puts the session's id in place of the placeholder.
            success_url: urls.success,
            cancel_url: urls.cancel,
            client_reference_id: order.id,
            customer_email: order.email,
            locale,
            metadata: { order_id: order.id, order_number: order.number },
            payment_intent_data: { metadata: { order_id: order.id, order_number: order.number } },
            line_items: {
              0: {
                quantity: 1,
                price_data: {
                  currency: order.currency.toLowerCase(),
                  unit_amount: minorUnits(dueOf(order), order.currency),
                  product_data: { name: title },
                },
              },
            },
          },
          `order-${order.id}-${minorUnits(dueOf(order), order.currency)}-${Date.now() >> 16}`,
        ),
      );
    },
    async getSession(id: string): Promise<StripeSession> {
      if (!/^cs_[A-Za-z0-9_]+$/.test(id)) throw new GatewayError('Stripe: not a session');
      return session(await call('GET', `/checkout/sessions/${id}`));
    },
    async refund(paymentIntent: string, amount: string, currency: string): Promise<string> {
      const data = await call('POST', '/refunds', {
        payment_intent: paymentIntent,
        amount: minorUnits(amount, currency),
      });
      return String(data.id ?? '');
    },

    // ---- Transactions (1.32): fees, nets, payouts, disputes ----

    /** Fee and net of a payment (its PaymentIntent, or the Checkout Session that made one). */
    async paymentFees(ref: string): Promise<Fees | null> {
      let id = ref;
      if (/^cs_[A-Za-z0-9_]+$/.test(ref)) {
        const found = session(await call('GET', `/checkout/sessions/${ref}`)).paymentIntent;
        if (!found) return null;
        id = found;
      }
      if (!/^pi_[A-Za-z0-9_]+$/.test(id)) return null;
      const data = await call(
        'GET',
        `/payment_intents/${id}?expand[]=latest_charge.balance_transaction`,
      );
      const charge = data.latest_charge as Record<string, unknown> | null | undefined;
      const balance = charge?.balance_transaction;
      return balance && typeof balance === 'object'
        ? stripeFees([balance as Record<string, unknown>])
        : null;
    },
    /** Fee and net of a refund: what left the balance. */
    async refundFees(id: string): Promise<Fees | null> {
      if (!/^(re|pyr)_[A-Za-z0-9_]+$/.test(id)) return null;
      const data = await call('GET', `/refunds/${id}?expand[]=balance_transaction`);
      const balance = data.balance_transaction;
      return balance && typeof balance === 'object'
        ? stripeFees([balance as Record<string, unknown>])
        : null;
    },
    /**
     * Payouts to the bank arriving since a time (newest first, up to 100),
     * paid or on their way, with the bank account and the statement's reference.
     */
    async payouts(since: Date): Promise<StripePayout[]> {
      const data = await call(
        'GET',
        `/payouts?limit=100&arrival_date[gte]=${Math.floor(since.getTime() / 1000)}&expand[]=data.destination`,
      );
      return ((data.data as Record<string, unknown>[] | undefined) ?? []).map((p) => {
        const currency = String(p.currency ?? '').toUpperCase();
        const bank = (p.destination ?? {}) as Record<string, unknown>;
        const trace = (p.trace_id ?? {}) as { value?: unknown };
        const name = [bank.account_holder_name, bank.bank_name]
          .filter((v) => typeof v === 'string' && v)
          .join(' · ');
        return {
          id: String(p.id ?? ''),
          arrivalDate: new Date(Number(p.arrival_date ?? 0) * 1000),
          amount: fromMinor(Number(p.amount ?? 0), currency),
          currency,
          status: String(p.status ?? ''),
          bank:
            typeof bank.last4 === 'string' ? `${name ? `${name} ` : ''}•••• ${bank.last4}` : name,
          reference:
            (typeof trace.value === 'string' && trace.value) ||
            (typeof p.statement_descriptor === 'string' ? p.statement_descriptor : ''),
        };
      });
    },
    /** The balance transactions a payout took to the bank (up to 1000). */
    async payoutBalanceIds(payout: string): Promise<string[]> {
      if (!/^po_[A-Za-z0-9_]+$/.test(payout)) return [];
      const ids: string[] = [];
      let after = '';
      for (let page = 0; page < 10; page++) {
        const data = await call(
          'GET',
          `/balance_transactions?payout=${payout}&limit=100${after ? `&starting_after=${after}` : ''}`,
        );
        const rows = (data.data as Record<string, unknown>[] | undefined) ?? [];
        ids.push(...rows.map((r) => String(r.id ?? '')));
        if (!data.has_more || !rows.length) break;
        after = String(rows[rows.length - 1]!.id ?? '');
      }
      return ids;
    },
    /** Disputes opened since a time (up to 100), with what they took from the balance. */
    async disputes(since: Date): Promise<Dispute[]> {
      const data = await call(
        'GET',
        `/disputes?limit=100&created[gte]=${Math.floor(since.getTime() / 1000)}`,
      );
      return ((data.data as Record<string, unknown>[] | undefined) ?? []).map((d) => {
        const balances = (d.balance_transactions as Record<string, unknown>[] | undefined) ?? [];
        const currency = String(d.currency ?? '').toUpperCase();
        const intent = d.payment_intent;
        return {
          id: String(d.id ?? ''),
          paymentRef:
            typeof intent === 'string' ? intent : String((intent as { id?: string })?.id ?? ''),
          created: new Date(Number(d.created ?? 0) * 1000),
          amount: fromMinor(Number(d.amount ?? 0), currency),
          currency,
          status: String(d.status ?? ''),
          fees: balances.length ? stripeFees(balances) : null,
          balanceRef: balances.length ? String(balances[0]!.id ?? '') : null,
        };
      });
    },
  };
}

/** What a provider kept and what reached the balance; signed like the movement (1.32). */
export interface Fees {
  /** The provider's fee: a cost when positive, given back when negative. */
  fee: string;
  /** What the balance changed by: positive for a payment, negative for a refund. */
  net: string;
  /** The movement before fees, signed the same way, when the provider says it. */
  gross?: string;
  currency: string;
  /** Stripe's balance transaction (the first one), to find its payout. */
  balanceRef?: string;
}

export interface StripePayout {
  id: string;
  arrivalDate: Date;
  amount: string;
  currency: string;
  status: string;
  /** The bank account: holder or bank name and its last digits. */
  bank: string;
  /** What the bank statement shows (trace id or descriptor), when Stripe says. */
  reference: string;
}

export interface Dispute {
  id: string;
  /** The payment it is about: Stripe's PaymentIntent, PayPal's capture. */
  paymentRef: string;
  created: Date;
  /** What the customer disputes, positive. */
  amount: string;
  currency: string;
  status: string;
  fees: Fees | null;
  balanceRef: string | null;
}

/** An amount from the providers' smallest unit: 1250 EUR → "12.50". */
export function fromMinor(value: number, currency: string): string {
  return ZERO_DECIMAL.has(currency.toUpperCase())
    ? String(Math.round(value))
    : (Math.round(value) / 100).toFixed(2);
}

/** Fee and net of Stripe balance transactions, added up (a dispute may have several). */
export function stripeFees(balances: Record<string, unknown>[]): Fees {
  const currency = String(balances[0]?.currency ?? '').toUpperCase();
  const sum = (key: string) => balances.reduce((total, b) => total + Number(b[key] ?? 0), 0);
  return {
    fee: fromMinor(sum('fee'), currency),
    net: fromMinor(sum('net'), currency),
    gross: fromMinor(sum('amount'), currency),
    currency,
    balanceRef: String(balances[0]?.id ?? ''),
  };
}

/**
 * Checks the `Stripe-Signature` header of a webhook: HMAC-SHA256 of
 * `<timestamp>.<body>` with the endpoint's secret, at most 5 minutes old.
 */
export function verifyStripeSignature(
  header: string | undefined,
  rawBody: Buffer | null,
  secret: string,
  now = Date.now(),
): boolean {
  if (!header || !rawBody || !secret) return false;
  const parts = header.split(',').map((p) => p.trim().split('='));
  const timestamp = Number(parts.find(([k]) => k === 't')?.[1]);
  if (!Number.isFinite(timestamp) || Math.abs(now / 1000 - timestamp) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return parts
    .filter(([k]) => k === 'v1')
    .some(([, v]) => {
      const given = Buffer.from(v ?? '', 'hex');
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
}

// ---- PayPal ----------------------------------------------------------------------------

export interface PayPalCapture {
  status: string;
  captureId: string | null;
  orderId: string | null;
  amount: string;
  currency: string;
}

/**
 * Fee and net from PayPal's breakdown (`seller_receivable_breakdown` of a
 * capture, `seller_payable_breakdown` of a refund); `sign` -1 for a refund,
 * whose fee comes back and whose net goes out. Null without a breakdown.
 */
export function paypalFees(breakdown: unknown, sign: 1 | -1): Fees | null {
  const b = (breakdown ?? {}) as Record<string, { value?: string; currency_code?: string }>;
  const fee = b.paypal_fee;
  const net = b.net_amount;
  const gross = b.gross_amount;
  if (!net?.value) return null;
  const currency = (net.currency_code ?? fee?.currency_code ?? '').toUpperCase();
  const signed = (value: string | undefined) => {
    const n = Number(value ?? 0) * sign;
    return (Object.is(n, -0) ? 0 : n).toFixed(ZERO_DECIMAL.has(currency) ? 0 : 2);
  };
  return {
    fee: signed(fee?.value),
    net: signed(net.value),
    ...(gross?.value ? { gross: signed(gross.value) } : {}),
    currency,
  };
}

/** Access tokens by client id, until they expire. */
const tokens = new Map<string, { token: string; expires: number }>();

export function paypalClient(
  send: Send,
  credentials: { clientId: string; secret: string; sandbox: boolean },
) {
  const base = credentials.sandbox
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';
  const key = `${credentials.sandbox ? 'sandbox' : 'live'}:${credentials.clientId}`;
  const token = async () => {
    const cached = tokens.get(key);
    if (cached && cached.expires > Date.now() + 60_000) return cached.token;
    const res = await send({
      url: `${base}/v1/oauth2/token`,
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      timeoutMs: 20_000,
    });
    const data = json(res.text);
    if (res.status >= 400 || typeof data.access_token !== 'string')
      throw new GatewayError(`PayPal: cannot sign in (HTTP ${res.status})`, res.status);
    tokens.set(key, {
      token: data.access_token,
      expires: Date.now() + Number(data.expires_in ?? 300) * 1000,
    });
    return data.access_token;
  };
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown, requestId?: string) => {
    const res = await send({
      url: `${base}${path}`,
      method,
      headers: {
        authorization: `Bearer ${await token()}`,
        'content-type': 'application/json',
        ...(requestId ? { 'paypal-request-id': requestId } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      timeoutMs: 20_000,
    });
    return { status: res.status, data: json(res.text) };
  };
  const failure = (status: number, data: Record<string, unknown>) =>
    new GatewayError(
      `PayPal: ${String((data.details as { issue?: string }[] | undefined)?.[0]?.issue ?? data.message ?? `HTTP ${status}`)}`,
      status,
    );
  const captureOf = (data: Record<string, unknown>): PayPalCapture => {
    const unit = (data.purchase_units as Record<string, unknown>[] | undefined)?.[0] ?? {};
    const capture = ((unit.payments as { captures?: Record<string, unknown>[] } | undefined)
      ?.captures ?? [])[0];
    const amount = (capture?.amount ?? {}) as { value?: string; currency_code?: string };
    return {
      status: String(capture?.status ?? data.status ?? ''),
      captureId: typeof capture?.id === 'string' ? capture.id : null,
      orderId:
        (typeof capture?.custom_id === 'string' ? capture.custom_id : null) ??
        (typeof unit.custom_id === 'string' ? unit.custom_id : null) ??
        (typeof unit.reference_id === 'string' ? unit.reference_id : null),
      amount: amount.value ?? '',
      currency: amount.currency_code ?? '',
    };
  };
  return {
    /** A PayPal order for the total; the customer approves it at `approveUrl`. */
    async createOrder(
      order: PaymentOrder,
      urls: { success: string; cancel: string },
      title: string,
      brand: string,
    ): Promise<{ id: string; approveUrl: string }> {
      const { status, data } = await call(
        'POST',
        '/v2/checkout/orders',
        {
          intent: 'CAPTURE',
          purchase_units: [
            {
              reference_id: order.id,
              custom_id: order.id,
              description: title.slice(0, 127),
              amount: {
                currency_code: order.currency,
                value: decimalAmount(dueOf(order), order.currency),
              },
            },
          ],
          payment_source: {
            paypal: {
              experience_context: {
                return_url: urls.success,
                cancel_url: urls.cancel,
                user_action: 'PAY_NOW',
                shipping_preference: 'NO_SHIPPING',
                brand_name: brand.slice(0, 127),
              },
            },
          },
        },
        `create-${order.id}-${Date.now() >> 16}`,
      );
      if (status >= 400) throw failure(status, data);
      const link = (data.links as { rel?: string; href?: string }[] | undefined)?.find(
        (l) => l.rel === 'payer-action' || l.rel === 'approve',
      );
      if (typeof data.id !== 'string' || !link?.href)
        throw new GatewayError('PayPal: no address to approve the payment');
      return { id: data.id, approveUrl: link.href };
    },
    /** Takes the money of an approved order (again without harm: an order is captured once). */
    async capture(paypalOrderId: string): Promise<PayPalCapture> {
      if (!/^[A-Z0-9]{8,40}$/.test(paypalOrderId)) throw new GatewayError('PayPal: not an order');
      const done = await call(
        'POST',
        `/v2/checkout/orders/${paypalOrderId}/capture`,
        {},
        `capture-${paypalOrderId}`,
      );
      if (done.status < 400) return captureOf(done.data);
      // Captured already (the webhook was first): read the order.
      const issue = (done.data.details as { issue?: string }[] | undefined)?.[0]?.issue;
      if (issue === 'ORDER_ALREADY_CAPTURED') {
        const read = await call('GET', `/v2/checkout/orders/${paypalOrderId}`);
        if (read.status < 400) return captureOf(read.data);
      }
      throw failure(done.status, done.data);
    },
    async refund(captureId: string, amount: string, currency: string): Promise<string> {
      const { status, data } = await call(
        'POST',
        `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
        { amount: { value: decimalAmount(amount, currency), currency_code: currency } },
        `refund-${captureId}-${amount}-${Date.now() >> 16}`,
      );
      if (status >= 400) throw failure(status, data);
      return String(data.id ?? '');
    },

    // ---- Transactions (1.32) ----

    /** Fee and net of a capture, as PayPal's breakdown says. */
    async captureFees(captureId: string): Promise<Fees | null> {
      if (!/^[A-Z0-9]{8,40}$/.test(captureId)) return null;
      const { status, data } = await call('GET', `/v2/payments/captures/${captureId}`);
      if (status >= 400) throw failure(status, data);
      return paypalFees(data.seller_receivable_breakdown, 1);
    },
    /** Fee given back and net taken by a refund: signed as a movement going out. */
    async refundFees(refundId: string): Promise<Fees | null> {
      if (!/^[A-Z0-9]{8,40}$/.test(refundId)) return null;
      const { status, data } = await call('GET', `/v2/payments/refunds/${refundId}`);
      if (status >= 400) throw failure(status, data);
      return paypalFees(data.seller_payable_breakdown, -1);
    },
    /**
     * Disputes opened since a time (up to 50), with the capture each is about.
     * PayPal answers only when the app may read disputes: otherwise an error,
     * which the caller takes as "none known".
     */
    async disputes(since: Date, known: ReadonlySet<string> = new Set()): Promise<Dispute[]> {
      const list = await call(
        'GET',
        `/v1/customer/disputes?start_time=${encodeURIComponent(since.toISOString())}&page_size=50`,
      );
      if (list.status >= 400) throw failure(list.status, list.data);
      const found: Dispute[] = [];
      for (const item of (list.data.items as Record<string, unknown>[] | undefined) ?? []) {
        const id = String(item.dispute_id ?? '');
        if (!/^[A-Za-z0-9-]{4,64}$/.test(id)) continue;
        // Known already: its state from the list is enough (no detail read every hour).
        if (known.has(id)) {
          found.push({
            id,
            paymentRef: '',
            created: new Date(String(item.create_time ?? '')),
            amount: '0',
            currency: '',
            status: String(item.status ?? '').toLowerCase(),
            fees: null,
            balanceRef: null,
          });
          continue;
        }
        const read = await call('GET', `/v1/customer/disputes/${id}`);
        if (read.status >= 400) continue;
        const amount = (read.data.dispute_amount ?? {}) as {
          value?: string;
          currency_code?: string;
        };
        const disputed = (
          read.data.disputed_transactions as Record<string, unknown>[] | undefined
        )?.[0];
        found.push({
          id,
          paymentRef: String(disputed?.seller_transaction_id ?? ''),
          created: new Date(String(read.data.create_time ?? item.create_time ?? '')),
          amount: amount.value ?? '0',
          currency: (amount.currency_code ?? '').toUpperCase(),
          status: String(read.data.status ?? '').toLowerCase(),
          fees: null,
          balanceRef: null,
        });
      }
      return found;
    },
    /** Whether a webhook notification really comes from PayPal (their check). */
    async verifyWebhook(
      headers: Record<string, string | undefined>,
      event: unknown,
      webhookId: string,
    ): Promise<boolean> {
      if (!webhookId) return false;
      const { status, data } = await call('POST', '/v1/notifications/verify-webhook-signature', {
        auth_algo: headers['paypal-auth-algo'],
        cert_url: headers['paypal-cert-url'],
        transmission_id: headers['paypal-transmission-id'],
        transmission_sig: headers['paypal-transmission-sig'],
        transmission_time: headers['paypal-transmission-time'],
        webhook_id: webhookId,
        webhook_event: event,
      });
      return status < 400 && data.verification_status === 'SUCCESS';
    },
  };
}
