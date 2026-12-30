import type { PluginContext, PluginTransaction } from '@cleitext/plugin-sdk';
import { and, asc, eq, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { select } from './analytics';
import type { Dispute, Fees, StripePayout } from './gateways';
import { payouts as payoutsTable, transactions, type TransactionKind } from './schema';

/**
 * Shop → Transactions (1.32, like WooPayments' list): one row per payment,
 * refund or dispute, with the provider's fee, the net and the payout that
 * took the money to the bank.
 *
 * - Payments and refunds come from the orders and refunds tables (`collect`),
 *   so the old ones are there too.
 * - Fees and nets come from Stripe and PayPal afterwards (`check`), a few at
 *   a time; Stripe's payouts are matched through their balance transactions.
 *   PayPal does not tie captures to bank transfers: its payout stays empty.
 * - Bank transfer and cash on delivery: no fee, the net is the amount.
 * - Orders imported from another shop have no provider data: fee, net and
 *   payout stay unknown (NULL, shown as «—»), never 0.
 */

export const MANUAL_METHODS = ['bacs', 'cod', 'cheque'] as const;
const ONLINE = ['stripe', 'paypal'] as const;
type Online = (typeof ONLINE)[number];

/** A provider's client as `onlinePayments().clients` gives it. */
export interface TransactionClients {
  stripe: (siteId: string) => Promise<{
    paymentFees(ref: string): Promise<Fees | null>;
    refundFees(id: string): Promise<Fees | null>;
    payouts(since: Date): Promise<StripePayout[]>;
    payoutBalanceIds(payout: string): Promise<string[]>;
    disputes(since: Date): Promise<Dispute[]>;
  }>;
  paypal: (siteId: string) => Promise<{
    captureFees(id: string): Promise<Fees | null>;
    refundFees(id: string): Promise<Fees | null>;
    disputes(since: Date, known?: ReadonlySet<string>): Promise<Dispute[]>;
  }>;
  ready: (siteId: string) => Promise<Record<Online, boolean>>;
}

const manual = sql.raw(`(${MANUAL_METHODS.map((m) => `'${m}'`).join(', ')})`);
const online = sql.raw(`(${ONLINE.map((m) => `'${m}'`).join(', ')})`);

/**
 * Adds the rows of paid orders and refunds that are not there yet. Manual
 * methods are complete at once (fee 0); imported orders and online ones
 * without a provider id are complete with unknown numbers.
 */
export async function collect(tx: PluginTransaction): Promise<void> {
  await tx.execute(sql`
    INSERT INTO transactions (site_id, kind, source_ref, order_id, method, provider_ref,
      occurred_at, amount, currency, fee, net, settle_currency, imported, checked_at)
    SELECT o.site_id, 'charge', o.id::text, o.id, o.payment_method, o.transaction_id,
      coalesce(o.paid_at, o.created_at), o.total - o.credits_total, o.currency,
      CASE WHEN o.external_ref IS NULL AND o.payment_method IN ${manual} THEN 0 END,
      CASE WHEN o.external_ref IS NULL AND o.payment_method IN ${manual} THEN o.total - o.credits_total END,
      CASE WHEN o.external_ref IS NULL AND o.payment_method IN ${manual} THEN o.currency END,
      o.external_ref IS NOT NULL,
      CASE WHEN o.external_ref IS NOT NULL OR o.payment_method NOT IN ${online}
        OR o.transaction_id = '' THEN now() END
    FROM orders o
    WHERE o.total - o.credits_total > 0
      AND (o.paid_at IS NOT NULL
        OR (o.external_ref IS NOT NULL AND o.status IN ('processing', 'completed', 'refunded')))
    ON CONFLICT (site_id, kind, source_ref) DO NOTHING`);
  await tx.execute(sql`
    INSERT INTO transactions (site_id, kind, source_ref, order_id, method, provider_ref,
      occurred_at, amount, currency, fee, net, settle_currency, imported, checked_at)
    SELECT r.site_id, 'refund', r.id::text, r.order_id, o.payment_method, r.gateway_ref,
      r.created_at, -r.amount, o.currency,
      CASE WHEN o.external_ref IS NULL AND o.payment_method IN ${manual} THEN 0 END,
      CASE WHEN o.external_ref IS NULL AND o.payment_method IN ${manual} THEN -r.amount END,
      CASE WHEN o.external_ref IS NULL AND o.payment_method IN ${manual} THEN o.currency END,
      o.external_ref IS NOT NULL,
      CASE WHEN o.external_ref IS NOT NULL OR o.payment_method NOT IN ${online}
        OR r.gateway_ref = '' THEN now() END
    FROM refunds r JOIN orders o ON o.site_id = r.site_id AND o.id = r.order_id
    ON CONFLICT (site_id, kind, source_ref) DO NOTHING`);
}

/** After this many failed reads a row is left as unknown (the button tries again). */
const MAX_TRIES = 5;

/** What one pass of `check` did. */
export interface CheckResult {
  checked: number;
  failed: number;
  payouts: number;
  disputes: number;
  /** Rows still waiting for their provider. */
  pending: number;
}

/**
 * Reads fees and nets of up to `limit` rows from their provider, matches
 * Stripe's payouts, and adds the disputes opened in the last 120 days.
 * `again`: rows that failed too often are tried once more.
 */
export async function check(
  ctx: PluginContext,
  siteId: string,
  clients: TransactionClients,
  { limit = 25, again = false }: { limit?: number; again?: boolean } = {},
): Promise<CheckResult> {
  const result: CheckResult = { checked: 0, failed: 0, payouts: 0, disputes: 0, pending: 0 };
  const ready = await clients.ready(siteId).catch(() => ({ stripe: false, paypal: false }));
  await ctx.db.transaction(siteId, (tx) => collect(tx));
  if (again)
    await ctx.db.transaction(siteId, (tx) =>
      tx.update(transactions).set({ tries: 0 }).where(isNull(transactions.checkedAt)),
    );

  const rows = await ctx.db.transaction(siteId, (tx) =>
    tx
      .select()
      .from(transactions)
      .where(and(isNull(transactions.checkedAt), lt(transactions.tries, MAX_TRIES)))
      .orderBy(asc(transactions.occurredAt))
      .limit(limit),
  );
  for (const row of rows) {
    const method = row.method as Online;
    if (!ready[method]) continue;
    let fees: Fees | null = null;
    let failed = false;
    try {
      if (method === 'stripe') {
        const client = await clients.stripe(siteId);
        fees =
          row.kind === 'refund'
            ? await client.refundFees(row.providerRef)
            : await client.paymentFees(row.providerRef);
      } else {
        const client = await clients.paypal(siteId);
        fees =
          row.kind === 'refund'
            ? await client.refundFees(row.providerRef)
            : await client.captureFees(row.providerRef);
      }
    } catch (error) {
      failed = true;
      ctx.log.warn('Transactions: a provider did not answer', {
        method,
        kind: row.kind,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    await ctx.db.transaction(siteId, (tx) =>
      tx
        .update(transactions)
        .set(
          // No numbers yet (e.g. a payment still being settled): asked again later.
          failed || !fees
            ? { tries: row.tries + 1 }
            : {
                checkedAt: new Date(),
                fee: fees.fee,
                net: fees.net,
                settleCurrency: fees.currency,
                balanceRef: fees.balanceRef || null,
                // The provider knows what really moved (e.g. a refund less its credits).
                ...(fees.gross && fees.currency === row.currency ? { amount: fees.gross } : {}),
              },
        )
        .where(eq(transactions.id, row.id)),
    );
    if (failed || !fees) result.failed++;
    else result.checked++;
  }

  if (ready.stripe) {
    try {
      result.payouts = await matchPayouts(ctx, siteId, clients);
    } catch (error) {
      ctx.log.warn('Transactions: Stripe payouts could not be read', {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  for (const method of ONLINE) {
    if (!ready[method]) continue;
    try {
      result.disputes += await addDisputes(ctx, siteId, method, clients);
    } catch {
      // PayPal answers only when the app may read disputes; none known, then.
    }
  }
  const [waiting] = await ctx.db.transaction(siteId, (tx) =>
    select<{ n: string }>(
      tx,
      sql`SELECT count(*) AS n FROM transactions WHERE checked_at IS NULL AND tries < ${MAX_TRIES}
        AND method IN ${online}`,
    ),
  );
  result.pending = Number(waiting?.n ?? 0);
  return result;
}

/**
 * Stripe's payouts since the oldest row without one (and those of the last 35
 * days, whose state may have changed): their rows get the payout, and the
 * payouts with rows of this shop are kept for Shop → Transactions → Payouts.
 */
async function matchPayouts(
  ctx: PluginContext,
  siteId: string,
  clients: TransactionClients,
): Promise<number> {
  const [oldest] = await ctx.db.transaction(siteId, (tx) =>
    select<{ at: string | Date | null }>(
      tx,
      sql`SELECT min(occurred_at) AS at FROM transactions
        WHERE method = 'stripe' AND balance_ref IS NOT NULL AND payout_ref IS NULL`,
    ),
  );
  const recent = new Date(Date.now() - 35 * 86_400_000);
  const [anyStripe] = await ctx.db.transaction(siteId, (tx) =>
    select<{ n: string }>(
      tx,
      sql`SELECT count(*) AS n FROM transactions WHERE balance_ref IS NOT NULL`,
    ),
  );
  if (!oldest?.at && !Number(anyStripe?.n ?? 0)) return 0;
  const since = oldest?.at && new Date(oldest.at) < recent ? new Date(oldest.at) : recent;
  const client = await clients.stripe(siteId);
  const list = await client.payouts(since);
  const known = new Set(
    (
      await ctx.db.transaction(siteId, (tx) =>
        select<{ ref: string }>(
          tx,
          sql`SELECT DISTINCT payout_ref AS ref FROM transactions WHERE payout_ref IS NOT NULL`,
        ),
      )
    ).map((r) => r.ref),
  );
  let matched = 0;
  let read = 0;
  for (const payout of list) {
    let mine = known.has(payout.id);
    if (!mine && oldest?.at && read < 10) {
      read++;
      const ids = await client.payoutBalanceIds(payout.id);
      if (ids.length) {
        const updated = await ctx.db.transaction(siteId, (tx) =>
          tx
            .update(transactions)
            .set({ payoutRef: payout.id, payoutAt: payout.arrivalDate })
            .where(
              and(
                eq(transactions.method, 'stripe'),
                isNull(transactions.payoutRef),
                inArray(transactions.balanceRef, ids),
              ),
            )
            .returning({ id: transactions.id }),
        );
        matched += updated.length;
        mine = updated.length > 0;
      }
    }
    if (!mine) continue;
    const values = {
      arrivalAt: payout.arrivalDate,
      amount: payout.amount,
      currency: payout.currency,
      status: payout.status,
      bank: payout.bank,
      reference: payout.reference,
      updatedAt: new Date(),
    };
    await ctx.db.transaction(siteId, async (tx) => {
      await tx
        .insert(payoutsTable)
        .values({ siteId, ref: payout.id, method: 'stripe', ...values })
        .onConflictDoUpdate({ target: [payoutsTable.siteId, payoutsTable.ref], set: values });
      // Its expected day may move while it is on its way.
      await tx
        .update(transactions)
        .set({ payoutAt: payout.arrivalDate })
        .where(eq(transactions.payoutRef, payout.id));
    });
  }
  return matched;
}

/** Disputes of the last 120 days: new ones are added, known ones get their state. */
async function addDisputes(
  ctx: PluginContext,
  siteId: string,
  method: Online,
  clients: TransactionClients,
): Promise<number> {
  const since = new Date(Date.now() - 120 * 86_400_000);
  const known = new Set(
    (
      await ctx.db.transaction(siteId, (tx) =>
        tx
          .select({ ref: transactions.providerRef })
          .from(transactions)
          .where(and(eq(transactions.kind, 'dispute'), eq(transactions.method, method))),
      )
    ).map((r) => r.ref),
  );
  const disputes =
    method === 'stripe'
      ? await (await clients.stripe(siteId)).disputes(since)
      : await (await clients.paypal(siteId)).disputes(since, known);
  let added = 0;
  for (const d of disputes) {
    if (d.id && known.has(d.id) && !d.paymentRef) {
      // PayPal's known dispute: only its state.
      if (d.status)
        await ctx.db.transaction(siteId, (tx) =>
          tx
            .update(transactions)
            .set({ status: d.status })
            .where(
              and(
                eq(transactions.kind, 'dispute'),
                eq(transactions.sourceRef, `${method}:${d.id}`),
              ),
            ),
        );
      continue;
    }
    if (!d.id || !d.paymentRef) continue;
    added += await ctx.db.transaction(siteId, async (tx) => {
      // The order whose payment it is about; disputes of other payments are left out.
      const [charge] = await tx
        .select({ orderId: transactions.orderId })
        .from(transactions)
        .where(
          and(
            eq(transactions.kind, 'charge'),
            eq(transactions.method, method),
            eq(transactions.providerRef, d.paymentRef),
          ),
        )
        .limit(1);
      if (!charge) return 0;
      const values = {
        status: d.status,
        ...(d.fees ? { fee: d.fees.fee, net: d.fees.net, settleCurrency: d.fees.currency } : {}),
        ...(d.balanceRef ? { balanceRef: d.balanceRef } : {}),
      };
      const inserted = await tx
        .insert(transactions)
        .values({
          siteId,
          kind: 'dispute',
          sourceRef: `${method}:${d.id}`,
          orderId: charge.orderId,
          method,
          providerRef: d.id,
          occurredAt: d.created,
          amount: (-Number(d.amount)).toFixed(2),
          currency: d.currency,
          checkedAt: new Date(),
          ...values,
        })
        .onConflictDoUpdate({
          target: [transactions.siteId, transactions.kind, transactions.sourceRef],
          set: values,
        })
        .returning({ created: sql<boolean>`(xmax = 0)` });
      return inserted[0]?.created ? 1 : 0;
    });
  }
  return added;
}

// ---- The list ---------------------------------------------------------------------------

export const TRANSACTION_KINDS = ['charge', 'refund', 'dispute'] as const;

export const transactionListSchema = z.object({
  /** Days, inclusive, in the site's time zone. */
  after: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  kind: z.enum(TRANSACTION_KINDS).optional(),
  method: z.string().trim().max(40).optional(),
  q: z.string().trim().max(200).optional(),
  /** Only the rows a payout took to the bank. */
  payout: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  perPage: z.coerce.number().int().min(10).max(10_000).default(50),
});
export type TransactionListQuery = z.output<typeof transactionListSchema>;

export interface TransactionItem {
  id: string;
  kind: TransactionKind;
  occurredAt: string;
  method: string;
  amount: number;
  currency: string;
  /** Null: not known (imported, or the provider has not said yet). */
  fee: number | null;
  net: number | null;
  settleCurrency: string | null;
  orderId: string | null;
  orderNumber: number | null;
  customer: string;
  email: string;
  /** The billing country (ISO code). */
  country: string;
  providerRef: string;
  payoutRef: string | null;
  payoutAt: string | null;
  status: string;
  imported: boolean;
  /** Still waiting for its provider's numbers. */
  pending: boolean;
}

export interface TransactionTotals {
  count: number;
  /** By currency: amounts, and fees and nets of the rows that have them. */
  sums: { currency: string; amount: number; fee: number; net: number; unknown: number }[];
}

function where(query: TransactionListQuery, timezone: string): SQL {
  const parts: SQL[] = [sql`true`];
  if (query.after)
    parts.push(sql`t.occurred_at >= (${query.after}::date)::timestamp AT TIME ZONE ${timezone}`);
  if (query.before)
    parts.push(
      sql`t.occurred_at < ((${query.before}::date + 1)::timestamp AT TIME ZONE ${timezone})`,
    );
  if (query.kind) parts.push(sql`t.kind = ${query.kind}`);
  if (query.method) parts.push(sql`t.method = ${query.method}`);
  if (query.payout) parts.push(sql`t.payout_ref = ${query.payout}`);
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const number = /^#?\d{1,12}$/.test(query.q) ? Number(query.q.replace('#', '')) : null;
    parts.push(
      sql`(o.email ILIKE ${like} OR t.provider_ref ILIKE ${like} OR coalesce(t.payout_ref, '') ILIKE ${like}
        OR (coalesce(o.billing->>'firstName', '') || ' ' || coalesce(o.billing->>'lastName', '')) ILIKE ${like}
        OR coalesce(o.billing->>'company', '') ILIKE ${like}
        ${number !== null ? sql`OR o.number = ${number}` : sql``})`,
    );
  }
  return sql.join(parts, sql` AND `);
}

const FROM = sql`FROM transactions t LEFT JOIN orders o ON o.site_id = t.site_id AND o.id = t.order_id`;

export async function listTransactions(
  tx: PluginTransaction,
  query: TransactionListQuery,
  timezone: string,
): Promise<{ items: TransactionItem[]; totals: TransactionTotals; methods: string[] }> {
  const filter = where(query, timezone);
  const rows = await select<Record<string, unknown>>(
    tx,
    sql`SELECT t.*, o.number AS order_number, o.email AS order_email,
        trim(coalesce(o.billing->>'firstName', '') || ' ' || coalesce(o.billing->>'lastName', '')) AS full_name,
        coalesce(o.billing->>'company', '') AS company,
        coalesce(o.billing->>'country', '') AS country
      ${FROM} WHERE ${filter}
      ORDER BY t.occurred_at DESC, t.id
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`,
  );
  const sums = await select<Record<string, unknown>>(
    tx,
    sql`SELECT t.currency, count(*) AS n, sum(t.amount) AS amount,
        sum(t.fee) FILTER (WHERE t.settle_currency = t.currency) AS fee,
        sum(t.net) FILTER (WHERE t.settle_currency = t.currency) AS net,
        count(*) FILTER (WHERE t.net IS NULL OR t.settle_currency IS DISTINCT FROM t.currency) AS unknown
      ${FROM} WHERE ${filter} GROUP BY t.currency ORDER BY count(*) DESC`,
  );
  const methods = await select<{ method: string }>(
    tx,
    sql`SELECT DISTINCT method FROM transactions WHERE method <> '' ORDER BY method`,
  );
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
  return {
    items: rows.map((r) => ({
      id: String(r.id),
      kind: r.kind as TransactionKind,
      occurredAt: iso(r.occurred_at)!,
      method: String(r.method ?? ''),
      amount: Number(r.amount),
      currency: String(r.currency),
      fee: num(r.fee),
      net: num(r.net),
      settleCurrency: r.settle_currency ? String(r.settle_currency) : null,
      orderId: r.order_id ? String(r.order_id) : null,
      orderNumber: num(r.order_number),
      customer: String(r.full_name || r.company || ''),
      email: String(r.order_email ?? ''),
      country: String(r.country ?? ''),
      providerRef: String(r.provider_ref ?? ''),
      payoutRef: r.payout_ref ? String(r.payout_ref) : null,
      payoutAt: iso(r.payout_at),
      status: String(r.status ?? ''),
      imported: r.imported === true,
      pending:
        !r.checked_at &&
        Number(r.tries ?? 0) < MAX_TRIES &&
        (ONLINE as readonly string[]).includes(String(r.method)),
    })),
    totals: {
      count: sums.reduce((n, s) => n + Number(s.n ?? 0), 0),
      sums: sums.map((s) => ({
        currency: String(s.currency),
        amount: Number(s.amount ?? 0),
        fee: Number(s.fee ?? 0),
        net: Number(s.net ?? 0),
        unknown: Number(s.unknown ?? 0),
      })),
    },
    methods: methods.map((m) => m.method),
  };
}

// ---- Payouts -------------------------------------------------------------------------------

export const payoutListSchema = z.object({
  after: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  before: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  perPage: z.coerce.number().int().min(10).max(10_000).default(50),
});
export type PayoutListQuery = z.output<typeof payoutListSchema>;

export interface PayoutItem {
  ref: string;
  method: string;
  arrivalAt: string;
  amount: number;
  currency: string;
  status: string;
  bank: string;
  reference: string;
  /** The orders whose payments and refunds it took, by number. */
  orders: number[];
  transactions: number;
}

export async function listPayouts(
  tx: PluginTransaction,
  query: PayoutListQuery,
  timezone: string,
): Promise<{ items: PayoutItem[]; total: number; sums: { currency: string; amount: number }[] }> {
  const parts: SQL[] = [sql`true`];
  if (query.after)
    parts.push(sql`p.arrival_at >= (${query.after}::date)::timestamp AT TIME ZONE ${timezone}`);
  if (query.before)
    parts.push(
      sql`p.arrival_at < ((${query.before}::date + 1)::timestamp AT TIME ZONE ${timezone})`,
    );
  const filter = sql.join(parts, sql` AND `);
  const rows = await select<Record<string, unknown>>(
    tx,
    sql`SELECT p.*,
        (SELECT coalesce(array_agg(DISTINCT o.number ORDER BY o.number), '{}') FROM transactions t
          JOIN orders o ON o.site_id = t.site_id AND o.id = t.order_id
          WHERE t.site_id = p.site_id AND t.payout_ref = p.ref) AS order_numbers,
        (SELECT count(*) FROM transactions t WHERE t.site_id = p.site_id AND t.payout_ref = p.ref) AS n
      FROM payouts p WHERE ${filter}
      ORDER BY p.arrival_at DESC, p.ref
      LIMIT ${query.perPage} OFFSET ${(query.page - 1) * query.perPage}`,
  );
  const sums = await select<Record<string, unknown>>(
    tx,
    sql`SELECT p.currency, count(*) AS n, sum(p.amount) AS amount FROM payouts p WHERE ${filter}
      GROUP BY p.currency ORDER BY count(*) DESC`,
  );
  return {
    items: rows.map((r) => ({
      ref: String(r.ref),
      method: String(r.method),
      arrivalAt: new Date(r.arrival_at as string).toISOString(),
      amount: Number(r.amount),
      currency: String(r.currency),
      status: String(r.status ?? ''),
      bank: String(r.bank ?? ''),
      reference: String(r.reference ?? ''),
      orders: ((r.order_numbers as (string | number)[] | null) ?? []).map(Number),
      transactions: Number(r.n ?? 0),
    })),
    total: sums.reduce((n, s) => n + Number(s.n ?? 0), 0),
    sums: sums.map((s) => ({ currency: String(s.currency), amount: Number(s.amount ?? 0) })),
  };
}

// ---- Routes and the job -------------------------------------------------------------------

export function registerTransactions(
  ctx: PluginContext,
  capability: string,
  clients: TransactionClients,
): void {
  ctx.routes.api({
    method: 'GET',
    path: '/transactions',
    capability,
    async handler(request) {
      const parsed = transactionListSchema.safeParse(request.query);
      if (!parsed.success)
        return {
          status: 400,
          body: { title: 'Bad Request', status: 400, detail: 'Some values are not valid.' },
        };
      const timezone = (await ctx.site(request.siteId)).timezone ?? 'UTC';
      await ctx.db.transaction(request.siteId, (tx) => collect(tx));
      const list = await ctx.db.transaction(request.siteId, (tx) =>
        listTransactions(tx, parsed.data, timezone),
      );
      return { body: list };
    },
  });

  ctx.routes.api({
    method: 'GET',
    path: '/transactions/payouts',
    capability,
    async handler(request) {
      const parsed = payoutListSchema.safeParse(request.query);
      if (!parsed.success)
        return {
          status: 400,
          body: { title: 'Bad Request', status: 400, detail: 'Some values are not valid.' },
        };
      const timezone = (await ctx.site(request.siteId)).timezone ?? 'UTC';
      return {
        body: await ctx.db.transaction(request.siteId, (tx) =>
          listPayouts(tx, parsed.data, timezone),
        ),
      };
    },
  });

  /** «Update from the providers»: reads more rows at once, and tries failed ones again. */
  ctx.routes.api({
    method: 'POST',
    path: '/transactions/check',
    capability,
    async handler(request) {
      return { body: await check(ctx, request.siteId, clients, { limit: 100, again: true }) };
    },
  });

  // New payments and refunds get their fees within the hour; payouts and disputes too.
  ctx.schedule.every('transactions', 60, async (siteId) => {
    const ready = await clients.ready(siteId).catch(() => ({ stripe: false, paypal: false }));
    if (!ready.stripe && !ready.paypal) {
      await ctx.db.transaction(siteId, (tx) => collect(tx));
      return;
    }
    await check(ctx, siteId, clients);
  });
}
