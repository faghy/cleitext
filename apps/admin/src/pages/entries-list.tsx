import type {
  BulkEntriesResponse,
  EntryAuthorOption,
  EntryListResponse,
  EntryStatus,
  EntrySummary,
  EntryView,
  MemberView,
  TaxonomyView,
  TermView,
} from '@cleitext/shared';
import { labelText } from '@cleitext/shared';
import { EntryStates } from '../components/entry-states';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useT } from '@cleitext/admin-sdk';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api';
import { useMe } from '../auth';
import { Alert, Button, Card } from '../components/ui';
import { entryTree } from '../entry-tree';
import { fieldScreenQuery } from '../components/field-groups';
import { EntryTerms } from './entry-terms';
import {
  contentTypesQuery,
  PluginCell,
  useNewEntryDocument,
  usePluginColumnData,
  usePluginColumns,
} from '../plugins';
export const STATUS_LABELS: Record<EntryStatus, string> = {
  draft: 'Draft',
  pending: 'Pending review',
  scheduled: 'Scheduled',
  published: 'Published',
  private: 'Private',
  trashed: 'Trash',
};

const FILTERS: { label: string; status?: EntryStatus }[] = [
  { label: 'All' },
  { label: 'Published', status: 'published' },
  { label: 'Drafts', status: 'draft' },
  { label: 'Pending', status: 'pending' },
  { label: 'Scheduled', status: 'scheduled' },
  { label: 'Trash', status: 'trashed' },
];

type Sort = 'updated' | 'title' | 'date' | 'order';
type BulkAction = 'publish' | 'unpublish' | 'trash' | 'restore' | 'delete' | 'author';

const SELECT = 'rounded border border-slate-300 bg-white px-2 py-1 text-sm';

