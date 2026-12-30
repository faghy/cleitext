import { adminUrl, Alert, errorMessage, useT, type AdminPageProps } from '@cleitext/admin-sdk';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { CheckResult, TransactionItem, TransactionTotals } from '../transactions';
import { downloadCsv } from './report-ui';
import { formatMoney, useAddress } from './shared';
import { CSS } from './styles';

interface TransactionList {
  items: TransactionItem[];
  totals: TransactionTotals;
  methods: string[];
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

/** Cleishop → Transactions: payments, refunds and disputes, with fees, nets and payouts. */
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
  const [search, setSearch] = useState(params.get('q') ?? '');
  useEffect(() => {
    const timer = setTimeout(() => {
      if ((params.get('q') ?? '') !== search.trim())
        go({ q: search.trim() || null, page: null }, true);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const filters = new URLSearchParams();
  for (const key of ['after', 'before', 'kind', 'method', 'q'])
    if (params.get(key)) filters.set(key, params.get(key)!);
  const page = Number(params.get('page') ?? 1);
  const query = new URLSearchParams(filters);
  query.set('page', String(page));
  query.set('perPage', String(PER_PAGE));
  const list = useQuery({
    queryKey: ['shop', 'transactions', query.toString()],
    queryFn: () => api<TransactionList>('GET', `/transactions?${query}`),
    placeholderData: keepPreviousData,
  });
  const data = list.data;

  const refresh = useMutation({
    mutationFn: () => api<CheckResult>('POST', '/transactions/check'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shop', 'transactions'] }),
  });

  const money = (v: number, currency: string) => formatMoney(v, currency, user.locale);
  const day = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(user.locale, { dateStyle: 'medium' }) : '—';
  const when = (iso: string) =>
    new Date(iso).toLocaleString(user.locale, { dateStyle: 'medium', timeStyle: 'short' });
  const methodName = (m: string) => (METHODS[m] ? t(METHODS[m]) : m || '—');
  /** Fee or net: «—» when not known, never 0. */
  const known = (v: number | null, r: TransactionItem) =>
    v === null ? '—' : money(v, r.settleCurrency ?? r.currency);
  const orderUrl = (r: TransactionItem) => adminUrl(`/ext/shop/orders?order=${r.orderId}`);
  const pages = Math.max(1, Math.ceil((data?.totals.count ?? 0) / PER_PAGE));
  const why = (r: TransactionItem) =>
    r.imported
      ? t('Imported from another shop: its provider’s numbers are not known.')
      : r.pending
        ? t('Waiting for the provider’s numbers.')
        : '';

  /** Every transaction matching the filters, as CSV. */
  const exportCsv = useMutation({
    mutationFn: async () => {
      const all = new URLSearchParams(filters);
      all.set('perPage', '10000');
      const result = await api<TransactionList>('GET', `/transactions?${all}`);
      downloadCsv('transactions.csv', [
        [
          t('Date'),
          t('Type'),
          t('Method'),
          t('Amount'),
          t('Fee'),
          t('Net'),
          t('Currency'),
          t('Fee and net currency'),
          t('Order'),
          t('Customer'),
          t('Email'),
          t('Provider reference'),
          t('Payout date'),
          t('Payout reference'),
          t('State'),
        ],
        ...result.items.map((r) => [
          r.occurredAt,
          t(KINDS[r.kind]),
          methodName(r.method),
          r.amount,
          r.fee,
          r.net,
          r.currency,
          r.settleCurrency ?? '',
          r.orderNumber ?? '',
          r.customer,
          r.email,
          r.providerRef,
          r.payoutAt?.slice(0, 10) ?? '',
          r.payoutRef ?? '',
          r.status,
        ]),
      ]);
    },
  });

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
            disabled={exportCsv.isPending || !data?.totals.count}
            onClick={() => exportCsv.mutate()}
          >
            {t('Download CSV')}
          </button>
        </div>
      </div>
      <p className="sh-muted" style={{ margin: 0 }}>
        {t(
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
      </div>
      {list.error && <Alert>{errorMessage(list.error)}</Alert>}
      {refresh.error && <Alert>{errorMessage(refresh.error)}</Alert>}
      {exportCsv.error && <Alert>{errorMessage(exportCsv.error)}</Alert>}
      {data && data.totals.sums.length > 0 && (
        <div className="sh-tiles">
          <div className="sh-tile">
            <span className="sh-tile-label">{t('Transactions')}</span>
            <span className="sh-tile-value">{data.totals.count}</span>
          </div>
          {data.totals.sums.map((s) => (
            <div className="sh-tile" key={`a-${s.currency}`}>
              <span className="sh-tile-label">{t('Amount')}</span>
              <span className="sh-tile-value">{money(s.amount, s.currency)}</span>
            </div>
          ))}
          {data.totals.sums.map((s) => (
            <div className="sh-tile" key={`f-${s.currency}`}>
              <span className="sh-tile-label">{t('Fees')}</span>
              <span className="sh-tile-value">{money(s.fee, s.currency)}</span>
            </div>
          ))}
          {data.totals.sums.map((s) => (
            <div className="sh-tile" key={`n-${s.currency}`}>
              <span className="sh-tile-label">{t('Net')}</span>
              <span className="sh-tile-value">{money(s.net, s.currency)}</span>
              {s.unknown > 0 && (
                <span className="sh-small sh-muted">
                  {t('{n} without numbers left out', { n: s.unknown })}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="sh-card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="sh-table">
          <thead>
            <tr>
              <th>{t('Date')}</th>
              <th>{t('Type')}</th>
              <th>{t('Method')}</th>
              <th className="num">{t('Amount')}</th>
              <th className="num">{t('Fee')}</th>
              <th className="num">{t('Net')}</th>
              <th>{t('Order')}</th>
              <th>{t('Customer')}</th>
              <th>{t('Payout')}</th>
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
                <td className="num">{known(r.fee, r)}</td>
                <td className="num">
                  {known(r.net, r)}
                  {r.pending && <div className="sh-small sh-muted">{t('waiting')}</div>}
                  {r.imported && <div className="sh-small sh-muted">{t('imported')}</div>}
                </td>
                <td>{r.orderId ? <a href={orderUrl(r)}>#{r.orderNumber}</a> : '—'}</td>
                <td>
                  {r.customer || r.email || '—'}
                  {r.customer && r.email && <div className="sh-small sh-muted">{r.email}</div>}
                </td>
                <td>
                  {r.payoutRef ? (
                    <>
                      {day(r.payoutAt)}
                      <div className="sh-small sh-muted">{r.payoutRef}</div>
                    </>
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
      </div>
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
