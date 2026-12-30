import { adminUrl, Alert, errorMessage, useT, type AdminPageProps } from '@cleitext/admin-sdk';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { CheckResult, PayoutItem, TransactionItem, TransactionTotals } from '../transactions';
import { downloadCsv } from './report-ui';
import { formatMoney, useAddress } from './shared';
import { CSS } from './styles';

interface TransactionList {
  items: TransactionItem[];
  totals: TransactionTotals;
  methods: string[];
}

interface PayoutList {
  items: PayoutItem[];
  total: number;
  sums: { currency: string; amount: number }[];
}

const PER_PAGE = 50;

const METHODS: Record<string, string> = {
  stripe: 'Stripe',
  paypal: 'PayPal',
  bacs: 'Bank transfer',
  cod: 'Cash on delivery',
  cheque: 'Cheque',
};

const KINDS: Record<TransactionItem['kind'], string> = {
  charge: 'Payment',
  refund: 'Refund',
  dispute: 'Dispute',
};

const PAYOUT_STATES: Record<string, string> = {
  paid: 'Completed (paid)',
  in_transit: 'On its way',
  pending: 'Pending',
  failed: 'Failed',
  canceled: 'Cancelled',
};

/**
 * Cleishop → Transactions, like WooPayments: the transactions (payments,
 * refunds, disputes with fees and nets, the fee shown as taken: negative)
 * and the payouts that took the money to the bank.
 */
