import {
  Alert,
  Button,
  Card,
  errorMessage,
  TextField,
  type AdminPageProps,
} from '@cleitext/admin-sdk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/**
 * Store → Installations (1.8): the summary first, every number a link to the
 * sites behind it; lists show the domains only, details open with a click.
 */

export interface InstallRow {
  origin: string;
  installId: string;
  coreVersion: string;
  themeSlug: string | null;
  themeVersion: string | null;
  plugins: { slug: string; version: string; active: boolean }[];
  themes: { slug: string; version: string }[];
  firstSeenAt: string;
  lastSeenAt: string;
  serverIp?: string | null;
  serverHost?: string | null;
  internal?: boolean;
  unknown?: boolean;
  internalReason?: 'manual' | 'origin' | 'server' | 'address' | 'installation' | 'domain' | null;
  manual?: boolean | null;
}

interface ToolkitServer {
  origin: string;
  lastSeenAt: string;
  email: string;
  licenseId: string;
  internal: boolean;
}

interface ServerReportRow {
  productSlug: string;
  serverHash: string;
  productVersion: string;
  panel: string;
  panelVersion: string;
  installations: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

const I = {
  en: {
    title: 'Installations',
    intro:
      'What Cleitext sites run, as they report it about once a day: the version of Cleitext, the theme and the plugins. Sites can turn it off in Settings → General; sites not seen for 180 days are deleted. Click a number to see the sites behind it.',
    seen: 'Seen in the last',
    days: 'days',
    summary: 'Summary',
    totalSites: 'Sites',
    totalInternal: 'Internal sites',
    totalExternal: 'External sites',
    totalUnknown: 'To check',
    totalServers: 'Servers',
    totalPlesk: 'Plesk servers with the Toolkit',
    totalCore: 'Cleitext versions',
    scopeHint:
      'Internal: on our domains and servers (Settings → Store → Our domains and servers), or another site of the same domain or installation is; external: the others. To check: no report has said its server yet.',
    items: 'Themes and plugins',
    item: 'Name',
    kind: 'Type',
    active: 'In use',
    inactive: 'Installed only',
    versions: 'Versions',
    core: 'Cleitext',
    plugin: 'plugin',
    theme: 'theme',
    back: '← Summary',
    filter: 'Filter',
    noSites: 'No sites.',
    none: 'No reports yet.',
    sitesOf: 'Sites',
    internalTitle: 'Internal sites',
    externalTitle: 'External sites',
    unknownTitle: 'Sites to check',
    serversTitle: 'Servers',
    pleskTitle: 'Plesk servers with the Toolkit',
    pleskHint:
      'From the Toolkit’s licenses: each Plesk server where it was activated. The Toolkit sends no list of sites.',
    coreTitle: 'Cleitext versions',
    usingTitle: 'Sites with {name}',
    inUse: 'in use',
    installedOnly: 'installed, not active',
    internal: 'internal',
    external: 'external',
    unknown: 'to check',
    reason: 'why',
    reasons: {
      manual: 'marked by hand',
      origin: 'its domain is in the list',
      server: 'its server is in the list',
      address: 'its server’s address is in the list',
      installation: 'another site of its installation is internal',
      domain: 'another site of its domain is internal',
    },
    server: 'server',
    serverName: 'server name',
    installation: 'installation',
    lastSeen: 'last report',
    pluginsActive: 'active plugins',
    noServer: 'unknown server',
    license: 'license',
    markInternal: 'Mark as internal',
    markExternal: 'Mark as external',
    markAuto: 'Back to the list',
    forget: 'Forget',
    confirmForget: 'Forget this site? It comes back with its next report.',
  },
  it: {
    title: 'Installazioni',
    intro:
      'Cosa usano i siti Cleitext, come lo comunicano circa una volta al giorno: la versione di Cleitext, il tema e i plugin. I siti possono spegnerlo in Impostazioni → Generali; quelli non visti da 180 giorni vengono cancellati. Clicca un numero per vedere i siti che conta.',
    seen: 'Visti negli ultimi',
    days: 'giorni',
    summary: 'Riepilogo',
    totalSites: 'Siti',
    totalInternal: 'Siti interni',
    totalExternal: 'Siti esterni',
    totalUnknown: 'Da verificare',
    totalServers: 'Server',
    totalPlesk: 'Server Plesk con il Toolkit',
    totalCore: 'Versioni di Cleitext',
    scopeHint:
      'Interni: sui nostri domini e server (Impostazioni → Store → I nostri domini e server), oppure lo è un altro sito dello stesso dominio o della stessa installazione; esterni: gli altri. Da verificare: nessun resoconto ha ancora detto il suo server.',
    items: 'Temi e plugin',
    item: 'Nome',
    kind: 'Tipo',
    active: 'In uso',
    inactive: 'Solo installato',
    versions: 'Versioni',
    core: 'Cleitext',
    plugin: 'plugin',
    theme: 'tema',
    back: '← Riepilogo',
    filter: 'Filtra',
    noSites: 'Nessun sito.',
    none: 'Nessun resoconto ancora.',
    sitesOf: 'Siti',
    internalTitle: 'Siti interni',
    externalTitle: 'Siti esterni',
    unknownTitle: 'Siti da verificare',
    serversTitle: 'Server',
    pleskTitle: 'Server Plesk con il Toolkit',
    pleskHint:
      'Dalle licenze del Toolkit: ogni server Plesk dove è stato attivato. Il Toolkit non manda l’elenco dei siti.',
    coreTitle: 'Versioni di Cleitext',
    usingTitle: 'Siti con {name}',
    inUse: 'in uso',
    installedOnly: 'installato, non attivo',
    internal: 'interno',
    external: 'esterno',
    unknown: 'da verificare',
    reason: 'perché',
    reasons: {
      manual: 'segnato a mano',
      origin: 'il suo dominio è nell’elenco',
      server: 'il suo server è nell’elenco',
      address: 'l’indirizzo del suo server è nell’elenco',
      installation: 'un altro sito della sua installazione è interno',
      domain: 'un altro sito del suo dominio è interno',
    },
    server: 'server',
    serverName: 'nome del server',
    installation: 'installazione',
    lastSeen: 'ultimo resoconto',
    pluginsActive: 'plugin attivi',
    noServer: 'server sconosciuto',
    license: 'licenza',
    markInternal: 'Segna come interno',
    markExternal: 'Segna come esterno',
    markAuto: 'Torna all’elenco',
    forget: 'Dimentica',
    confirmForget: 'Dimenticare questo sito? Ricompare con il prossimo resoconto.',
  },
};

const P = {
  en: {
    title: 'Anonymous Toolkit statistics',
    hint: 'Only the Plesk servers whose administrator turned on the anonymous statistics of the Toolkit (off by default): a hash naming the server, the versions and how many installations it manages. For every server with the Toolkit see “Plesk servers with the Toolkit” above.',
    servers: 'servers',
    installations: 'Cleitext installations',
    server: 'Server',
    version: 'Toolkit',
    panel: 'Panel',
    firstSeen: 'First seen',
    lastSeen: 'Last report',
    none: 'No server sends them.',
  },
  it: {
    title: 'Statistiche anonime del Toolkit',
    hint: 'Solo i server Plesk il cui amministratore ha acceso le statistiche anonime del Toolkit (spente di serie): un hash che identifica il server, le versioni e quante installazioni gestisce. Per tutti i server con il Toolkit vedi «Server Plesk con il Toolkit» qui sopra.',
    servers: 'server',
    installations: 'installazioni di Cleitext',
    server: 'Server',
    version: 'Toolkit',
    panel: 'Pannello',
    firstSeen: 'Prima volta',
    lastSeen: 'Ultimo invio',
    none: 'Nessun server le invia.',
  },
};

type Texts = typeof I.en;

/** What a list shows: a group of the summary, or the sites with a theme or plugin. */
export type Show =
  | { kind: 'all' | 'internal' | 'external' | 'unknown' | 'servers' | 'plesk' | 'core' }
  | { kind: 'item'; item: 'plugin' | 'theme'; slug: string; active?: boolean };

export function scopeOf(r: InstallRow): 'internal' | 'external' | 'unknown' {
  return r.internal ? 'internal' : r.unknown ? 'unknown' : 'external';
}

/** The server a site runs on, as the reports name it (name, else address). */
export function serverOf(r: InstallRow): string | null {
  return r.serverHost || r.serverIp || null;
}

export const host = (origin: string) => origin.replace(/^https?:\/\//, '');

interface Usage {
  key: string;
  kind: 'plugin' | 'theme';
  slug: string;
  active: Set<string>;
  inactive: Set<string>;
  versions: Map<string, Set<string>>;
}

/** Each theme and plugin, with the sites using it and the ones having it installed only. */
export function usageOf(rows: InstallRow[]): Usage[] {
  const all = new Map<string, Usage>();
  const add = (kind: Usage['kind'], slug: string, version: string, origin: string, on: boolean) => {
    const key = `${kind}:${slug}`;
    const u = all.get(key) ?? {
      key,
      kind,
      slug,
      active: new Set(),
      inactive: new Set(),
      versions: new Map(),
    };
    all.set(key, u);
    (on ? u.active : u.inactive).add(origin);
    const v = u.versions.get(version || '?') ?? new Set();
    v.add(origin);
    u.versions.set(version || '?', v);
  };
  for (const r of rows) {
    for (const p of r.plugins) add('plugin', p.slug, p.version, r.origin, p.active);
    for (const th of r.themes) add('theme', th.slug, th.version, r.origin, th.slug === r.themeSlug);
    if (r.themeSlug && !r.themes.some((th) => th.slug === r.themeSlug)) {
      add('theme', r.themeSlug, r.themeVersion ?? '', r.origin, true);
    }
  }
  for (const u of all.values()) for (const o of u.active) u.inactive.delete(o);
  return [...all.values()].sort(
    (a, b) => (a.kind === b.kind ? 0 : a.kind === 'theme' ? -1 : 1) || a.slug.localeCompare(b.slug),
  );
}

/** The sites a list shows. */
export function sitesFor(rows: InstallRow[], show: Show): InstallRow[] {
  switch (show.kind) {
    case 'all':
    case 'servers':
    case 'core':
    case 'plesk':
      return rows;
    case 'internal':
    case 'external':
    case 'unknown':
      return rows.filter((r) => scopeOf(r) === show.kind);
    case 'item':
      return rows.filter((r) => {
        const has =
          show.item === 'plugin'
            ? r.plugins.find((p) => p.slug === show.slug)
            : r.themeSlug === show.slug || r.themes.some((th) => th.slug === show.slug);
        if (!has) return false;
        if (show.active === undefined) return true;
        const on =
          show.item === 'plugin'
            ? Boolean(r.plugins.find((p) => p.slug === show.slug)?.active)
            : r.themeSlug === show.slug;
        return on === show.active;
      });
  }
}

const byVersion = (a: string, b: string) =>
  b.localeCompare(a, undefined, { numeric: true, sensitivity: 'base' });

function Scope({ row, t }: { row: InstallRow; t: Texts }) {
  const scope = scopeOf(row);
  const look =
    scope === 'internal'
      ? 'bg-slate-200 text-slate-700'
      : scope === 'unknown'
        ? 'bg-amber-100 text-amber-800'
        : 'bg-emerald-100 text-emerald-800';
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${look}`}>{t[scope]}</span>;
}

/** A number of the summary: a link to the sites it counts. */
function Tile({ label, n, onOpen }: { label: string; n: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="rounded bg-slate-50 p-3 text-center hover:bg-sky-50 focus:outline-none focus:ring-2 focus:ring-sky-600"
      onClick={onOpen}
    >
      <span className="block text-xs text-slate-600">{label}</span>
      <span className="block text-2xl font-semibold text-sky-800 underline decoration-sky-200 underline-offset-4">
        {n}
      </span>
    </button>
  );
}

/** One site: the domain; its details open with a click. */
function SiteRow({
  row,
  t,
  locale,
  open,
  onToggle,
  onMark,
  onForget,
}: {
  row: InstallRow;
  t: Texts;
  locale: string;
  open: boolean;
  onToggle: () => void;
  onMark: (internal: boolean | null) => void;
  onForget: () => void;
}) {
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="font-medium text-sky-700 hover:underline"
          aria-expanded={open}
          onClick={onToggle}
        >
          {host(row.origin)}
        </button>
        <Scope row={row} t={t} />
      </div>
      {open && (
        <div className="mt-2 rounded border border-slate-200 p-3">
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
            {row.internalReason && (
              <>
                <dt className="font-medium">{t.reason}</dt>
                <dd>{t.reasons[row.internalReason]}</dd>
              </>
            )}
            <dt className="font-medium">{t.core}</dt>
            <dd className="font-mono">{row.coreVersion}</dd>
            <dt className="font-medium">{t.theme}</dt>
            <dd>
              {row.themeSlug} <span className="font-mono">{row.themeVersion}</span>
            </dd>
            <dt className="font-medium">{t.pluginsActive}</dt>
            <dd>
              {row.plugins
                .filter((p) => p.active)
                .map((p) => `${p.slug} ${p.version}`)
                .join(', ') || '—'}
            </dd>
            <dt className="font-medium">{t.serverName}</dt>
            <dd className="font-mono text-xs">
              {[row.serverHost, row.serverIp].filter(Boolean).join(' · ') || '—'}
            </dd>
            <dt className="font-medium">{t.installation}</dt>
            <dd className="font-mono text-xs">{row.installId.slice(0, 8)}</dd>
            <dt className="font-medium">{t.lastSeen}</dt>
            <dd>{new Date(row.lastSeenAt).toLocaleString(locale)}</dd>
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <a className="self-center text-sm text-sky-700 hover:underline" href={row.origin}>
              {row.origin}
            </a>
            {row.manual !== true && (
              <Button variant="secondary" onClick={() => onMark(true)}>
                {t.markInternal}
              </Button>
            )}
            {row.manual !== false && (
              <Button variant="secondary" onClick={() => onMark(false)}>
                {t.markExternal}
              </Button>
            )}
            {row.manual !== null && row.manual !== undefined && (
              <Button variant="secondary" onClick={() => onMark(null)}>
                {t.markAuto}
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => {
                if (window.confirm(t.confirmForget)) onForget();
              }}
            >
              {t.forget}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function ServerReports({
  api,
  locale,
  days,
}: {
  api: AdminPageProps['api'];
  locale: string;
  days: number;
}) {
  const t = locale.startsWith('it') ? P.it : P.en;
  const rows = useQuery({
    queryKey: ['store', 'server-reports', days],
    queryFn: () => api<ServerReportRow[]>('GET', `/admin/server-reports?days=${days}`),
  });
  const data = rows.data ?? [];
  const total = data.reduce((n, r) => n + r.installations, 0);
  return (
    <Card title={t.title}>
      <p className="mb-3 text-sm text-slate-600">{t.hint}</p>
      {rows.error && <Alert>{errorMessage(rows.error)}</Alert>}
      {data.length === 0 ? (
        <p className="text-sm text-slate-600">{t.none}</p>
      ) : (
        <div className="space-y-3">
          <p>
            <strong>{data.length}</strong> {t.servers} · <strong>{total}</strong> {t.installations}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="py-1 pr-3">{t.server}</th>
                  <th className="py-1 pr-3">{t.version}</th>
                  <th className="py-1 pr-3">{t.panel}</th>
                  <th className="py-1 pr-3">Cleitext</th>
                  <th className="py-1 pr-3">{t.firstSeen}</th>
                  <th className="py-1">{t.lastSeen}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr
                    key={`${r.productSlug}:${r.serverHash}`}
                    className="border-b border-slate-100"
                  >
                    <td className="py-1 pr-3 font-mono text-xs">{r.serverHash.slice(0, 8)}</td>
                    <td className="py-1 pr-3 font-mono">{r.productVersion}</td>
                    <td className="py-1 pr-3">
                      {r.panel} <span className="font-mono">{r.panelVersion}</span>
                    </td>
                    <td className="py-1 pr-3">{r.installations}</td>
                    <td className="py-1 pr-3">
                      {new Date(r.firstSeenAt).toLocaleDateString(locale)}
                    </td>
                    <td className="py-1">{new Date(r.lastSeenAt).toLocaleString(locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}

/** The list shown, kept in the address (?show=…) so the browser's Back returns to the summary. */
function readShow(): Show | null {
  const raw = new URLSearchParams(window.location.search).get('show');
  if (!raw) return null;
  const [kind, item, slug, active] = raw.split(':');
  if (kind === 'item' && (item === 'plugin' || item === 'theme') && slug) {
    return {
      kind,
      item,
      slug,
      ...(active === 'on' ? { active: true } : active === 'off' ? { active: false } : {}),
    };
  }
  if (['all', 'internal', 'external', 'unknown', 'servers', 'plesk', 'core'].includes(kind ?? '')) {
    return { kind: kind as Exclude<Show['kind'], 'item'> };
  }
  return null;
}

function writeShow(show: Show | null) {
  const url = new URL(window.location.href);
  if (!show) url.searchParams.delete('show');
  else
    url.searchParams.set(
      'show',
      show.kind === 'item'
        ? `item:${show.item}:${show.slug}${show.active === undefined ? '' : show.active ? ':on' : ':off'}`
        : show.kind,
    );
  window.history.pushState(null, '', url);
}

export function InstallationsPage({ api, user }: AdminPageProps) {
  const t = user.locale.startsWith('it') ? I.it : I.en;
  const locale = user.locale;
  const client = useQueryClient();
  const [days, setDays] = useState(90);
  const [show, setShowState] = useState<Show | null>(() => readShow());
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    const onPop = () => setShowState(readShow());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = (next: Show | null) => {
    writeShow(next);
    setShowState(next);
    setQ('');
    setOpen(null);
    window.scrollTo(0, 0);
  };
  const rows = useQuery({
    queryKey: ['store', 'installs', days],
    queryFn: () => api<InstallRow[]>('GET', `/admin/installs?days=${days}`),
  });
  const plesk = useQuery({
    queryKey: ['store', 'toolkit-servers'],
    queryFn: () => api<ToolkitServer[]>('GET', '/admin/toolkit-servers'),
  });
  const forget = useMutation({
    mutationFn: (origin: string) => api('DELETE', '/admin/installs', { origin }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['store', 'installs'] }),
  });
  const mark = useMutation({
    mutationFn: (v: { origin: string; internal: boolean | null }) =>
      api('PUT', '/admin/installs/internal', v),
    onSuccess: () => client.invalidateQueries({ queryKey: ['store', 'installs'] }),
  });
  const data = rows.data ?? [];
  const servers = new Map<string, InstallRow[]>();
  for (const r of data) {
    const key = serverOf(r) ?? t.noServer;
    servers.set(key, [...(servers.get(key) ?? []), r]);
  }
  const versions = new Map<string, InstallRow[]>();
  for (const r of data) versions.set(r.coreVersion, [...(versions.get(r.coreVersion) ?? []), r]);
  const pleskServers = plesk.data ?? [];
  const count = (kind: 'internal' | 'external' | 'unknown') =>
    data.filter((r) => scopeOf(r) === kind).length;
  const usages = usageOf(data);
  const needle = q.trim().toLowerCase();
  const matches = (r: InstallRow) =>
    !needle ||
    r.origin.toLowerCase().includes(needle) ||
    (serverOf(r) ?? '').toLowerCase().includes(needle);

  const siteList = (list: InstallRow[]) =>
    list.length === 0 ? (
      <p className="text-sm text-slate-600">{t.noSites}</p>
    ) : (
      <ul className="divide-y divide-slate-100">
        {[...list]
          .sort((a, b) => host(a.origin).localeCompare(host(b.origin)))
          .map((r) => (
            <SiteRow
              key={r.origin}
              row={r}
              t={t}
              locale={locale}
              open={open === r.origin}
              onToggle={() => setOpen(open === r.origin ? null : r.origin)}
              onMark={(internal) => mark.mutate({ origin: r.origin, internal })}
              onForget={() => forget.mutate(r.origin)}
            />
          ))}
      </ul>
    );

  const grouped = (groups: Map<string, InstallRow[]>, sort: (a: string, b: string) => number) =>
    [...groups.entries()]
      .map(([name, list]) => [name, list.filter(matches)] as const)
      .filter(([, list]) => list.length > 0)
      .sort(([a], [b]) => sort(a, b))
      .map(([name, list]) => (
        <Card key={name} title={`${name} · ${list.length} ${t.sitesOf.toLowerCase()}`}>
          {siteList(list)}
        </Card>
      ));

  const header = (title: string) => (
    <div className="space-y-3">
      <button
        type="button"
        className="text-sm text-sky-700 hover:underline"
        onClick={() => go(null)}
      >
        {t.back}
      </button>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <TextField label={t.filter} value={q} onChange={(e) => setQ(e.target.value)} />
    </div>
  );

  const error = rows.error ?? plesk.error ?? forget.error ?? mark.error;

  if (show) {
    const usage =
      show.kind === 'item'
        ? usages.find((u) => u.kind === show.item && u.slug === show.slug)
        : null;
    const title =
      show.kind === 'item'
        ? t.usingTitle.replace('{name}', show.slug) +
          (show.active === true
            ? ` (${t.inUse})`
            : show.active === false
              ? ` (${t.installedOnly})`
              : '')
        : {
            all: t.totalSites,
            internal: t.internalTitle,
            external: t.externalTitle,
            unknown: t.unknownTitle,
            servers: t.serversTitle,
            plesk: t.pleskTitle,
            core: t.coreTitle,
          }[show.kind];
    return (
      <div className="max-w-5xl space-y-6">
        {header(title)}
        {error && <Alert>{errorMessage(error)}</Alert>}
        {show.kind === 'servers' && grouped(servers, (a, b) => a.localeCompare(b))}
        {show.kind === 'core' && grouped(versions, byVersion)}
        {show.kind === 'plesk' && (
          <Card title={`${t.pleskTitle} · ${pleskServers.length}`}>
            <p className="mb-3 text-sm text-slate-600">{t.pleskHint}</p>
            <ul className="divide-y divide-slate-100 text-sm">
              {pleskServers
                .filter((s) => !needle || s.origin.toLowerCase().includes(needle))
                .map((s) => (
                  <li key={`${s.licenseId}:${s.origin}`} className="flex flex-wrap gap-x-3 py-2">
                    <strong>{host(s.origin)}</strong>
                    <span className="text-slate-600">
                      {t.license}: {s.email}
                    </span>
                    <span className="text-xs text-slate-500">
                      {t.lastSeen}: {new Date(s.lastSeenAt).toLocaleString(locale)}
                    </span>
                  </li>
                ))}
            </ul>
          </Card>
        )}
        {show.kind === 'item' && usage && (
          <p className="text-sm text-slate-700">
            {t.inUse}: {usage.active.size} · {t.installedOnly}: {usage.inactive.size} ·{' '}
            <span className="font-mono text-xs">
              {[...usage.versions.entries()]
                .sort(([a], [b]) => byVersion(a, b))
                .map(([v, s]) => `${v} (${s.size})`)
                .join(' · ')}
            </span>
          </p>
        )}
        {!['servers', 'core', 'plesk'].includes(show.kind) && (
          <Card title={`${title} · ${sitesFor(data, show).filter(matches).length}`}>
            {siteList(sitesFor(data, show).filter(matches))}
          </Card>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">{t.title}</h1>
        <p className="text-sm text-slate-600">{t.intro}</p>
      </div>
      {error && <Alert>{errorMessage(error)}</Alert>}
      <label className="block space-y-1 text-sm">
        <span className="block font-medium text-slate-800">{t.seen}</span>
        <select
          className="rounded border border-slate-300 bg-white px-2 py-2"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[7, 30, 90, 180].map((d) => (
            <option key={d} value={d}>
              {d} {t.days}
            </option>
          ))}
        </select>
      </label>
      {rows.data && data.length === 0 && <p className="text-sm text-slate-600">{t.none}</p>}
      <Card title={t.summary}>
        <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label={t.totalSites} n={data.length} onOpen={() => go({ kind: 'all' })} />
          <Tile
            label={t.totalInternal}
            n={count('internal')}
            onOpen={() => go({ kind: 'internal' })}
          />
          <Tile
            label={t.totalExternal}
            n={count('external')}
            onOpen={() => go({ kind: 'external' })}
          />
          <Tile
            label={t.totalUnknown}
            n={count('unknown')}
            onOpen={() => go({ kind: 'unknown' })}
          />
          <Tile label={t.totalServers} n={servers.size} onOpen={() => go({ kind: 'servers' })} />
          <Tile label={t.totalPlesk} n={pleskServers.length} onOpen={() => go({ kind: 'plesk' })} />
          <Tile label={t.totalCore} n={versions.size} onOpen={() => go({ kind: 'core' })} />
        </div>
        <p className="text-xs text-slate-600">{t.scopeHint}</p>
      </Card>
      {usages.length > 0 && (
        <Card title={t.items}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-600">
                  <th className="py-2 pr-3 font-medium">{t.item}</th>
                  <th className="py-2 pr-3 font-medium">{t.kind}</th>
                  <th className="py-2 pr-3 text-right font-medium">{t.active}</th>
                  <th className="py-2 pr-3 text-right font-medium">{t.inactive}</th>
                  <th className="py-2 pl-6 font-medium">{t.versions}</th>
                </tr>
              </thead>
              <tbody>
                {usages.map((u) => {
                  const open = (active?: boolean) =>
                    go({
                      kind: 'item',
                      item: u.kind,
                      slug: u.slug,
                      ...(active === undefined ? {} : { active }),
                    });
                  return (
                    <tr key={u.key} className="border-b border-slate-100">
                      <td className="py-1.5 pr-3">
                        <button
                          type="button"
                          className="text-sky-700 hover:underline"
                          onClick={() => open()}
                        >
                          {u.slug}
                        </button>
                      </td>
                      <td className="py-1.5 pr-3 text-slate-600">{t[u.kind]}</td>
                      <td className="py-1.5 pr-3 text-right font-medium">
                        {u.active.size > 0 && (
                          <button
                            type="button"
                            className="text-sky-700 hover:underline"
                            onClick={() => open(true)}
                          >
                            {u.active.size}
                          </button>
                        )}
                      </td>
                      <td className="py-1.5 pr-3 text-right">
                        {u.inactive.size > 0 && (
                          <button
                            type="button"
                            className="text-sky-700 hover:underline"
                            onClick={() => open(false)}
                          >
                            {u.inactive.size}
                          </button>
                        )}
                      </td>
                      <td className="py-1.5 pl-6 font-mono text-xs">
                        {[...u.versions.entries()]
                          .sort(([a], [b]) => byVersion(a, b))
                          .map(([v, s]) => `${v} (${s.size})`)
                          .join(' · ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <ServerReports api={api} locale={locale} days={days} />
    </div>
  );
}
