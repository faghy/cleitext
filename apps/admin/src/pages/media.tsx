import type { MediaListResponse, MediaUsageView, MediaView } from '@cleitext/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useT } from '@cleitext/admin-sdk';
import { type DragEvent, Fragment, useRef, useState } from 'react';
import { api, errorMessage, uploadFile } from '../api';
import { useMe } from '../auth';
import { Alert, Button, Card, TextField } from '../components/ui';

type Kind = MediaView['kind'];
type View = 'grid' | 'list';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
  { value: 'document', label: 'Documents' },
];

const VIEW_KEY = 'cleitext.media.view';

function storedView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

interface UploadState {
  id: number;
  name: string;
  progress: number;
  error?: string;
  /** Set when the file was already in the library (RF-MED-08). */
  existing?: string;
}

let uploadCounter = 0;

/** Media library (RF-MED-01, RF-MED-04): grid or list, search, upload, details. */
export function MediaPage() {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploads, setUploads] = useState<UploadState[]>([]);
  const [kind, setKind] = useState<Kind | ''>('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>(storedView);
  const inputRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const library = useInfiniteQuery({
    queryKey: ['media', kind, query],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: '40' });
      if (kind) params.set('kind', kind);
      if (query) params.set('q', query);
      if (pageParam) params.set('cursor', pageParam);
      return api<MediaListResponse>('GET', `/media?${params}`);
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = library.data?.pages.flatMap((p) => p.items) ?? [];
  const selected = items.find((m) => m.id === selectedId) ?? null;

  const update = (id: number, change: Partial<UploadState>) =>
    setUploads((current) => current.map((u) => (u.id === id ? { ...u, ...change } : u)));

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const queued = files.map((file) => ({ id: ++uploadCounter, name: file.name, progress: 0 }));
      setUploads((current) => [...current.filter((u) => u.error || u.existing), ...queued]);
      for (const [index, file] of files.entries()) {
        const id = queued[index]!.id;
        try {
          const uploaded = await uploadFile<MediaView>(file, {
            onProgress: (progress) => update(id, { progress }),
          });
          if (uploaded.duplicate) update(id, { existing: uploaded.filename });
          else setUploads((current) => current.filter((u) => u.id !== id));
        } catch (error) {
          update(id, { error: errorMessage(error) });
        }
        await queryClient.invalidateQueries({ queryKey: ['media'] });
      }
    },
  });

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length) upload.mutate([...event.dataTransfer.files]);
  };

  const changeView = (next: View) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Not remembered: the choice still applies to this visit.
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{t('Media Library')}</h1>
        <Button
          variant="secondary"
          onClick={() => inputRef.current?.click()}
          disabled={upload.isPending}
        >
          {upload.isPending ? t('Uploading…') : t('Add New')}
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          accept="image/*,.pdf,.docx,.xlsx,.pptx,.odt,.mp4,.mp3,.woff,.woff2"
          onChange={(e) => {
            if (e.target.files) upload.mutate([...e.target.files]);
            e.target.value = '';
          }}
        />
        {/* Phones: images only, so that the system offers the camera next to the photos. */}
        <Button
          variant="secondary"
          className="md:hidden"
          onClick={() => cameraRef.current?.click()}
          disabled={upload.isPending}
        >
          {t('Take or choose a photo')}
        </Button>
        <input
          ref={cameraRef}
          type="file"
          multiple
          hidden
          accept="image/*"
          onChange={(e) => {
            if (e.target.files) upload.mutate([...e.target.files]);
            e.target.value = '';
          }}
        />
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded border-2 border-dashed p-4 text-center text-sm max-md:hidden ${dragging ? 'border-sky-600 bg-sky-50' : 'border-slate-300 text-slate-600'}`}
      >
        {t('Drop files here to upload them.')}
      </div>
      {uploads.length > 0 && (
        <ul className="space-y-2" aria-label={t('Uploads')}>
          {uploads.map((item) =>
            item.error ? (
              <li key={item.id}>
                <Alert>
                  {item.name}: {item.error}
                </Alert>
              </li>
            ) : item.existing ? (
              <li key={item.id}>
                <Alert kind="success">
                  {t('{name} is already in the library as {existing}: nothing was added.', {
                    name: item.name,
                    existing: item.existing,
                  })}
                </Alert>
              </li>
            ) : (
              <li key={item.id} className="text-sm">
                <label className="flex items-center gap-3">
                  <span className="w-48 truncate max-md:w-28">{item.name}</span>
                  <progress className="h-2 flex-1" max={1} value={item.progress} />
                  <span className="w-10 text-right text-slate-600">
                    {Math.round(item.progress * 100)}%
                  </span>
                </label>
              </li>
            ),
          )}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t('View')} className="flex">
            {(['grid', 'list'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => changeView(option)}
                className={`border border-slate-300 px-2 py-1 text-sm first:rounded-l last:rounded-r max-md:min-h-10 max-md:px-3 ${view === option ? 'bg-slate-800 text-white' : 'bg-white'}`}
              >
                {option === 'grid' ? t('Grid') : t('List')}
              </button>
            ))}
          </div>
          <select
            aria-label={t('Filter by type')}
            className="rounded border border-slate-300 bg-white px-2 py-1 text-sm"
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind | '')}
          >
            <option value="">{t('All media items')}</option>
            {KINDS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.label)}
              </option>
            ))}
          </select>
        </div>
        <form
          role="search"
          className="flex gap-2 max-md:w-full"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <label className="sr-only" htmlFor="media-search">
            {t('Search media')}
          </label>
          <input
            id="media-search"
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

      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <Card>
            {library.isPending && <p className="text-sm text-slate-600">{t('Loading…')}</p>}
            {library.error && <Alert>{errorMessage(library.error)}</Alert>}
            {!library.isPending && items.length === 0 && (
              <p className="text-sm text-slate-600">
                {kind || query ? t('Nothing found.') : t('No files yet.')}
              </p>
            )}
            {view === 'grid' ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3 max-md:grid-cols-[repeat(auto-fill,minmax(96px,1fr))] max-md:gap-2">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      aria-pressed={item.id === selectedId}
                      className={`flex aspect-square w-full items-center justify-center overflow-hidden rounded border bg-slate-100 ${item.id === selectedId ? 'border-sky-700 ring-2 ring-sky-700' : 'border-slate-200'}`}
                    >
                      {item.kind === 'image' ? (
                        <img
                          src={thumbnail(item)}
                          alt={item.filename}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="p-2 text-xs break-all text-slate-700">
                          {item.filename}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              items.length > 0 && (
                <table className="w-full text-left text-sm" data-mobile="">
                  <thead className="border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="w-14 py-2">
                        <span className="sr-only">{t('Preview')}</span>
                      </th>
                      <th className="py-2 font-medium">{t('File')}</th>
                      <th className="py-2 font-medium max-md:hidden">{t('Author')}</th>
                      <th className="py-2 font-medium max-md:hidden">{t('Size')}</th>
                      <th className="py-2 font-medium">{t('Date')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr
                        key={item.id}
                        className={`border-b border-slate-100 ${item.id === selectedId ? 'bg-sky-50' : ''}`}
                      >
                        <td className="py-1">
                          <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded bg-slate-100 text-xs text-slate-500 uppercase">
                            {item.kind === 'image' ? (
                              <img
                                src={thumbnail(item)}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              (item.filename.split('.').pop() ?? '')
                            )}
                          </div>
                        </td>
                        <td className="py-2">
                          <button
                            type="button"
                            className="font-medium break-all text-sky-700 hover:underline"
                            aria-pressed={item.id === selectedId}
                            onClick={() => setSelectedId(item.id)}
                          >
                            {item.filename}
                          </button>
                          <div className="text-xs text-slate-500">{item.mime}</div>
                        </td>
                        <td className="py-2 max-md:hidden">
                          {item.uploadedBy?.displayName ?? '—'}
                        </td>
                        <td className="py-2 max-md:hidden">{formatBytes(item.sizeBytes)}</td>
                        <td className="py-2 text-slate-600">
                          {new Date(item.createdAt).toLocaleDateString(undefined, {
                            dateStyle: 'medium',
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}
            {library.hasNextPage && (
              <div className="mt-3">
                <Button variant="secondary" onClick={() => library.fetchNextPage()}>
                  {t('Load more')}
                </Button>
              </div>
            )}
          </Card>
        </div>
        {selected && (
          <MediaDetails
            key={selected.id}
            media={selected}
            onDeleted={() => setSelectedId(null)}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  );
}

function MediaDetails({
  media,
  onDeleted,
  onClose,
}: {
  media: MediaView;
  onDeleted: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const me = useMe();
  const queryClient = useQueryClient();
  const [alt, setAlt] = useState<Record<string, string>>(media.alt);
  const [caption, setCaption] = useState<Record<string, string>>(media.caption);
  const [title, setTitle] = useState<Record<string, string>>(media.title);
  const [description, setDescription] = useState<Record<string, string>>(media.description);

  const save = useMutation({
    mutationFn: () =>
      api<MediaView>('PATCH', `/media/${media.id}`, {
        caption,
        title,
        description,
        ...(media.kind === 'image' ? { alt } : {}),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['media'] }),
  });
  const remove = useMutation({
    mutationFn: () => api<void>('DELETE', `/media/${media.id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['media'] });
      onDeleted();
    },
  });

  return (
    <aside
      // It stays in view while the library scrolls (refs #34), scrolling on its own when taller.
      // Phones: a full-screen panel over the library, closed with its button.
      className="sticky top-4 max-h-[calc(100vh-2rem)] w-80 shrink-0 space-y-3 overflow-y-auto rounded border border-slate-200 bg-white p-4 text-sm max-md:fixed max-md:inset-0 max-md:z-50 max-md:max-h-none max-md:w-auto max-md:rounded-none max-md:border-0 max-md:pt-[max(1rem,env(safe-area-inset-top))] max-md:pb-[max(1rem,env(safe-area-inset-bottom))]"
      aria-label={t('File details')}
    >
      <div className="flex items-center justify-between md:hidden">
        <h2 className="text-base font-semibold">{t('File details')}</h2>
        <button
          type="button"
          className="flex size-10 items-center justify-center rounded text-slate-600 hover:bg-slate-100"
          aria-label={t('Close')}
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      {media.kind === 'image' && <FocalPointPicker media={media} />}
      <dl className="space-y-1">
        <div>
          <dt className="inline font-medium">{t('File:')} </dt>
          <dd className="inline break-all">{media.filename}</dd>
        </div>
        <div>
          <dt className="inline font-medium">{t('Type:')} </dt>
          <dd className="inline">{media.mime}</dd>
        </div>
        <div>
          <dt className="inline font-medium">{t('Size:')} </dt>
          <dd className="inline">
            {formatBytes(media.sizeBytes)}
            {media.width && ` · ${media.width} × ${media.height}`}
          </dd>
        </div>
        <div>
          <dt className="inline font-medium">{t('URL:')} </dt>
          <dd className="inline break-all">{media.url}</dd>
        </div>
      </dl>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {me.site.locales.map((locale) => (
          <Fragment key={locale.code}>
            {media.kind === 'image' && (
              <TextField
                label={t('Alternative text ({language})', { language: locale.name })}
                value={alt[locale.code] ?? ''}
                onChange={(e) => setAlt({ ...alt, [locale.code]: e.target.value })}
              />
            )}
            <TextField
              label={t('Title ({language})', { language: locale.name })}
              value={title[locale.code] ?? ''}
              maxLength={1000}
              onChange={(e) => setTitle({ ...title, [locale.code]: e.target.value })}
            />
            <TextField
              label={t('Caption ({language})', { language: locale.name })}
              value={caption[locale.code] ?? ''}
              onChange={(e) => setCaption({ ...caption, [locale.code]: e.target.value })}
            />
            <label className="block space-y-1">
              <span className="block text-sm font-medium text-slate-800">
                {t('Description ({language})', { language: locale.name })}
              </span>
              <textarea
                rows={3}
                maxLength={10000}
                value={description[locale.code] ?? ''}
                onChange={(e) => setDescription({ ...description, [locale.code]: e.target.value })}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
              />
            </label>
          </Fragment>
        ))}
        {save.isSuccess && <Alert kind="success">{t('Saved.')}</Alert>}
        {save.error && <Alert>{errorMessage(save.error)}</Alert>}
        <Button type="submit" disabled={save.isPending}>
          {t('Save')}
        </Button>
      </form>
      <MediaUsage id={media.id} />
      {remove.error && <Alert>{errorMessage(remove.error)}</Alert>}
      <button
        type="button"
        className="text-red-700 hover:underline"
        disabled={remove.isPending}
        onClick={() => {
          if (
            window.confirm(
              t('Delete this file permanently? Pages using it will show a broken image.'),
            )
          ) {
            remove.mutate();
          }
        }}
      >
        {t('Delete permanently')}
      </button>
    </aside>
  );
}