export function TransactionsPage({ api, user }: AdminPageProps) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const address = useAddress();
  const [params, setParams] = useState(() => address.read());
  useEffect(() => {
    const update = () => setParams(address.read());
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);
  const go = address.go;
  const view = params.get('view') === 'payouts' ? 'payouts' : 'transactions';
  const [search, setSearch] = useState(params.get('q') ?? '');
  useEffect(() => {
    const timer = setTimeout(() => {
      if ((params.get('q') ?? '') !== search.trim())
        go({ q: search.trim() || null, page: null }, true);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const filters = new URLSearchParams();
  for (const key of ['after', 'before', 'kind', 'method', 'q', 'payout'])
    if (params.get(key)) filters.set(key, params.get(key)!);
  const page = Number(params.get('page') ?? 1);
  const query = new URLSearchParams(filters);
  query.set('page', String(page));
  query.set('perPage', String(PER_PAGE));
  const list = useQuery({
    queryKey: ['shop', 'transactions', query.toString()],
    queryFn: () => api<TransactionList>('GET', `/transactions?${query}`),
    placeholderData: keepPreviousData,
    enabled: view === 'transactions',
  });
  const payoutQuery = new URLSearchParams();
  for (const key of ['after', 'before'])
    if (params.get(key)) payoutQuery.set(key, params.get(key)!);
  payoutQuery.set('page', String(page));
  payoutQuery.set('perPage', String(PER_PAGE));
  const payoutList = useQuery({
    queryKey: ['shop', 'transactions', 'payouts', payoutQuery.toString()],
    queryFn: () => api<PayoutList>('GET', `/transactions/payouts?${payoutQuery}`),
    placeholderData: keepPreviousData,
    enabled: view === 'payouts',
  });
  const data = list.data;
  const payouts = payoutList.data;

  const refresh = useMutation({
    mutationFn: () => api<CheckResult>('POST', '/transactions/check'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shop', 'transactions'] }),
  });

  const money = (v: number, currency: string) => formatMoney(v, currency, user.locale);
  const day = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(user.locale, { dateStyle: 'long' }) : '—';
  const when = (iso: string) =>
    new Date(iso).toLocaleString(user.locale, { dateStyle: 'long', timeStyle: 'short' });
  const methodName = (m: string) => (METHODS[m] ? t(METHODS[m]) : m || '—');
  const countryName = (code: string) => {
    if (!code) return '';
    try {
      return new Intl.DisplayNames([user.locale], { type: 'region' }).of(code) ?? code;
    } catch {
      return code;
    }
  };
  /** The fee as taken from the payment (negative), «—» when not known, never 0. */
  const feeText = (r: TransactionItem) =>
    r.fee === null ? '—' : money(r.fee === 0 ? 0 : -r.fee, r.settleCurrency ?? r.currency);
  const netText = (r: TransactionItem) =>
    r.net === null ? '—' : money(r.net, r.settleCurrency ?? r.currency);
  const orderUrl = (id: string | null) => adminUrl(`/ext/shop/orders?order=${id}`);
  const ordersByNumber = (n: number) => adminUrl(`/ext/shop/orders?q=${n}`);
  const count = view === 'payouts' ? (payouts?.total ?? 0) : (data?.totals.count ?? 0);
  const pages = Math.max(1, Math.ceil(count / PER_PAGE));
  const why = (r: TransactionItem) =>
    r.imported
      ? t('Imported from another shop: its provider’s numbers are not known.')
      : r.pending
        ? t('Waiting for the provider’s numbers.')
        : '';

  /** Every row matching the filters, as CSV. */
  const exportCsv = useMutation({
    mutationFn: async () => {
      if (view === 'payouts') {
        const all = new URLSearchParams(payoutQuery);
        all.set('page', '1');
        all.set('perPage', '10000');
        const result = await api<PayoutList>('GET', `/transactions/payouts?${all}`);
        downloadCsv('payouts.csv', [
          [
            t('Date'),
            t('Value'),
            t('Currency'),
            t('State'),
            t('Bank account'),
            t('Bank reference ID'),
            t('Orders'),
            t('Payout reference'),
          ],
          ...result.items.map((p) => [
            p.arrivalAt.slice(0, 10),
            p.amount,
            p.currency,
            t(PAYOUT_STATES[p.status] ?? p.status),
            p.bank,
            p.reference,
            p.orders.join(' '),
            p.ref,
          ]),
        ]);
        return;
      }
      const all = new URLSearchParams(filters);
      all.set('perPage', '10000');
      const result = await api<TransactionList>('GET', `/transactions?${all}`);
      downloadCsv('transactions.csv', [
        [
          t('Date'),
          t('Type'),
          t('Method'),
          t('Amount paid'),
          t('Fees'),
          t('Net'),
          t('Currency'),
          t('Fee and net currency'),
          t('Order no.'),
          t('Customer'),
          t('Email'),
          t('Country'),
          t('Payout date'),
          t('Payout reference'),
          t('Provider reference'),
          t('State'),
        ],
        ...result.items.map((r) => [
          r.occurredAt,
          t(KINDS[r.kind]),
          methodName(r.method),
          r.amount,
          r.fee === null ? null : r.fee === 0 ? 0 : -r.fee,
          r.net,
          r.currency,
          r.settleCurrency ?? '',
          r.orderNumber ?? '',
          r.customer,
          r.email,
          r.country,
          r.payoutAt?.slice(0, 10) ?? '',
          r.payoutRef ?? '',
          r.providerRef,
          r.status,
        ]),
      ]);
    },
  });

  const payout = params.get('payout');

  return (
    <div className="sh sh-stack">
      <style>{CSS}</style>
      <div className="sh-row sh-between">
        <h1>{t('Transactions')}</h1>
        <div className="sh-row">
          <button
            type="button"
            className="sh-btn"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate()}
          >
            {refresh.isPending ? t('Updating…') : t('Update from the providers')}
          </button>
          <button
            type="button"
            className="sh-btn"
            disabled={exportCsv.isPending || !count}
            onClick={() => exportCsv.mutate()}
          >
            {t('Download CSV')}
          </button>
        </div>
      </div>
      <div className="sh-row" role="tablist">
        {(
          [
            ['transactions', 'Transactions'],
            ['payouts', 'Payouts'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={view === key}
            className={view === key ? 'sh-btn sh-btn-primary' : 'sh-btn'}
            onClick={() =>
              go(
                {
                  view: key === 'payouts' ? 'payouts' : null,
                  page: null,
                  kind: null,
                  method: null,
                  q: null,
                  payout: null,
                },
                true,
              )
            }
          >
            {t(label)}
          </button>
        ))}
      </div>
      <p className="sh-muted" style={{ margin: 0 }}>
        {view === 'payouts'
          ? t(
              'What Stripe took to the bank, with the orders in each payout. PayPal does not tie payments to its transfers, so its payouts are not listed.',
            )
          : t(
              'Payments, refunds and disputes. Stripe and PayPal give fees and nets within the hour; Stripe also says which payout took the money to the bank. PayPal does not tie payments to its transfers: there the payout stays empty. «—» means not known, for example orders imported from another shop.',
            )}
      </p>
      {refresh.data && (
        <Alert kind="success">
          {t(
            'Updated: {checked} read, {payouts} matched to a payout, {disputes} new disputes, {pending} still waiting.',
            {
              checked: refresh.data.checked,
              payouts: refresh.data.payouts,
              disputes: refresh.data.disputes,
              pending: refresh.data.pending,
            },
          )}
        </Alert>
      )}
      <div className="sh-filters">
        <label className="sh-field">
          <span>{t('From')}</span>
          <input
            type="date"
            value={params.get('after') ?? ''}
            onChange={(e) => go({ after: e.target.value || null, page: null }, true)}
          />
        </label>
        <label className="sh-field">
          <span>{t('To')}</span>
          <input
            type="date"
            value={params.get('before') ?? ''}
            onChange={(e) => go({ before: e.target.value || null, page: null }, true)}
          />
        </label>
        {view === 'transactions' && (
          <>
            <label className="sh-field">
              <span>{t('Type')}</span>
              <select
                value={params.get('kind') ?? ''}
                onChange={(e) => go({ kind: e.target.value || null, page: null }, true)}
              >
                <option value="">{t('All')}</option>
                {Object.entries(KINDS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </label>
            <label className="sh-field">
              <span>{t('Method')}</span>
              <select
                value={params.get('method') ?? ''}
                onChange={(e) => go({ method: e.target.value || null, page: null }, true)}
              >
                <option value="">{t('All')}</option>
                {(data?.methods ?? []).map((m) => (
                  <option key={m} value={m}>
                    {methodName(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="sh-field">
              <span>{t('Search')}</span>
              <input
                type="search"
                placeholder={t('Order number, customer, reference')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </>
        )}
      </div>
      {payout && view === 'transactions' && (
        <p className="sh-row" style={{ margin: 0 }}>
          <span>{t('Only the payout {ref}', { ref: payout })}</span>
          <button type="button" className="sh-btn" onClick={() => go({ payout: null }, true)}>
            {t('Show all')}
          </button>
        </p>
      )}
      {list.error && <Alert>{errorMessage(list.error)}</Alert>}
      {payoutList.error && <Alert>{errorMessage(payoutList.error)}</Alert>}
      {refresh.error && <Alert>{errorMessage(refresh.error)}</Alert>}
      {exportCsv.error && <Alert>{errorMessage(exportCsv.error)}</Alert>}

      {view === 'transactions' && (
        <div className="sh-card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="sh-table">
            <thead>
              <tr>
                <th>{t('Date / time')}</th>
                <th>{t('Type')}</th>
                <th>{t('Method')}</th>
                <th className="num">{t('Amount paid')}</th>
                <th className="num">{t('Fees')}</th>
                <th className="num">{t('Net')}</th>
                <th>{t('Order no.')}</th>
                <th>{t('Customer')}</th>
                <th>{t('Country')}</th>
                <th>{t('Payout date')}</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((r) => (
                <tr key={r.id} title={why(r) || undefined}>
                  <td>{when(r.occurredAt)}</td>
                  <td>
                    {t(KINDS[r.kind])}
                    {r.status && <div className="sh-small sh-muted">{r.status}</div>}
                  </td>
                  <td>
                    {methodName(r.method)}
                    {r.providerRef && (
                      <div className="sh-small sh-muted" style={{ wordBreak: 'break-all' }}>
                        {r.providerRef}
                      </div>
                    )}
                  </td>
                  <td className="num">{money(r.amount, r.currency)}</td>
                  <td className="num">{feeText(r)}</td>
                  <td className="num">
                    {netText(r)}
                    {r.pending && <div className="sh-small sh-muted">{t('waiting')}</div>}
                    {r.imported && <div className="sh-small sh-muted">{t('imported')}</div>}
                  </td>
                  <td>{r.orderId ? <a href={orderUrl(r.orderId)}>{r.orderNumber}</a> : '—'}</td>
                  <td>
                    {r.orderId && r.customer ? (
                      <a href={ordersByNumber(r.orderNumber ?? 0)}>{r.customer}</a>
                    ) : (
                      r.customer || r.email || '—'
                    )}
                  </td>
                  <td>
                    {r.country ? <span title={countryName(r.country)}>{r.country}</span> : ''}
                  </td>
                  <td>
                    {r.payoutRef ? (
                      <a
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          go({ payout: r.payoutRef, page: null }, true);
                        }}
                      >
                        {day(r.payoutAt)}
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && data.items.length === 0 && (
            <p className="sh-muted" style={{ padding: '1rem' }}>
              {t('No transactions yet.')}
            </p>
          )}
          {data && data.totals.count > 0 && (
            <p className="sh-row sh-muted" style={{ justifyContent: 'center', padding: '.75rem' }}>
              <span>{t('{n} transactions', { n: data.totals.count })}</span>
              {data.totals.sums.map((s) => (
                <span key={s.currency}>
                  <strong>{money(s.amount, s.currency)}</strong> {t('total')} ·{' '}
                  <strong>{money(s.fee === 0 ? 0 : -s.fee, s.currency)}</strong> {t('fees')} ·{' '}
                  <strong>{money(s.net, s.currency)}</strong> {t('net')}
                  {s.unknown > 0 && ` (${t('{n} without numbers left out', { n: s.unknown })})`}
                </span>
              ))}
            </p>
          )}
        </div>
      )}

      {view === 'payouts' && (
        <div className="sh-card" style={{ padding: 0, overflowX: 'auto' }}>
          <table className="sh-table">
            <thead>
              <tr>
                <th>{t('Date')}</th>
                <th className="num">{t('Value')}</th>
                <th>{t('State')}</th>
                <th>{t('Bank account')}</th>
                <th>{t('Bank reference ID')}</th>
                <th>{t('Orders')}</th>
              </tr>
            </thead>
            <tbody>
              {payouts?.items.map((p) => (
                <tr key={p.ref}>
                  <td>
                    <a
                      href="#"
                      onClick={(e) => {
                        e.preventDefault();
                        go({ view: null, payout: p.ref, page: null }, true);
                      }}
                    >
                      {day(p.arrivalAt)}
                    </a>
                  </td>
                  <td className="num">{money(p.amount, p.currency)}</td>
                  <td>
                    <span className="sh-badge">{t(PAYOUT_STATES[p.status] ?? p.status)}</span>
                  </td>
                  <td>{p.bank || '—'}</td>
                  <td style={{ wordBreak: 'break-all' }}>
                    {p.reference || '—'}
                    <div className="sh-small sh-muted">{p.ref}</div>
                  </td>
                  <td>
                    {p.orders.length
                      ? p.orders.map((n, i) => (
                          <span key={n}>
                            {i > 0 && ', '}
                            <a href={ordersByNumber(n)}>{n}</a>
                          </span>
                        ))
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {payouts && payouts.items.length === 0 && (
            <p className="sh-muted" style={{ padding: '1rem' }}>
              {t('No payouts yet.')}
            </p>
          )}
          {payouts && payouts.total > 0 && (
            <p className="sh-row sh-muted" style={{ justifyContent: 'center', padding: '.75rem' }}>
              <span>{t('{n} payouts', { n: payouts.total })}</span>
              {payouts.sums.map((s) => (
                <span key={s.currency}>
                  <strong>{money(s.amount, s.currency)}</strong> {t('total')}
                </span>
              ))}
            </p>
          )}
        </div>
      )}

      {pages > 1 && (
        <div className="sh-row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="sh-btn"
            disabled={page <= 1}
            onClick={() => go({ page: String(page - 1) }, true)}
          >
            ←
          </button>
          <span className="sh-muted">{t('Page {page} of {pages}', { page, pages })}</span>
          <button
            type="button"
            className="sh-btn"
            disabled={page >= pages}
            onClick={() => go({ page: String(page + 1) }, true)}
          >
            →
          </button>
        </div>
      )}
    </div>
  );
}