/** WordPress-like list of entries of one type (Posts, Pages) — RF-ADM-03. */
export function EntriesListPage({ type, title }: { type: string; title: string }) {
  const { t } = useT();
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<EntryStatus | undefined>();
  // How many in each status (#54), beside the filters.
  const counts = useQuery({
    queryKey: ['entries', 'counts', type],
    queryFn: () => api<Record<EntryStatus | 'all', number>>('GET', `/entries/counts?type=${type}`),
    staleTime: 30_000,
  });
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [author, setAuthor] = useState('');
  const [locale, setLocale] = useState('');
  // A term from the address (the count in the list of categories and tags, #81).
  const [term, setTerm] = useState(
    () => new URLSearchParams(window.location.search).get('term') ?? '',
  );
  const [sort, setSort] = useState<{ by: Sort; dir: 'asc' | 'desc' }>({
    by: 'updated',
    dir: 'desc',
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<BulkAction | ''>('');
  const [bulkAuthor, setBulkAuthor] = useState('');
  const [bulkMessage, setBulkMessage] = useState<{ kind: 'error' | 'success'; text: string }>();
  const [editing, setEditing] = useState<string | null>(null);

  const canManageUsers = me.capabilities.includes('manage_users');
  const canReassign = me.capabilities.includes('edit_others_entries');
  const multilingual = me.site.locales.length > 1;
  const types = useQuery(contentTypesQuery);
  const hierarchical = types.data?.find((ct) => ct.slug === type)?.hierarchical ?? false;
  // Hierarchical types (pages) open in manual order, shown as a tree.
  const sortTouched = useRef(false);
  useEffect(() => {
    if (hierarchical && !sortTouched.current) setSort({ by: 'order', dir: 'asc' });
  }, [hierarchical]);
  const members = useQuery({
    queryKey: ['users'],
    queryFn: () => api<MemberView[]>('GET', '/users'),
    enabled: canManageUsers,
  });
  const writers = useQuery({
    queryKey: ['entry-authors'],
    queryFn: () => api<EntryAuthorOption[]>('GET', '/entries/authors'),
    enabled: canReassign,
  });
  const taxonomies = useQuery({
    queryKey: ['taxonomies'],
    queryFn: () => api<TaxonomyView[]>('GET', '/taxonomies'),
  });
  const applicable = taxonomies.data?.filter((tx) => tx.contentTypes.includes(type)) ?? [];
  const terms = useQuery({
    queryKey: ['terms', 'filter', applicable.map((tx) => tx.slug)],
    queryFn: async () =>
      Promise.all(
        applicable.map(async (tx) => ({
          taxonomy: tx,
          terms: await api<TermView[]>('GET', `/taxonomies/${tx.slug}/terms`),
        })),
      ),
    enabled: applicable.length > 0,
  });

  // The tree needs the whole hierarchy: only without filters that hide parents.
  const treeView =
    hierarchical && sort.by === 'order' && sort.dir === 'asc' && !query && !author && !term;
  const filters = { type, status, query, author, locale, term, sort, treeView };
  const list = useInfiniteQuery({
    queryKey: ['entries', filters],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({
        type,
        limit: treeView ? '100' : '20',
        sort: sort.by,
        dir: sort.dir,
      });
      if (status) params.set('status', status);
      if (query) params.set('q', query);
      if (author) params.set('author', author);
      if (locale) params.set('locale', locale);
      if (term) params.set('term', term);
      if (pageParam) params.set('cursor', pageParam);
      return api<EntryListResponse>('GET', `/entries?${params}`);
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  // Columns of plugins, e.g. the translations of the language plugin.
  const columns = usePluginColumns('entry', type);
  const listRows = (list.data?.pages ?? [])
    .flatMap((page) => page.items)
    .map((e) => ({ id: e.id, locale: e.locale, title: e.title, status: e.status }));
  const columnData = usePluginColumnData(columns, type, listRows);

  const newDocument = useNewEntryDocument();
  const create = useMutation({
    // Filtered by language, a new entry is written in that language; it opens
    // in the editor of its type (Settings → Writing).
    mutationFn: async () => {
      const document = await newDocument(type);
      return api<EntryView>('POST', '/entries', {
        type,
        title: '',
        ...(locale ? { locale } : {}),
        ...(document ? { document } : {}),
      });
    },
    onSuccess: (entry) => navigate({ to: '/entries/$id', params: { id: entry.id } }),
  });

  const duplicate = useMutation({
    mutationFn: (id: string) => api<EntryView>('POST', `/entries/${id}/duplicate`),
    onSuccess: async (copy) => {
      setBulkMessage({ kind: 'success', text: t('Copy created: {title}', { title: copy.title }) });
      await queryClient.invalidateQueries({ queryKey: ['entries'] });
    },
    onError: (error) => setBulkMessage({ kind: 'error', text: errorMessage(error) }),
  });
  const bulk = useMutation({
    mutationFn: (input: { ids: string[]; action: BulkAction; authorId?: string }) =>
      api<BulkEntriesResponse>('POST', '/entries/bulk', input),
    onSuccess: async ({ results }) => {
      const failed = results.filter((r) => !r.ok);
      setBulkMessage(
        failed.length === 0
          ? { kind: 'success', text: t('{count} items updated.', { count: results.length }) }
          : {
              kind: 'error',
              text: t('{failed} of {count} items could not be changed: {error}', {
                failed: failed.length,
                count: results.length,
                error: failed[0]?.error ?? '',
              }),
            },
      );
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: ['entries'] });
    },
  });

  const loaded = list.data?.pages.flatMap((p) => p.items) ?? [];
  const rows = treeView ? entryTree(loaded) : loaded.map((entry) => ({ entry, depth: 0 }));
  const items = rows.map((row) => row.entry);
  const allSelected = items.length > 0 && items.every((entry) => selected.has(entry.id));
  const bulkActions: { value: BulkAction; label: string }[] =
    status === 'trashed'
      ? [
          { value: 'restore', label: 'Restore' },
          { value: 'delete', label: 'Delete permanently' },
        ]
      : [
          { value: 'publish', label: 'Publish' },
          { value: 'unpublish', label: 'Unpublish' },
          { value: 'trash', label: 'Move to trash' },
          ...(canReassign ? [{ value: 'author' as const, label: 'Change author' }] : []),
        ];

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function sortBy(by: Sort) {
    sortTouched.current = true;
    setSort((current) =>
      current.by === by
        ? { by, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { by, dir: by === 'title' || by === 'order' ? 'asc' : 'desc' },
    );
  }

  function SortHeader({ by, label }: { by: Sort; label: string }) {
    const active = sort.by === by;
    return (
      <th
        className={`py-2 font-medium ${by === 'title' ? '' : 'max-md:hidden'}`}
        aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <button type="button" className="hover:text-sky-700" onClick={() => sortBy(by)}>
          {label}
          {active && <span aria-hidden="true">{sort.dir === 'asc' ? ' ▲' : ' ▼'}</span>}
        </button>
      </th>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <Button variant="secondary" onClick={() => create.mutate()} disabled={create.isPending}>
          {t('Add New')}
        </Button>
      </div>
      {create.error && <Alert>{errorMessage(create.error)}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t('Filter by status')} className="flex flex-wrap gap-1 text-sm">
          {FILTERS.filter(
            // Trash and pending only when they hold something, as in WordPress.
            (filter) =>
              !counts.data ||
              !(
                filter.status === 'trashed' ||
                filter.status === 'pending' ||
                filter.status === 'scheduled'
              ) ||
              (counts.data[filter.status] ?? 0) > 0 ||
              status === filter.status,
          ).map((filter) => (
            <button
              key={filter.label}
              type="button"
              onClick={() => {
                setStatus(filter.status);
                setSelected(new Set());
              }}
              aria-pressed={status === filter.status}
              className={`rounded px-2 py-1 max-md:min-h-10 ${status === filter.status ? 'bg-slate-800 text-white' : 'text-sky-700 hover:underline'}`}
            >
              {t(filter.label)}
              {counts.data && (
                <span className="ml-1">({counts.data[filter.status ?? 'all'] ?? 0})</span>
              )}
            </button>
          ))}
        </nav>
        <form
          role="search"
          className="flex gap-2 max-md:w-full"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <label className="sr-only" htmlFor="entries-search">
            {t('Search {title}', { title: title.toLowerCase() })}
          </label>
          <input
            id="entries-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded border border-slate-300 px-2 py-1 text-sm max-md:min-w-0 max-md:flex-1"
          />
          <Button variant="secondary" type="submit">
            {t('Search')}
          </Button>
        </form>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <form
          className="flex flex-wrap items-center gap-2"
          aria-label={t('Bulk actions')}
          onSubmit={(e) => {
            e.preventDefault();
            if (!bulkAction || selected.size === 0) return;
            if (bulkAction === 'author' && !bulkAuthor) return;
            if (
              bulkAction === 'delete' &&
              !window.confirm(t('Delete the selected items permanently?'))
            )
              return;
            setBulkMessage(undefined);
            bulk.mutate({
              ids: [...selected],
              action: bulkAction,
              ...(bulkAction === 'author' ? { authorId: bulkAuthor } : {}),
            });
          }}
        >
          <select
            aria-label={t('Bulk action')}
            className={SELECT}
            value={bulkAction}
            onChange={(e) => setBulkAction(e.target.value as BulkAction | '')}
          >
            <option value="">{t('Bulk actions')}</option>
            {bulkActions.map((action) => (
              <option key={action.value} value={action.value}>
                {t(action.label)}
              </option>
            ))}
          </select>
          {bulkAction === 'author' && (
            <select
              aria-label={t('New author')}
              className={SELECT}
              value={bulkAuthor}
              onChange={(e) => setBulkAuthor(e.target.value)}
            >
              <option value="">{t('— New author —')}</option>
              {writers.data?.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.displayName}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="secondary"
            type="submit"
            disabled={
              !bulkAction ||
              selected.size === 0 ||
              bulk.isPending ||
              (bulkAction === 'author' && !bulkAuthor)
            }
          >
            {t('Apply')}
          </Button>
        </form>
        {canManageUsers ? (
          <select
            aria-label={t('Filter by author')}
            className={SELECT}
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
          >
            <option value="">{t('All authors')}</option>
            {members.data
              ?.filter((m) => m.status !== 'invited')
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
          </select>
        ) : (
          <label className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={author === me.user.id}
              onChange={(e) => setAuthor(e.target.checked ? me.user.id : '')}
            />
            {t('Only mine')}
          </label>
        )}
        {multilingual && (
          <select
            aria-label={t('Filter by language')}
            className={SELECT}
            value={locale}
            onChange={(e) => setLocale(e.target.value)}
          >
            <option value="">{t('All languages')}</option>
            {me.site.locales.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        )}
        {(terms.data ?? []).some((group) => group.terms.length > 0) && (
          <select
            aria-label={t('Filter by term')}
            className={SELECT}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
          >
            <option value="">{t('All terms')}</option>
            {terms.data
              ?.filter((group) => group.terms.length > 0)
              .map((group) => (
                <optgroup
                  key={group.taxonomy.slug}
                  label={labelText(group.taxonomy.name, me.user.locale)}
                >
                  {group.terms.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {multilingual ? ` (${item.locale.toUpperCase()})` : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
          </select>
        )}
      </div>
      {bulk.error && <Alert>{errorMessage(bulk.error)}</Alert>}
      {bulkMessage && <Alert kind={bulkMessage.kind}>{bulkMessage.text}</Alert>}

      <Card>
        {list.error && <Alert>{errorMessage(list.error)}</Alert>}
        {list.isPending ? (
          <p className="text-sm text-slate-600">{t('Loading…')}</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-600">{t('Nothing found.')}</p>
        ) : (
          // Phones: the title with its status and date below; the other columns are hidden.
          <table className="w-full text-left text-sm" data-mobile="">
            <thead className="border-b border-slate-200 text-slate-600">
              <tr>
                <th className="w-8 py-2">
                  <input
                    type="checkbox"
                    aria-label={t('Select all')}
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(items.map((e) => e.id)))
                    }
                  />
                </th>
                <SortHeader by="title" label={t('Title')} />
                <th className="py-2 font-medium max-md:hidden">{t('Author')}</th>
                {multilingual && (
                  <th className="py-2 font-medium max-md:hidden">{t('Language')}</th>
                )}
                {columns.map((column) => (
                  <th key={column.key} className="py-2 font-medium max-md:hidden">
                    {column.title}
                  </th>
                ))}
                <th className="py-2 font-medium max-md:hidden">{t('Status')}</th>
                {hierarchical && <SortHeader by="order" label={t('Order')} />}
                <SortHeader by="date" label={t('Date')} />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ entry, depth }) =>
                editing === entry.id ? (
                  <QuickEditRow
                    key={entry.id}
                    entry={entry}
                    hierarchical={hierarchical}
                    columns={5 + (multilingual ? 1 : 0) + (hierarchical ? 1 : 0) + columns.length}
                    onClose={() => setEditing(null)}
                  />
                ) : (
                  <tr key={entry.id} className="group border-b border-slate-100">
                    <td className="py-2 align-top">
                      <input
                        type="checkbox"
                        className="max-md:mt-1 max-md:size-5"
                        aria-label={t('Select {title}', { title: entry.title || t('(no title)') })}
                        checked={selected.has(entry.id)}
                        onChange={() => toggle(entry.id)}
                      />
                    </td>
                    <td className="py-2">
                      <Link
                        to="/entries/$id"
                        params={{ id: entry.id }}
                        className="font-medium text-sky-700 hover:underline"
                      >
                        {depth > 0 && <span aria-hidden="true">{'\u2014 '.repeat(depth)}</span>}
                        {entry.title || t('(no title)')}
                      </Link>
                      <EntryStates states={entry.states} />
                      {entry.hasUnpublishedChanges && (
                        <span className="ml-2 text-xs text-amber-700">
                          {t('unpublished changes')}
                        </span>
                      )}
                      <div className="text-xs text-slate-600 md:hidden">
                        {t(STATUS_LABELS[entry.status])}
                        {' · '}
                        {formatDate(entry.publishedAt ?? entry.scheduledAt ?? entry.updatedAt)}
                        {entry.author && ` · ${entry.author.displayName}`}
                        {multilingual && ` · ${entry.locale.toUpperCase()}`}
                      </div>
                      {entry.status !== 'trashed' && (
                        <div className="text-xs max-md:flex max-md:gap-4">
                          <button
                            type="button"
                            className="text-sky-700 hover:underline max-md:min-h-10"
                            onClick={() => setEditing(entry.id)}
                          >
                            {t('Quick Edit')}
                          </button>
                          <span className="max-md:hidden">{' · '}</span>
                          <button
                            type="button"
                            className="text-sky-700 hover:underline max-md:min-h-10"
                            disabled={duplicate.isPending}
                            onClick={() => duplicate.mutate(entry.id)}
                          >
                            {t('Duplicate')}
                            <span className="sr-only"> {entry.title}</span>
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-2 max-md:hidden">{entry.author?.displayName ?? '—'}</td>
                    {multilingual && (
                      <td className="py-2 uppercase max-md:hidden">{entry.locale}</td>
                    )}
                    {columns.map((column) => (
                      <td key={column.key} className="py-2 max-md:hidden">
                        <PluginCell
                          column={column}
                          row={{
                            id: entry.id,
                            locale: entry.locale,
                            title: entry.title,
                            status: entry.status,
                          }}
                          data={columnData.data?.[column.key]?.[entry.id]}
                          refresh={() => {
                            void columnData.refetch();
                            void queryClient.invalidateQueries({ queryKey: ['entries'] });
                          }}
                        />
                      </td>
                    ))}
                    <td className="py-2 max-md:hidden">{t(STATUS_LABELS[entry.status])}</td>
                    {hierarchical && <td className="py-2 max-md:hidden">{entry.position}</td>}
                    <td className="py-2 text-slate-600 max-md:hidden">
                      {formatDate(entry.publishedAt ?? entry.scheduledAt ?? entry.updatedAt)}
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
        {list.hasNextPage && (
          <div className="mt-3">
            <Button
              variant="secondary"
              onClick={() => list.fetchNextPage()}
              disabled={list.isFetchingNextPage}
            >
              {t('Load more')}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Inline editing of title, slug and order (RF-ADM-03). */
/** `YYYY-MM-DDTHH:MM` in local time, for a datetime-local input. */
function localInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Quick Edit (WordPress's): title, slug, date, the SEO plugin's search title,
 * categories and tags, without opening the entry (#55). Terms are saved as
 * soon as they change, as in the editor; the rest with Update.
 */
function QuickEditRow({
  entry,
  hierarchical,
  columns,
  onClose,
}: {
  entry: EntrySummary;
  hierarchical: boolean;
  columns: number;
  onClose: () => void;
}) {
  const { t } = useT();
  const me = useMe();
  const queryClient = useQueryClient();
  const full = useQuery({
    queryKey: ['entry', entry.id],
    queryFn: () => api<EntryView>('GET', `/entries/${entry.id}`),
  });
  const screen = useQuery(fieldScreenQuery('entry'));
  // The SEO plugin's group (Vetta SEO, or the older SEO) with a search title.
  const seoGroup = screen.data?.groups.find(
    (g) => (g.id === 'vetta' || g.id === 'seo') && g.fields.some((f) => f.name === 'title'),
  );
  const savedSeo = seoGroup
    ? String(
        ((full.data?.revision?.fields?.[seoGroup.id] ?? {}) as Record<string, unknown>).title ?? '',
      )
    : '';
  const [title, setTitle] = useState(entry.title);
  const [slug, setSlug] = useState(entry.slug);
  const [position, setPosition] = useState(String(entry.position));
  const [date, setDate] = useState<string | null>(null);
  const [seo, setSeo] = useState<string | null>(null);
  // Comments open or closed (#80), for content types with comments.
  const types = useQuery(contentTypesQuery);
  const withComments =
    types.data?.find((ct) => ct.slug === entry.type)?.supports.includes('comments') ?? false;
  const [commentsOpen, setCommentsOpen] = useState<boolean | null>(null);
  const savedComments = full.data?.comments.status !== 'closed';
  const canDate =
    me.capabilities.includes('publish_entries') &&
    ['published', 'scheduled', 'private'].includes(entry.status);
  const save = useMutation({
    mutationFn: async () => {
      if (withComments && commentsOpen !== null && commentsOpen !== savedComments) {
        await api<void>('PATCH', `/entries/${entry.id}/comments`, {
          status: commentsOpen ? 'open' : 'closed',
        });
      }
      return api<EntryView>('PATCH', `/entries/${entry.id}`, {
        title,
        ...(slug !== entry.slug ? { slug } : {}),
        ...(hierarchical ? { position: Number(position) || 0 } : {}),
        ...(canDate && date && date !== localInput(entry.publishedAt)
          ? { publishedAt: new Date(date).toISOString() }
          : {}),
        // Only the search title: the group's other values stay as they are (core 0.123).
        ...(seoGroup && seo !== null && seo !== savedSeo
          ? { fields: { [seoGroup.id]: { title: seo } } }
          : {}),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['entries'] });
      await queryClient.invalidateQueries({ queryKey: ['entry', entry.id] });
      onClose();
    },
  });
  const input = 'w-full rounded border border-slate-300 px-2 py-1';
  return (
    <tr className="border-b border-slate-100 bg-slate-50">
      <td colSpan={columns} className="p-3">
        <form
          aria-label={t('Quick Edit')}
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="block text-xs font-medium text-slate-600">{t('Title')}</span>
              <input
                className={input}
                value={title}
                autoFocus
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-xs font-medium text-slate-600">{t('Slug')}</span>
              <input className={input} value={slug} onChange={(e) => setSlug(e.target.value)} />
            </label>
            {canDate && (
              <label className="space-y-1">
                <span className="block text-xs font-medium text-slate-600">
                  {t('Publication date')}
                </span>
                <input
                  className={input}
                  type="datetime-local"
                  value={date ?? localInput(entry.publishedAt)}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            )}
            {seoGroup && full.data && (
              <label className="space-y-1 sm:col-span-2">
                <span className="block text-xs font-medium text-slate-600">
                  {t('Search title ({plugin})', {
                    plugin: labelText(seoGroup.title, me.user.locale) || 'SEO',
                  })}
                </span>
                <input
                  className={input}
                  value={seo ?? savedSeo}
                  maxLength={200}
                  placeholder={t('Empty: from the template')}
                  onChange={(e) => setSeo(e.target.value)}
                />
              </label>
            )}
            {withComments && full.data && (
              <label className="flex items-center gap-2 self-end pb-1 text-sm">
                <input
                  type="checkbox"
                  checked={commentsOpen ?? savedComments}
                  onChange={(e) => setCommentsOpen(e.target.checked)}
                />
                {t('Allow comments')}
              </label>
            )}
            {hierarchical && (
              <label className="space-y-1">
                <span className="block text-xs font-medium text-slate-600">{t('Order')}</span>
                <input
                  className={input}
                  type="number"
                  min={0}
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                />
              </label>
            )}
          </div>
          {full.data && (
            <div className="grid gap-4 sm:grid-cols-2 [&_section]:rounded [&_section]:border [&_section]:border-slate-200 [&_section]:bg-white [&_section]:p-3">
              <EntryTerms
                entry={full.data}
                readOnly={false}
                onSaved={(view) => {
                  queryClient.setQueryData(['entry', entry.id], view);
                  void queryClient.invalidateQueries({ queryKey: ['entries'] });
                }}
              />
            </div>
          )}
          {save.error && <Alert>{errorMessage(save.error)}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>
              {t('Update')}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('Cancel')}
            </Button>
          </div>
        </form>
      </td>
    </tr>
  );
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