/**
 * Focal point (RF-MED-05): a click on the image sets the point kept in view
 * when themes crop it.
 */
function FocalPointPicker({ media }: { media: MediaView }) {
  const { t } = useT();
  const queryClient = useQueryClient();
  const [point, setPoint] = useState(media.focalPoint);
  const save = useMutation({
    mutationFn: (focalPoint: { x: number; y: number } | null) =>
      api<MediaView>('PATCH', `/media/${media.id}`, { focalPoint }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['media'] }),
  });
  const choose = (x: number, y: number) => {
    const next = { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
    setPoint(next);
    save.mutate(next);
  };
  return (
    <div className="space-y-1">
      <div className="relative">
        <button
          type="button"
          className="block w-full cursor-crosshair"
          aria-label={t('Set the focal point')}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            choose((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
          }}
        >
          <img src={media.url} alt="" className="w-full rounded border border-slate-200" />
        </button>
        {point && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-sky-600/70 shadow"
            style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
          />
        )}
      </div>
      <p className="text-xs text-slate-600">
        {point
          ? t('Focal point: {x}% from the left, {y}% from the top.', {
              x: Math.round(point.x * 100),
              y: Math.round(point.y * 100),
            })
          : t('Click the image to choose what stays visible when it is cropped.')}{' '}
        {point && (
          <button
            type="button"
            className="text-sky-700 hover:underline"
            onClick={() => {
              setPoint(null);
              save.mutate(null);
            }}
          >
            {t('Reset')}
          </button>
        )}
      </p>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
    </div>
  );
}

/** Where the file is used (RF-MED-08). */
function MediaUsage({ id }: { id: string }) {
  const { t } = useT();
  const usage = useQuery({
    queryKey: ['media', id, 'usage'],
    queryFn: () => api<MediaUsageView[]>('GET', `/media/${id}/usage`),
  });
  if (!usage.data) return null;
  return (
    <div>
      <p className="font-medium">{t('Used in')}</p>
      {usage.data.length === 0 ? (
        <p className="text-slate-600">{t('Not used in any entry.')}</p>
      ) : (
        <ul className="list-disc pl-5">
          {usage.data.map((entry) => (
            <li key={entry.id}>
              <Link
                to="/entries/$id"
                params={{ id: entry.id }}
                className="text-sky-700 hover:underline"
              >
                {entry.title || t('(no title)')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function thumbnail(media: MediaView): string {
  return media.variants.find((v) => v.variant === 'thumb' && v.format === 'webp')?.url ?? media.url;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
